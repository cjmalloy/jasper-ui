import { HttpErrorResponse, HttpParameterCodec, HttpParams } from '@angular/common/http';
import { flatten, isArray, isObject } from 'lodash-es';
import { DateTime } from 'luxon';
import { Problem } from '../model/problem';
import { banlistConfig } from '../mods/system/banlist';

export class HttpUrlEncodingCodec implements HttpParameterCodec {
  encodeKey(k: string): string { return encodeURIComponent(k); }
  encodeValue(v: string): string { return encodeURIComponent(v); }
  decodeKey(k: string): string { return decodeURIComponent(k); }
  decodeValue(v: string) { return decodeURIComponent(v); }
}

const encoder = new HttpUrlEncodingCodec();

/**
 * Jsonify object.
 */
export function writeObj(obj?: Record<string, any>): Record<string, any> | undefined {
  if (!obj) return undefined;
  if (!isObject(obj)) return obj;
  const result: Record<string, any> = {};
  for (const k in obj) {
    // @ts-ignore
    let v = obj[k];
    if (DateTime.isDateTime(v)) v = v.toUTC().toISO();
    if ((v || v === false) && !emptyObject(v)) {
      result[k] = (isObject(v) && !isArray(v))  ? writeObj(v) : v;
    }
  }
  if (emptyObject(result)) return undefined;
  return result;
}

/**
 * Jsonify object and set missing fields to null to remove during merge.
 */
export function patchObj(obj?: Record<string, any>): Record<string, any> | null {
  if (!obj) return {};
  if (!isObject(obj)) return obj;
  const result: Record<string, any> = {};
  for (const k in obj) {
    // @ts-ignore
    let v = obj[k];
    if (DateTime.isDateTime(v)) v = v.toUTC().toISO();
    if ((v || v === false) && !emptyObject(v)) {
      result[k] = v;
    } else {
      result[k] = null;
    }
  }
  if (emptyObject(result)) return null;
  return result;
}

export function emptyObject(obj: any) {
  return obj &&
    Object.keys(obj).length === 0 &&
    Object.getPrototypeOf(obj) === Object.prototype;
}

/**
 * Format all non-empty properties for HTTP Query params.
 */
export function params(obj?: Record<string, any>): Record<string, any> | undefined {
  if (!obj) return undefined;
  let params = new HttpParams({ encoder });
  obj = writeObj(obj);
  for (const k in obj) {
    if (isArray(obj[k])) {
      for (const i in obj[k]) {
        params = params.append(k, obj[k][i]);
      }
    } else {
      params = params.append(k, obj[k]);
    }
  }
  return params;
}

export function printError(res: HttpErrorResponse): string[] {
  let result = [];
  if (typeof res.error === 'string') {
    const text = res.error.trim();
    if (text.startsWith('{')) {
      try {
        return printError({ ...res, message: res.message, error: JSON.parse(text) } as HttpErrorResponse);
      } catch {}
    }
    if (text.startsWith('<')) return [res.message];
  }
  const problem = res.error as Problem;
  if (problem?.fieldErrors) {
    for (const fe of problem.fieldErrors) {
      result.push(`Error: ${fe.objectName} ${fe.field} ${fe.message}`);
    }
    return result;
  }
  if (problem?.violations) {
    for (const v of problem.violations) {
      result.push(`Error: ${v.field} ${v.message}`);
    }
    return result;
  }
  if (typeof res.error === 'string' && res.error.trim()) return [res.error];
  return [problem?.detail || res.message];
}

export function fixUrl(url: string, banlist: typeof banlistConfig) {
  url = (url || '').trim();
  if (url.startsWith('<a')) {
    url = url.substring(url.toLowerCase().indexOf('href="') + 'href="'.length)
    return url.substring(0, url.indexOf('"'));
  }
  if (url.startsWith('<iframe')) {
    url = url.substring(url.toLowerCase().indexOf('src="') + 'src="'.length);
    return url.substring(0, url.indexOf('"'));
  }
  for (const prefix in banlist.config?.expandShorteners || []) {
    if (url.startsWith(prefix)) {
      url = banlist.config!.expandShorteners[prefix] + url.substring(prefix.length);
      const search = url.lastIndexOf('?');
      if (search != url.indexOf('?')) {
        url = url.substring(0, search) + '&' + url.substring(search + 1);
      }
    }
  }
  if (isTracking(url, banlist)) {
    if (url.startsWith('https://www.youtube.com/') || url.startsWith('https://music.youtube.com/')) {
      url = stripParams(url, youtubeTrackers);
    } else if (url.includes('?')) {
      url = url.substring(0, url.indexOf('?'));
    }
  }
  if (isShortener(url, banlist)) {
    throw 'Banned URL';
  }
  return url;
}

const youtubeTrackers = ['si', 'pp', 'feature', 'ab_channel', 'embeds_referring_euri', 'embeds_referring_origin', 'source_ve_path'];

/**
 * Remove the given query params from a URL, leaving everything else untouched.
 */
export function stripParams(url: string, keys: string[]) {
  const q = url.indexOf('?');
  const h = url.indexOf('#');
  if (q === -1 || (h !== -1 && h < q)) return url;
  const base = url.substring(0, q);
  const query = url.substring(q + 1, h === -1 ? undefined : h);
  const hash = h === -1 ? '' : url.substring(h);
  const kept = query.split('&').filter(p => {
    if (!p) return false;
    const eq = p.indexOf('=');
    const key = eq === -1 ? p : p.substring(0, eq);
    return !keys.includes(key.toLowerCase());
  });
  return base + (kept.length ? '?' + kept.join('&') : '') + hash;
}

export function isShortener(url: string, banlist: typeof banlistConfig) {
  url = url.toLowerCase();
  for (const frag of banlist.config?.bannedUrls || []) {
    if (url.includes(frag)) return true;
  }
  return false;
}

export function isTracking(url: string, banlist: typeof banlistConfig) {
  if (!url.includes('?')) return false;
  url = url.toLowerCase();
  for (const frag of banlist.config?.stripTrackers || []) {
    if (url.includes(frag)) return true;
  }
  return false;
}

export function getSearchParams(url: string) {
  try {
    return new URL(url).searchParams;
  } catch {
    try {
      return new URL('http://example.com/' + url).searchParams;
    } catch {
      return new URLSearchParams();
    }
  }
}

export function parseParams(url: string): any {
  const params: any = {};
  const p = getSearchParams(url);
  for (const key of p.keys()) {
    params[key] = p.getAll(key).length > 1 ? p.getAll(key) : p.get(key)
  }
  return params;
}

/** Minimal per-value encoding for bookmark params. Only encodes %, &, # */
function encodeBookmarkValue(v: string): string {
  return v.replace(/%/g, '%25').replace(/&/g, '%26').replace(/#/g, '%23');
}

/**
 * Extract only sort/filter/search from a URL or query string, re-encode them
 * with minimal encoding, and return the resulting query string.
 * All other query params are stripped.
 */
export function encodeBookmarkParams(url: string): string;
/**
 * Build a bookmark query string from a params record.
 * Multi-value keys (arrays) produce repeated key=value pairs.
 * All values use minimal encoding (only %, &, # are encoded).
 */
export function encodeBookmarkParams(params: Record<string, string | string[]>): string;
export function encodeBookmarkParams(input: string | Record<string, string | string[]>): string {
  if (typeof input === 'string') {
    // Extract query string from full URL if present
    const qIdx = input.indexOf('?');
    const qs = qIdx !== -1 ? input.substring(qIdx + 1) : input;
    const parsed = parseBookmarkParams(qs);
    const p: Record<string, string | string[]> = {};
    if (parsed['sort']) p['sort'] = parsed['sort'];
    if (parsed['filter']) p['filter'] = parsed['filter'];
    if (parsed['search']) p['search'] = parsed['search'];
    if (parsed['view']) p['view'] = parsed['view'];
    return encodeBookmarkParams(p);
  }
  const pairs: string[] = [];
  for (const key of Object.keys(input)) {
    const values = Array.isArray(input[key]) ? input[key] as string[] : [input[key] as string];
    for (const v of values) {
      if (v) pairs.push(`${key}=${encodeBookmarkValue(v)}`);
    }
  }
  return pairs.join('&');
}

/**
 * Parse a bookmark query string without treating '+' as a space.
 * Uses decodeURIComponent so '%2B' decodes to '+' and a literal '+' stays '+'.
 * Only URL values (e.g. sources/responses filters) and search text use
 * percent-encoding; tag-based values keep '+' readable as a tag-prefix character.
 */
export function parseBookmarkParams(qs: string): any {
  const params: any = {};
  const qIdx = qs.indexOf('?');
  // Strip path/host if this looks like a full URL (a '?' is present but no '=' appears before it)
  const isFullUrl = qIdx !== -1 && !qs.substring(0, qIdx).includes('=');
  const raw = isFullUrl ? qs.substring(qIdx + 1) : qs;
  if (!raw) return params;
  for (const pair of raw.split('&')) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    const key = decodeURIComponent(pair.substring(0, eqIdx));
    const val = decodeURIComponent(pair.substring(eqIdx + 1));
    if (key in params) {
      params[key] = Array.isArray(params[key]) ? [...params[key], val] : [params[key], val];
    } else {
      params[key] = val;
    }
  }
  return params;
}

export function getArray(value?: string | string[] | undefined | null) {
  if (!value) return undefined;
  return flatten([value]);
}

export function getUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch (e) {}
  return null;
}

export function resolveUrl(url: string, base?: string): string {
  if (!url || !base || getUrl(url)) return url;
  try {
    return new URL(url, base).href;
  } catch {
    return url;
  }
}

export function getHost(url: string): string | null {
  const parsed = getUrl(url);
  if (!parsed) return null;
  return parsed.host;
}

export function getScheme(url: string) {
  const parsed = getUrl(url);
  if (!parsed) return undefined;
  return parsed.protocol;
}

export function parts(url: string) {
  const parts = new URL('http://test.com/' + url);
  return [parts.pathname, parts.search, parts.hash];
}

export function getPath(url: string): string | null {
  if (!url) return '';
  if ((''+url).startsWith('/')) {
    if (url.includes('#')) url = url.substring(0, url.indexOf('#'));
    if (url.includes('?')) url = url.substring(0, url.indexOf('?'));
    return url;
  }
  const parsed = getUrl(url);
  if (!parsed) return '';
  return parsed.pathname;
}

export function getExtension(url: string): string | null {
  const parsed = getUrl(url);
  if (!parsed) return null;
  if (!parsed.pathname.includes('.')) return null;
  return parsed.pathname.substring(parsed.pathname.lastIndexOf('.')).toLowerCase();
}

export function getTitleFromFilename(url?: string | null): string | null {
  if (!url?.includes('/')) return null;
  const path = getPath(url);
  if (!path) return null;
  const segments = path.split('/').filter(s => !!s);
  if (!segments.length) return null;
  let filename = segments[segments.length - 1];
  try {
    filename = decodeURIComponent(filename);
  } catch (e) { }
  return filename?.trim() || null;
}

export function sanitizePath(value: string) {
  if (!value) return '';
  return encodeURIComponent(value.trim().split('\n', 1)[0].trim()
    .replace(/[/]/g, ' ')
    .replace(/[?%;]/g, '')
  );
}
