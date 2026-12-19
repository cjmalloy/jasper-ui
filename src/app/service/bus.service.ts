import { HttpErrorResponse, HttpParams } from '@angular/common/http';
import { DestroyRef, inject, Injectable, Injector } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, defer, fromEvent, map, Observable, of, throwError } from 'rxjs';
import { tap } from 'rxjs/operators';
import type { Ext } from '../model/ext';
import type { Plugin } from '../model/plugin';
import { Ref } from '../model/ref';
import type { Template } from '../model/template';
import type { User } from '../model/user';
import { printError } from '../util/http';
import { FnService } from './api/fn.service';

export type BusEvent = {
  event: string,
  ref?: Ref,
  repost?: Ref,
  ext?: Ext,
  user?: User,
  plugin?: Plugin,
  template?: Template,
  errors?: string[],
};

const fnEvent = /^(get|post|put|patch|delete):fn\/(.+)$/i;

/**
 * Events are dispatched on window as a CustomEvent with the BusEvent as the
 * detail, so mod snippets can listen with addEventListener.
 * Events named `{method}:fn/{path}` also call the server function, unless a
 * listener calls preventDefault().
 */
@Injectable({
  providedIn: 'root'
})
export class BusService {
  private injector = inject(Injector);
  private destroyRef = inject(DestroyRef);

  /**
   * Listen for the named event until the bus is destroyed.
   */
  on(event: string): Observable<BusEvent> {
    return fromEvent<CustomEvent<BusEvent>>(window, event).pipe(map(e => e.detail), takeUntilDestroyed(this.destroyRef));
  }

  /**
   * Returns false if a listener called preventDefault().
   */
  private setState(event: string, payload?: Omit<BusEvent, 'event'>) {
    const result = window.dispatchEvent(new CustomEvent(event, { detail: { event, ...payload }, cancelable: true }));
    console.log('🚌️ Event Bus:', event, event === 'errors' ? payload?.errors : '', payload?.ref || payload?.ext || payload?.user || payload?.plugin || payload?.template || '');
    return result;
  }

  /**
   * Dispatch the event, then call the server function for `{method}:fn/{path}`
   * events unless a listener called preventDefault().
   */
  private dispatch$(event: string, payload: Omit<BusEvent, 'event'>): Observable<any> {
    return defer(() => {
      const fn = this.setState(event, payload) && event.match(fnEvent);
      if (!fn) return of(null);
      const { ref, ext, user, plugin, template } = payload;
      const [type, e] = Object.entries({ ext, user, plugin, template }).find(([, e]) => e) || [];
      // Built directly since params() drops the empty default origin
      const params = ref ? new HttpParams().set('url', ref.url).set('refOrigin', ref.origin || '')
        : e && new HttpParams().set('type', type!).set('tag', e.tag).set('tagOrigin', e.origin || '');
      // Injected lazily since FnService depends on Store through LoginService
      return this.injector.get(FnService).run('fn/' + fn[2], { method: fn[1].toUpperCase(), params, text: true });
    });
  }

  fire(event: string, ref?: Ref, repost?: Ref) {
    this.ignoreMissingFn(this.fire$(event, ref, repost)).subscribe();
  }

  /**
   * Fire an event. Completes after a `{method}:fn/{path}` function responds.
   */
  fire$(event: string, ref?: Ref, repost?: Ref) {
    return this.dispatch$(event, { ref, repost });
  }

  /**
   * Fire an event on an Ext, User, Plugin or Template.
   */
  fireEntity(event: string, entity: Pick<BusEvent, 'ext' | 'user' | 'plugin' | 'template'>) {
    this.ignoreMissingFn(this.fireEntity$(event, entity)).subscribe();
  }

  fireEntity$(event: string, entity: Pick<BusEvent, 'ext' | 'user' | 'plugin' | 'template'>) {
    return this.dispatch$(event, entity);
  }

  private ignoreMissingFn(o: Observable<any>) {
    // The server responds 403 (404 on older servers) without the fn/{path} Template
    return o.pipe(catchError(err => err.status === 403 || err.status === 404 ? of(null) : throwError(() => err)));
  }

  /**
   * Notify that the user's responses to the tag:/{tag} url changed.
   */
  fireResponse(url: string) {
    this.setState('response', { ref: { url } as Ref });
  }

    fireError(errors: string[], ref?: Ref) {
    this.setState('errors', { ref, errors: [...errors] });
  }

  /**
   * Download latest revision of ref from the server and then trigger the
   * 'refresh' event.
   */
  reload(ref?: Ref) {
    this.setState('reload', { ref });
  }

  /**
   * Notify latest version of ref is not available.
   */
  refresh(ref?: Ref) {
    this.setState('refresh', { ref });
  }

  runAndReload(o: Observable<any>, ref?: Ref) {
    return this.runAndReload$(o, ref).subscribe();
  }

  runAndReload$(o: Observable<any>, ref?: Ref) {
    return this.catchError$(o, ref).pipe(tap(() => this.reload(ref)));
  }

  runAndRefresh(o: Observable<any>, ref?: Ref) {
    this.runAndRefresh$(o, ref).subscribe();
  }

  runAndRefresh$(o: Observable<any>, ref?: Ref) {
    return this.catchError$(o, ref).pipe(tap(() => this.refresh(ref)));
  }

  catchError$(o: Observable<any>, ref?: Ref) {
    return o.pipe(
      catchError((err: HttpErrorResponse) => {
        this.fireError(printError(err), ref);
        return throwError(() => err);
      })
    );
  }

  isRef(event: BusEvent, r: Ref) {
    return event.ref?.url === r.url && event.ref.origin === r.origin;
  }
}
