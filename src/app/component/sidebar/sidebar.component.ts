import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  forwardRef,
  inject,
  input,
  linkedSignal,
  signal,
  untracked
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { isEqual, uniq, uniqBy } from 'lodash-es';
import { catchError, filter, finalize, forkJoin, map, of, Subject, switchMap, throwError } from 'rxjs';
import { v4 as uuid } from 'uuid';
import { FakeLinkDirective } from '../../directive/fake-link.directive';
import { Ext } from '../../model/ext';
import { mapPlugin, Plugin } from '../../model/plugin';
import { hydrate } from '../../model/tag';
import { getTemplateScope, mapTemplate, Template } from '../../model/template';
import { getMailbox } from '../../mods/mailbox';
import { RootConfig } from '../../mods/root';
import { UserConfig } from '../../mods/user';
import { AccountService } from '../../service/account.service';
import { AdminService } from '../../service/admin.service';
import { ExtService } from '../../service/api/ext.service';
import { PluginService } from '../../service/api/plugin.service';
import { TaggingService } from '../../service/api/tagging.service';
import { TemplateService } from '../../service/api/template.service';
import { AuthzService } from '../../service/authz.service';
import { ConfigService } from '../../service/config.service';
import { HelpService } from '../../service/help.service';
import { PluginStore } from '../../store/plugin';
import { QueryStore } from '../../store/query';
import { Store } from '../../store/store';
import { TemplateStore } from '../../store/template';
import { getAddTags } from '../../util/add-tags';
import { formatMapView } from '../../util/geo';
import { encodeBookmarkParams, printError } from '../../util/http';
import { defaultDesc } from '../../util/query';
import { getModels, getZipOrTextFile } from '../../util/zip';
import { parseInputTag } from '../../util/input-tag';
import { hasPrefix, hasTag, isQuery, localTag, setProtected, setPublic } from '../../util/tag';
import { BulkComponent } from '../bulk/bulk.component';
import { LoadingComponent } from '../loading/loading.component';
import { ChatVideoComponent } from '../chat/chat-video/chat-video.component';
import { ChatComponent } from '../chat/chat.component';
import { DebugComponent } from '../debug/debug.component';
import { ExtComponent } from '../ext/ext.component';
import { FilterComponent } from '../filter/filter.component';
import { IndexHelperComponent } from '../index-helper/index-helper.component';
import { MdComponent } from '../md/md.component';
import { NavComponent } from '../nav/nav.component';
import { QueryComponent } from '../query/query.component';
import { SearchComponent } from '../search/search.component';
import { SortComponent } from '../sort/sort.component';

@Component({
  selector: 'app-sidebar',
  templateUrl: './sidebar.component.html',
  styleUrls: ['./sidebar.component.scss'],
  host: {
    'class': 'sidebar',
    '[class.floating]': 'floating()',
    '[class.expanded]': 'expanded()',
  },
  imports: [
    FakeLinkDirective,
    ExtComponent,
    forwardRef(() => MdComponent),
    SearchComponent,
    QueryComponent,
    FilterComponent,
    SortComponent,
    DebugComponent,
    IndexHelperComponent,
    BulkComponent,
    RouterLink,
    ChatComponent,
    NavComponent,
    RouterLinkActive,
    ChatVideoComponent,
    LoadingComponent,
  ]
})
export class SidebarComponent {
  router = inject(Router);
  admin = inject(AdminService);
  store = inject(Store);
  query = inject(QueryStore);
  config = inject(ConfigService);
  private auth = inject(AuthzService);
  private account = inject(AccountService);
  ts = inject(TaggingService);
  private exts = inject(ExtService);
  private templates = inject(TemplateService);
  private plugins = inject(PluginService);
  private pluginStore = inject(PluginStore);
  private templateStore = inject(TemplateStore);
  private el = inject(ElementRef);
  private help = inject(HelpService);
  private destroyRef = inject(DestroyRef);

  private destroy$ = new Subject<void>();

  readonly tagInput = input('', { alias: 'tag' });
  readonly tag = linkedSignal(() => this.tagInput() || this.ext()?.tag || '');
  readonly activeExts = input<Ext[]>([]);
  readonly group = input<Plugin[]>([]);
  readonly showToggle = input(true);
  readonly home = input(false);
  readonly floating = input(true);

  /**
   * Query shown on the comments, thread and responses tabs of the ref page.
   */
  readonly responsesQuery = computed(() => {
    switch (this.store.view.current()) {
      case 'ref/comments': return 'plugin/comment';
      case 'ref/thread': return 'plugin/thread';
      case 'ref/responses': return this.store.view.responsesQuery() || '@*';
    }
    return '';
  });
  readonly localTag = computed(() => this.tag() ? localTag(this.tag()) : undefined);
  readonly plugin = computed(() => this.tag() ? this.admin.getPlugin(this.tag()) : undefined);
  readonly mailPlugin = computed(() => this.tag() ? this.admin.getPlugin(getMailbox(this.tag(), this.store.account.origin())) : undefined);
  readonly tagTemplate = computed(() => this.tag() ? this.admin.getTemplate(this.tag()) : undefined);
  readonly addTags = computed(() => {
    return getAddTags(this.tag() || undefined, this.plugin(), this.rootConfig(), this.home())
      .filter(tag => this.auth.canAddTag(tag));
  });
  readonly template = toSignal(toObservable(computed(() => {
    const tag = this.store.view.template();
    return tag && !isQuery(tag) ? tag + this.store.account.origin() : undefined;
  })).pipe(switchMap(tag => tag ? this.templates.get(tag).pipe(
    catchError(() => of(undefined)),
  ) : of(undefined))), { initialValue: undefined });
  readonly writeAccess = computed(() => !!this.tag() && this.auth.tagWriteAccess(this.tag()));
  protected readonly defaultsExt = computed(() => {
    const view = this.store.view;
    const ext = view.current() === 'home' ? view.ext() : view.current() === 'tag' && view.noQuery() ? view.viewExt() : undefined;
    if (!ext || (ext.origin || '') !== (this.store.account.origin() || '')) return;
    if (view.current() === 'home' ? ext.tag !== 'config/home' : !ext.modifiedString || ext.tag !== view.localTag()) return;
    return this.auth.tagWriteAccess(ext.tag) ? ext : undefined;
  });
  private readonly defaultsExtKey = computed(() => {
    const ext = this.defaultsExt();
    return ext ? ext.tag + (ext.origin || '@') : undefined;
  });
  protected readonly defaultsChanges = computed(() => {
    const ext = this.defaultsExt();
    if (!ext) return;
    const view = this.store.view;
    const config: RootConfig | undefined = ext.config;
    const sort = view.sort();
    const filter = view.filter();
    const sortKey = (value: string) => {
      const [column, direction] = value.split(',');
      return `${column},${direction?.toUpperCase() ?? (defaultDesc(column) ? 'DESC' : 'ASC')}`;
    };
    const sortKeys = sort.map(sortKey);
    const changes: Pick<RootConfig, 'defaultSort' | 'defaultFilter'> = {};
    if (!isEqual(sortKeys, (config?.defaultSort ?? view.defaultSort()).map(sortKey)) &&
        !(view.search() && isEqual(sortKeys, view.defaultSearchSort().map(sortKey)))) changes.defaultSort = sort;
    if (!isEqual(filter, config?.defaultFilter ?? [])) changes.defaultFilter = filter;
    return Object.keys(changes).length ? changes : undefined;
  });
  protected readonly savingDefaults = signal(false);
  protected readonly defaultsError = linkedSignal(() => {
    this.defaultsExtKey();
    return '';
  });
  readonly ui = computed(() => this.tag() ? this.admin.getTemplateSidebarUi(this.tag()) : []);
  genUrl = 'internal:' + uuid();
  readonly submitInputTags = computed(() => [...this.inputTags(this.plugin()), ...this.hierarchicalTags()]);
  readonly submitTextParams = computed(() => this.textParams(this.plugin(), this.addTags(), this.genUrl));
  /**
   * One submit button per plugin when several plugins are merged into one settings tab.
   * The settings tab Ext is one of the plugins, so only each plugin's own stencils are used.
   */
  readonly pluginSubmits = computed(() => {
    if (this.group().length < 2) return [];
    return this.group()
      .filter(p => this.auth.canAddTag(p.tag) && !p.config?.reply)
      .map(p => {
        const addTags = getAddTags(p.tag, p, this.rootConfig(), this.home())
          .filter(tag => this.auth.canAddTag(tag));
        const genUrl = 'internal:' + uuid();
        const label = p.config?.submit || p.name || p.tag;
        if (p.config?.submitText || this.rootConfig()?.submitText || p.config?.inputTags?.length) {
          return { tag: p.tag, label, link: '/submit/text', params: this.textParams(p, addTags, genUrl, p.config?.inputTags || [], []) };
        }
        if (p.config?.submit && p.config?.genId) {
          return { tag: p.tag, label, link: '/submit/web', params: { tag: addTags, url: genUrl, location: this.location(), map: this.mapView() } };
        }
        return { tag: p.tag, label, link: '/submit', params: { tag: addTags, location: this.location(), map: this.mapView() } };
      });
  });

  /**
   * Stencils from the plugin and the Ext.
   */
  inputTags(plugin: Plugin | undefined) {
    return uniq([...plugin?.config?.inputTags || [], ...this.rootConfig()?.inputTags || []].filter(t => t));
  }

  /**
   * Hierarchical stencils from the Ext.
   */
  readonly hierarchicalTags = computed(() => uniq((this.rootConfig()?.hierarchicalTags || []).filter(t => t)));

  private textParams(plugin: Plugin | undefined, addTags: string[], genUrl: string, inputTags = this.inputTags(plugin), hierarchicalTags = this.hierarchicalTags()) {
    if (!inputTags.length && !hierarchicalTags.length) return { tag: addTags, location: this.location(), map: this.mapView() };
    const prefixes = [...inputTags, ...hierarchicalTags].flatMap(t => parseInputTag(t)[0].options || []);
    return {
      tag: addTags.filter(t => !prefixes.includes(t)),
      location: this.location(),
      map: this.mapView(),
      inputTag: inputTags.length ? inputTags : undefined,
      hierarchicalTag: hierarchicalTags.length ? hierarchicalTags : undefined,
      url: plugin?.config?.genId ? genUrl : undefined,
    };
  }

  readonly savingBookmark = signal(false);
  readonly savingSub = signal(false);
  readonly savingAlarm = signal(false);
  readonly uploadErrors = signal<string[]>([]);

  readonly ext = input<Ext | undefined>(undefined);
  readonly expandedInput = input(false, { alias: 'expanded' });
  readonly expanded = linkedSignal<{ input: boolean; stored: boolean }, boolean>({
    source: () => ({ input: this.expandedInput(), stored: this.store.view.sidebarExpanded() }),
    computation: (source, previous) => previous && previous.source.input === source.input ? source.stored : source.input,
  });
  private lastView = this.store.view.current();

  constructor() {
    const router = this.router;

    effect(() => {
      this.home();
      this.tagInput();
      this.ext();
      untracked(() => this.update());
    });
    if (localStorage.getItem('sidebar-expanded') !== null) {
      this.expanded.set(localStorage.getItem('sidebar-expanded') !== 'false');
    } else {
      this.expanded.set(window.matchMedia && !!window.matchMedia('(min-width: 1024px)').matches);
    }
    // The host is attached before the first change detection binds [class.expanded],
    // so set the initial state now to avoid animating the width from collapsed
    this.el.nativeElement.classList.toggle('expanded', this.expanded());

    router.events.pipe(
      filter(event => event instanceof NavigationEnd),
    ).subscribe(() => {
      if (this.chat()) return;
      if (this.config.tablet() && this.lastView != this.store.view.current() ||
        !this.config.huge()  && this.store.view.current() === 'ref/summary') {
        this.lastView = this.store.view.current();
        this.expanded.set(false);
      }
    });
    effect(() => {
      const value = this.expanded();
      localStorage.setItem('sidebar-expanded', ''+value);
      this.store.view.sidebarExpanded.set(value);
    });
  }

  private readonly initializeView = afterNextRender(() => {
    if (this.ext()?.config?.searchHelp) {
      this.help.pushStep(this.el.nativeElement.querySelector('app-search'), this.ext()!.config.searchHelp);
    }
    if (this.ext()?.config?.filterHelp) {
      this.help.pushStep(this.el.nativeElement.querySelector('app-filter'), this.ext()!.config.filterHelp);
    }
    if (this.ext()?.config?.sortHelp) {
      this.help.pushStep(this.el.nativeElement.querySelector('app-sort'), this.ext()!.config.sortHelp);
    }
  });

  private update() {
    if (this.ext()) {
      if (this.ext()!.config?.searchHelp) {
        this.help.pushStep(this.el.nativeElement.querySelector('app-search'), this.ext()!.config.searchHelp);
      }
      if (this.ext()!.config?.filterHelp) {
        this.help.pushStep(this.el.nativeElement.querySelector('app-filter'), this.ext()!.config.filterHelp);
      }
      if (this.ext()!.config?.sortHelp) {
        this.help.pushStep(this.el.nativeElement.querySelector('app-sort'), this.ext()!.config.sortHelp);
      }
    }
  }

  private readonly destroyCleanup = inject(DestroyRef).onDestroy(() => {
    this.destroy$.next();
    this.destroy$.complete();
  });
  readonly local = computed(() => {
    return !this.existing() || this.ext()?.origin === this.store.account.origin();
  });

  readonly existing = computed(() => {
    return this.ext()?.modified;
  });

  protected saveDefaults() {
    const ext = this.defaultsExt();
    const tag = this.defaultsExtKey();
    const changes = this.defaultsChanges();
    if (!ext || !tag || !changes || this.savingDefaults()) return;
    this.savingDefaults.set(true);
    this.defaultsError.set('');
    const save = ext.modifiedString
      ? this.exts.merge(tag, ext.modifiedString, { config: changes })
      : this.exts.create({ tag: ext.tag, origin: ext.origin, config: { ...ext.config, ...changes } });
    save.pipe(
      switchMap(() => this.exts.get(tag)),
      catchError((err: HttpErrorResponse) => {
        if (tag === this.defaultsExtKey()) this.defaultsError.set(printError(err).join(' '));
        return of(undefined);
      }),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.savingDefaults.set(false)),
    ).subscribe(saved => {
      if (saved && tag === this.defaultsExtKey()) {
        this.store.view.exts.update(exts => exts.map(e => e.tag === saved.tag && (e.origin || '') === saved.origin ? saved : e));
      }
    });
  }

  readonly location = computed(() => {
    if (!this.addTags().includes('plugin/geo/point')) return undefined;
    return this.store.view.currentMapView()?.center.join(',');
  });

  /**
   * Map view forwarded to the submit page, so geo features added there start at it.
   */
  readonly mapView = computed(() => formatMapView(this.store.view.currentMapView()) || undefined);

  readonly root = computed(() => {
    return !!this.admin.getTemplate('');
  });
  readonly rootConfig = computed(() => {
    if (!this.root()) return undefined;
    return (this.ext()?.config || this.tagTemplate()?.defaults || this.admin.getTemplate('')!.defaults) as RootConfig;
  });
  readonly modmail = computed(() => {
    return !this.store.view.query() && this.rootConfig()?.modmail;
  });
  readonly dm = computed(() => {
    return this.admin.getTemplate('dm') && this.store.view.current() === 'inbox/dms';
  });
  readonly dms = computed(() => {
    return uniq([
      ...this.plugin()?.config?.reply ? [ this.plugin()!.tag ] : [],
      ...this.rootConfig()?.dms ? [this.rootConfig()?.dms] : [],
    ]);
  });
  readonly canAddTag = computed(() => {
    return !this.plugin()?.tag || this.auth.canAddTag(this.plugin()!.tag);
  });
  readonly videoChat = computed(() => {
    return !!this.admin.getPlugin('plugin/user/video') && (this.chat() || hasPrefix(this.ext()?.tag || this.tag(), 'chat'));
  });
  readonly chat = computed(() => {
    return !!this.admin.getPlugin('plugin/user/lobby') && !!this.admin.getPlugin('plugin/chat') && hasTag('plugin/chat', this.store.view.ref());
  });
  readonly user = computed(() => {
    return !this.store.view.query() && !!this.admin.getTemplate('user') && hasPrefix(this.tag(), 'user') && !this.store.view.userTemplate();
  });
  readonly inbox = computed(() => {
    return setPublic(this.tag());
  });
  readonly outbox = computed(() => {
    return setProtected(this.tag());
  });
  readonly userConfig = computed(() => {
    if (!this.user() && !this.home()) return null;
    return this.store.account.ext()?.config as UserConfig;
  });
  readonly bookmarkExts = toSignal(toObservable(computed(() =>
    this.ext() ? this.store.account.bookmarkQueries() : [])).pipe(
    switchMap(tags => this.exts.getCachedExts(tags).pipe(this.admin.extFallbacks)),
  ), { initialValue: [] });
  readonly userSubs = computed(() => {
    return this.userConfig()?.subscriptions?.filter((s: string) => hasPrefix(s, 'user'));
  });
  readonly userSubExts = toSignal(toObservable(computed(() =>
    this.ext() ? this.userSubs() || [] : [])).pipe(
    switchMap(tags => this.exts.getCachedExts(tags).pipe(this.admin.extFallbacks)),
  ), { initialValue: [] });
  readonly tagSubs = computed(() => {
    return this.userConfig()?.subscriptions?.filter((s: string) => !hasPrefix(s, 'user'));
  });
  readonly tagSubExts = toSignal(toObservable(computed(() =>
    this.ext() ? this.tagSubs() || [] : [])).pipe(
    switchMap(tags => this.exts.getCachedExts(tags).pipe(this.admin.extFallbacks)),
  ), { initialValue: [] });
  readonly queryExts = toSignal(toObservable(this.store.view.exts).pipe(
    switchMap(exts => {
    if (!exts.length) return of([]);
    return forkJoin(exts.map(x => this.exts.page({
      query: x.tag,
      sort: ['origin', 'tag:len', 'tag', 'modified,DESC'],
      size: x.config?.childTags || 5,
    }).pipe(
      map(page => ({
        x: x,
        children: uniqBy(page.content, c => c.tag).filter(c => c.tag !== x.tag),
        more: page.page.totalPages > 1,
      })),
      map(res => res.children.length ? res : null),
      catchError(() => of(null))
    ))).pipe(
      map(ress => ress.filter(res => !!res)),
    );
    }),
  ), { initialValue: [] });
  readonly messages = computed(() => {
    if (!this.admin.getPlugin('plugin/inbox')) return false;
    if (!this.admin.getTemplate('dm')) return false;
    if (!this.store.account.user) return false;
    return this.dm() || this.user() || this.modmail() || this.dms().length;
  });
  readonly notes = computed(() => {
    return this.admin.getTemplate('notes') && this.store.account.user;
  });
  readonly homeWriteAccess = computed(() => {
    return this.home() && this.admin.home() && this.auth.tagWriteAccess('config/home');
  });
  readonly uiMarkdown = computed(() => {
    if (!this.ext()) return '';
    return this.ui().map(t => hydrate(t.config, 'sidebarUi', getTemplateScope(this.store.account.roles(), t, this.ext()!, this.el.nativeElement))).join();
  });

  subscribe() {
    this.savingSub.set(true);
    this.account.addSub$(this.tag()!).pipe(
      finalize(() => this.savingSub.set(false)),
    ).subscribe();
  }

  unsubscribe() {
    this.savingSub.set(true);
    this.account.removeSub$(this.tag()!).pipe(
      finalize(() => this.savingSub.set(false)),
    ).subscribe();
  }

  addBookmark() {
    this.savingBookmark.set(true);
    this.account.addBookmark$(this.bookmark()).pipe(
      finalize(() => this.savingBookmark.set(false)),
    ).subscribe();
  }

  removeBookmark() {
    this.savingBookmark.set(true);
    this.account.removeBookmark$(this.bookmark()).pipe(
      finalize(() => this.savingBookmark.set(false)),
    ).subscribe();
  }

  addAlarm() {
    this.savingAlarm.set(true);
    this.account.addAlarm$(this.tag()!).pipe(
      finalize(() => this.savingAlarm.set(false)),
    ).subscribe();
  }

  removeAlarm() {
    this.savingAlarm.set(true);
    this.account.removeAlarm$(this.tag()!).pipe(
      finalize(() => this.savingAlarm.set(false)),
    ).subscribe();
  }

  // Hold the previous state while saving so the hidden button label doesn't change under the loading placeholder
  readonly inSubs = linkedSignal<{ saving: boolean, value: boolean }, boolean>({
    source: () => ({ saving: this.savingSub(), value: this.store.account.subs().includes(this.tag()!) }),
    computation: (src, prev) => src.saving && prev ? prev.value : src.value,
  });

  readonly bookmarkParams = computed(() => encodeBookmarkParams(this.store.view.route.url() || this.router.url));

  readonly bookmark = computed(() => {
    const qs = this.bookmarkParams();
    return qs ? `${this.tag()}?${qs}` : this.tag()!;
  });

  readonly allTag = computed(() => this.tag() === '*' || this.tag() === '@*');

  readonly rss = computed(() => {
    if (!this.admin.getTemplate('fn/rss')) return '';
    const view = this.store.view.current();
    const ref = this.store.view.ref();
    let params: URLSearchParams;
    if (view?.startsWith('ref/') && ref) {
      params = new URLSearchParams({ url: ref.url });
      if (ref.title) params.set('title', ref.title);
    } else if (view && ['tag', 'query', 'local', 'all'].includes(view)) {
      // Use the same query the page loads, including filters such as !internal
      const query = (this.query.args() ?? this.query.relatedArgs())?.query;
      if (!query) return '';
      params = new URLSearchParams({ query });
    } else {
      return '';
    }
    const origin = this.store.account.origin();
    if (origin) params.set('origin', origin);
    return new URL(this.config.api + '/api/v1/fn/rss?' + params, this.config.base).href;
  });

  readonly inBookmarks = linkedSignal<{ saving: boolean, value: boolean }, boolean>({
    source: () => ({ saving: this.savingBookmark(), value: this.store.account.bookmarks().includes(this.bookmark()) }),
    computation: (src, prev) => src.saving && prev ? prev.value : src.value,
  });

  readonly inAlarms = linkedSignal<{ saving: boolean, value: boolean }, boolean>({
    source: () => ({ saving: this.savingAlarm(), value: this.store.account.alarms().includes(this.tag()!) }),
    computation: (src, prev) => src.saving && prev ? prev.value : src.value,
  });

  set showRemotes(value: boolean) {
    this.router.navigate([], { queryParams: { showRemotes: value ? true : null }, queryParamsHandling: 'merge' })
  }

  startChat() {
    this.store.view.ref.update(ref => ref ? { ...ref, tags: uniq([...ref.tags || [], 'plugin/chat']) } : ref);
    this.ts.create('plugin/chat', this.store.view.ref()!.url, this.store.account.origin()).subscribe();
  }

  uploadPlugins(files?: FileList) {
    this.uploadErrors.set([]);
    if (!files || !files.length) return;
    getZipOrTextFile(files[0]!, 'plugin.json')
      .then(json => getModels<Plugin>(json))
      .then(plugins => plugins.map(mapPlugin))
      .then(plugins => plugins.map(p => this.uploadPlugin(p)))
      .catch(err => this.uploadErrors.set([err]));
  }

  uploadPlugin(plugin: Plugin) {
    return this.plugins.delete(plugin.tag + this.store.account.origin()).pipe(
      switchMap(() => this.plugins.create({ ...plugin, origin: this.store.account.origin() })),
      catchError((res: HttpErrorResponse) => {
        this.uploadErrors.set(printError(res));
        return throwError(() => res);
      }),
    ).subscribe(() => {
      if (this.store.view.current() === 'settings/plugin') this.pluginStore.refresh();
    });
  }

  uploadTemplates(files?: FileList) {
    this.uploadErrors.set([]);
    if (!files || !files.length) return;
    getZipOrTextFile(files[0]!, 'template.json')
      .then(json => getModels<Template>(json))
      .then(templates => templates.map(mapTemplate))
      .then(templates => templates.map(t => this.uploadTemplate(t)))
      .catch(err => this.uploadErrors.set([err]));
  }

  uploadTemplate(template: Template) {
    return this.templates.delete(template.tag + this.store.account.origin()).pipe(
      switchMap(() => this.templates.create({ ...template, origin: this.store.account.origin() })),
      catchError((res: HttpErrorResponse) => {
        this.uploadErrors.set(printError(res));
        return throwError(() => res);
      }),
    ).subscribe(() => {
      if (this.store.view.current() === 'settings/template') this.templateStore.refresh();
    });
  }
}
