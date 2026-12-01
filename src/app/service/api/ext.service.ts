import { HttpClient } from '@angular/common/http';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { delay, uniq } from 'lodash-es';
import {
  catchError,
  concat,
  forkJoin,
  map,
  Observable,
  of,
  shareReplay,
  Subject,
  switchMap,
  takeWhile,
  timeInterval,
  toArray
} from 'rxjs';
import { tap } from 'rxjs/operators';
import { Ext, mapExt, writeExt } from '../../model/ext';
import { mapPage, Page } from '../../model/page';
import { TagPageArgs, TagQueryArgs } from '../../model/tag';
import { Store } from '../../store/store';
import { params } from '../../util/http';
import { OpPatch } from '../../util/json-patch';
import { hasPrefix, isQuery, isSubOrigin, level, localTag, protectedTag, removePrefix, tagOrigin } from '../../util/tag';
import { ConfigService } from '../config.service';
import { LoginService } from '../login.service';
import { StompService } from './stomp.service';

export const EXT_CACHE_MS = 15 * 60 * 1000;
export const EXT_UPDATE_RATE_LIMIT_MS = 60 * 1000;
export const EXT_BATCH_THROTTLE_MS = 50;
export const EXT_BATCH_SIZE = 50;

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
  private _batchQueue: Array<{ key: string; tag: string; origin?: string; subject: Subject<Ext> }> = [];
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

  private normalize(tag: string, origin?: string): { tag: string; origin?: string } {
    if (tag.includes('@')) {
      if (tagOrigin(tag) === '@*') {
        return { tag: localTag(tag), origin: origin === '@' ? '' : origin };
      }
      return { tag, origin: undefined };
    }
    return { tag, origin: origin === '@' ? '' : origin };
  }

  private queryTag(tag: string): string {
    if (tag.includes('@')) {
      return tagOrigin(tag) === '@*' ? localTag(tag) : tag;
    }
    return tag;
  }

  private resolveExt(content: Ext[], tag: string, origin?: string): Ext | undefined {
    const baseTag = localTag(tag);
    if (tag.includes('@') && tagOrigin(tag) !== '@*') {
      const explicitOrigin = tagOrigin(tag);
      return content.find(x => x.tag === baseTag && (x.origin || '') === explicitOrigin);
    }
    const localOrigin = this.store.account.origin() || '';
    const matches = content.filter(x => x.tag === baseTag);
    const localMatch = matches.find(x => (x.origin || '') === localOrigin);
    if (localMatch) return localMatch;
    if (origin !== undefined) {
      const hintOrigin = origin === '@' ? '' : origin;
      const originMatch = matches.find(x => (x.origin || '') === hintOrigin);
      if (originMatch) return originMatch;
    }
    const subOrigins = matches.filter(x => isSubOrigin(localOrigin, x.origin));
    if (!subOrigins.length) return undefined;
    const nesting = (o?: string) => !o || o === '@' ? 0 : o.split('.').length;
    subOrigins.sort((a, b) =>
      (nesting(a.origin) - nesting(b.origin)) ||
      ((b.modified?.valueOf() || 0) - (a.modified?.valueOf() || 0)));
    return subOrigins[0];
  }

  private loadExts$(page = 0): Observable<null> {
    const alreadyLoaded = page * this.config.fetchBatch;
    if (alreadyLoaded >= this.config.maxExts) {
      console.error(`Too many exts to prefetch, only loaded ${alreadyLoaded}. Increase maxExts to load more.`)
      return of(null);
    }
    const prefetch = this.store.local.extPrefetch.slice(page * this.config.fetchBatch, (page + 1) * this.config.fetchBatch);
    if (!prefetch.length) return of(null);

    const byLevel = new Map<number, Array<{ key: string; tag: string; origin?: string }>>();
    for (const key of prefetch) {
      const [rawTag, rawOrigin] = key.split(':');
      if (!rawTag || isQuery(rawTag)) continue;
      const { tag, origin } = this.normalize(rawTag, rawOrigin || undefined);
      const lvl = level(localTag(tag));
      const group = byLevel.get(lvl);
      const item = { key, tag, origin };
      if (group) {
        group.push(item);
      } else {
        byLevel.set(lvl, [item]);
      }
    }
    if (!byLevel.size) {
      return (page + 1) * this.config.fetchBatch >= this.store.local.extPrefetch.length ? of(null) : this.loadExts$(page + 1);
    }

    return forkJoin([...byLevel.entries()].map(([lvl, group]) => {
      const query = uniq(group.map(item => this.queryTag(item.tag))).join('|');
      return this.page({
        query,
        level: lvl,
        size: this.config.maxExts,
        sort: ['origin:len,ASC', 'modified,DESC'],
      }).pipe(
        tap(batch => {
          const matched = new Map<Ext, string[]>();
          for (const item of group) {
            if (!this._cache.has(item.key)) {
              const ext = this.resolveExt(batch.content, item.tag, item.origin);
              if (ext) {
                const keys = matched.get(ext);
                if (keys) {
                  keys.push(item.key);
                } else {
                  matched.set(ext, [item.key]);
                }
              } else {
                this._cache.set(item.key, of(this.defaultExt(item.tag, item.origin)));
              }
            }
          }
          for (const [ext, keys] of matched) {
            this.prefillCache(ext, ...keys);
          }
        }),
      );
    })).pipe(
      switchMap(() => (page + 1) * this.config.fetchBatch >= this.store.local.extPrefetch.length ? of(null) : this.loadExts$(page + 1)),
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
    let value = of(ext);
    const origin = ext.origin || '';
    const localOrigin = this.store.account.origin() || '';
    const keys: string[] = [ext.tag + (origin || '@') + ':', ...extraKeys];
    if (origin === localOrigin) {
      keys.push(ext.tag + ':');
      if (origin) keys.push(ext.tag + ':' + origin);
    }
    const uniqueKeys = uniq(keys);
    for (const key of uniqueKeys) {
      this._cache.set(key, value);
    }
    const sub = this.stomp.watchExt(ext.tag + origin).pipe(
      timeInterval(),
      takeWhile((update, index) => index === 0 || update.interval >= EXT_UPDATE_RATE_LIMIT_MS),
      map(update => update.value),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(x => {
      value = of(x);
      for (const key of uniqueKeys) {
        this._cache.set(key, value);
      }
    });
    const clear = () => {
      for (const key of uniqueKeys) {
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
    if (this._batchQueue.length === 0) return;

    // Take up to EXT_BATCH_SIZE items from the queue
    const batch = this._batchQueue.splice(0, EXT_BATCH_SIZE);

    // Group by tag level so hierarchical tag queries only match exact tags
    const byLevel = new Map<number, typeof batch>();
    for (const item of batch) {
      const lvl = level(localTag(item.tag));
      const group = byLevel.get(lvl);
      if (group) {
        group.push(item);
      } else {
        byLevel.set(lvl, [item]);
      }
    }

    for (const [lvl, group] of byLevel) {
      const query = uniq(group.map(item => this.queryTag(item.tag))).join('|');
      this.page({
        query,
        level: lvl,
        size: this.config.maxExts,
        sort: ['origin:len,ASC', 'modified,DESC'],
      }).pipe(
        catchError(() => of(Page.of<Ext>([]))),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(result => {
        const matched = new Map<Ext, string[]>();
        for (const item of group) {
          const ext = this.resolveExt(result.content, item.tag, item.origin);
          if (ext) {
            const keys = matched.get(ext);
            if (keys) {
              keys.push(item.key);
            } else {
              matched.set(ext, [item.key]);
            }
          }
          item.subject.next(ext || this.defaultExt(item.tag, item.origin));
          item.subject.complete();
        }
        for (const [ext, keys] of matched) {
          this.prefillCache(ext, ...keys);
        }
        this.store.local.loadExt([...this._cache.keys()]);
      });
    }

    // If there are more items in the queue, schedule another batch
    if (this._batchQueue.length > 0) {
      this._batchTimer = delay(() => this.processBatch(), EXT_BATCH_THROTTLE_MS);
    } else {
      this._batchTimer = undefined;
    }
  }

  getCachedExts(tags: string[], origin?: string): Observable<Ext[]> {
    if (!tags) return of([]);
    return concat(...tags.map(t => this.getCachedExt(t, origin))).pipe(toArray());
  }

  getCachedExt(tag: string, origin?: string) {
    ({ tag, origin } = this.normalize(tag, origin));
    const key = tag + ':' + (origin || '');

    // Return immediately if cached
    if (this._cache.has(key)) {
      return this._cache.get(key)!;
    }

    // For queries or empty tags, return default immediately
    if (!tag || isQuery(tag)) {
      const value = of(this.defaultExt(tag, origin));
      this._cache.set(key, value);
      this.store.local.loadExt([...this._cache.keys()]);
      return value;
    }

    // For uncached exts, use batching mechanism
    const subject = new Subject<Ext>();
    const value = subject.asObservable().pipe(
      shareReplay(1),
    );
    this._cache.set(key, value);

    // Add to batch queue
    this._batchQueue.push({ key, tag, origin, subject });

    // Schedule batch processing if not already scheduled
    if (!this._batchTimer) {
      this._batchTimer = delay(() => this.processBatch(), EXT_BATCH_THROTTLE_MS);
    }

    // Set cache expiration
    const timer = delay(() => {
      this.cacheTimers.delete(timer);
      if (this._cache.get(key) === value) this._cache.delete(key);
    }, EXT_CACHE_MS);
    this.cacheTimers.add(timer);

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
