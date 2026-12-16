import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, Injector, signal } from '@angular/core';
import { catchError, defer, fromEvent, map, merge, Observable, of, throwError } from 'rxjs';
import { tap } from 'rxjs/operators';
import type { Ext } from '../model/ext';
import type { Plugin } from '../model/plugin';
import { Ref } from '../model/ref';
import type { Template } from '../model/template';
import type { User } from '../model/user';
import { printError } from '../util/http';
import { FnService } from './api/fn.service';

export type progress = (msg?: string, p?: number) => void;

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

const fnEvent = /^(get|post|put|patch|delete):(fn\/.+)$/i;

/**
 * Events are dispatched on window as a CustomEvent with the BusEvent as the
 * detail, so mod snippets can listen with addEventListener.
 * Events named `{method}:fn/{path}` call the server function instead.
 */
@Injectable({
  providedIn: 'root'
})
export class BusService {
  private injector = inject(Injector);

  private readonly progressState = signal({
    messages: [] as string[],
    num: 0,
    den: 0,
  });

  readonly progressMessages = computed(() => this.progressState().messages);
  readonly progressNum = computed(() => this.progressState().num);
  readonly progressDen = computed(() => this.progressState().den);

  /**
   * Listen for any of the named events.
   */
  on(...events: string[]): Observable<BusEvent> {
    return merge(...events.map(e => fromEvent<CustomEvent<BusEvent>>(window, e))).pipe(map(e => e.detail));
  }

  private setState(event: string, payload?: Omit<BusEvent, 'event'>) {
    window.dispatchEvent(new CustomEvent(event, { detail: { event, ...payload } }));
    console.log('🚌️ Event Bus:', event, event === 'errors' ? payload?.errors : '', payload?.ref || payload?.ext || payload?.user || payload?.plugin || payload?.template || '');
  }

  fire(event: string, ref?: Ref, repost?: Ref) {
    this.ignoreMissingFn(this.fire$(event, ref, repost)).subscribe();
  }

  /**
   * Fire an event. Completes after a `{method}:fn/{path}` function responds.
   */
  fire$(event: string, ref?: Ref, repost?: Ref): Observable<any> {
    return defer(() => {
      if (fnEvent.test(event)) return this.fn$(event, ref && { url: ref.url, refOrigin: ref.origin });
      this.setState(event, { ref, repost });
      return of(null);
    });
  }

  /**
   * Fire an event on an Ext, User, Plugin or Template.
   */
  fireEntity(event: string, entity: Pick<BusEvent, 'ext' | 'user' | 'plugin' | 'template'>) {
    this.ignoreMissingFn(this.fireEntity$(event, entity)).subscribe();
  }

  fireEntity$(event: string, entity: Pick<BusEvent, 'ext' | 'user' | 'plugin' | 'template'>): Observable<any> {
    return defer(() => {
      if (fnEvent.test(event)) {
        const [type, e] = Object.entries(entity).find(([, e]) => e)!;
        return this.fn$(event, { type, tag: e!.tag, tagOrigin: e!.origin });
      }
      this.setState(event, entity);
      return of(null);
    });
  }

  private fn$(event: string, params?: Record<string, any>) {
    console.log('🚌️ Event Bus:', event, params || '');
    const [, method, path] = event.match(fnEvent)!;
    // Injected lazily since FnService depends on Store through LoginService
    return this.injector.get(FnService).run(path, { method: method.toUpperCase(), params });
  }

  private ignoreMissingFn(o: Observable<any>) {
    // The server responds 403 (404 on older servers) without the fn/{path} Template
    return o.pipe(catchError(err => err.status === 403 || err.status === 404 ? of(null) : throwError(() => err)));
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

  clearProgress(steps = 0) {
    if (!steps || !this.progressDen() || this.progressNum() >= this.progressDen()) {
      this.progressState.set({ messages: [], num: 0, den: steps });
    } else {
      this.progressState.update(progress => ({ ...progress, den: progress.den + steps }));
    }
  }

  msg(msg: string) {
    this.progressState.update(progress => ({ ...progress, messages: [...progress.messages, msg] }));
  }

  steps(steps = 1) {
    this.progressState.update(progress => ({ ...progress, den: progress.den + steps }));
  }

  progress(msg?: string, steps = 1) {
    this.progressState.update(progress => ({
      ...progress,
      messages: msg ? [...progress.messages, msg] : progress.messages,
      num: progress.num + steps,
    }));
  }
}
