import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable, signal, WritableSignal } from '@angular/core';
import * as Handlebars from 'handlebars/dist/cjs/handlebars';
import { catchError, Observable, of, switchMap, timer } from 'rxjs';
import { params } from '../../util/http';
import { ConfigService } from '../config.service';
import { LoginService } from '../login.service';

export interface FnOptions {
  method?: string;
  params?: Record<string, any> | HttpParams;
  body?: any;
  /** Response is plain text instead of JSON. */
  text?: boolean;
}

/** Levels of nested `fn` helper calls without a `delay` before warning. */
export const FN_RECURSION_WARNING = 100;
const FN_CACHE_SIZE = 1000;
/** Failed results are retried on the next render after this many ms. */
const FN_RETRY_MS = 30_000;

interface FnResult {
  /** Response text, undefined while loading, null on error. */
  text: WritableSignal<string | null | undefined>;
  template?: HandlebarsTemplateDelegate;
}

/**
 * Server functions at /api/v1/fn/{path}, enabled by the fn/{path} Template.
 */
@Injectable({
  providedIn: 'root'
})
export class FnService {
  private http = inject(HttpClient);
  private config = inject(ConfigService);
  private login = inject(LoginService);

  constructor() {
    const fn = this;
    Handlebars.registerHelper('fn', function(this: any, path: string, options: Handlebars.HelperOptions) {
      return fn.helper(this, path, options);
    });
  }

  run<T = any>(template: string, options: FnOptions = {}): Observable<T> {
    return this.http.request(options.method || 'GET', this.config.api + '/api/v1/fn/' + template.replace(/^fn\//, ''), {
      params: options.params instanceof HttpParams ? options.params : params(options.params),
      body: options.body,
      responseType: options.text ? 'text' : 'json',
    }).pipe(
      catchError(err => this.login.handleHttpError(err)),
    ) as Observable<T>;
  }

  private cache = new Map<string, FnResult>();

  /**
   * Handlebars helper that GETs a server function and renders the returned
   * HTML or Markdown (itself a Handlebars template with the same context).
   * The block contents are rendered as a placeholder while loading or on error.
   * Hash params are sent as query params, except `delay` (ms) which waits
   * before making the request.
   *
   * `{{#fn 'chat/calling' url=ref.url}}Loading...{{/fn}}`
   */
  private helper(context: any, path: string, options: Handlebars.HelperOptions) {
    const placeholder = () => new Handlebars.SafeString(options.fn?.(context) ?? '');
    if (!path || typeof path !== 'string') return placeholder();
    const data = options.data || {};
    const depth: number = data.fnDepth || 0;
    const { delay, ...params } = options.hash || {};
    const ms = Number(delay) || 0;
    const undelayed = ms > 0 ? 0 : (data.fnUndelayed || 0) + 1;
    const key = JSON.stringify([depth, path, ms, params]);
    let result = this.cache.get(key);
    if (!result) {
      if (undelayed === FN_RECURSION_WARNING) {
        console.warn(`fn helper: ${FN_RECURSION_WARNING} nested calls to ${path} without a delay`);
      }
      if (this.cache.size >= FN_CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
      const text = signal<string | null | undefined>(undefined);
      result = { text };
      this.cache.set(key, result);
      const entry = result;
      // Keep empty strings and zeros, which params() would drop
      const query = Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== null)
        .reduce((p, [k, v]) => p.append(k, String(v)), new HttpParams());
      timer(ms).pipe(
        switchMap(() => this.run<string>(path, { params: query, text: true })),
        catchError(() => {
          setTimeout(() => {
            if (this.cache.get(key) === entry) this.cache.delete(key);
          }, FN_RETRY_MS);
          return of(null);
        }),
      ).subscribe(value => text.set(value));
    }
    const text = result.text();
    if (text === undefined || text === null) return placeholder();
    try {
      result.template ||= Handlebars.compile(text);
      const frame = Handlebars.createFrame(data);
      frame.fnDepth = depth + 1;
      frame.fnUndelayed = undelayed;
      return new Handlebars.SafeString(result.template(context, { data: frame }));
    } catch (e) {
      console.warn('fn helper: could not render', path, e);
      return placeholder();
    }
  }
}
