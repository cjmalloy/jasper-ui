import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, EMPTY, map, Observable, throwError } from 'rxjs';
import { Oembed } from '../../model/oembed';
import { Store } from '../../store/store';
import { getUrl, params, resolveUrl } from '../../util/http';
import { ConfigService } from '../config.service';
import { LoginService } from '../login.service';

@Injectable({
  providedIn: 'root'
})
export class OEmbedService {
  private http = inject(HttpClient);
  private config = inject(ConfigService);
  private login = inject(LoginService);
  private store = inject(Store);


  constructor() {
    const store = this.store;

    store.eventBus.events.subscribe(event => {
      if (event.event === '+plugin/oembed:defaults' || event.event === '*:defaults') {
        this.defaults().pipe(
          // The fn/oembed/defaults Template is optional, and without it the server responds 403
          catchError(err => err.status === 403 || err.status === 404 ? EMPTY : throwError(() => err)),
        ).subscribe();
      }
    });
  }

  private get base() {
    return this.config.api + '/api/v1/fn/oembed';
  }

  get(url: string, theme?: string, maxwidth?: number, maxheight?: number): Observable<Oembed> {
    return this.http.get(this.base, {
      params: params({
        url,
        theme,
        maxwidth,
        maxheight,
      }),
    }).pipe(
      map(t => {
        const oembed = t as Oembed;
        if (!oembed) return oembed;
        const base = (oembed.provider_url && getUrl(oembed.provider_url) ? oembed.provider_url : undefined) || url;
        if (oembed.author_url) oembed.author_url = resolveUrl(oembed.author_url, base);
        if (oembed.thumbnail_url) oembed.thumbnail_url = resolveUrl(oembed.thumbnail_url, base);
        if (oembed.url) oembed.url = resolveUrl(oembed.url, base);
        return oembed;
      }),
      catchError(err => this.login.handleHttpError(err)),
    );
  }

  defaults(): Observable<void> {
    return this.http.post<void>(this.base + '/defaults', null).pipe(
      catchError(err => this.login.handleHttpError(err)),
    );
  }
}
