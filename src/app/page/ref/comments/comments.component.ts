import { afterNextRender, Component, computed, DestroyRef, effect, inject, Injector, viewChild } from '@angular/core';
import { uniq } from 'lodash-es';
import { Subject } from 'rxjs';
import { CommentReplyComponent } from '../../../component/comment/comment-reply/comment-reply.component';
import { CommentThreadComponent } from '../../../component/comment/comment-thread/comment-thread.component';
import { LoadingComponent } from '../../../component/loading/loading.component';
import { FakeLinkDirective } from '../../../directive/fake-link.directive';
import { HasChanges } from '../../../guard/pending-changes.guard';
import { Ref } from '../../../model/ref';
import { getMailbox, mailboxes } from '../../../mods/mailbox';
import { AdminService } from '../../../service/admin.service';
import { ConfigService } from '../../../service/config.service';
import { ModService } from '../../../service/mod.service';
import { Store } from '../../../store/store';
import { ThreadStore } from '../../../store/thread';
import { getTitle } from '../../../util/format';
import { hasTag, pluginResponses, removeTag, updateMetadata } from '../../../util/tag';
import { BusService } from '../../../service/bus.service';

@Component({
  selector: 'app-ref-comments',
  templateUrl: './comments.component.html',
  styleUrls: ['./comments.component.scss'],
  imports: [
    FakeLinkDirective,
    CommentReplyComponent,
    CommentThreadComponent,
    LoadingComponent,
  ],
})
export class RefCommentsComponent implements HasChanges {
  private mod = inject(ModService);
  store = inject(Store);
  bus = inject(BusService);
  thread = inject(ThreadStore);
  private admin = inject(AdminService);
  private config = inject(ConfigService);


  private readonly injector = inject(Injector);
  newComments$ = new Subject<Ref | undefined>();

  readonly reply = viewChild<CommentReplyComponent>('reply');

  constructor() {
    const store = this.store;

    store.view.defaultSort.set(['published']);
    this.thread.watch(() => ({
      top: this.store.view.url(),
      sort: this.store.view.sort(),
      filters: this.store.view.filter(),
      search: this.store.view.search(),
    }));
  }

  saveChanges() {
    const reply = this.reply();
    return !reply || reply.saveChanges();
  }

  private readonly initialize = afterNextRender(() => {
    // TODO: set title for bare reposts
    effect(() => {
      // RefPage sets the title in browse mode
      if (this.store.view.browser()) return;
      this.mod.setTitle($localize`Comments: ` + getTitle(this.store.view.ref()));
    }, { injector: this.injector });
    effect(() => {
      const ref = this.store.view.ref();
      if (ref) {
        const commentCount = pluginResponses(ref, 'plugin/comment');
        this.store.local.setLastSeenCount(this.store.view.url(), 'comments', commentCount);
      }
    }, { injector: this.injector });
    this.newComments$.subscribe(c => {
      if (c) this.store.view.addResponse(c);
      // The server pushes the updated metadata over websockets
      if (c && this.store.view.ref() && !this.config.websockets) {
        updateMetadata(this.store.view.ref()!, c);
        this.thread.newComments.set(true);
        this.bus.refresh(this.store.view.ref()!);
      }
    });
  });

  private readonly destroyCleanup = inject(DestroyRef).onDestroy(() => {
    this.newComments$.complete();
  });

  readonly depth = computed(() => this.store.view.depth() || 7);

  readonly comment = computed(() => this.admin.getPlugin('plugin/comment') && hasTag('plugin/comment', this.store.view.ref()));

  readonly mailboxes = computed(() => mailboxes(this.store.view.ref()!, this.store.account.tag(), this.store.origins.originMap()));

  readonly replyTags = computed((): string[] => {
    const tags = [
      'plugin/comment',
      'internal',
      ...this.admin.reply().filter(p => hasTag(p.tag, this.store.view.ref())).flatMap(p => p.config!.reply as string[]),
      ...this.mailboxes(),
    ];
    return removeTag(getMailbox(this.store.account.tag(), this.store.account.origin()), uniq(tags));
  });
}
