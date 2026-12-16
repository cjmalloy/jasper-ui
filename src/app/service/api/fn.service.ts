import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, EMPTY, Observable, throwError } from 'rxjs';
import { Ref } from '../../model/ref';
import { Tag } from '../../model/tag';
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
}

/**
 * Server functions at /api/v1/fn/{path}, enabled by the fn/{path} Template.
 * Fire the event `post:fn/{path}` to POST to a function. The event Ref or
 * entity is passed to the function the same way as {@link FnService.post}.
 */
@Injectable({
  providedIn: 'root'
})
export class FnService {
  private http = inject(HttpClient);
  private config = inject(ConfigService);
  private login = inject(LoginService);
  private store = inject(Store);

  constructor() {
    this.store.eventBus.events.subscribe(event => {
      if (!event.event.startsWith('post:fn/')) return;
      this.post(event.event.substring('post:'.length), event.ref || event.entity).pipe(
        // The server responds 403 (404 on older servers) without the Template
        catchError(err => err.status === 403 || err.status === 404 ? EMPTY : throwError(() => err)),
      ).subscribe();
    });
  }

  /**
   * POST to a function. A Ref is passed in the url and refOrigin query params,
   * and an Ext, User, Plugin or Template in the type, tag and tagOrigin query params.
   */
  post<T = any>(template: string, entity?: Ref | Tag): Observable<T> {
    return this.run<T>(template, { method: 'POST', params: fnParams(entity) });
  }

  run<T = any>(template: string, options: FnOptions = {}): Observable<T> {
    return this.http.request(options.method || 'GET', this.config.api + '/api/v1/fn/' + template.replace(/^fn\//, ''), {
      params: params(options.params),
      body: options.body,
      responseType: options.text ? 'text' : 'json',
    }).pipe(
      catchError(err => this.login.handleHttpError(err)),
    ) as Observable<T>;
  }
}

export function fnParams(entity?: Ref | Tag) {
  if (!entity) return undefined;
  if ('url' in entity) return { url: entity.url, refOrigin: entity.origin };
  return { type: entity.type, tag: entity.tag, tagOrigin: entity.origin };
}
