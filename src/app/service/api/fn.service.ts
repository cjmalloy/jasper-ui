import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, Observable, of, throwError } from 'rxjs';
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
 */
@Injectable({
  providedIn: 'root'
})
export class FnService {
  private http = inject(HttpClient);
  private config = inject(ConfigService);
  private login = inject(LoginService);

  run<T = any>(template: string, options: FnOptions = {}): Observable<T> {
    return this.http.request(options.method || 'GET', this.config.api + '/api/v1/fn/' + template.replace(/^fn\//, ''), {
      params: params(options.params),
      body: options.body,
      responseType: options.text ? 'text' : 'json',
    }).pipe(
      catchError(err => this.login.handleHttpError(err)),
    ) as Observable<T>;
  }

  /**
   * POST to a function, ignored if the server does not have the fn/{path} Template.
   */
  post$(template: string, params?: Record<string, any>) {
    return this.run(template, { method: 'POST', params }).pipe(
      // The server responds 403 (404 on older servers) without the Template
      catchError(err => err.status === 403 || err.status === 404 ? of(null) : throwError(() => err)),
    );
  }
}
