import { getUrl, resolveUrl } from '../util/http';

export interface Oembed {
  version: string,
  type: string,
  url: string,
  title?: string,
  thumbnail_url?: string,
  thumbnail_width?: number,
  thumbnail_height?: number,
  author_name?: string,
  author_url?: string,
  html?: string,
  width?: number,
  height?: number,
  cache_age?: string,
  provider_name?: string,
  provider_url?: string,
}

/**
 * Resolve relative URLs against the provider, or the requested URL.
 */
export function resolveOembed(oembed: Oembed, url: string) {
  if (!oembed) return oembed;
  const base = (oembed.provider_url && getUrl(oembed.provider_url) ? oembed.provider_url : undefined) || url;
  if (oembed.author_url) oembed.author_url = resolveUrl(oembed.author_url, base);
  if (oembed.thumbnail_url) oembed.thumbnail_url = resolveUrl(oembed.thumbnail_url, base);
  if (oembed.url) oembed.url = resolveUrl(oembed.url, base);
  return oembed;
}
