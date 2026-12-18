import { AsyncPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, forwardRef, inject, input, linkedSignal, } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { groupBy, uniq } from 'lodash-es';
import { catchError, of, switchMap, throwError } from 'rxjs';
import { FakeLinkDirective } from '../../../directive/fake-link.directive';
import { TitleDirective } from '../../../directive/title.directive';
import { Ref } from '../../../model/ref';
import { Action, active, sortOrder, uniqueConfigs, Visibility, visible } from '../../../model/tag';
import { mapRemoteOrigin } from '../../../mods/mailbox';
import { RelativePipe } from '../../../pipe/relative.pipe';
import { AdminService } from '../../../service/admin.service';
import { ExtService } from '../../../service/api/ext.service';
import { RefService } from '../../../service/api/ref.service';
import { TaggingService } from '../../../service/api/tagging.service';
import { AuthzService } from '../../../service/authz.service';
import { ConfigService } from '../../../service/config.service';
import { Store } from '../../../store/store';
import { authors, clickableLink, formatAuthor, getNiceTitle } from '../../../util/format';
import { getScheme, printError } from '../../../util/http';
import { hasTag, pluginResponses, tagOrigin } from '../../../util/tag';
import { ActionListComponent } from '../../action/action-list/action-list.component';
import { AiPermissionRequestComponent } from '../../action/ai-permission-request/ai-permission-request.component';
import { InlineTagComponent } from '../../action/inline-tag/inline-tag.component';
import { LoadingComponent } from '../../loading/loading.component';
import { MdComponent } from '../../md/md.component';
import { NavComponent } from '../../nav/nav.component';
import { ViewerComponent } from '../../viewer/viewer.component';

@Component({
  selector: 'app-chat-entry',
  templateUrl: './chat-entry.component.html',
  styleUrls: ['./chat-entry.component.scss'],
  host: { 'class': 'chat-entry', '[attr.tabindex]': '0' },
  imports: [
    AsyncPipe,
    RelativePipe,
    FakeLinkDirective,
    forwardRef(() => ViewerComponent),
    forwardRef(() => MdComponent),
    RouterLink,
    TitleDirective,
    LoadingComponent,
    NavComponent,
    ActionListComponent,
    AiPermissionRequestComponent,
    InlineTagComponent,
  ],
})
export class ChatEntryComponent {
  private config = inject(ConfigService);
  admin = inject(AdminService);
  store = inject(Store);
  private auth = inject(AuthzService);
  private exts = inject(ExtService);
  private ts = inject(TaggingService);
  private refs = inject(RefService);

  private destroyRef = inject(DestroyRef);


  readonly refInput = input.required<Ref>({ alias: 'ref' });
  readonly ref = linkedSignal(() => this.refInput());
  readonly focused = input(false);
  readonly loading = input(true);

  readonly repostRef = toSignal(toObservable(computed(() => this.bareRepost() ? this.url() : undefined)).pipe(
    switchMap(url => !url ? of(undefined) :
      (this.store.view.top()?.url === url ? of(this.store.view.top()) : this.refs.getCurrent(url)).pipe(
        catchError(() => of(undefined)),
      )),
  ));
  readonly noComment = computed(() => ({ ...this.bareRef(), comment: '' }) as Ref);
  readonly deleted = linkedSignal(() => { this.refInput(); return false; });
  readonly writeAccess = computed(() => this.auth.writeAccess(this.ref()));
  readonly taggingAccess = computed(() => this.auth.taggingAccess(this.ref()));
  readonly deleteAccess = computed(() => this.auth.deleteAccess(this.ref()));
  readonly serverError = linkedSignal<string[]>(() => { this.refInput(); return []; });
  private readonly hovering = linkedSignal(() => { this.refInput(); return false; });

  readonly title = computed(() => {
    const title = (this.ref()?.title || '').trim();
    if (title) return title;
    if (this.focused()) return '';
    if (this.bareRepost()) return getNiceTitle(this.repostRef()) || '';
    return getNiceTitle(this.ref());
  });

  readonly allowActions = computed(() => this.hovering() || this.focused());

  setHovering(value: boolean) {
    this.hovering.set(value);
  }

  readonly nonLocalOrigin = computed(() => {
    if (this.ref().origin === this.store.account.origin()) return undefined;
    return this.ref().origin || '';
  });

  readonly localhost = computed(() => {
    return this.ref().url.startsWith(this.config.base);
  });

  readonly authors = computed(() => {
    const lookup = this.store.origins.originMap().get(this.ref().origin || '');
    return uniq([
      ...this.ref().tags?.filter(t => this.admin.getPlugin(t)?.config?.signature === t) || [],
      ...authors(this.ref()).map(a => mapRemoteOrigin(a, this.ref().origin || '', this.store.account.origin(), lookup)),
    ]);
  });

  readonly authorExts$ = computed(() =>
    this.exts.getCachedExts(this.authors(), this.ref().origin || '').pipe(this.admin.authorFallback));

  readonly tagLink = computed(() => this.url().toLowerCase().startsWith('tag:/'));

  readonly clickableLink = computed(() => clickableLink(this.url()));

  readonly url = computed(() => this.repost() ? this.ref().sources![0] : this.ref().url);

  readonly currentRef = computed(() => this.repost() ? this.repostRef() : this.ref());

  readonly bareRef = computed(() => this.bareRepost() ? this.repostRef() : this.ref());

  readonly repost = computed(() => {
    return this.ref()?.sources?.[0] && hasTag('plugin/repost', this.ref());
  });

  readonly bareRepost = computed(() => this.repost() && !this.ref().title && !this.ref().comment);

  readonly approved = computed(() => hasTag('_moderated', this.currentRef()));

  readonly locked = computed(() => hasTag('locked', this.currentRef()));

  readonly qr = computed(() => hasTag('plugin/qr', this.currentRef()));

  readonly audio = computed(() => hasTag('plugin/audio', this.currentRef()) ||
    this.admin.getPluginsForUrl(this.url()).some(p => p.tag === 'plugin/audio'));

  readonly video = computed(() => hasTag('plugin/video', this.currentRef()) ||
    this.admin.getPluginsForUrl(this.url()).some(p => p.tag === 'plugin/video'));

  readonly image = computed(() => hasTag('plugin/image', this.currentRef()) ||
    this.admin.getPluginsForUrl(this.url()).some(p => p.tag === 'plugin/image'));

  readonly media = computed(() => this.qr() || this.audio() || this.video() || this.image());

  readonly expand = computed(() => this.currentRef()?.comment || this.media());

  readonly comments = computed(() => {
    if (!this.admin.getPlugin('plugin/comment')) return 0;
    return pluginResponses(this.ref(), 'plugin/comment');
  });

  readonly chatroom = computed(() => {
    return this.admin.getPlugin('plugin/chat') && hasTag('plugin/chat', this.ref());
  });

  readonly thread = computed(() => {
    if (!this.admin.getPlugin('plugin/thread')) return '';
    if (!hasTag('plugin/thread', this.ref()) && !this.threads()) return '';
    return this.ref().sources?.[1] || this.ref().sources?.[0] || this.ref().url;
  });

  readonly threads = computed(() => {
    if (!this.admin.getPlugin('plugin/thread')) return 0;
    return pluginResponses(this.ref(), 'plugin/thread');
  });

  formatAuthor(user: string) {
    if (this.store.account.origin() && tagOrigin(user) === this.store.account.origin()) {
      user = user.replace(this.store.account.origin(), '');
    }
    return formatAuthor(user);
  }

  saveRef() {
    this.store.view.preloadRef(this.ref(), this.repostRef());
  }

  tag$ = (tag: string) => {
    this.serverError.set([]);
    return this.store.eventBus.runAndReload$(this.ts.create(tag, this.ref().url, this.ref().origin!), this.ref());
  }

  readonly isAuthor = computed(() => this.authors().includes(this.store.account.tag()));
  readonly isRecipient = computed(() => hasTag(this.store.account.mailbox(), this.ref()));

  readonly actions = computed(() => {
    const ref = this.ref();
    return sortOrder(uniqueConfigs(this.admin.getActions(ref.tags, ref.plugins)))
      .filter(a => !('tag' in a) || this.auth.canAddTag(a.tag))
      .filter(a => this.showAction(a));
  });
  readonly groupedActions = computed(() => groupBy(this.actions(), a => this.label(a)));

  constructor() {
    this.store.eventBus.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event.event === 'refresh') {
        if (this.ref()?.url && this.store.eventBus.isRef(event, this.ref())) {
          this.ref.set(event.ref!);
        }
      }
      if (event.event === 'error') {
        if (this.ref()?.url && this.store.eventBus.isRef(event, this.ref())) {
          this.serverError.set(event.errors);
        }
      }
      if (event.event === 'deleted') {
        if (this.ref()?.url && this.store.eventBus.isRef(event, this.ref())) {
          this.deleted.set(true);
        }
      }
    });
  }

  visible(v: Visibility) {
    return visible(this.ref(), v, this.isAuthor(), this.isRecipient());
  }

  showAction(a: Action) {
    if (!this.visible(a)) return false;
    if ('event' in a) {
      if (a.event === 'download:media' || a.event === 'copy' || a.event === 'print') return false;
      if (a.event === 'delete' && !this.store.account.mod && !this.taggingAccess()) return false;
      if (a.event === 'force-delete' && !this.deleteAccess()) return false;
    }
    if ('scheme' in a && a.scheme !== getScheme(this.ref().url)) return false;
    if ('tag' in a && !this.taggingAccess()) return false;
    if ('tag' in a && a.tag === 'locked' && !this.writeAccess()) return false;
    return !!this.label(a);
  }

  label(a: Action) {
    if ('tag' in a || 'response' in a) {
      return active(this.ref(), a) ? a.labelOn : a.labelOff;
    }
    return a.label;
  }

  approve() {
    this.refs.patch(this.ref().url, this.ref().origin!, this.ref().modifiedString!, [{
      op: 'add',
      path: '/tags/-',
      value: '_moderated',
    }]).pipe(
      switchMap(() => this.refs.get(this.ref().url, this.ref().origin!)),
      catchError((err: HttpErrorResponse) => {
        this.serverError.set(printError(err));
        return throwError(() => err);
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(ref => {
      this.serverError.set([]);
      this.ref.set(ref);
    });
  }

}
