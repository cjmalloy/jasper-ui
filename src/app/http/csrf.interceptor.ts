import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { ConfigService } from '../service/config.service';

/**
 * Concurrent requests can each rotate the XSRF-TOKEN cookie, so a retry may also race.
 */
const MAX_CSRF_RETRIES = 3;

function getCsrfToken(): string {
  return document.cookie.split('; ').find(row => row.startsWith('XSRF-TOKEN='))?.split('=')?.[1] || '';
}

/**
 * Problem detail from a JSON body, which is a string when the response type is text.
 */
function problemDetail(error: any): string {
  if (typeof error === 'string') {
    try {
      return JSON.parse(error)?.detail || '';
    } catch {
      return '';
    }
  }
  return error?.detail || '';
}

export const csrfInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') {
    return next(request);
  }
  const withCredentials = environment.dev || inject(ConfigService).electron || location.hostname === 'localhost';
  const send = (attempt: number): ReturnType<typeof next> => {
    const token = getCsrfToken();
    return next(request.clone({
      headers: request.headers.set('X-XSRF-TOKEN', token),
      withCredentials,
    })).pipe(
      catchError(err => {
        // Concurrent requests can each set a new XSRF-TOKEN cookie, so the
        // cookie may change after the header was read. The 403 body is not always
        // readable (e.g. large uploads), so also retry if the cookie changed.
        const csrf = token !== getCsrfToken() || /CSRF token/i.test(problemDetail(err.error));
        if (!err.status && attempt === 0 || err.status === 403 && csrf && attempt < MAX_CSRF_RETRIES) {
          console.warn('Retrying forbidden request with fresh CSRF token');
          return send(attempt + 1);
        }
        return throwError(() => err);
      }),
    );
  };
  return send(0);
};
