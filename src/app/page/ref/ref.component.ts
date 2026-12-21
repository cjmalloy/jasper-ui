import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  signal,
  viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { omit, pickBy, uniq } from 'lodash-es';
import { DateTime } from 'luxon';
import { catchError, filter, map, Observable, of, Subscription, switchMap, throwError } from 'rxjs';
import { tap } from 'rxjs/operators';
import { LoadingComponent } from '../../component/loading/loading.component';
import { RefComponent } from '../../component/ref/ref.component';
import { SidebarComponent } from '../../component/sidebar/sidebar.component';
import { TabsComponent } from '../../component/tabs/tabs.component';
import { ViewerComponent } from '../../component/viewer/viewer.component';
import { HasChanges } from '../../guard/pending-changes.guard';
import { Ref } from '../../model/ref';
import { isWiki } from '../../mods/org/wiki';
import { AdminService } from '../../service/admin.service';
import { RefService } from '../../service/api/ref.service';
import { StompService } from '../../service/api/stomp.service';
import { TaggingService } from '../../service/api/tagging.service';
import { ConfigService } from '../../service/config.service';
import { ModService } from '../../service/mod.service';
import { QueryStore } from '../../store/query';
import { Store } from '../../store/store';
import { ThreadStore } from '../../store/thread';
import { getTitle } from '../../util/format';
import { markRead } from '../../util/response';
import { hasTag, isAuthorTag, localPluginResponses, pluginResponses, privateTag, top } from '../../util/tag';
import { RefCommentsComponent } from './comments/comments.component';
import { RefThreadComponent } from './thread/thread.component';
import { BusService } from '../../service/bus.service';

@Component({
  selector: 'app-ref-page',
  templateUrl: './ref.component.html',
  styleUrls: ['./ref.component.scss'],
  imports: [
    RefComponent,
    TabsComponent,
    RouterLink,
    RouterLinkActive,
    SidebarComponent,
    RouterOutlet,
    LoadingComponent,
    ViewerComponent,
    RefCommentsComponent,
    RefThreadComponent,
  ],
})
export class RefPage implements HasChanges {
  config = inject(ConfigService);
  admin = inject(AdminService);
  store = inject(Store);
  bus = inject(BusService);
  private refs = inject(RefService);
  private ts = inject(TaggingService);
  private router = inject(Router);
  private mod = inject(ModService);
  private route = inject(ActivatedRoute);
  private stomp = inject(StompService);
  private query = inject(QueryStore);
  private threadStore = inject(ThreadStore);


  private readonly injector = inject(Injector);

  private readonly newResponseUrls = signal<string[]>([]);
  readonly newResponses = computed(() => {
    switch (this.store.view.current()) {
      // These pages fetch new responses, so they can be filtered by type and author
      case 'ref/summary':
      case 'ref/thread':
      case 'ref/errors':
        return this.store.view.responses()
          .filter(ref => this.showsResponse(ref) && !isAuthorTag(this.store.account.tag(), ref)).length;
    }
    const shown = new Set(this.store.view.responses().map(ref => ref.url));
    return this.newResponseUrls().filter(url => !shown.has(url)).length;
  });
  private destroyRef = inject(DestroyRef);

  readonly ref = viewChild<RefComponent>('ref');
  readonly browseComments = viewChild(RefCommentsComponent);
  readonly browseThread = viewChild(RefThreadComponent);
  readonly browseTags = computed(() => {
    const ref = this.store.view.ref();
    return uniq([...ref?.tags || [], ...this.admin.getEmbeds(ref)]);
  });
  private url = '';
  private origin?: string;
  private watchSelf?: Subscription;
  private watchKey = '';
  private watchResponsesKey = '';
  private watchResponses?: Subscription;
  private loading?: Subscription;

  saveChanges() {
    const ref = this.ref();
    const comments = this.browseComments();
    const thread = this.browseThread();
    return (!ref || ref.saveChanges())
      && (!comments || comments.saveChanges())
      && (!thread || thread.saveChanges());
  }

  readonly internalResponsesParams = computed(() => ({ origin: this.store.view.origin(), filter: 'query/internal' }));

  internalResponses(event: MouseEvent) {
    // Only shown while the hotkey is held, so keep the modified click in this tab instead of opening a new one
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    this.router.navigate(['responses'], { relativeTo: this.route, queryParams: this.internalResponsesParams() });
  }

  private readonly initialize = afterNextRender(() => {
    this.url = this.store.view.url();
    this.origin = this.store.view.origin();
    if (this.url) this.reload(this.url, this.origin);
    effect(() => {
      if (this.store.view.browser()) this.mod.setTitle(getTitle(this.store.view.ref()));
    }, { injector: this.injector });
    effect(() => {
      const url = this.store.view.url();
      const origin = this.store.view.origin();
      if (!url) return;
      if (url === this.url && origin === this.origin) return;
      this.url = url;
      this.origin = origin;
      this.reload(url, origin);
    }, { injector: this.injector });
  });

  private readonly destroyCleanup = inject(DestroyRef).onDestroy(() => {
    this.store.view.clearRef();
  });

  readonly refWarning = computed(() => {
    const warn = this.sources() > 0 && this.store.view.published() && +this.store.view.ref()!.published! !== +DateTime.fromISO(this.store.view.published());
    if (this.store.view.published()) this.router.navigate([], { queryParams: { published: null }, queryParamsHandling: 'merge', replaceUrl: true });
    return warn;
  });

  readonly expandedOnLoad = computed(() => this.store.view.current() === 'ref/thread' ||
    this.store.local.isRefToggled(this.store.view.url(), this.store.view.current() === 'ref/summary' || this.fullscreen()?.onload));

  readonly fullscreen = computed(() => {
    if (!this.admin.getPlugin('plugin/fullscreen')) return undefined;
    return this.store.view.ref()?.plugins?.['plugin/fullscreen'];
  });

  readonly comment = computed(() => this.admin.getPlugin('plugin/comment') && hasTag('plugin/comment', this.store.view.ref()));

  readonly comments = computed(() => {
    if (!this.admin.getPlugin('plugin/comment')) return 0;
    return pluginResponses(this.store.view.ref(), 'plugin/comment');
  });

  readonly thread = computed(() => this.admin.getPlugin('plugin/thread') && (hasTag('plugin/thread', this.store.view.ref()) || this.store.view.current() === 'ref/thread'));

  /**
   * Only draw refs tagged as threads like a thread, even on the thread page.
   */
  readonly threadStyle = computed(() => !!this.admin.getPlugin('plugin/thread') && hasTag('plugin/thread', this.store.view.ref()));

  readonly parentThreadStyle = computed(() => !!this.admin.getPlugin('plugin/thread') && hasTag('plugin/thread', this.parent()));

  readonly threads = computed(() => {
    if (!this.admin.getPlugin('plugin/thread')) return 0;
    return hasTag('plugin/thread', this.store.view.ref()) || pluginResponses(this.store.view.ref(), 'plugin/thread');
  });

  readonly browseDiscussion = computed(() => {
    const thread = !!this.admin.getPlugin('plugin/thread');
    const comment = !!this.admin.getPlugin('plugin/comment');
    const subview = this.store.view.browseSubview();
    if (subview === 'thread' && thread) return 'thread';
    if (subview === 'comments' && comment) return 'comments';
    if (this.threads()) return 'thread';
    if (comment) return 'comments';
    if (thread) return 'thread';
    return '';
  });

  readonly logs = computed(() => {
    if (!this.admin.getPlugin('+plugin/log')) return 0;
    return localPluginResponses(this.store.view.ref(), '+plugin/log');
  });

  readonly responses = computed(() => this.store.view.ref()?.metadata?.responses || 0);

  readonly sources = computed(() => {
    const sources = (this.store.view.ref()?.sources || []).filter( s => s != this.store.view.url());
    return sources.length || 0;
  });

  readonly alts = computed(() => this.store.view.ref()?.alternateUrls?.length || 0);

  /**
   * Top of the thread or comment chain, known from the sources before it loads.
   */
  readonly parentUrl = computed(() => {
    if (!this.thread() && !this.comment()) return '';
    if (this.store.view.current() === 'ref/sources' || this.store.view.repost()) return '';
    const ref = this.store.view.ref();
    if (!hasTag('plugin/thread', ref) && !hasTag('plugin/comment', ref)) return '';
    const url = top(ref);
    return url === ref!.url ? '' : url;
  });

  readonly parent = computed(() => this.parentUrl() ? this.store.view.top() : undefined);

  /** URL of the parent that could not be loaded. */
  readonly parentFailed = signal('');

  preloadParent() {
    const parent = this.parent();
    if (parent) this.store.view.preloadRef(parent);
  }

  reload(url?: string, origin = this.origin) {
    url ||= this.url || '';
    if (!url) {
      this.store.view.clear();
      return;
    }
    this.newResponseUrls.set([]);
    this.store.view.responses.set([]);
    this.refs.count({ url, obsolete: true }).subscribe(count => this.store.view.versions.set(count));
    const cached = this.store.view.ref();
    this.loading?.unsubscribe();
    this.loading = (url === cached?.url && cached.origin !== undefined && (origin === undefined || cached.origin === origin)
        ? of(cached)
        : origin === undefined
        ? this.refs.getCurrent(url)
        : this.refs.get(url, origin)
    ).pipe(
      catchError(err => err.status === 404 ? of(undefined) : throwError(() => err)),
      map(ref => ref || { url, tags: url?.startsWith('tag:/') ? ['plugin/lens'] : [] }),
      map(ref => this.markRead(ref)),
      tap(ref => this.watch(ref)),
      switchMap(ref => this.loadParent(ref).pipe(map(parent => [ref, parent] as const))),
      tap(([ref, parent]) => this.store.view.setRef(ref, parent)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();
    if (this.config.websockets && this.watchResponsesKey !== url) {
      this.watchResponsesKey = url;
      this.watchResponses?.unsubscribe();
      this.watchResponses = this.stomp.watchResponse(url).pipe(
        filter(res => res !== url && !res.startsWith('tag:')),
        filter(res => !this.newResponseUrls().includes(res) && !this.visible(res)),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(res => this.newResponseUrls.update(urls => [...urls, res]));
    }
  }

  private loadParent(ref: Ref): Observable<Ref | undefined> {
    if (!hasTag('plugin/thread', ref) && !hasTag('plugin/comment', ref)) return of(undefined);
    const url = top(ref);
    if (url === ref.url) return of(ref);
    if (url === this.store.view.top()?.url) return of(this.store.view.top());
    this.parentFailed.set('');
    return this.refs.getCurrent(url).pipe(
      catchError(() => {
        this.parentFailed.set(url);
        return of(undefined);
      }),
    );
  }

  /**
   * Responses already listed on the page were edited, not created.
   */
  private visible(url: string) {
    if (this.query.page()?.content.some(ref => ref.url === url)) return true;
    for (const refs of this.threadStore.cache().values()) {
      if (refs.some(ref => ref.url === url)) return true;
    }
    return false;
  }

  /**
   * Whether the current sub page lists this response.
   */
  private showsResponse(ref: Ref) {
    switch (this.store.view.current()) {
      case 'ref/comments': return hasTag('plugin/comment', ref);
      case 'ref/thread': return hasTag('plugin/thread', ref) && !hasTag('+plugin/placeholder', ref);
      case 'ref/errors': return hasTag('+plugin/log', ref);
      case 'ref/responses': return !hasTag('internal', ref);
      default: return hasTag('plugin/comment', ref) || hasTag('plugin/thread', ref) || !hasTag('internal', ref);
    }
  }

  private watch(ref: Ref) {
    // 404 placeholders have no origin
    const watchKey = ref.origin === undefined ? '' : ref.origin + ':' + ref.url;
    if (this.config.websockets && this.watchKey !== watchKey) {
      this.watchKey = watchKey;
      this.watchSelf?.unsubscribe();
      if (!watchKey) return;
      this.watchSelf = this.stomp.watchRef(ref.url, ref.origin).pipe(
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(ud => {
        const current = this.store.view.ref();
        if (!current) return;
        // Merge updates with existing Ref because updates do not contain any private tags
        const tags = uniq([...current.tags || [], ...ud.tags || []])
          .filter(t => privateTag(t) || ud.tags?.includes(t));
        const merged: Ref = {
          // Empty fields are left out of updates, so a missing field has been cleared
          ...omit(current, 'title', 'comment', 'sources', 'alternateUrls'),
          ...ud,
          tags,
          metadata: {
            ...ud.metadata,
            plugins: {
              ...pickBy(current.metadata?.plugins, (v, k) => tags.includes(k)),
              ...ud.metadata?.plugins || {},
            },
            ...(current.metadata?.remotePlugins || ud.metadata?.remotePlugins) ? {
              remotePlugins: {
                ...pickBy(current.metadata?.remotePlugins, (v, k) => tags.includes(k)),
                ...ud.metadata?.remotePlugins || {},
              },
            } : {},
          },
          plugins: {
            ...pickBy(current.plugins, (v, k) => tags.includes(k)),
            ...ud.plugins || {},
          },
          // Don't allow editing an update Ref, as we cannot tell when a private
          // tag was deleted
          // TODO: mark Ref as modified remotely to warn user before editing
          modified: current.modified,
          modifiedString: current.modifiedString,
        };
        this.store.view.setRef(merged, this.store.view.top());
        this.bus.refresh(this.store.view.ref());
      });
    }
  }

  readonly isWiki = computed(() => !this.admin.isWikiExternal() && isWiki(this.store.view.url(), this.admin.getWikiPrefix()));

  markRead(ref: Ref) {
    if (!ref.created) return ref;
    return markRead(this.admin, this.ts, ref);
  }
}
