import { ApplicationRef, inject, Injectable } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { catchError, defer, EMPTY, finalize, from, Observable, of, race, shareReplay, switchMap, take, timer } from 'rxjs';

/**
 * Maximum lazy routes loading at once, leaving most of the browser's
 * 6 HTTP/1.1 connections free for the current page.
 */
export const PRELOAD_CONCURRENCY = 2;
/** Give up waiting for the app to become stable after this long. */
export const PRELOAD_STABLE_TIMEOUT = 5_000;
/** Fallback delay when requestIdleCallback is not supported. */
export const PRELOAD_IDLE_FALLBACK = 2_500;

export function slowConnection(): boolean {
  const connection = (navigator as any).connection;
  return !!connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType);
}

export function whenIdle(): Observable<void> {
  return new Observable<void>(sub => {
    const done = () => {
      sub.next();
      sub.complete();
    };
    if (typeof requestIdleCallback === 'function') {
      const handle = requestIdleCallback(done, { timeout: PRELOAD_IDLE_FALLBACK });
      return () => cancelIdleCallback(handle);
    }
    const handle = setTimeout(done, PRELOAD_IDLE_FALLBACK);
    return () => clearTimeout(handle);
  });
}

/**
 * Preload lazy routes once the first page has rendered and the app is stable and idle,
 * a few at a time, so they never compete with the chunks the current page needs.
 * Skipped entirely on data saver or 2G connections.
 */
@Injectable({ providedIn: 'root' })
export class IdlePreloading implements PreloadingStrategy {
  private readonly app = inject(ApplicationRef);

  // The router only starts preloading after a NavigationEnd, so the first page is already rendering
  private readonly idle$ = defer(() => race(from(this.app.whenStable()), timer(PRELOAD_STABLE_TIMEOUT))).pipe(
    take(1),
    switchMap(() => whenIdle()),
    shareReplay(1),
  );

  private active = 0;
  private readonly waiting: (() => void)[] = [];

  preload(route: Route, load: () => Observable<any>): Observable<any> {
    if (slowConnection()) return of(null);
    return this.idle$.pipe(
      take(1),
      // Nested routes are preloaded inside the parent's load, so holding a slot could deadlock
      switchMap(() => route.loadChildren ? load() : this.limit(load)),
      catchError(() => of(null)),
    );
  }

  private limit(load: () => Observable<any>): Observable<any> {
    return new Observable(sub => {
      let started = false;
      let released = false;
      let inner = EMPTY.subscribe();
      const release = () => {
        if (released) return;
        released = true;
        if (!started) {
          const i = this.waiting.indexOf(start);
          if (i >= 0) this.waiting.splice(i, 1);
          return;
        }
        this.active--;
        this.waiting.shift()?.();
      };
      const start = () => {
        started = true;
        this.active++;
        inner = defer(load).pipe(finalize(release)).subscribe(sub);
      };
      if (this.active < PRELOAD_CONCURRENCY) {
        start();
      } else {
        this.waiting.push(start);
      }
      return () => {
        inner.unsubscribe();
        release();
      };
    });
  }
}
