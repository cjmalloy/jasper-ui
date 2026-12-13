import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, defaultIfEmpty, defer, EMPTY, last, map, Observable, of, shareReplay, Subject, switchMap, throwError } from 'rxjs';
import { Oembed } from '../../model/oembed';
import { mapRef, Ref } from '../../model/ref';
import { Store } from '../../store/store';
import { getUrl, params, resolveUrl } from '../../util/http';
import { AdminService } from '../admin.service';
import { ConfigService } from '../config.service';
import { LoginService } from '../login.service';

/**
 * Server functions. The server only runs fn/{tag} when the fn/{tag}
 * Template is installed, so requests are skipped without it.
 */
@Injectable({
  providedIn: 'root'
})
export class FnService {
  private http = inject(HttpClient);
  private config = inject(ConfigService);
  private login = inject(LoginService);
  private store = inject(Store);
  private admin = inject(AdminService);

  private oembeds = new Map<string, Observable<Oembed | null>>();
  private oembedQueue: (() => void)[] = [];

  constructor() {
    this.store.eventBus.events.subscribe(event => {
      if (event.event === '+plugin/oembed:defaults' || event.event === '*:defaults') {
        this.oembedDefaults().pipe(
          // Older servers respond 404 instead of 403 without the Template
          catchError(err => err.status === 403 || err.status === 404 ? EMPTY : throwError(() => err)),
        ).subscribe();
      }
    });
  }

  private get base() {
    return this.config.api + '/api/v1/fn/';
  }

  /**
   * Path of the server function for the fn/{path} Template.
   */
  private path(template: string) {
    return template.replace(/^fn\//, '');
  }

  /**
   * Is the fn/{path} Template that enables a server function installed?
   */
  has(template: string) {
    return !!this.admin.getTemplate('fn/' + this.path(template));
  }

  /**
   * Emits {@link has} once any mod reload has finished, so a reload does not hide an installed function.
   */
  has$(template: string): Observable<boolean> {
    return defer(() => this.admin.loading() ? this.admin.ready$.pipe(last(null, null), catchError(() => of(null))) : of(null)).pipe(
      map(() => this.has(template)),
    );
  }

  /**
   * Completes without a request when the Template is not installed.
   */
  private call<T>(template: string, request: (url: string) => Observable<T>): Observable<T> {
    return this.has$(template).pipe(
      switchMap(enabled => !enabled ? EMPTY : request(this.base + this.path(template)).pipe(
        catchError(err => this.login.handleHttpError(err)),
      )),
    );
  }

  /**
   * GET the server function. Completes without a request when the Template is not installed.
   */
  get<T>(template: string, query?: Record<string, any>): Observable<T> {
    return this.call(template, url => this.http.get<T>(url, { params: params(query) }));
  }

  /**
   * GET the server function as text. Completes without a request when the Template is not installed.
   */
  getText(template: string, query?: Record<string, any>): Observable<string> {
    return this.call(template, url => this.http.get(url, { params: params(query), responseType: 'text' }));
  }

  /**
   * POST to the server function. Completes without a request when the Template is not installed.
   */
  post<T>(template: string, body: any = null): Observable<T> {
    return this.call(template, url => this.http.post<T>(url, body));
  }

  /**
   * Completes without a value when the fn/scrape/web Template is not installed.
   */
  scrapeWeb(url: string): Observable<Ref> {
    return this.get<Ref>('fn/scrape/web', { url }).pipe(
      map(ref => {
        if (!ref) {
          throw 'Web scrape failed';
        }
        return ref;
      }),
      map(mapRef),
    );
  }

  /**
   * Emits undefined when the fn/scrape/rss Template is not installed.
   */
  scrapeRss(url: string): Observable<string | undefined> {
    return this.getText('fn/scrape/rss', { url }).pipe(
      defaultIfEmpty(undefined),
    );
  }

  /**
   * Emits null when the fn/oembed Template is not installed or the request fails.
   * Requests are sent one at a time, and results are kept when the fn/oembed Template sets cache.
   */
  oembed(url: string, theme?: string, maxwidth?: number, maxheight?: number): Observable<Oembed | null> {
    return this.has$('fn/oembed').pipe(
      switchMap(enabled => enabled ? this.queueOembed(url, theme, maxwidth, maxheight) : of(null)),
    );
  }

  private queueOembed(url: string, theme?: string, maxwidth?: number, maxheight?: number) {
    const key = `${url}-${theme}-${maxwidth}-${maxheight}`;
    if (!this.oembeds.has(key)) {
      const result = new Subject<Oembed | null>();
      this.oembeds.set(key, result.pipe(shareReplay(1)));
      this.oembedQueue.push(() => this.get<Oembed>('fn/oembed', { url, theme, maxwidth, maxheight }).pipe(
        map(oembed => resolveOembed(oembed, url)),
        defaultIfEmpty(null),
        catchError(() => of(null)),
      ).subscribe(oembed => {
        if (!this.admin.getTemplate('fn/oembed')?.config?.cache) this.oembeds.delete(key);
        result.next(oembed);
        result.complete();
        this.oembedQueue.shift();
        if (this.oembedQueue.length) this.oembedQueue[0]!();
      }));
      if (this.oembedQueue.length === 1) this.oembedQueue[0]!();
    }
    return this.oembeds.get(key)!;
  }

  /**
   * Completes without a request when the fn/oembed/defaults Template is not installed.
   */
  oembedDefaults(): Observable<void> {
    return this.post<void>('fn/oembed/defaults');
  }
}

function resolveOembed(oembed: Oembed, url: string) {
  if (!oembed) return oembed;
  const base = (oembed.provider_url && getUrl(oembed.provider_url) ? oembed.provider_url : undefined) || url;
  if (oembed.author_url) oembed.author_url = resolveUrl(oembed.author_url, base);
  if (oembed.thumbnail_url) oembed.thumbnail_url = resolveUrl(oembed.thumbnail_url, base);
  if (oembed.url) oembed.url = resolveUrl(oembed.url, base);
  return oembed;
}
