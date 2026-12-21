import { computed, inject, Injectable, signal } from '@angular/core';
import { FormlyFieldConfig } from '@ngx-formly/core';
import { Schema, validate } from 'jtd';
import { identity, intersection, isEqual, reduce, uniq } from 'lodash-es';
import { catchError, concat, defer, EMPTY, expand, finalize, forkJoin, last, map, Observable, of, retry, share, shareReplay, switchMap, throwError, toArray } from 'rxjs';
import { tap } from 'rxjs/operators';
import { Ext } from '../model/ext';
import { Page } from '../model/page';
import { Plugin, SortConfig } from '../model/plugin';
import { Ref } from '../model/ref';
import {
  Action,
  actionType,
  BUILTIN_ACTIONS,
  BuiltinAction,
  BuiltinActionName,
  bundleSize,
  clear,
  condition,
  Config,
  EditorButton,
  FilterConfig,
  isBuiltinAction,
  Mod,
  TagPageArgs,
} from '../model/tag';
import { Template } from '../model/template';
import { tagDeleteNotice } from '../mods/delete';
import { pdfEmbedUrl } from '../mods/media/pdf';
import { DEFAULT_WIKI_PREFIX } from '../mods/org/wiki';
import { progress } from '../store/progress';
import { Store } from '../store/store';
import { Type } from '../store/view';
import { equalBundle } from '../util/diff';
import { modId } from '../util/format';
import { getExtension, getHost } from '../util/http';
import { convertFilter, validFilterColumn, validGeoFilter, validSortColumn } from '../util/query';
import { addHierarchicalTags, directChild, hasPrefix, hasTag, localTag, tagIntersection, tagOrigin, test } from '../util/tag';
import { PluginService } from './api/plugin.service';
import { RefService } from './api/ref.service';
import { TemplateService } from './api/template.service';
import { AuthzService } from './authz.service';
import { ConfigService } from './config.service';
import { BusService } from './bus.service';

export interface AdminStatus {
  plugins: Record<string, Plugin>;
  disabledPlugins: Record<string, Plugin>;
  templates: Record<string, Template>;
  disabledTemplates: Record<string, Template>;
  receipts: Record<string, Ref>;
}

function emptyStatus(): AdminStatus {
  return {
    plugins: {},
    disabledPlugins: {},
    templates: {},
    disabledTemplates: {},
    receipts: {},
  };
}

/**
 * Index bundled configs by tag in bundle order, followed by any configs from rest that are not bundled.
 */
function bundledFirst<T extends Config>(bundled: T[], rest: Record<string, T>): Record<string, T> {
  const result: Record<string, T> = {};
  for (const c of bundled) result[c.tag] = c;
  for (const tag in rest) result[tag] ||= rest[tag];
  return result;
}


/**
 * Built in plugins that render with a dedicated component instead of a config UI.
 */
export const BUILT_IN_UIS = ['plugin/backgammon', 'plugin/chess', 'plugin/table', 'plugin/todo'];

@Injectable({
  providedIn: 'root',
})
export class AdminService {
  private config = inject(ConfigService);
  private auth = inject(AuthzService);
  private refs = inject(RefService);
  private plugins = inject(PluginService);
  private templates = inject(TemplateService);
  private store = inject(Store);
  private bus = inject(BusService);


  private readonly _status = signal<AdminStatus>(emptyStatus());

  /**
   * Bundled mods. Empty until {@link loadBundled$} has finished.
   */
  mods: Mod[] = [];

  /**
   * Bundled mod definitions followed by installed mods that are not bundled.
   * Only contains the bundled definitions after {@link loadBundled$} has finished.
   */
  def = {
    plugins: <Record<string, Plugin>> {},
    templates: <Record<string, Template>> {},
  };

  private bundled$?: Observable<Mod[]>;

  /**
   * Lazy load the bundled mods. They are only needed to install or update mods.
   */
  loadBundled$(): Observable<Mod[]> {
    return this.bundled$ ||= defer(() => import('../mods/bundle')).pipe(
      map(({ mods }) => {
        this.mods = mods;
        this.def = {
          plugins: bundledFirst(mods.flatMap(m => m.plugin || []), this.def.plugins),
          templates: bundledFirst(mods.flatMap(m => m.template || []), this.def.templates),
        };
        const status = this.status();
        for (const p of [...Object.values(status.plugins), ...Object.values(status.disabledPlugins)]) {
          this.checkModUpdate(this.def.plugins[p.tag], p);
        }
        for (const t of [...Object.values(status.templates), ...Object.values(status.disabledTemplates)]) {
          this.checkModUpdate(this.def.templates[t.tag], t);
        }
        return mods;
      }),
      shareReplay(1),
    );
  }

  _cache = new Map<string, any>();
  private firstRun = false;
  /**
   * Emits once the latest mod reload has finished.
   */
  ready$: Observable<any> = of(null);

  readonly status = computed<AdminStatus>(() => {
    return this._status();
  });

  private updateStatus(fn: (status: AdminStatus) => void) {
    const status = this._status();
    const next: AdminStatus = {
      plugins: {...status.plugins},
      disabledPlugins: {...status.disabledPlugins},
      templates: {...status.templates},
      disabledTemplates: {...status.disabledTemplates},
      receipts: {...status.receipts},
    };
    fn(next);
    this._cache.clear();
    this._status.set(next);
  }

  constructor() {
    this.bus.on('install').subscribe(event => {
      const mod = event.ref?.plugins?.['plugin/mod'];
      if (!mod) return;
      this.store.progress.clear(bundleSize(mod));
      this.install$(event.ref?.title || '', mod, (msg, p = 0) => this.store.progress.progress(msg, p))
        .subscribe(mod => {
          this.pluginToStatus(mod.plugin || []);
          this.templateToStatus(mod.template || []);
        });
    });
  }

  private clearCache() {
    this._cache.clear();
  }

  private readonly _loading = signal(0);

  /**
   * True while mods are being (re)loaded and {@link status} is incomplete.
   */
  readonly loading = computed(() => this._loading() > 0);

  get init$() {
    this.clearCache();
    this.store.view.clearModChanges();
    this._status.set(emptyStatus());
    return defer(() => {
      this._loading.update(n => n + 1);
      return forkJoin([this.loadPlugins$(), this.loadTemplates$()]);
    }).pipe(
      tap(() => this.clearCache()),
      switchMap(() => this.firstRun$),
      catchError(() => of(null)),
      tap(() => this.clearCache()),
      finalize(() => this._loading.update(n => n - 1)),
    );
  }

  /**
   * Reload mods in the background. Unsubscribing does not cancel the reload.
   */
  reload$(): Observable<any> {
    const init$ = this.init$.pipe(shareReplay(1));
    init$.subscribe();
    return this.ready$ = init$;
  }

  /**
   * True while {@link installDefaultsAndReload$} is running.
   */
  readonly installingDefaults = signal(false);

  /**
   * Install the default mods in the background and publish the operation as {@link ready$}.
   * Unsubscribing does not cancel the install. If the install fails, the persisted mods are reloaded
   * before the returned observable rethrows the original error. {@link ready$} always completes once
   * the install and reload have finished.
   */
  installDefaultsAndReload$(): Observable<any> {
    this.installingDefaults.set(true);
    const install$ = this.installDefaults$().pipe(
      catchError(err => this.init$.pipe(
        catchError(() => of(null)),
        last(null, null),
        switchMap(() => throwError(() => err)),
      )),
      finalize(() => this.installingDefaults.set(false)),
      shareReplay(1),
    );
    this.ready$ = install$.pipe(
      last(null, null),
      catchError(() => of(null)),
      shareReplay(1),
    );
    this.ready$.subscribe();
    return install$;
  }

  /**
   * Load mod receipts and flag mods with local changes. Only needed for 3-way merges on the setup page.
   */
  loadModChanges$(): Observable<any> {
    return this.loadBundled$().pipe(
      switchMap(() => this.loadReceipts$()),
      tap(() => this.checkMissingReceipts()),
    );
  }

  get firstRun$(): Observable<any> {
    if (this.firstRun) return of(null);
    this.firstRun = true;
    if (!this.store.account.admin) return of(null);
    if (this.config.installDefaults && !this.store.account.ext() && this.noMods()) return this.installDefaults$();
    // Check for mod updates in the background
    this.loadBundled$().pipe(catchError(() => EMPTY)).subscribe();
    return of(null);
  }

  /**
   * True when no mods are installed (ignoring _config templates).
   */
  noMods() {
    if (Object.values(this.status().plugins).filter(p => !!p).length > 0) return false;
    if (Object.values(this.status().templates).filter(t => !!t && !t.tag.startsWith('_config/')).length > 0) return false;
    return true;
  }

  /**
   * Install the default mods, then reload.
   */
  installDefaults$(): Observable<any> {
    return this.loadBundled$().pipe(
      switchMap(() => this.installBundledDefaults$()),
    );
  }

  private installBundledDefaults$(): Observable<any> {
    const installs = this.defaultPlugins.map(p => this.plugins.create({
      ...p,
      origin: this.store.account.origin(),
    }).pipe(
      catchError(err => {
        if (err.status === 409) {
          // Ignore already exists
          console.warn('Ignoring 409 ', err);
          return of(null);
        }
        return throwError(() => err);
      })
    ));
    installs.push(...this.defaultTemplates.map(t => this.templates.create({
      ...t,
      origin: this.store.account.origin(),
    }).pipe(
      catchError(err => {
        if (err.status === 409) {
          // Ignore already exists
          console.warn('Ignoring 409 ', err);
          return of(null);
        }
        return throwError(() => err);
      })
    )));
    return concat(...installs).pipe(
      toArray(),
      switchMap(() => this.init$),
      tap(() => this.runDefaultsFns()),
      switchMap(() => this.logDefaultReceipts$()),
    );
  }

  /**
   * Run the fn/{path}/defaults functions of the default mods. Only on the first run.
   */
  private runDefaultsFns() {
    for (const t of this.defaultTemplates.filter(t => t.tag.startsWith('fn/') && t.tag.endsWith('/defaults'))) {
      this.bus.fire('post:' + t.tag);
    }
  }

  private logDefaultReceipts$(): Observable<any> {
    if (!this.getPlugin('plugin/mod/receipt')) return of(null);
    const noProgress: progress = () => {};
    const modIds = uniq([
      ...this.defaultPlugins.map(p => modId(p)),
      ...this.defaultTemplates.map(t => modId(t)),
    ]).filter(m => m && !this.status().receipts[m]);
    const receipts = modIds
      .map(m => ({ mod: m, bundle: this.getMod(m) }))
      .filter((entry): entry is { mod: string; bundle: Mod } => !!entry.bundle)
      .map(entry => this.logModReceipt$(entry.mod, entry.bundle, noProgress));
    if (!receipts.length) return of(null);
    return concat(...receipts).pipe(toArray());
  }

  readonly localOriginQuery = computed(() => {
    return this.store.account.origin() || '*';
  });

  private loadPlugins$(page = 0): Observable<null> {
    const alreadyLoaded = page * this.config.fetchBatch;
    if (alreadyLoaded >= this.config.maxPlugins) {
      console.error(`Too many plugins to load, only loaded ${alreadyLoaded}. Increase maxPlugins to load more.`)
      return of(null);
    }
    return this.plugins.page({query: this.localOriginQuery(), page, size: this.config.fetchBatch}).pipe(
      retry(10),
      tap(batch => this.pluginToStatus(batch.content)),
      switchMap(batch => page + 1 < batch.page.totalPages ? this.loadPlugins$(page + 1) : of(null)),
    );
  }

  private loadTemplates$(page = 0): Observable<null> {
    const alreadyLoaded = page * this.config.fetchBatch;
    if (alreadyLoaded >= this.config.maxTemplates) {
      console.error(`Too many templates to load, only loaded ${alreadyLoaded}. Increase maxTemplates to load more.`)
      return of(null);
    }
    return this.templates.page({query: this.localOriginQuery() + ':!_config', page, size: this.config.fetchBatch}).pipe(
      retry(10),
      tap(batch => this.templateToStatus(batch.content)),
      switchMap(batch => page + 1 < batch.page.totalPages ? this.loadTemplates$(page + 1) : of(null)),
    );
  }

  private loadReceipts$(page = 0): Observable<null> {
    if (!this.store.account.admin) return of(null);
    const alreadyLoaded = page * this.config.fetchBatch;
    if (alreadyLoaded >= this.config.maxTemplates + this.config.maxPlugins) {
      console.error(`Too many templates to load, only loaded ${alreadyLoaded}. Increase maxTemplates or maxPlugins to load more.`)
      return of(null);
    }
    return this.refs.page({query: this.localOriginQuery() + ':plugin/mod/receipt', page, size: this.config.fetchBatch}).pipe(
      retry(10),
      tap(batch => this.receiptToStatus(batch.content)),
      switchMap(batch => page + 1 < batch.page.totalPages ? this.loadReceipts$(page + 1) : of(null)),
    );
  }

  private pluginToStatus(list: Plugin[]) {
    this.updateStatus(status => {
      for (const p of list) {
        if (p.config?.disabled) {
          status.disabledPlugins[p.tag] = p;
        } else {
          status.plugins[p.tag] = p;
          this.def.plugins[p.tag] ||= clear(p);
        }
      }
    });
    for (const p of list) this.checkModUpdate(this.def.plugins[p.tag], p);
  }

  private templateToStatus(list: Template[]) {
    this.updateStatus(status => {
      for (const t of list) {
        if (t.config?.disabled) {
          status.disabledTemplates[t.tag] = t;
        } else {
          status.templates[t.tag] = t;
          this.def.templates[t.tag] ||= t;
        }
      }
    });
    for (const t of list) this.checkModUpdate(this.def.templates[t.tag], t);
  }

  /**
   * Flag an installed mod for update if it is older than the bundled mod.
   * Does nothing until the bundled mods are loaded.
   */
  private checkModUpdate(def: Config | undefined, status: Config) {
    if (!this.mods.length || !def) return;
    if (!this.needsUpdate(def, status)) return;
    console.log((status.tag || 'Root template') + ' needs update');
    this.store.view.addModUpdate(modId(status));
  }

  private receiptToStatus(list: Ref[]) {
    for (const r of list) {
      const mod = r.title!
      if (this.store.view.modChanges().has(mod)) continue;
      this.updateStatus(status => status.receipts[mod] = r);
      const current = this.getInstalledMod(mod);
      if (!current) continue;
      this.store.view.setModChange(mod, !equalBundle(current, r.plugins?.['plugin/mod']));
    }
  }

  private checkMissingReceipts() {
    for (const mod of uniq([
      ...Object.values(this.status().plugins).map(p => modId(p)),
      ...Object.values(this.status().templates).map(t => modId(t)),
    ])) {
      if (this.store.view.modChanges().has(mod)) continue;
      const current = this.getInstalledMod(mod);
      if (!current) continue;
      const target = this.getMod(mod);
      if (!target) continue;
      this.store.view.setModChange(mod, !equalBundle(current, target));
    }
  }

  private get _extFallback() {
    return (x: Ext) => {
      if (!x.tag || x.modifiedString) return x;
      x = {...x};
      const tmpl = this.getTemplate(x.tag);
      let plugin = this.getPlugin(x.tag);
      x.name ||= plugin?.name || tmpl?.name;
      return x;
    };
  }

  get extFallback() {
    return map(this._extFallback);
  }

  get extFallbacks() {
    return map((xs: Ext[]) => xs.map(this._extFallback));
  }

  get authorFallback() {
    return map((xs: Ext[]) => xs.map(x => {
      if (!x.tag || x.modifiedString) return x;
      x = {...x};
      const tmpl = this.getTemplate(x.tag);
      let plugin = this.getPlugin(x.tag);
      if (plugin?.config?.signature) {
        plugin = this.getPlugin(plugin.config.signature) || plugin;
        x.tag = plugin?.tag || x.tag;
        x.name ||= plugin?.name;
      } else if (x.tag.startsWith('+plugin/')) {
        x.tag = '';
      }
      x.name ||= tmpl?.name;
      return x;
    }));
  }

  get recipientFallback() {
    return map((xs: Ext[]) => xs.map(x => {
      if (!x.tag || x.modifiedString) return x;
      x = {...x};
      const tmpl = this.getTemplate(x.tag);
      let plugin = this.getPlugin(x.tag);
      if (plugin?.config?.signature) {
        plugin = this.getPlugin(plugin.config.signature) || plugin;
        x.tag = plugin?.tag || x.tag;
        x.name ||= plugin?.name;
      }
      x.name ||= tmpl?.name;
      return x;
    }));
  }

  /**
   * Replace a recipient tag with the signature from its Template, keeping the origin.
   */
  recipientSignature(tag: string) {
    const signature = this.getTemplate(localTag(tag))?.config?.signature;
    return signature ? signature + tagOrigin(tag) : tag;
  }

  configProperty(...names: string[]): [Plugin | Template] {
    const key = names.join(':');
    const status = this.status();
    if (!this._cache.has(key)) {
      this._cache.set(key, [
        ...Object.values(status.plugins),
        ...Object.values(status.templates)
      ].filter(p => {
        for (const n of names) {
          if (n.startsWith('!')) {
            if (p?.config?.[n.substring(1)]) return false;
          } else {
            if (!p?.config?.[n]) return false;
          }
        }
        return true;
      }));
    }
    return this._cache.get(key)!;
  }

  pluginConfigProperty(...names: string[]): Plugin[] {
    const key = names.join(':');
    const status = this.status();
    if (!this._cache.has(key)) {
      this._cache.set(key, Object.values(status.plugins).filter(p => {
        for (const n of names) {
          if (n.startsWith('!')) {
            if (p?.config?.[n.substring(1)]) return false;
          } else {
            if (!p?.config?.[n]) return false;
          }
        }
        return true;
      }));
    }
    return this._cache.get(key)!;
  }

  templateConfigProperty(...names: string[]): Template[] {
    const key = 't!'+names.join(':');
    const status = this.status();
    if (!this._cache.has(key)) {
      this._cache.set(key, Object.values(status.templates).filter(p => {
        for (const n of names) {
          if (n.startsWith('!')) {
            if (p?.config?.[n.substring(1)]) return false;
          } else {
            if (!p?.config?.[n]) return false;
          }
        }
        return true;
      }));
    }
    return this._cache.get(key)!;
  }

  readonly pip = computed(() => {
    if (!('documentPictureInPicture' in window)) return false;
    return this.getPlugin('plugin/pip');
  });

  readonly editing = computed(() => {
    return this.getPlugin('plugin/editing');
  });

  readonly home = computed(() => {
    return this.getTemplate('config/home');
  });

  /**
   * Plain value of {@link home} for formly string expressions, which cannot call functions.
   */
  get hasHome() {
    return !!this.home();
  }

  /**
   * Plain value for formly string expressions, which cannot call functions.
   */
  get hasInbox() {
    return !!this.getPlugin('plugin/inbox');
  }

  get defaultPlugins() {
    return Object.values(this.def.plugins).filter(p => p?.config?.default) as Plugin[];
  }

  get defaultTemplates() {
    return Object.values(this.def.templates).filter(t => t?.config?.default) as Template[];
  }

  readonly readAccess = computed(() => {
    return this.configProperty('readAccess')
      .flatMap(p => p.config!.readAccess!);
  });

  readonly writeAccess = computed(() => {
    return this.templateConfigProperty('writeAccess')
      .flatMap(p => p.config!.writeAccess!);
  });

  readonly reply = computed(() => {
    return this.configProperty('reply');
  });

  readonly inbox = computed(() => {
    return this.pluginConfigProperty('inbox');
  });

  readonly submit = computed(() => {
    return this.pluginConfigProperty('submit', '!genId', '!settings');
  });

  readonly add = computed(() => {
    return this.pluginConfigProperty('add');
  });

  readonly submitGenId = computed(() => {
    return this.pluginConfigProperty('submit', 'genId', '!settings');
  });

  readonly submitText = computed(() => {
    return this.pluginConfigProperty('submitText');
  });

  readonly submitDm = computed(() => {
    return this.pluginConfigProperty('submitDm');
  });

  readonly settings = computed(() => {
    return this.pluginConfigProperty('settings');
  });

  readonly submitSettings = computed(() => {
    return this.pluginConfigProperty('submit', 'settings', '!genId');
  });

  readonly extensions = computed(() => {
    return this.pluginConfigProperty('extensions');
  });

  readonly prefix = computed(() => {
    return this.pluginConfigProperty('prefix');
  });

  readonly hosts = computed(() => {
    return this.pluginConfigProperty('hosts');
  });

  readonly tmplSubmit = computed(() => {
    return this.templateConfigProperty('submit');
  });

  readonly view = computed(() => {
    return this.templateConfigProperty('view');
  });

  readonly local = computed(() => {
    return this.templateConfigProperty('local');
  });

  readonly editorButtons = computed(() => {
    return this.configProperty('editorButtons');
  });

  readonly responseButton = computed(() => {
    return this.pluginConfigProperty('responseButton');
  });

  readonly uis = computed(() => {
    return this.pluginConfigProperty('ui');
  });

  readonly infoUis = computed(() => {
    return this.pluginConfigProperty('infoUi');
  });

  readonly forms = computed(() => {
    return this.addPluginParents(uniq([
      ...this.pluginConfigProperty('form'),
      ...this.pluginConfigProperty('advancedForm')
    ]));
  });

  readonly embeddable = computed<string[]>(() => {
    return Object.values(this.status().plugins).filter(p => {
      if (!p) return false;
      if (p?.config?.embeddable) return true;
      if (BUILT_IN_UIS.includes(p.tag)) return true;
      if (p?.config?.ui) return true;
      return false;
    }).map(p => p!.tag);
  });

  readonly editor = computed(() => {
    return this.pluginConfigProperty('editor');
  });

  readonly icons = computed(() => {
    return this.configProperty('icons');
  });

  readonly bulkForm = computed(() => {
    return this.pluginConfigProperty('bulkForm');
  });

  /**
   * Actions added by the installed mods, keyed by the tag of the Plugin or Template.
   * Advanced actions are marked advanced, and the built-in links are listed under the root tag.
   */
  readonly serverActions = computed((): Record<string, (Action | BuiltinAction)[]> => {
    const result: Record<string, (Action | BuiltinAction)[]> = { '': BUILTIN_ACTIONS.map(builtin => ({ builtin })) };
    for (const p of this.configProperty('actions')) (result[p.tag] ||= []).push(...p.config!.actions!);
    for (const p of this.configProperty('advancedActions')) {
      (result[p.tag] ||= []).push(...p.config!.advancedActions!.map(a => ({ ...a, advanced: true })));
    }
    return result;
  });

  /**
   * The user Ext actions override, or the installed actions.
   */
  private readonly allActions = computed((): [Config, (Action | BuiltinAction)[]][] => {
    const actions = this.store.account.config().actions || this.serverActions();
    return Object.entries(actions).map(([tag, as]) => [this.getPlugin(tag) || this.getTemplate(tag) || { tag }, (as || []).filter(a => !!a)]);
  });

  /**
   * Actions with the Plugin or Template that added them. The user Ext can override the installed actions.
   */
  readonly actions = computed((): [Config, Action[]][] => {
    return this.allActions().map(([p, as]) => [p, as.filter(a => !isBuiltinAction(a) && !a.advanced) as Action[]]);
  });

  readonly advancedActions = computed((): [Config, Action[]][] => {
    return this.allActions().map(([p, as]) => [p, as.filter(a => !isBuiltinAction(a) && a.advanced) as Action[]]);
  });

  /**
   * Built-in links to show, such as permalink or reply.
   */
  readonly builtinActions = computed(() => new Set(this.allActions()
    .flatMap(([, as]) => as)
    .filter(isBuiltinAction)
    .map(a => a.builtin)));

  builtin(name: BuiltinActionName) {
    return this.builtinActions().has(name);
  }

  readonly themes = computed(() => {
    return this.configProperty('themes');
  });

  /**
   * Filters added by the installed mods, and the built-in filters.
   */
  readonly serverFilters = computed((): FilterConfig[] => {
    return [
      ...this.configProperty('filters').flatMap(p => p.config!.filters!),
      ...builtinFilters(),
    ];
  });

  /**
   * Filters for the filter dropdown. The user Ext can override the installed filters.
   */
  readonly filters = computed(() => {
    return (this.store.account.config().filters || this.serverFilters())
      .filter(f => !!f)
      .filter(f => !f.user || this.auth.hasRole('ROLE_USER'))
      .filter(f => !f.sort && !f.field || validFilterColumn('ref', f.sort || f.field))
      .filter(f => !f.geo || !!validGeoFilter('ref', convertFilter(f).filter));
  });

  /**
   * The map mod is installed, so geo filters and distance sorts are picked on a map.
   */
  readonly geo = computed(() => !!this.getPlugin('plugin/geo'));

  /**
   * Ref sorts added by the installed mods.
   */
  readonly serverRefSorts = computed((): SortConfig[] => {
    return this.pluginConfigProperty('sorts').flatMap(p => p.config!.sorts!);
  });

  /**
   * Ref sorts for the sort dropdown. The user Ext can override the installed sorts.
   */
  readonly refSorts = computed(() => {
    return (this.store.account.config().sorts || this.serverRefSorts())
      .filter(s => validSortColumn('ref', s?.sort));
  });

  /**
   * Columns used by the mods installed in any visible origin, for the `_config/index` hot tags and hot plugins.
   * Scans every sub origin, since in a multi-tenant setup the root origin may have few mods installed.
   * Fields rendered together share one scan, and the scan runs again each time the form opens.
   */
  private readonly hotIndexSuggestions = defer(() => forkJoin([
    this.scanAllOrigins$(args => this.plugins.page(args)),
    this.scanAllOrigins$(args => this.templates.page(args)),
  ])).pipe(
    map(([plugins, templates]) => hotIndexSuggestions(plugins, templates)),
    catchError(() => of({ tags: [], plugins: [], responses: [], remoteResponses: [] })),
    share(),
  );

  hotIndexSuggestions$(): Observable<HotIndexSuggestions> {
    return this.hotIndexSuggestions;
  }

  private scanAllOrigins$<T>(page: (args: TagPageArgs) => Observable<Page<T>>): Observable<T[]> {
    const size = this.config.fetchBatch;
    return page({ query: '@*', page: 0, size }).pipe(
      expand((batch, i) => i + 1 < batch.page.totalPages ? page({ query: '@*', page: i + 1, size }) : EMPTY),
      map(batch => batch.content),
      toArray(),
      map(batches => batches.flat()),
    );
  }

  readonly tagSorts = computed(() => {
    return this.templateConfigProperty('sorts')
      .flatMap(p => p.config?.sorts!);
  });

  addPluginParents(cs: Plugin[]) {
    return uniq(cs.flatMap(c =>
      addHierarchicalTags(c.tag)
        .map(tag => this.getPlugin(tag))
        .filter(identity) as Plugin[]));
  }

  getEmbeds(ref?: Ref | null) {
    if (!ref) return [];
    const tags = ref.tags || [];
    return uniq(tagIntersection([
      'plugin',
      ...tags,
      ...this.getPluginsForUrl(ref.url).map(p => p.tag),
      ...this.getPluginsForCache(ref),
      ...(ref.alternateUrls || []).flatMap(url => this.getPluginsForUrl(url).map(p => p.tag)),
    ], this.embeddable()) as string[])
      .filter(tag => !hasTag('plugin/pdf', [tag]) || pdfEmbedUrl(this.getPlugin('plugin/pdf'), ref));
  }

  /**
   * Plugins that can embed a bare URL. External PDFs can only be embedded through the proxy.
   */
  getEmbedPluginsForUrl(url: string) {
    return this.getPluginsForUrl(url)
      .filter(p => !hasTag('plugin/pdf', [p.tag]) || pdfEmbedUrl(this.getPlugin('plugin/pdf'), { url, origin: '', tags: [p.tag] }));
  }

  getPluginsForUrl(url: string) {
    return uniq([...this.getPluginsForHost(url), ...this.getPluginsForPrefix(url), ...this.getPluginsForExtension(url)]);
  }

  getPluginsForCache(ref: Ref): string[] {
    const mimeType = ref.plugins?.['_plugin/cache']?.mimeType as string | undefined;
    if (!mimeType) return [];
    if (mimeType.startsWith('image/')) return ['plugin/image'];
    if (mimeType.startsWith('video/')) return ['plugin/video'];
    return [];
  }

  getPluginsForHost(url: string) {
    const host = getHost(url);
    return this.hosts().filter(p => p.config!.hosts!.includes(host!))
  }

  getPluginsForPrefix(url: string) {
    return this.prefix().filter(p => p.config!.prefix!.find(prefix => url.startsWith(prefix)));
  }

  getPluginsForExtension(url: string) {
    const type = getExtension(url) || '';
    return this.extensions().filter(p => p.config!.extensions!.includes(type))
  }

  /**
   * Actions for a Ref, or for an Ext, User, Plugin or Template when type is set.
   * Ref config is the Ref plugins, entity config is the entity config.
   * Set remote to include remote actions.
   */
  getActions(tags?: string[], config?: any, type: Type = 'ref', remote = false) {
    return this.filterActions(this.actions(), tags, config, type, remote);
  }

  /**
   * Advanced actions for a Ref, or for an Ext, User, Plugin or Template when type is set.
   * Ref config is the Ref plugins, entity config is the entity config.
   * Set remote to include remote actions.
   */
  getAdvancedActions(tags?: string[], config?: any, type: Type = 'ref', remote = false) {
    return this.filterActions(this.advancedActions(), tags, config, type, remote);
  }

  private filterActions(configs: [Config, Action[]][], tags: string[] | undefined, config: any, type: Type, remote: boolean) {
    const match = ['plugin', ...(tags || [])];
    return configs
      .flatMap(([p, actions]) => actions.filter(a => {
        if (!a) return false;
        if (actionType(a) !== type) return false;
        if (a.remote && !remote) return false;
        if (a.condition && !condition(a.condition, type === 'ref' ? config?.[p.tag] : config)) return false;
        if (a.global) return true;
        return hasTag(p.tag, match);
      }).map(addParent(p)))
      .filter(a => !a.role || this.auth.hasRole(a.role));
  }

  getIcons(tags?: string[], config?: any, scheme?: string) {
    const match = ['plugin', ...(tags || [])];
    return this.icons()
      .flatMap(p => p.config!.icons!.filter(i => {
        if (i.condition && !condition(i.condition, config?.[p.tag])) return false;
        if (i.global) return true;
        if (i.scheme && i.scheme === scheme) return true;
        if (i.tag && !hasTag(i.tag, match)) return false;
        return hasTag(p.tag, match);
      }).map(addParent(p))
        .map(i => {
          if (!i.tag && !i.response && !i.anyResponse && !i.noResponse && !i.scheme) i.tag ||= p.tag;
          if (!i.tag || i.tag === p.tag) i.title ||= p.name;
          i.title ||= i.tag;
          return i;
        }))
      .filter(i => !i.role || this.auth.hasRole(i.role));
  }

  /**
   * Editor toggles that start on: the config/editor defaults plus the
   * toggles the user remembered.
   */
  defaultEditors(editors: string[]) {
    return intersection(uniq([
      ...this.getTemplate('config/editor')?.config?.editors || [],
      ...this.store.account.config()?.editors || [],
    ]), editors);
  }

  getEditorButtons(tags?: string[], scheme?: string): EditorButton[] {
    const match = ['plugin', ...(tags || [])];
    return this.editorButtons()
      .flatMap(config => config.config!.editorButtons!.filter(b => {
        if (b.global) return true;
        if (b.scheme && b.scheme === scheme) return true;
        return test(b.query || config.tag, match);
      }).map(addParent(config))
        .map(b => {
          if (b.ribbon || !b.event) b.toggle ||= config.tag;
          return b;
        }));
  }

  getTemplateView(tag: string) {
    return this.view()
      .filter(t => hasPrefix(tag, t.tag));
  }

  getPlugin(tag: string) {
    return Object.values(this.status().plugins).find(p => p?.tag === tag);
  }

  searchPlugins(text: string) {
    text = text.toLowerCase();
    return Object.values(this.status().plugins).filter(p => p?.tag.includes(text) || p?.name?.toLowerCase()?.includes(text));
  }

  getParentPlugins(tag: string) {
    return this.getPlugins([tag]);
  }

  getPlugins(tags: string[] | undefined) {
    if (!tags) return [];
    return Object.values(this.status().plugins).filter(p => hasTag(p?.tag, tags)) as Plugin[];
  }

  getPluginUi(tags?: string[]) {
    const match = ['plugin', ...(tags || [])];
    return this.uis().filter(p => hasTag(p.tag, match));
  }

  /**
   * Plugins with a UI (custom or built in) are previewed and edited in the viewer.
   */
  hasPluginUi(tags?: string[]) {
    if (!tags?.length) return false;
    if (this.getPluginUi(tags).length) return true;
    return BUILT_IN_UIS.some(tag => !!this.getPlugin(tag) && hasTag(tag, tags));
  }

  getPluginInfoUis(tags?: string[]) {
    const match = ['plugin', ...(tags || [])];
    return this.infoUis().filter(p => hasTag(p.tag, match));
  }

  getPluginForms(tags?: string[]) {
    const match = ['plugin', ...(tags || [])];
    return this.forms().filter(p => hasTag(p.tag, match));
  }

  getPluginSubForms(parent: string) {
    return this.forms().filter(p => p.config?.submitChild && directChild(p.tag, parent));
  }

  getTemplate(tag: string) {
    const templates = this.status().templates;
    if (Object.hasOwn(templates, tag) && templates[tag]) return templates[tag];
    return Object.values(this.status().templates).find(t => {
      if (t?.tag === tag.replace('+', '')) return true;
      return t?.tag === tag.replace('_', '');
    });
  }

  searchTemplates(text: string) {
    text = text.toLowerCase();
    return Object.values(this.status().templates).filter(p => p?.tag.includes(text) || p?.name?.toLowerCase()?.includes(text));
  }

  defaultConfig(tag: string) {
    return reduce(this.getTemplates(tag).map(t => t.defaults || {}), (prev, curr) => {
      return {...prev, ...curr};
    }, {});
  }

  getPluginSettings(tags?: string[]) {
    const match = ['plugin', ...(tags || [])];
    return this.settings().filter(p => hasTag(p.tag, match));
  }

  getTemplates(tag = ''): Template[] {
    const template = this.getTemplate(tag);
    const parent = tag ? tag.substring(0, tag.lastIndexOf('/')) : null;
    if (template) {
      if (!tag) return [template];
      return [...this.getTemplates(parent!), template]
    } else if (tag) {
      return this.getTemplates(parent!);
    }
    return [];
  }

  getTemplateUi(tag = ''): Template[] {
    const template = this.getTemplate(tag);
    const parent = tag ? tag.substring(0, tag.lastIndexOf('/')) : null;
    if (template?.config?.ui) {
      if (!tag || template.config?.overrideUi) return [template];
      return [...this.getTemplateUi(parent!), template]
    } else if (tag) {
      return this.getTemplateUi(parent!);
    }
    return [];
  }

  getTemplateSidebarUi(tag = ''): Template[] {
    const template = this.getTemplate(tag);
    const parent = tag ? tag.substring(0, tag.lastIndexOf('/')) : null;
    if (template?.config?.sidebarUi) {
      if (!tag || template.config?.overrideSidebarUi) return [template];
      return [...this.getTemplateSidebarUi(parent!), template]
    } else if (tag) {
      return this.getTemplateSidebarUi(parent!);
    }
    return [];
  }

  getTemplateForm(tag = ''): FormlyFieldConfig[] {
    const template = this.getTemplate(tag);
    const form = template?.config?.form;
    const parent = tag ? tag.substring(0, tag.lastIndexOf('/')) : null;
    if (form) {
      if (!tag || template!.config?.overrideForm) return form;
      return [...form, ...this.getTemplateForm(parent!)]
    } else if (tag) {
      return this.getTemplateForm(parent!);
    }
    return [];
  }

  getTemplateAdvancedForm(tag = ''): FormlyFieldConfig[] {
    const template = this.getTemplate(tag);
    const form = template?.config?.advancedForm;
    const parent = tag ? tag.substring(0, tag.lastIndexOf('/')) : null;
    if (form) {
      if (!tag || template!.config?.overrideForm) return form;
      return [...form, ...this.getTemplateAdvancedForm(parent!)]
    } else if (tag) {
      return this.getTemplateAdvancedForm(parent!);
    }
    return [];
  }

  getPluginAdminForm(tag: string, field: 'adminForm' | 'advancedAdminForm' = 'adminForm'): FormlyFieldConfig[] {
    return this.getPlugin(tag)?.config?.[field] || [];
  }

  getTemplateAdminForm(tag: string, field: 'adminForm' | 'advancedAdminForm' = 'adminForm'): FormlyFieldConfig[] {
    const form = this.getTemplate(tag)?.config?.[field] || [];
    if (field !== 'adminForm' || form.length) return form;
    return configAdminFallback(tag) || [];
  }

  getDefaults(tag = ''): any {
    const template = this.getTemplate(tag);
    const defaults = template?.defaults;
    const parent = tag ? tag.substring(0, tag.lastIndexOf('/')) : null;
    if (defaults) {
      if (!tag || template!.config?.overrideForm) return defaults;
      return {
        ...this.getDefaults(parent!),
        ...defaults
      };
    } else if (tag) {
      return this.getDefaults(parent!);
    }
    return undefined;
  }

  stripInvalid(tag: string, data: any): any {
    const plugin = this.getPlugin(tag);
    const schema = plugin?.schema;
    const defaults = plugin?.defaults || {};
    if (this.isValid(schema, data)) return data;
    // Sanity test, if defaults don't validate just bail
    if (!this.isValid(schema, defaults)) return undefined;
    const result = { ...defaults };
    for (const [key, value] of Object.entries(data)) {
      if (this.isValid(schema, { ...result, [key]: value })) {
        result[key] = value;
      }
    }
    return result;
  }

  isValid(schema: Schema | undefined, data: any) {
    if (!schema) return false;
    return !validate(schema, data,{ maxErrors: 1, maxDepth: 0 }).length;
  }

  isWikiExternal() {
    return !!this.getTemplate('config/wiki')?.config?.external;
  }

  getWikiPrefix() {
    return this.getTemplate('config/wiki')?.config?.prefix || DEFAULT_WIKI_PREFIX;
  }

  getMod(mod: string) {
    const bundle = this.mods.find(m =>
      m.plugin?.find(p => modId(p) === mod) ||
      m.template?.find(t => modId(t) === mod)
    );
    if (bundle) return bundle;
    const modPlugins = Object.values(this.status().plugins).filter(p => modId(p) === mod).map(p => p.tag);
    const modTemplates = Object.values(this.status().templates).filter(p => modId(p) === mod).map(t => t.tag);
    return this.mods.find(m =>
      m.plugin?.find(p => modPlugins.includes(p.tag)) ||
      m.template?.find(t => modTemplates.includes(t.tag))
    );
  }

  getInstalledMod(mod: string): Mod | undefined {
    const result =  {
      plugin: Object.values(this.status().plugins).filter(p => modId(p) === mod),
      template: Object.values(this.status().templates).filter(t => modId(t) === mod),
    };
    if (!result.plugin.length && !result.template.length) return undefined;
    return result;
  }

  /**
   * Fire the defaults event after the user confirms.
   */
  loadDefaults(config: Config) {
    if (config.config?.defaultsConfirm && !confirm(config.config.defaultsConfirm)) return;
    this.bus.fire(config.config!.defaultsEvent!);
  }

  installPlugin$(def: Plugin, _: progress) {
    return of(null).pipe(
      tap(() => _('\u00A0'.repeat(4) + $localize`Installing ${def.name || def.tag} plugin...`)),
      switchMap(() => this.plugins.delete(def.tag + this.store.account.origin())),
      switchMap(() => this.plugins.create({ ...def, origin: this.store.account.origin() })),
      catchError(err => {
        if (err.status === 409) {
          _('\u00A0'.repeat(4) + $localize`⚠️ Plugin ${def.name || def.tag} already exists...`);
          return of(null);
        }
        return throwError(() => err);
      }),
      tap(() => _('', 1)),
    );
  }

  deletePlugin$(p: Plugin, _: progress) {
    return of(null).pipe(
      tap(() => _('\u00A0'.repeat(4) + $localize`Deleting ${p.name || p.tag} plugin...`)),
      switchMap(() => this.plugins.delete(p.tag + this.store.account.origin())),
      switchMap(() => this.getPlugin('plugin/delete') ? this.plugins.create(tagDeleteNotice(p)) : of(null)),
      tap(() => _('', 1)),
    );
  }

  installTemplate$(def: Template, _: progress) {
    return of(null).pipe(
      tap(() => _('\u00A0'.repeat(4) + $localize`Installing ${def.name || def.tag} template...`)),
      switchMap(() => this.templates.delete(def.tag + this.store.account.origin())),
      switchMap(() => this.templates.create({ ...def, origin: this.store.account.origin() })),
      catchError(err => {
        if (err.status === 409) {
          _('\u00A0'.repeat(4) + $localize`⚠️ Template ${def.name || def.tag} already exists...`);
          return of(null);
        }
        return throwError(() => err);
      }),
      tap(() => _('', 1)),
    );
  }

  deleteTemplate$(t: Template, _: progress) {
    return of(null).pipe(
      tap(() => _('\u00A0'.repeat(4) + $localize`Deleting ${t.name || t.tag} template...`)),
      switchMap(() => this.templates.delete(t.tag + this.store.account.origin())),
      switchMap(() => this.getPlugin('plugin/delete') ? this.templates.create(tagDeleteNotice(t)) : of(null)),
      tap(() => _('', 1)),
    );
  }

  install$(mod: string, bundle: Mod, _: progress): Observable<any> {
    if (!bundle) return of(null);
    return concat(...[
      of(null).pipe(tap(() => _($localize`Installing ${mod} mod...`))),
      ...(bundle.plugin || []).map(p => this.installPlugin$(p, _)),
      ...(bundle.template || []).map(t => this.installTemplate$(t, _)),
    ]).pipe(
      toArray(),
      switchMap(() => {
        if (!this.receiptsEnabled(bundle)) return of(null);
        return this.logModReceipt$(mod, bundle, _);
      }),
    );
  }

  installMod$(mod: string, _: progress): Observable<any> {
    return this.loadBundled$().pipe(
      switchMap(() => this.install$(mod, this.getMod(mod)!, _)),
    );
  }

  updateMod$(mod: string, bundle: Mod, receipt: Mod, _: progress): Observable<any> {
    if (!bundle) return of(null);
    return concat(...[
      of(null).pipe(tap(() => _($localize`Installing ${mod} mod...`))),
      ...(bundle.plugin || []).map(p => this.updatePlugin$(p, _)),
      ...(bundle.template || []).map(t => this.updateTemplate$(t, _)),
    ]).pipe(
      toArray(),
      switchMap(() => {
        if (!this.receiptsEnabled(bundle)) return of(null);
        return this.logModReceipt$(mod, receipt, _);
      }),
    );
  }

  /**
   * Receipts are enabled if plugin/mod/receipt is installed, or was just installed by this bundle.
   * Record a newly installed receipt plugin in status so later mods in the same batch also log receipts.
   */
  private receiptsEnabled(bundle: Mod) {
    if (this.getPlugin('plugin/mod/receipt')) return true;
    const receipt = bundle.plugin?.find(p => p.tag === 'plugin/mod/receipt');
    if (!receipt) return false;
    this.updateStatus(status => status.plugins[receipt.tag] = { ...receipt, origin: this.store.account.origin() });
    return true;
  }

  deleteMod$(mod: string, _: progress): Observable<any> {
    return concat(...[
      of(null).pipe(tap(() => _($localize`Deleting ${mod} mod...`))),
      ...Object.values(this.status().plugins)
        .filter(p => modId(p) === mod)
        .map(p => this.deletePlugin$(p!, _)),
      ...Object.values(this.status().templates)
        .filter(t => modId(t) === mod)
        .map(t => this.deleteTemplate$(t!, _)),
    ]).pipe(toArray());
  }

  updatePlugin$(def: Plugin, _: progress) {
    return of(null).pipe(
      tap(() => _('\u00A0'.repeat(4) + $localize`Updating ${def.name || def.tag} plugin...`)),
      switchMap(() => this.plugins.delete(def.tag + this.store.account.origin())),
      switchMap(() => this.plugins.create({ ...def, origin: this.store.account.origin() })),
      tap(() => _('', 1)),
    );
  }

  updateTemplate$(def: Template, _: progress) {
    return of(null).pipe(
      tap(() => _('\u00A0'.repeat(4) + $localize`Updating ${def.name || def.tag} template...`)),
      switchMap(() => this.templates.delete(def.tag + this.store.account.origin())),
      switchMap(() => this.templates.create({ ...def, origin: this.store.account.origin() })),
      tap(() => _('', 1)),
    );
  }

  needsUpdate(def: Config, status: Config) {
    if (!this.store.account.admin) return false;
    if (def.config?.noUpdate || status.config?.noUpdate) return false;
    if (def.config?.version !== undefined) {
      if (status.config?.version === undefined) return true;
      if (def.config.version !== status.config.version) {
        return def.config.version > status.config.version;
      }
      return false;
    }
    return !isEqual(clear(def), clear(status));
  }

  logModReceipt$(mod: string, bundle: Mod, _: progress) {
    const ref = {
      url: `mod-receipt:${mod}`,
      origin: this.store.account.origin(),
      title: mod,
      tags: ['internal', 'plugin/mod/receipt'],
      plugins: { 'plugin/mod': bundle },
    };
    return of(null).pipe(
      tap(() => _('\u00A0'.repeat(4) + $localize`Logging ${mod || ref.url} receipt...`)),
      switchMap(() => this.refs.delete(ref.url, ref.origin)),
      switchMap(() => this.refs.create(ref)),
      tap(() => this.updateStatus(status => status.receipts[mod] = ref)),
      tap(() => _('', 1)),
    );
  }
}

/**
 * Filters built into the filter dropdown of Ref pages.
 */
export function builtinFilters(): FilterConfig[] {
  const time = $localize`Time ⏱️`;
  const filters = $localize`Filters 🕵️️`;
  return [
    { group: time, date: 'modified', before: '', label: $localize`🕓️ modified before` },
    { group: time, date: 'modified', after: '', label: $localize`🕓️ modified after` },
    { group: time, date: 'response', before: '', label: $localize`🧵️ response before` },
    { group: time, date: 'response', after: '', label: $localize`🧵️ response after` },
    { group: time, date: 'published', before: '', label: $localize`📅️ published before` },
    { group: time, date: 'published', after: '', label: $localize`📅️ published after` },
    { group: time, date: 'created', before: '', label: $localize`✨️ created before` },
    { group: time, date: 'created', after: '', label: $localize`✨️ created after` },
    { group: filters, obsolete: true, label: $localize`⏮️ obsolete`, title: $localize`Show older versions` },
    { group: filters, query: '_plugin:!+user', label: $localize`📟️ system`, title: $localize`System configs` },
    { group: $localize`Origins 🏛️`, origins: true },
  ];
}

function addParent(c: Config) {
  return <T>(a: T): T & { _parent: Config } => ({ ...a, _parent: c });
}

const roles = [
  { value: 'ROLE_ANONYMOUS', label: $localize`:role|:Anonymous` },
  { value: 'ROLE_VIEWER', label: $localize`:role|:Viewer` },
  { value: 'ROLE_USER', label: $localize`:role|:User` },
  { value: 'ROLE_EDITOR', label: $localize`:role|:Editor` },
  { value: 'ROLE_MOD', label: $localize`:role|:Mod` },
  { value: 'ROLE_ADMIN', label: $localize`:role|:Admin` },
];

function strings(key: string, label: string, addText: string, suggestions?: (admin: AdminService) => Observable<string[]>): FormlyFieldConfig {
  return {
    key,
    type: 'list',
    props: {
      label,
      addText,
    },
    fieldArray: {
      type: 'string',
      props: { suggestions },
    },
  };
}

/**
 * Blank entries are the root origin, so they must not be removed on blur.
 */
function origins(key: string, label: string): FormlyFieldConfig {
  return {
    key,
    type: 'list',
    props: {
      label,
      addText: $localize`+ Add another origin`,
      keepBlank: true,
    },
    fieldArray: {
      type: 'origin',
    },
  };
}

export const rateLimitPeriods = [
  { value: 'PT0.0000005S', label: $localize`Unlimited (500 ns)` },
  { value: 'PT0.1S', label: $localize`100 ms` },
  { value: 'PT1S', label: $localize`1 second` },
  { value: 'PT10S', label: $localize`10 seconds` },
  { value: 'PT1M', label: $localize`1 min` },
  { value: 'PT1H', label: $localize`1 hour` },
];

function rateLimitPeriod(hint: string): FormlyFieldConfig {
  return {
    key: 'maxRequestsPeriod',
    type: 'duration',
    props: {
      label: $localize`Max Requests Period:`,
      hint,
      datalist: rateLimitPeriods,
    },
  };
}

function role(key: string, label: string): FormlyFieldConfig {
  return {
    key,
    type: 'select',
    props: {
      label,
      options: roles,
    },
  };
}

export interface HotIndexSuggestions {
  /**
   * Tag value columns, without the `tags->` prefix.
   */
  tags: string[];
  /**
   * Plugin columns, without the `plugins->` prefix.
   */
  plugins: string[];
  /**
   * Plugins counted in `metadata->plugins`.
   */
  responses: string[];
  /**
   * Plugins counted in `metadata->remotePlugins`.
   */
  remoteResponses: string[];
}

/**
 * Hot tag columns used to sort or filter, hot plugin columns used to filter,
 * and plugins whose response counts are used to sort.
 * Plugin sorts are skipped, since the server only uses hot plugin indexes for filters.
 */
export function hotIndexSuggestions(plugins: Plugin[], templates: Template[]): HotIndexSuggestions {
  const sorts = plugins.flatMap(p => p.config?.sorts || []).map(s => s.sort);
  const filters = [...plugins, ...templates].flatMap(p => p.config?.filters || []).map(f => f.sort || f.field);
  const columns = (prefix: string, cs: (string | undefined)[], suffix?: RegExp) => uniq(cs
    .filter(c => c?.startsWith(prefix))
    .map(c => c!.substring(prefix.length))
    .map(c => suffix ? c.replace(suffix, '') : c))
    .sort();
  return {
    tags: columns('tags->', [...sorts, ...filters]),
    plugins: columns('plugins->', filters),
    responses: columns('metadata->plugins->', sorts, /:num$/),
    remoteResponses: columns('metadata->remotePlugins->', sorts, /:num$/),
  };
}

/**
 * Text search configurations built into PostgreSQL, and languages the server indexes as character bigrams.
 */
const FULLTEXT_LANGUAGES = [
  'simple', 'arabic', 'armenian', 'basque', 'catalan', 'chinese', 'danish', 'dutch', 'english', 'finnish', 'french',
  'german', 'greek', 'hindi', 'hungarian', 'indonesian', 'irish', 'italian', 'japanese', 'korean', 'lithuanian', 'nepali',
  'norwegian', 'portuguese', 'romanian', 'russian', 'serbian', 'spanish', 'swedish', 'tamil', 'thai', 'turkish', 'yiddish',
];

const indexConfigAdminForm: FormlyFieldConfig[] = [
  { key: 'tags', type: 'boolean', defaultValue: true, props: { label: $localize`Tags:` } },
  { key: 'sources', type: 'boolean', defaultValue: true, props: { label: $localize`Sources:` } },
  { key: 'alts', type: 'boolean', defaultValue: true, props: { label: $localize`Alternate URLs:` } },
  { key: 'responses', type: 'boolean', defaultValue: true, props: { label: $localize`Responses:` } },
  { key: 'internalResponses', type: 'boolean', defaultValue: true, props: { label: $localize`Internal Responses:` } },
  { key: 'fulltext', type: 'boolean', defaultValue: true, props: { label: $localize`Full Text:` } },
  {
    key: 'fulltextLanguage',
    type: 'string',
    defaultValue: 'english',
    props: {
      label: $localize`Full Text Language:`,
      hint: $localize`PostgreSQL text search configuration. Changing it rewrites and locks the ref table.`,
      suggestions: () => of(FULLTEXT_LANGUAGES),
    },
  },
  { key: 'fuzzy', type: 'boolean', defaultValue: true, props: { label: $localize`Fuzzy:` } },
  { key: 'published', type: 'boolean', defaultValue: true, props: { label: $localize`Published:` } },
  { key: 'modified', type: 'boolean', defaultValue: true, props: { label: $localize`Modified:` } },
  { key: 'created', type: 'boolean', defaultValue: true, props: { label: $localize`Created:` } },
  { key: 'title', type: 'boolean', defaultValue: true, props: { label: $localize`Title:` } },
  { key: 'origin', type: 'boolean', defaultValue: true, props: { label: $localize`Origin:` } },
  { key: 'newResponse', type: 'boolean', defaultValue: true, props: { label: $localize`New Response:` } },
  { key: 'newReaction', type: 'boolean', defaultValue: true, props: { label: $localize`New Reaction:` } },
  { key: 'ignored', type: 'boolean', defaultValue: true, props: { label: $localize`Ignored:` } },
  { key: 'cascade', type: 'boolean', defaultValue: true, props: { label: $localize`Cascade:` } },
  { key: 'regen', type: 'boolean', defaultValue: true, props: { label: $localize`Regen:` } },
  { ...strings('hotTags', $localize`Hot Tags:`, $localize`+ Add another hot tag`, admin => admin.hotIndexSuggestions$().pipe(map(s => s.tags))), className: 'hot-index' },
  { ...strings('hotPlugins', $localize`Hot Plugins:`, $localize`+ Add another hot plugin`, admin => admin.hotIndexSuggestions$().pipe(map(s => s.plugins))), className: 'hot-index' },
  { ...strings('hotResponses', $localize`Hot Responses:`, $localize`+ Add another hot response`, admin => admin.hotIndexSuggestions$().pipe(map(s => s.responses))), className: 'hot-index' },
  { ...strings('hotRemoteResponses', $localize`Hot Remote Responses:`, $localize`+ Add another hot remote response`, admin => admin.hotIndexSuggestions$().pipe(map(s => s.remoteResponses))), className: 'hot-index' },
];

const securityConfigAdminForm: FormlyFieldConfig[] = [
  {
    key: 'mode',
    type: 'select',
    props: {
      label: $localize`Mode:`,
      options: [
        { value: '', label: $localize`None` },
        { value: 'jwt', label: $localize`JWT` },
        { value: 'jwks', label: $localize`JWKS` },
        { value: 'saml', label: $localize`SAML` },
      ],
    },
  },
  { key: 'clientId', type: 'string', props: { label: $localize`Client ID:`, hint: $localize`OAuth2/JWT Client ID, or the SAML Audience (SP entity ID).` } },
  { key: 'base64Secret', type: 'string', props: { label: $localize`Base64 Secret:`, type: 'password' } },
  { key: 'secret', type: 'string', props: { label: $localize`Secret:`, type: 'password' } },
  { key: 'jwksUri', type: 'url', props: { label: $localize`JWKS URI:` } },
  {
    key: 'samlCertificate',
    type: 'textarea',
    props: {
      label: $localize`SAML Certificate:`,
      hint: $localize`PEM encoded X.509 certificates of the SAML identity provider.`,
      rows: 6,
    },
  },
  { key: 'tokenEndpoint', type: 'url', props: { label: $localize`Token Endpoint:` } },
  { key: 'scimEndpoint', type: 'url', props: { label: $localize`SCIM Endpoint:` } },
  { key: 'usernameClaim', type: 'string', props: { label: $localize`Username Claim:` } },
  { key: 'externalId', type: 'boolean', props: { label: $localize`External ID:` } },
  { key: 'emailDomainInUsername', type: 'boolean', props: { label: $localize`Email Domain in Username:` } },
  { key: 'rootEmailDomain', type: 'string', props: { label: $localize`Root Email Domain:` } },
  { key: 'verifiedEmailClaim', type: 'string', props: { label: $localize`Verified Email Claim:` } },
  { key: 'authoritiesClaim', type: 'string', props: { label: $localize`Authorities Claim:` } },
  { key: 'readAccessClaim', type: 'string', props: { label: $localize`Read Access Claim:` } },
  { key: 'writeAccessClaim', type: 'string', props: { label: $localize`Write Access Claim:` } },
  { key: 'tagReadAccessClaim', type: 'string', props: { label: $localize`Tag Read Access Claim:` } },
  { key: 'tagWriteAccessClaim', type: 'string', props: { label: $localize`Tag Write Access Claim:` } },
  role('minRole', $localize`Minimum Role:`),
  role('minWriteRole', $localize`Minimum Write Role:`),
  role('minFetchRole', $localize`Minimum Fetch Role:`),
  role('minConfigRole', $localize`Minimum Config Role:`),
  role('minReadBackupsRole', $localize`Minimum Read Backups Role:`),
  role('defaultRole', $localize`Default Role:`),
  { key: 'defaultUser', type: 'user', props: { label: $localize`Default User:` } },
  { key: 'defaultReadAccess', type: 'qtags', props: { label: $localize`Default Read Access:` } },
  { key: 'defaultWriteAccess', type: 'qtags', props: { label: $localize`Default Write Access:` } },
  { key: 'defaultTagReadAccess', type: 'qtags', props: { label: $localize`Default Tag Read Access:` } },
  { key: 'defaultTagWriteAccess', type: 'qtags', props: { label: $localize`Default Tag Write Access:` } },
  {
    key: 'maxRequests',
    type: 'integer',
    props: {
      label: $localize`Max Requests (per origin):`,
      hint: $localize`Maximum HTTP requests per origin every Max Requests Period. Sub-origins get their own limit with the same settings.`,
    },
  },
  rateLimitPeriod($localize`Refresh period for the per origin Max Requests limit. The default (500 ns) is effectively unlimited.`),
  {
    key: 'maxConcurrentRequests',
    type: 'integer',
    props: {
      label: $localize`Max Concurrent Requests (per origin):`,
      hint: $localize`Maximum concurrent HTTP requests per origin. Requests over the limit get 429. 0 is unlimited.`,
    },
  },
  {
    key: 'maxConcurrentScripts',
    type: 'integer',
    props: {
      label: $localize`Max Concurrent Scripts (per origin):`,
      hint: $localize`Maximum concurrent script executions per origin.`,
    },
  },
  {
    key: 'scriptLimits',
    type: 'tagOriginSelectorMap',
    props: {
      label: $localize`Script Limits:`,
      addText: $localize`+ Add another script limit`,
      valuePlaceholder: $localize`Max`,
      hint: $localize`Max concurrent scripts by origin or tag and origin. If more than one matches, the smallest limit is used.`,
    },
  },
];

const storageProviders = [
  { value: 'local', label: $localize`Local` },
  { value: 'gcs', label: $localize`Google Cloud Storage` },
  { value: 's3', label: $localize`S3` },
];

const serverConfigAdminForm: FormlyFieldConfig[] = [
  { key: 'emailHost', type: 'string', props: { label: $localize`Email Host:` } },
  { key: 'maxSources', type: 'integer', props: { label: $localize`Max Sources:` } },
  { key: 'fuzzySearch', type: 'boolean', defaultValue: true, props: { label: $localize`Fuzzy Search:` } },
  { key: 'modSeals', type: 'tags', props: { label: $localize`Mod Seals:` } },
  { key: 'editorSeals', type: 'tags', props: { label: $localize`Editor Seals:` } },
  { key: 'cursorSeals', type: 'tags', props: { label: $localize`Cursor Seals:` } },
  {
    key: 'audit',
    type: 'boolean',
    props: {
      label: $localize`Audit:`,
      hint: $localize`Record the editor of each Ref as an audit seal.`,
    },
  },
  { key: 'webOrigins', type: 'originSelectorList', props: { label: $localize`Web Origins:` } },
  origins('sshOrigins', $localize`SSH Origins:`),
  {
    key: 'keyType',
    type: 'select',
    props: {
      label: $localize`SSH Key Type:`,
      options: [
        { value: 'rsa', label: $localize`RSA` },
        { value: 'ecdsa', label: $localize`ECDSA` },
        { value: 'ed25519', label: $localize`Ed25519` },
      ],
    },
  },
  {
    key: 'keySize',
    type: 'integer',
    props: {
      label: $localize`SSH Key Size:`,
      hint: $localize`Bits for generated ECDSA (256, 384 or 521, default 521) and RSA (default 4096) keys.`,
    },
  },
  { key: 'scriptSelectors', type: 'tagOriginSelectors', props: { label: $localize`Script Selectors:` } },
  strings('scriptWhitelist', $localize`Script Whitelist:`, $localize`+ Add another script hash`),
  strings('hostWhitelist', $localize`Host Whitelist:`, $localize`+ Add another host`),
  strings('hostBlacklist', $localize`Host Blacklist:`, $localize`+ Add another host`),
  { key: 'maxReplEntityBatch', type: 'integer', props: { label: $localize`Max Replicate Entity Batch:` } },
  { key: 'maxPushEntityBatch', type: 'integer', props: { label: $localize`Max Push Entity Batch:` } },
  { key: 'maxPullEntityBatch', type: 'integer', props: { label: $localize`Max Pull Entity Batch:` } },
  { key: 'maxConcurrentScripts', type: 'integer', props: { label: $localize`Max Concurrent Scripts:` } },
  { key: 'maxConcurrentReplication', type: 'integer', props: { label: $localize`Max Concurrent Replication:` } },
  {
    key: 'maxRequests',
    type: 'integer',
    props: {
      label: $localize`Max Requests (global):`,
      hint: $localize`Maximum HTTP requests across all origins every Max Requests Period.`,
    },
  },
  rateLimitPeriod($localize`Refresh period for the global Max Requests limit. The default (500 ns) is effectively unlimited.`),
  { key: 'maxConcurrentRequests', type: 'integer', props: { label: $localize`Max Concurrent Requests:` } },
  { key: 'maxConcurrentFetch', type: 'integer', props: { label: $localize`Max Concurrent Fetch:` } },
  {
    key: 'storage',
    type: 'select',
    props: {
      label: $localize`Storage:`,
      options: storageProviders,
    },
  },
  { key: 'storageBucket', type: 'string', props: { label: $localize`Storage Bucket:` } },
  {
    key: 'storageRoutes',
    type: 'list',
    props: {
      label: $localize`Storage Routes:`,
      addText: $localize`+ Add another storage route`,
    },
    fieldArray: {
      fieldGroup: [
        {
          key: 'storage',
          type: 'select',
          props: {
            label: $localize`Storage:`,
            options: [{ value: '', label: $localize`Default` }, ...storageProviders],
          },
        },
        { key: 'bucket', type: 'string', props: { label: $localize`Bucket:` } },
        strings('namespaces', $localize`Namespaces:`, $localize`+ Add another namespace`),
        strings('tenants', $localize`Tenants:`, $localize`+ Add another tenant`),
        { key: 'cdnBaseUrl', type: 'url', props: { label: $localize`CDN Base URL:` } },
      ],
    },
  },
];

/**
 * Hard coded admin forms for server config templates which do not define their own.
 */
function configAdminFallback(tag: string): FormlyFieldConfig[] | undefined {
  if (tag === '_config/index') return indexConfigAdminForm;
  if (tag === '_config/security' || tag.startsWith('_config/security/')) return securityConfigAdminForm;
  if (tag === '_config/server' || tag.startsWith('_config/server/')) return serverConfigAdminForm;
  return undefined;
}
