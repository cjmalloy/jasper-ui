import { inject, Injectable } from '@angular/core';
import { map, Observable, of } from 'rxjs';
import { Oembed } from '../model/oembed';
import { getUrl, resolveUrl } from '../util/http';
import { AdminService } from './admin.service';
import { FnService } from './api/fn.service';

@Injectable({
  providedIn: 'root'
})
export class OEmbedService {
  private admin = inject(AdminService);
  private fn = inject(FnService);

  get(url: string, theme?: string, maxwidth?: number, maxheight?: number): Observable<Oembed | null> {
    if (!url || !this.admin.getTemplate('fn/oembed')) return of(null);
    return this.fn.run<Oembed>('fn/oembed', {
      params: {
        url,
        theme,
        maxwidth,
        maxheight,
      },
    }).pipe(
      map(oembed => {
        if (!oembed) return oembed;
        const base = (oembed.provider_url && getUrl(oembed.provider_url) ? oembed.provider_url : undefined) || url;
        if (oembed.author_url) oembed.author_url = resolveUrl(oembed.author_url, base);
        if (oembed.thumbnail_url) oembed.thumbnail_url = resolveUrl(oembed.thumbnail_url, base);
        if (oembed.url) oembed.url = resolveUrl(oembed.url, base);
        return oembed;
      }),
    );
  }
}
