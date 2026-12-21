import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  linkedSignal,
  untracked,
  viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { uniq } from 'lodash-es';
import { Subject, Subscription } from 'rxjs';
import { CommentReplyComponent } from '../../../component/comment/comment-reply/comment-reply.component';
import { LoadingComponent } from '../../../component/loading/loading.component';
import { RefListComponent } from '../../../component/ref/ref-list/ref-list.component';
import { HasChanges } from '../../../guard/pending-changes.guard';
import { Page } from '../../../model/page';
import { Ref } from '../../../model/ref';
import { getMailbox, mailboxes } from '../../../mods/mailbox';
import { AccountService } from '../../../service/account.service';
import { AdminService } from '../../../service/admin.service';
import { StompService } from '../../../service/api/stomp.service';
import { ConfigService } from '../../../service/config.service';
import { ModService } from '../../../service/mod.service';
import { QueryStore } from '../../../store/query';
import { Store } from '../../../store/store';
import { getTitle } from '../../../util/format';
import { getArgs } from '../../../util/query';
import { hasTag, pluginResponses, removeTag, top } from '../../../util/tag';
import { BusService } from '../../../service/bus.service';

@Component({
  selector: 'app-ref-thread',
  templateUrl: './thread.component.html',
  styleUrls: ['./thread.component.scss'],
  host: { 'class': 'thread' },
  imports: [RefListComponent, LoadingComponent, CommentReplyComponent]
})
export class RefThreadComponent implements HasChanges {
  config = inject(ConfigService);
  private mod = inject(ModService);
  admin = inject(AdminService);
  store = inject(Store);
  bus = inject(BusService);
  query = inject(QueryStore);
  private stomp = inject(StompService);
  private accounts = inject(AccountService);


  private readonly injector = inject(Injector);

  private readonly lastRef = linkedSignal<Page<Ref> | undefined, Ref | undefined>({
    source: () => this.query.page(),
    computation: (page, previous) => {
      if (!page) return previous ? previous.value : this.store.view.ref();
      return page.content?.filter(ref => !hasTag('+plugin/placeholder', ref))?.[(page.content?.length || 0) - 1] || this.store.view.ref();
    },
  });
  readonly to = computed<Ref>(() => this.lastRef() || this.store.view.ref()!);
  private destroyRef = inject(DestroyRef);

  private readonly threadKey = computed(() => {
    const ref = this.store.view.ref();
    return ref ? ref.origin + ':' + ref.url : '';
  });

  /**
   * Thread responses when the thread was opened. Live updates to the count are ignored,
   * since new responses are appended to the current page instead of reloading it.
   */
  private readonly openedResponses = linkedSignal({
    source: this.threadKey,
    computation: () => untracked(() => pluginResponses(this.store.view.ref(), 'plugin/thread')),
  });

  /**
   * The route page, or the last page of the thread by default.
   */
  private readonly pageNumber = computed(() => {
    const pageNumber = this.store.view.route.routeSnapshot()?.queryParams['pageNumber'];
    if (pageNumber) return pageNumber;
    const pageSize = this.store.view.pageSize();
    if (!pageSize) return this.store.view.pageNumber();
    return Math.floor(((this.openedResponses() || 1) - 1) / pageSize);
  });

  readonly reply = viewChild<CommentReplyComponent>('reply');
  readonly list = viewChild<RefListComponent>('list');

  newRefs$ = new Subject<Ref | undefined>();

  private watchUrl = '';
  private watch?: Subscription;

  constructor() {
    const store = this.store;
    store.view.defaultSort.set(['published,ASC']);
    this.query.watch(() => ({
      ...getArgs(
        'plugin/thread:!plugin/delete',
        this.store.view.sort(),
        this.store.view.filter(),
        this.store.view.search(),
        this.pageNumber(),
        this.store.view.pageSize(),
      ),
      responses: this.store.view.url(),
    }));
  }

  saveChanges() {
    const reply = this.reply();
    const list = this.list();
    return (!reply || reply.saveChanges())
      && (!list || list.saveChanges());
  }

  private readonly initialize = afterNextRender(() => {
    // TODO: set title for bare reposts
    effect(() => {
      // RefPage sets the title in browse mode
      if (this.store.view.browser()) return;
      this.mod.setTitle($localize`Thread: ` + getTitle(this.store.view.ref()));
    }, { injector: this.injector });
    effect(() => {
      this.store.view.ref();
      this.store.view.url();
      untracked(() => {
        const ref = this.store.view.ref();
        if (ref) {
          const threadCount = pluginResponses(ref, 'plugin/thread');
          this.store.local.setLastSeenCount(this.store.view.url(), 'threads', threadCount);
        }
        if (this.store.view.ref() && this.config.websockets) {
          const topUrl = top(this.store.view.ref());
          if (this.watchUrl !== topUrl) {
            this.watchUrl = topUrl;
            this.watch?.unsubscribe();
            this.watch = this.stomp.watchResponses(topUrl).pipe(
              takeUntilDestroyed(this.destroyRef),
            ).subscribe(({ ref, isNew }) => {
              if (isNew) {
                if (hasTag('plugin/thread', ref)) this.newRefs$.next(ref);
              } else {
                // New responses are marked read when they are added to the list
                if (hasTag('plugin/thread', ref)) this.accounts.clearNotificationsIfNone(ref.modified, ref.origin);
                this.bus.refresh(ref);
                this.updateTo(ref);
              }
            });
          }
        }
      });
    }, { injector: this.injector });
    this.newRefs$.subscribe(c => {
      if (c) this.store.view.addResponse(c);
      if (c) this.updateTo(c);
    });
  });

  private updateTo(ref: Ref) {
    if (!this.store.view.ref()) return;
    if (!hasTag('plugin/thread', ref) || hasTag('+plugin/placeholder', ref)) return;
    const to = this.to();
    if (!to || ref.url === to.url && ref.origin === to.origin || ref.published! > to.published!) {
      this.lastRef.set(ref);
    }
  }

  readonly thread = computed(() => this.admin.getPlugin('plugin/thread') && hasTag('plugin/thread', this.store.view.ref()));

  readonly mailboxes = computed(() => this.to() ? mailboxes(this.to(), this.store.account.tag(), this.store.origins.originMap()) : []);

  readonly replyTags = computed((): string[] => {
    const tags = [
      'plugin/thread',
      'internal',
      ...this.admin.reply().filter(p => hasTag(p.tag, this.store.view.ref())).flatMap(p => p.config!.reply as string[]),
      ...this.mailboxes(),
    ];
    return removeTag(getMailbox(this.store.account.tag(), this.store.account.origin()), uniq(tags));
  });

}
