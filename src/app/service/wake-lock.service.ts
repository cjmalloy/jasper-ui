import { DestroyRef, inject, Injectable } from '@angular/core';

/**
 * Keeps the screen on while anything holds a lock, such as a guitar tab or
 * sheet music being read while playing. The browser releases the lock when the
 * page is hidden, so it is requested again when the page becomes visible.
 */
@Injectable({
  providedIn: 'root'
})
export class WakeLockService {
  private holders = 0;
  private sentinel?: WakeLockSentinel;
  private pending = false;
  private retry = false;

  private readonly onVisibility = () => this.update();

  constructor() {
    document.addEventListener('visibilitychange', this.onVisibility);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', this.onVisibility);
      this.holders = 0;
      this.update();
    });
  }

  /**
   * Keep the screen on until the returned release function is called.
   */
  acquire(): () => void {
    this.holders++;
    this.update();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holders--;
      this.update();
    };
  }

  private update() {
    if (!this.holders) {
      const sentinel = this.sentinel;
      this.sentinel = undefined;
      sentinel?.release().catch(() => {});
      return;
    }
    if (this.pending) {
      // Check again once the pending request settles, as it may be rejected for a hidden page
      this.retry = true;
      return;
    }
    if (this.sentinel && !this.sentinel.released) return;
    if (document.visibilityState !== 'visible' || !navigator.wakeLock) return;
    this.pending = true;
    navigator.wakeLock.request('screen').then(sentinel => {
      if (!this.holders) {
        sentinel.release().catch(() => {});
      } else {
        this.sentinel = sentinel;
      }
    }).catch(() => {
      // Not allowed, such as low battery or a permissions policy
    }).finally(() => {
      this.pending = false;
      if (!this.retry) return;
      this.retry = false;
      this.update();
    });
  }
}
