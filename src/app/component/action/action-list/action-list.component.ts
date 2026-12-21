import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  output,
  TemplateRef,
  viewChild,
  ViewContainerRef
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { cloneDeep, groupBy } from 'lodash-es';
import { catchError, filter, finalize, map, of, retry, Subscription, tap, throwError, timer } from 'rxjs';
import { FakeLinkDirective } from '../../../directive/fake-link.directive';
import { TitleDirective } from '../../../directive/title.directive';
import { Ref } from '../../../model/ref';
import { Action, resolveActions, sortOrder, Tag, uniqueConfigs } from '../../../model/tag';
import { ActionService } from '../../../service/action.service';
import { AdminService } from '../../../service/admin.service';
import { ProxyService } from '../../../service/api/proxy.service';
import { TaggingService } from '../../../service/api/tagging.service';
import { BusService } from '../../../service/bus.service';
import { Store } from '../../../store/store';
import { Type } from '../../../store/view';
import { downloadUrl } from '../../../util/download';
import { printError } from '../../../util/http';
import { hasQuery, hasResponse, isSubOrigin } from '../../../util/tag';
import { ConfirmActionComponent } from '../confirm-action/confirm-action.component';
import { InlineButtonComponent } from '../inline-button/inline-button.component';

/**
 * Actions for a Ref, or for an Ext, User, Plugin or Template when entity is set.
 */
@Component({
  selector: 'app-action-list',
  templateUrl: './action-list.component.html',
  styleUrl: './action-list.component.scss',
  host: { 'class': 'action-list' },
  imports: [FakeLinkDirective, ConfirmActionComponent, TitleDirective, InlineButtonComponent]
})
export class ActionListComponent {
  private admin = inject(AdminService);
  private proxy = inject(ProxyService);
  private acts = inject(ActionService);
  private tags = inject(TaggingService);
  private bus = inject(BusService);
  readonly store = inject(Store);
  private overlay = inject(Overlay);
  private viewContainerRef = inject(ViewContainerRef);


  readonly ref = input<Ref>();
  readonly repostRef = input<Ref>();
  readonly mediaAttachment = input('');
  readonly groupedActions = input<Record<string, Action[]> | undefined>({});
  readonly groupedAdvancedActions = input<Record<string, Action[]>>();
  /**
   * Ext, User, Plugin or Template to show actions for instead of a Ref.
   * Requires the entity type.
   */
  readonly entity = input<Tag & { config?: any }>();
  readonly type = input<Exclude<Type, 'ref'>>();
  readonly print = output();
  /**
   * Errors from entity actions. Ref action errors go on the event bus.
   */
  readonly error = output<string[]>();

  readonly actionsMenu = viewChild.required<TemplateRef<any>>('actionsMenu');

  overlayRef?: OverlayRef;

  private overlayEvents?: Subscription;
  private overlayResize?: ResizeObserver;

  constructor() {
    const destroyRef = inject(DestroyRef);

    destroyRef.onDestroy(() => {
      this.closeAdvanced();
    });
    // Rows for the same tag in different origins share a response url
    this.bus.on('response').pipe(
      filter(e => !!e.ref && e.ref.url === this.responseUrl()),
      takeUntilDestroyed(),
    ).subscribe(() => this.responseRef.reload());
  }

  private readonly responseUrl = computed(() => this.entity() && 'tag:/' + this.entity()!.tag);

  private readonly remote = computed(() => {
    const origin = this.entity()?.origin;
    const local = this.store.account.origin();
    return !!origin && origin !== local && isSubOrigin(local, origin);
  });
  private readonly allEntityActions = computed(() => this.getEntityActions((e, type) => this.admin.getActions([e.tag], e.config, type, this.remote())));
  private readonly allEntityAdvancedActions = computed(() => this.getEntityActions((e, type) => this.admin.getAdvancedActions([e.tag], e.config, type, this.remote())));
  /**
   * The tag:/{tag} url that entity responses are made to, with the user's response tags as userUrls.
   * Loaded from the user's response, since the tag:/{tag} Ref may not exist.
   */
  private readonly responseRef = rxResource({
    params: () => {
      const entity = this.entity();
      if (!entity) return undefined;
      if (![...this.allEntityActions(), ...this.allEntityAdvancedActions()].some(a => 'response' in a)) return undefined;
      return this.responseUrl();
    },
    stream: ({ params: url }) => this.tags.getResponse(url).pipe(
      map(res => ({ url, metadata: { userUrls: res.tags || [] } } as Ref)),
      retry({ count: 3, delay: (err: HttpErrorResponse, n) => err.status && err.status < 500 ? throwError(() => err) : timer(1000 * 2 ** n) }),
      catchError((err: HttpErrorResponse) => {
        this.error.emit(printError(err));
        return of(undefined);
      }),
    ),
  });
  private readonly entityActions = computed(() => this.groupEntityActions(this.allEntityActions()));
  private readonly entityAdvancedActions = computed(() => this.groupEntityActions(this.allEntityAdvancedActions()));

  readonly visibleActions = computed(() => resolveActions(this.entity() ? this.entityActions() : this.groupedActions(), this.store.hotkey()));
  readonly visibleAdvancedActions = computed(() => resolveActions(this.entity() ? this.entityAdvancedActions() : this.groupedAdvancedActions(), this.store.hotkey()));
  readonly advanced = computed(() => this.visibleAdvancedActions().length > 0);

  private getEntityActions(get: (e: Tag & { config?: any }, type: Exclude<Type, 'ref'>) => Action[]) {
    const entity = this.entity();
    const type = this.type();
    if (!entity || !type) return [];
    return uniqueConfigs(sortOrder(get(entity, type))).filter(a =>
      !a.visible && (!('response' in a) || this.store.account.user) && (!a.if || hasQuery(a.if, [entity.tag])));
  }

  private groupEntityActions(actions: Action[]) {
    if (!this.entity()) return undefined;
    const ref = this.responseRef.value();
    const label = (a: Action) => 'response' in a ? (ref && (hasResponse(a.response, ref) ? a.labelOn : a.labelOff)) : 'label' in a ? a.label : undefined;
    return groupBy(actions.filter(a => label(a)), a => label(a)!);
  }

  apply$ = (actions: Action[]) => () => {
    this.closeAdvanced();
    const entity = this.entity();
    const type = this.type();
    if (entity && type) {
      if (actions.some(a => 'response' in a) && this.responseRef.isLoading()) return of(null);
      return this.acts.applyEntity$(actions, type, entity, cloneDeep(this.responseRef.value())).pipe(
        tap(() => this.error.emit([])),
        catchError((err: HttpErrorResponse) => {
          this.error.emit(printError(err));
          return throwError(() => err);
        }),
        // A response may have been written before a later task failed
        finalize(() => {
          if (actions.some(a => 'response' in a)) this.bus.fireResponse(this.responseUrl()!);
        }),
      );
    }
    const print = (a: Action) => 'event' in a && a.event === 'print';
    const media = (a: Action) => 'event' in a && a.event === 'download:media';
    if (actions.some(print)) this.print.emit();
    if (actions.some(media)) this.downloadMedia();
    return this.acts.apply$(actions.filter(a => !print(a) && !media(a)), this.ref()!, this.repostRef());
  }

  downloadMedia() {
    if (!this.mediaAttachment()) return;
    downloadUrl(this.proxy, this.mediaAttachment());
  }

  showAdvanced(event: MouseEvent) {
    this.closeAdvanced();
    const positionStrategy = this.overlay.position()
      .flexibleConnectedTo(event.currentTarget as HTMLElement)
      .withPositions([{
        originX: 'center',
        originY: 'center',
        overlayX: 'start',
        overlayY: 'top',
      }, {
        originX: 'center',
        originY: 'center',
        overlayX: 'start',
        overlayY: 'bottom',
      }])
      .withFlexibleDimensions(false)
      .withPush(true)
      .withViewportMargin(8);
    this.overlayRef = this.overlay.create({
      positionStrategy,
      scrollStrategy: this.overlay.scrollStrategies.reposition(),
      // CDK will not push an overlay wider than the viewport, and it pushes the right edge
      // in by both viewport margins, so leave room for 8px on each side plus the extra 8px
      maxWidth: 'calc(100% - 24px)',
    });
    this.overlayRef.attach(new TemplatePortal(this.actionsMenu(), this.viewContainerRef));
    if (window.ResizeObserver) {
      // Reposition when the menu content resizes (e.g. confirm text) so it stays on screen
      const overlayRef = this.overlayRef;
      this.overlayResize = new ResizeObserver(() => overlayRef.updatePosition());
      this.overlayResize.observe(overlayRef.overlayElement.firstElementChild || overlayRef.overlayElement);
    }
    this.overlayEvents = this.overlayRef.outsidePointerEvents().subscribe((event: MouseEvent) => {
      switch (event.type) {
        case 'click':
        case 'pointerdown':
        case 'touchstart':
        case 'mousedown':
        case 'contextmenu':
          this.closeAdvanced();
      }
    });
    this.overlayRef.keydownEvents().pipe(filter(e => e.key === 'Escape')).subscribe(() => this.closeAdvanced());
  }

  closeAdvanced() {
    this.overlayResize?.disconnect();
    this.overlayResize = undefined;
    this.overlayRef?.dispose();
    this.overlayEvents?.unsubscribe();
    this.overlayRef = undefined;
    this.overlayEvents = undefined;
    return false;
  }
}
