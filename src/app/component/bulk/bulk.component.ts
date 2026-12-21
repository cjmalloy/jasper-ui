import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, input, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { groupBy, intersection, isEqual, pick, uniq } from 'lodash-es';
import { catchError, concat, defer, firstValueFrom, last, Observable, of, switchMap } from 'rxjs';
import { finalize, tap } from 'rxjs/operators';
import { FakeLinkDirective } from '../../directive/fake-link.directive';
import { TitleDirective } from '../../directive/title.directive';
import { patchPlugins } from '../../form/plugins/plugins.component';
import { Ext } from '../../model/ext';
import { Plugin } from '../../model/plugin';
import { Ref } from '../../model/ref';
import { Action, active, resolveActions, sortOrder, uniqueConfigs, visible } from '../../model/tag';
import { Template } from '../../model/template';
import { User } from '../../model/user';
import { deleteNotice, isDeletorTag, tagDeleteNotice } from '../../mods/delete';
import { ActionService } from '../../service/action.service';
import { AdminService } from '../../service/admin.service';
import { ExtService } from '../../service/api/ext.service';
import { PluginService } from '../../service/api/plugin.service';
import { ProxyService } from '../../service/api/proxy.service';
import { RefService } from '../../service/api/ref.service';
import { TaggingService } from '../../service/api/tagging.service';
import { TemplateService } from '../../service/api/template.service';
import { UserService } from '../../service/api/user.service';
import { AuthzService } from '../../service/authz.service';
import { ConfigService } from '../../service/config.service';
import { EditorService } from '../../service/editor.service';
import { HelpService } from '../../service/help.service';
import { ExtStore } from '../../store/ext';
import { PluginStore } from '../../store/plugin';
import { QueryStore } from '../../store/query';
import { Store } from '../../store/store';
import { TemplateStore } from '../../store/template';
import { UserStore } from '../../store/user';
import { Type } from '../../store/view';
import { refCacheIds } from '../../util/cache';
import { downloadPage, queryFilename } from '../../util/download';
import { getScheme, printError } from '../../util/http';
import { expandedTagsInclude, hasTag, isAuthorTag, subOrigin } from '../../util/tag';
import { ConfirmActionComponent } from '../action/confirm-action/confirm-action.component';
import { InlineButtonComponent } from '../action/inline-button/inline-button.component';
import { InlinePluginComponent } from '../action/inline-plugin/inline-plugin.component';
import { InlineTagComponent } from '../action/inline-tag/inline-tag.component';
import { BusService } from '../../service/bus.service';

@Component({
  selector: 'app-bulk',
  templateUrl: './bulk.component.html',
  styleUrls: ['./bulk.component.scss'],
  host: { 'class': 'bulk actions' },
  imports: [FakeLinkDirective, RouterLink, InlineTagComponent, ConfirmActionComponent, InlinePluginComponent, TitleDirective, InlineButtonComponent]
})
export class BulkComponent {
  admin = inject(AdminService);
  auth = inject(AuthzService);
  store = inject(Store);
  bus = inject(BusService);
  query = inject(QueryStore);
  ext = inject(ExtStore);
  user = inject(UserStore);
  plugin = inject(PluginStore);
  template = inject(TemplateStore);
  private refs = inject(RefService);
  private proxy = inject(ProxyService);
  private exts = inject(ExtService);
  private users = inject(UserService);
  private plugins = inject(PluginService);
  private templates = inject(TemplateService);
  private acts = inject(ActionService);
  private ts = inject(TaggingService);
  private el = inject(ElementRef);
  private help = inject(HelpService);
  private editor = inject(EditorService);
  private config = inject(ConfigService);


  readonly type = input<Type>('ref');
  readonly viewExt = input<Ext>();
  readonly activeExts = input<Ext[]>([]);

  private readonly defaultsResource = rxResource({
    params: () => [...(this.viewExt() ? [this.viewExt()!] : []), ...this.activeExts(), this.admin.getTemplate('')]
      .filter(tag => !!tag).map(tag => tag.tag),
    stream: ({ params }) => this.refs.getDefaults(...params),
  });
  readonly defaults = computed(() => this.defaultsResource.hasValue() ? this.defaultsResource.value()?.ref : undefined);
  readonly defaultsError = computed(() => {
    const error = this.defaultsResource.error();
    if (!error) return [];
    return error instanceof HttpErrorResponse ? printError(error) : [String(error)];
  });
  readonly forms = computed(() => this.admin.bulkForm());
  readonly actions = computed(() => {
    const content = this.bulkSelectedContent();
    const commonTags = intersection(...content.map(ref => 'tags' in ref ? ref.tags || [] : []));
    const singleRefEvents = ['print', 'download', 'download:media', 'copy', 'delete', 'force-delete'];
    return uniqueConfigs([
      ...sortOrder(this.admin.getActions(commonTags).filter(a => !('tag' in a) || this.auth.canAddTag(a.tag))),
      ...sortOrder(this.admin.getAdvancedActions(commonTags)),
    ]).filter(a => !('event' in a && singleRefEvents.includes(a.event)));
  });
  readonly groupedActions = computed(() => groupBy(this.actions(), a => this.label(a)));
  readonly visibleActions = computed(() => resolveActions(this.groupedActions(), this.store.hotkey()));
  readonly batchRunning = signal(false);
  readonly batchProgress = signal(0);
  readonly batchTotal = signal(0);
  readonly serverError = signal<string[]>([]);

  toggled = false;
  private readonly open = signal(false);

  /**
   * Items bulk actions apply to. Refs and Exts can be unchecked in the list when bulk tools are open.
   */
  readonly bulkSelectedContent = computed<Array<Ref | Ext | User | Plugin | Template>>(() => this.queryStore().bulkSelectedContent());

  constructor() {
    effect(() => {
      const type = this.type();
      const open = this.open();
      untracked(() => {
        this.query.setBulkToolsOpen(type === 'ref' && open);
        this.ext.setBulkToolsOpen(type === 'ext' && open);
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.query.setBulkToolsOpen(false);
      this.ext.setBulkToolsOpen(false);
    });
  }

  setBulkToolsOpen(event: Event) {
    this.open.set((event.target as HTMLDetailsElement).open);
  }

  private readonly afterViewInit = afterNextRender(() => {
    this.help.pushStep(this.el?.nativeElement, $localize`Bulk actions will only affect checked items in the current page, or all items in the current page when there are no checkboxes.`);
  });

  readonly urls = computed(() => uniq(this.query.bulkSelectedContent().map(ref => ref.url)));

  batch$<T>(fn: (e: T) => Observable<any> | void) {
    if (this.batchRunning()) return of(null);
    const content = this.bulkSelectedContent();
    if (!content.length) return of(null);
    this.serverError.set([]);
    this.batchRunning.set(true);
    this.batchProgress.set(0);
    this.batchTotal.set(content.length);
    return concat(...content.map(c => defer(() => fn(c as T) || of(null)).pipe(
      catchError(err => {
        if (err instanceof HttpErrorResponse) {
          this.serverError.update(errors => [...errors, ...printError(err)]);
        } else {
          this.serverError.update(errors => [...errors, err+'']);
        }
        return of(null);
      }),
      finalize(() => this.batchProgress.update(n => n + 1)),
    ))).pipe(
      last(),
      tap(() => {
        this.queryStore().refresh();
        this.batchRunning.set(false);
      })
    );
  }

  batch(fn: (e: any) => Observable<any> | void) {
    return this.batch$(fn).subscribe();
  }

  readonly queryStore = computed(() => {
    switch (this.type()) {
      case 'ref': return this.query;
      case 'ext': return this.ext
      case 'user': return this.user;
      case 'plugin': return this.plugin;
      case 'template': return this.template;
    }
  });

  readonly service = computed(() => {
    switch (this.type()) {
      case 'ref': return this.refs;
      case 'ext': return this.exts
      case 'user': return this.users
      case 'plugin': return this.plugins;
      case 'template': return this.templates;
    }
  });

  readonly tagService = computed(() => {
    switch (this.type()) {
      case 'ref': throw 'Not a tag';
      case 'ext': return this.exts
      case 'user': return this.users
      case 'plugin': return this.plugins;
      case 'template': return this.templates;
    }
  });

  readonly empty = computed(() => !this.bulkSelectedContent().length);

  readonly name = computed(() => {
    const tag = this.store.view.tag();
    if (tag !== '@*' && tag !== '*' && this.store.view.query()) return queryFilename(tag);
    return this.store.view.name() || this.type();
  });

  toggle() {
    this.toggled = !this.toggled;
    this.bus.fire(this.toggled ? 'toggle-all-open' : 'toggle-all-closed');
  }

  get downloadExts() {
    return this.type() !== 'ext' ? this.store.view.activeExts().filter(x => x.modifiedString) : [];
  }

  download() {
    const attachments = this.type() === 'ref' && this.items().content.some(ref => refCacheIds(ref as Ref).length);
    const proxy = attachments && confirm($localize`Download attached files?`) ? this.proxy : undefined;
    downloadPage(this.type(), this.items(), this.downloadExts, this.name(), this.store.view.search(), proxy);
  }

  export() {
    downloadPage(this.type(), this.items(), this.downloadExts, this.name(), this.store.view.search(), this.proxy, {
      fetchRef: url => firstValueFrom(this.refs.getCurrent(this.editor.getRefUrl(url))),
      wikiPrefix: this.admin.getWikiPrefix(),
      wikiExternal: this.admin.isWikiExternal(),
      base: this.config.base,
    });
  }

  readonly items = computed(() => {
    const result = this.queryStore().page()!;
    const content = this.bulkSelectedContent();
    const ref = this.store.view.ref();
    const listed = (result.content as Ref[]).some(r => r.url === ref?.url && r.origin === ref?.origin);
    return { ...result, content: this.type() === 'ref' && ref && !listed ? [ref, ...content] : content } as typeof result;
  });

  plugin$ = (value: any) => {
    return this.batch$<Ref>(ref => {
      if (isEqual(ref.plugins, value)) return of(null);
      return this.refs.merge(ref.url, ref.origin!, ref.modifiedString!, {
        tags: uniq([...(ref.tags || []), ...Object.keys(value)]),
        plugins: patchPlugins(value),
      });
    });
  }

  tag$ = (tag: string) => {
    return this.batch$<Ref>(ref => this.ts.create(tag, ref.url, ref.origin!));
  }

  doAction$ = (label: string) => () => {
    const hotkey = this.store.hotkey();
    const group = this.groupedActions()[label] || [];
    return this.batch$<Ref>(ref => {
      const resolved = resolveActions({ [label]: group.filter(a => this.showAction(ref, a)) }, hotkey);
      return resolved.length ? this.acts.apply$(resolved[0].actions, ref) : of(null);
    });
  }

  showAction(ref: Ref, a: Action) {
    if (!visible(ref, a, isAuthorTag(this.store.account.tag(), ref), hasTag(this.store.account.mailbox(), ref))) return false;
    const writeAccess = this.auth.writeAccess(ref);
    const taggingAccess = this.auth.taggingAccess(ref);
    if ('scheme' in a) {
      if (a.scheme !== getScheme(ref.url)) return false;
    }
    if ('tag' in a) {
      if (a.tag === 'locked' && !writeAccess) return false;
      if (a.tag && !taggingAccess) return false;
      if (a.tag && !this.auth.canAddTag(a.tag)) return false;
    }
    if ('tag' in a || 'response' in a) {
      if (active(ref, a) && !a.labelOn) return false;
      if (!active(ref, a) && !a.labelOff) return false;
    } else {
      if (!a.label) return false;
    }
    return true;
  }

  label(a: Action) {
    if ('tag' in a || 'response' in a) {
      if (a.labelOff && a.labelOn) return a.labelOff + ' / ' + a.labelOn;
      return a.labelOff || a.labelOn;
    }
    return a.label;
  }

  delete$ = () => {
    const type = this.type();
    if (type === 'ref') {
      return this.batch$<Ref>(ref => ref.origin === this.store.account.origin() && !hasTag('plugin/delete', ref) && this.admin.getPlugin('plugin/delete')
        ? this.refs.update(deleteNotice(ref))
        : this.refs.delete(ref.url, ref.origin)
      );
    } else if (type === 'ext' || type === 'user') {
      return this.batch$<Ext | User>(tag => this.tagService().delete(tag.tag + tag.origin).pipe(
        switchMap(() => tag.origin === this.store.account.origin() && !isDeletorTag(tag.tag) && this.admin.getPlugin('plugin/delete')
          ? this.tagService().create(tagDeleteNotice(tag))
          : of(null)),
      ));
    } else {
      return this.batch$<Plugin | Template>(tag => this.tagService().delete(tag.tag + tag.origin).pipe(
        switchMap(() => tag.origin === this.store.account.origin() && !isDeletorTag(tag.tag) && this.admin.getPlugin('plugin/delete')
          ? this.tagService().create(tagDeleteNotice(tag))
          : of(null)),
      ));
    }
  }

  forceDelete$ = () => {
    if (this.type() === 'ref') {
      return this.batch$<Ref>(ref => this.refs.delete(ref.url, ref.origin));
    } else {
      return this.delete$();
    }
  }

  copy$ = () => {
    return this.batch$<Ref>(ref => {
      if (ref.origin === this.store.account.origin()) return of(null);
      const tags = uniq([
        ...(this.store.account.localTag() ? [this.store.account.localTag()] : []),
        ...(ref.tags || []).filter(t => this.auth.canAddTag(t))
      ].filter(t => !expandedTagsInclude(t, '+plugin/origin/push')
        && !expandedTagsInclude(t, 'plugin/delta')
        && !expandedTagsInclude(t, '+plugin/delta')
        && !expandedTagsInclude(t, '+plugin/cron')));
      const copied: Ref = {
        ...ref,
        origin: this.store.account.origin(),
        tags,
      };
      copied.plugins = pick(copied.plugins, tags || []);
      if (hasTag('+plugin/origin', copied)) {
        const origin = subOrigin(ref.origin, copied.plugins['+plugin/origin']?.local);
        copied.plugins['+plugin/origin'] = {
          ...copied.plugins['+plugin/origin'],
          local: origin,
          remote: origin,
          proxy: this.store.origins.lookup().get(ref.origin || ''),
        };
      }
      if (hasTag('+plugin/origin/tunnel', copied)) {
        copied.plugins['+plugin/origin/tunnel'] = this.store.origins.tunnelLookup().get(ref.origin || '');
      }
      copied.plugins = pick(copied.plugins, tags || []);
      return this.refs.create(copied);
    });
  }
}
