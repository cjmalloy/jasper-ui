import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, EMPTY, Observable, shareReplay, throwError } from 'rxjs';
import { Store } from '../../store/store';
import { params } from '../../util/http';
import { ConfigService } from '../config.service';
import { LoginService } from '../login.service';

export interface FnOptions {
  method?: 'GET' | 'POST';
  params?: Record<string, any>;
  body?: any;
  /** Response is plain text instead of JSON. */
  text?: boolean;
  /** Keep the response for identical calls. */
  cache?: boolean;
}

/**
 * Server functions at /api/v1/fn/{path}, enabled by the fn/{path} Template.
 * Fire the event `post:fn/{path}` to POST to a function.
 */
@Injectable({
  providedIn: 'root'
})
export class FnService {
  private http = inject(HttpClient);
  private config = inject(ConfigService);
  private login = inject(LoginService);
  private store = inject(Store);

  private cache = new Map<string, Observable<any>>();

  constructor() {
    this.store.eventBus.events.subscribe(event => {
      if (!event.event.startsWith('post:fn/')) return;
      this.run(event.event.substring('post:'.length), { method: 'POST' }).pipe(
        // The server responds 403 (404 on older servers) without the Template
        catchError(err => err.status === 403 || err.status === 404 ? EMPTY : throwError(() => err)),
      ).subscribe();
    });
  }

  run<T = any>(template: string, options: FnOptions = {}): Observable<T> {
    const url = this.config.api + '/api/v1/fn/' + template.replace(/^fn\//, '');
    const key = options.cache ? JSON.stringify([url, options]) : '';
    if (key && this.cache.has(key)) return this.cache.get(key)!;
    let request = this.http.request(options.method || 'GET', url, {
      params: params(options.params),
      body: options.body,
      responseType: options.text ? 'text' : 'json',
    }).pipe(
      catchError(err => {
        if (key) this.cache.delete(key);
        return this.login.handleHttpError(err);
      }),
    ) as Observable<T>;
    if (key) {
      request = request.pipe(shareReplay(1));
      this.cache.set(key, request);
    }
    return request;
  }
}
