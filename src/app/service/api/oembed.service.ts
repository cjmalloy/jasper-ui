import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { Oembed } from '../../model/oembed';
import { getUrl, resolveUrl } from '../../util/http';
import { FnService } from './fn.service';

/**
 * Wraps the fn/oembed server function.
 */
@Injectable({
  providedIn: 'root'
})
export class OEmbedService {
  private fn = inject(FnService);

  get(url: string, theme?: string, maxwidth?: number, maxheight?: number): Observable<Oembed> {
    return this.fn.run<Oembed>('fn/oembed', { params: { url, theme, maxwidth, maxheight }, cache: true }).pipe(
      map(oembed => resolve(oembed, url)),
    );
  }
}

function resolve(oembed: Oembed, url: string) {
  if (!oembed) return oembed;
  const base = (oembed.provider_url && getUrl(oembed.provider_url) ? oembed.provider_url : undefined) || url;
  return {
    ...oembed,
    author_url: oembed.author_url && resolveUrl(oembed.author_url, base),
    thumbnail_url: oembed.thumbnail_url && resolveUrl(oembed.thumbnail_url, base),
    url: oembed.url && resolveUrl(oembed.url, base),
  };
}
