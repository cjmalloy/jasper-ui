import { HttpClient } from '@angular/common/http';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { delay, groupBy, uniq } from 'lodash-es';
import {
  catchError,
  concat,
  map,
  Observable,
  of,
  ReplaySubject,
  shareReplay,
  switchMap,
  takeWhile,
  timeInterval,
  toArray
} from 'rxjs';
import { tap } from 'rxjs/operators';
import { Ext, mapExt, writeExt } from '../../model/ext';
import { mapPage, Page } from '../../model/page';
import { latest, TagPageArgs, TagQueryArgs } from '../../model/tag';
import { Store } from '../../store/store';
import { params } from '../../util/http';
import { OpPatch } from '../../util/json-patch';
import { hasPrefix, isQuery, level, localTag, protectedTag, removePrefix, tagOrigin } from '../../util/tag';
import { ConfigService } from '../config.service';
import { LoginService } from '../login.service';
import { StompService } from './stomp.service';

export const EXT_CACHE_MS = 15 * 60 * 1000;
export const EXT_UPDATE_RATE_LIMIT_MS = 60 * 1000;
export const EXT_BATCH_THROTTLE_MS = 50;
export const EXT_BATCH_SIZE = 50;

interface BatchItem {
  key: string;
  tag: string;
  origin?: string;
  subject: ReplaySubject<Ext>;
  value: Observable<Ext>;
}

@Injectable({
  providedIn: 'root',
})
export class ExtService {
  private http = inject(HttpClient);
  private config = inject(ConfigService);
  private login = inject(LoginService);
  private store = inject(Store);
  private stomp = inject(StompService);

  private readonly destroyRef = inject(DestroyRef);
  private readonly cacheTimers = new Set<number>();

  private _cache = new Map<string, Observable<Ext>>();
  private _batchQueue: BatchItem[] = [];
  private _batchTimer?: number;

  constructor() {
    this.destroyRef.onDestroy(() => {
      clearTimeout(this._batchTimer);
      for (const timer of this.cacheTimers) clearTimeout(timer);
      this.cacheTimers.clear();
      for (const item of this._batchQueue) item.subject.complete();
      this._batchQueue = [];
    });
  }

  private get base() {
    return this.config.api + '/api/v1/ext';
  }

  get init$() {
    return this.loadExts$().pipe(
      tap(() => this.store.local.loadExt([...this._cache.keys()])),
      catchError(() => of(null)),
    );
  }

  private loadExts$(page = 0): Observable<null> {
    const alreadyLoaded = page * this.config.fetchBatch;
    if (alreadyLoaded >= this.config.maxExts) {
      console.error(`Too many exts to prefetch, only loaded ${alreadyLoaded}. Increase maxExts to load more.`)
      return of(null);
    }
    const prefetch = this.store.local.extPrefetch.slice(page * this.config.fetchBatch, (page + 1) * this.config.fetchBatch);
    const setOrigin = (t: string) => {
      const [tag, origin] = t.split(':');
      if (tag.includes('@')) return tag;
      if ((origin || '') !== this.store.account.origin()) {
        return tag + (origin || '') + '|' + tag + this.store.account.origin();
      }
      return tag + this.store.account.origin();
    };
    return this.page({ query: prefetch.map(setOrigin).join('|'), size: 1000 }).pipe(
      tap(batch => {
        for (const key of prefetch) {
          const [tag, defaultOrigin] = key.split(':');
          if (!this._cache.has(key)) {
            if (tag.includes('@')) {
              this._cache.set(key, of(
                batch.content.find(x => x.tag === localTag(tag) && x.origin === tagOrigin(tag))
                || this.defaultExt(tag)));
            } else if (defaultOrigin) {
              this._cache.set(key, of(
                batch.content.find(x => x.tag === tag && x.origin === this.store.account.origin())
                || batch.content.find(x => x.tag === tag && x.origin === defaultOrigin)
                || latest(batch.content).find(x => x.tag === tag)
                || this.defaultExt(tag)));
            } else {
              this._cache.set(key, of(
                batch.content.find(x => x.tag === tag && x.origin === this.store.account.origin())
                || latest(batch.content).find(x => x.tag === tag)
                || this.defaultExt(tag)));
            }
          }
        }
      }),
      switchMap(batch => (page + 1) * this.config.fetchBatch >= this.store.local.extPrefetch.length ? of(null) : this.loadExts$(page + 1)),
    );
  }

  create(ext: Ext): Observable<string> {
    return this.http.post<string>(this.base, writeExt(ext)).pipe(
      tap(() => this.clearCache(ext.tag, ext)),
      catchError(err => this.login.handleHttpError(err)),
    );
  }

  get(tag: string): Observable<Ext> {
    return this.http.get(this.base, {
      params: params({ tag }),
    }).pipe(
      map(mapExt),
      tap(ext => {
        this.prefillCache(ext);
        this.store.local.loadExt([...this._cache.keys()]);
      }),
      catchError(err => this.login.handleHttpError(err)),
    );
  }

  prefillCache(ext: Ext, ...extraKeys: string[]) {
    const keys = [ext.tag + (ext.origin || '@') + ':', ...extraKeys];
    // Unqualified lookups prefer the local origin, so only a local Ext can answer them directly
    if ((ext.origin || '') === (this.store.account.origin() || '')) {
      keys.push(ext.tag + ':', ext.tag + ':' + (ext.origin || ''));
    }
    this.cacheExt(ext, keys);
  }

  /**
   * Cache under the given keys, and keep them updated from STOMP (including creation of a missing Ext).
   */
  private cacheExt(ext: Ext, keys: string[]) {
    let value = of(ext);
    for (const key of keys) {
      this._cache.set(key, value);
    }
    const sub = this.stomp.watchExt(ext.tag + ext.origin).pipe(
      timeInterval(),
      takeWhile((update, index) => index === 0 || update.interval >= EXT_UPDATE_RATE_LIMIT_MS),
      map(update => update.value),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(x => {
      const prev = value;
      value = of(x);
      for (const key of keys) {
        if (this._cache.get(key) === prev) this._cache.set(key, value);
      }
    });
    const clear = () => {
      for (const key of keys) {
        if (this._cache.get(key) === value) this._cache.delete(key);
      }
      sub.unsubscribe();
    };
    const timer = delay(() => {
      this.cacheTimers.delete(timer);
      clear();
    }, EXT_CACHE_MS);
    this.cacheTimers.add(timer);
  }

  private processBatch() {
    const batch = this._batchQueue.splice(0, EXT_BATCH_SIZE);
    const local = this.store.account.origin() || '';
    // Query each level separately so tags do not also match their child tags
    for (const [lvl, group] of Object.entries(groupBy(batch, item => level(item.tag)))) {
      // Exact tag and origin terms match at most one Ext each, so the page size is bounded
      const terms = uniq(group.flatMap(item => item.tag.includes('@')
        ? [item.tag]
        : [item.tag + (local || '@'), item.tag + ((item.origin ?? local) || '@')]));
      this.page({ query: terms.join('|'), level: +lvl, size: terms.length }).pipe(
        catchError(() => of(Page.of<Ext>([]))),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(result => {
        const find = (tag: string, origin?: string) => result.content.find(x => x.tag === tag && x.origin === (origin === '@' ? '' : origin || ''));
        const missing: BatchItem[] = [];
        for (const item of group) {
          const ext = item.tag.includes('@')
            ? find(localTag(item.tag), tagOrigin(item.tag))
            : find(item.tag, local) || (item.origin !== undefined ? find(item.tag, item.origin) : undefined);
          if (ext || item.tag.includes('@')) {
            this.resolveBatchItem(item, ext);
          } else {
            missing.push(item);
          }
        }
        this.fetchLatest(missing, +lvl);
      });
    }

    // If there are more items in the queue, schedule another batch
    if (this._batchQueue.length > 0) {
      this._batchTimer = delay(() => this.processBatch(), EXT_BATCH_THROTTLE_MS);
    } else {
      this._batchTimer = undefined;
    }
  }

  /**
   * Fall back to the latest Ext in any origin.
   */
  private fetchLatest(items: BatchItem[], lvl: number) {
    if (!items.length) return;
    this.page({ query: uniq(items.map(item => item.tag)).join('|'), level: lvl, sort: ['modified,DESC'], size: EXT_BATCH_SIZE }).pipe(
      catchError(() => of(Page.of<Ext>([]))),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(result => {
      // Sorted by modified, so the first match for each tag is the latest even if the page is truncated
      const truncated = result.content.length && result.content.length < result.page.totalElements;
      const missing: BatchItem[] = [];
      for (const item of items) {
        const ext = result.content.find(x => x.tag === item.tag);
        if (ext || !truncated) {
          this.resolveBatchItem(item, ext);
        } else {
          missing.push(item);
        }
      }
      this.fetchLatest(missing, lvl);
    });
  }

  private resolveBatchItem(item: BatchItem, ext?: Ext) {
    // Skip the lookup key if it was invalidated (e.g. by clearCache) while the request was pending
    const keys = this._cache.get(item.key) === item.value ? [item.key] : [];
    if (ext) {
      this.prefillCache(ext, ...keys);
    } else {
      ext = this.defaultExt(item.tag, item.origin);
      if (keys.length) this.cacheExt(ext, keys);
    }
    item.subject.next(ext);
    item.subject.complete();
    this.store.local.loadExt([...this._cache.keys()]);
  }

  getCachedExts(tags: string[], origin?: string): Observable<Ext[]> {
    if (!tags) return of([]);
    return concat(...tags.map(t => this.getCachedExt(t, origin))).pipe(toArray());
  }

  getCachedExt(tag: string, origin?: string) {
    if (tag.includes('@')) origin = undefined;
    const key = tag + ':' + (origin || '');

    // Return immediately if cached
    if (this._cache.has(key)) {
      return this._cache.get(key)!;
    }

    // For queries, wildcard origins or empty tags, return default immediately
    if (!tag || isQuery(tag) || tagOrigin(tag).endsWith('*')) {
      const value = of(this.defaultExt(tag, origin));
      this._cache.set(key, value);
      this.store.local.loadExt([...this._cache.keys()]);
      return value;
    }

    // For uncached exts, use batching mechanism
    const subject = new ReplaySubject<Ext>(1);
    const value = subject.asObservable().pipe(
      shareReplay(1),
    );
    this._cache.set(key, value);

    // Add to batch queue
    this._batchQueue.push({ key, tag, origin, subject, value });

    // Schedule batch processing if not already scheduled
    if (!this._batchTimer) {
      this._batchTimer = delay(() => this.processBatch(), EXT_BATCH_THROTTLE_MS);
    }

    // Set cache expiration
    delay(() => {
      if (this._cache.get(key) === value) this._cache.delete(key);
    }, EXT_CACHE_MS);

    this.store.local.loadExt([...this._cache.keys()]);
    return value;
  }

  defaultExt(tag: string, defaultOrigin = '', name = ''): Ext {
    const origin = tagOrigin(tag) || defaultOrigin || '';
    tag = localTag(tag);
    name = name || hasPrefix(tag, 'user') ? removePrefix(protectedTag(tag) ? tag.substring(1) : tag) : name;
    return { name, tag, origin };
  }

  clearCache(tag: string, ext?: Ext) {
    for (const key of this._cache.keys()) {
      if (key.startsWith(tag + ':') || key.startsWith(tag + '@')) this._cache.delete(key);
    }
    if (ext) this.prefillCache(ext);
  }

  page(args?: TagPageArgs): Observable<Page<Ext>> {
    return this.http.get(`${this.base}/page`, {
      params: params(args),
    }).pipe(
      map(mapPage(mapExt)),
      catchError(err => this.login.handleHttpError(err)),
    );
  }

  count(args?: TagQueryArgs): Observable<number> {
    return this.http.get(`${this.base}/count`, {
      responseType: 'text',
      params: params(args),
    }).pipe(
      map(parseInt),
      catchError(err => this.login.handleHttpError(err)),
    );
  }

  update(ext: Ext): Observable<string> {
    return this.http.put<string>(this.base, writeExt(ext)).pipe(
      tap(() => this.clearCache(ext.tag, ext)),
      catchError(err => this.login.handleHttpError(err)),
    );
  }

  patch(tag: string, cursor: string, patch: OpPatch[]): Observable<string> {
    return this.http.patch<string>(this.base, patch, {
      headers: { 'Content-Type': 'application/json-patch+json' },
      params: params({ tag, cursor }),
    }).pipe(
      tap(() => this.clearCache(localTag(tag))),
      catchError(err => this.login.handleHttpError(err)),
    );
  }

  merge(tag: string, cursor: string, patch: Partial<Ext>): Observable<string> {
    return this.http.patch<string>(this.base, patch, {
      headers: { 'Content-Type': 'application/merge-patch+json' },
      params: params({ tag, cursor }),
    }).pipe(
      tap(() => this.clearCache(localTag(tag))),
      catchError(err => this.login.handleHttpError(err)),
    );
  }

  delete(tag: string): Observable<void> {
    return this.http.delete<void>(this.base, {
      params: params({ tag }),
    }).pipe(
      tap(() => this.clearCache(localTag(tag))),
      catchError(err => this.login.handleHttpError(err)),
    );
  }
}
