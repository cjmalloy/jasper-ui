import { Schema } from 'jtd';
import { isEqual } from 'lodash-es';
import { DateTime } from 'luxon';
import { hasPrefix, publicTag } from '../util/tag';
import { Cursor } from './tag';

export interface Ref extends Cursor {
  url: string;
  tags?: string[];
  title?: string;
  comment?: string;
  sources?: string[];
  alternateUrls?: string[];
  plugins?: Record<string, any>;
  metadata?: Metadata;
  published?: DateTime;
  created?: DateTime;
}

export const refSchema: Schema = {
  optionalProperties: {
    url: { type: 'string' },
    tags: { elements: { type: 'string' } },
    title: { type: 'string' },
    comment: { type: 'string' },
    sources: { elements: { type: 'string' } },
    alternateUrls: { elements: { type: 'string' } },
    plugins: {},
    published: { type: 'string' },
  }
};

export const refViewSchema: Schema = {
  optionalProperties: {
    url: { type: 'string' },
    origin: { type: 'string' },
    tags: { elements: { type: 'string' } },
    title: { type: 'string' },
    comment: { type: 'string' },
    sources: { elements: { type: 'string' } },
    alternateUrls: { elements: { type: 'string' } },
    plugins: {},
    metadata: {},
    published: { type: 'string' },
    modified: { type: 'string' },
    modifiedString: { type: 'string' },
    created: { type: 'string' },
  }
};

/**
 * Sent in response to websocket subscription.
 *
 * Only includes non-private tags, metadata, and plugins.
 */
export interface RefUpdates extends Cursor {
  url: string;
  tags?: string[];
  title?: string;
  comment?: string;
  sources?: string[];
  alternateUrls?: string[];
  plugins?: Record<string, any>;
  metadata?: MetadataUpdates;
  published?: DateTime;
  created?: DateTime;
}

export interface RefNode extends Ref {
  responses?: string[]
}

export interface Metadata {
  modified?: string;
  newResponse?: string;
  newReaction?: string;
  responses?: number;
  internalResponses?: number;
  /**
   * Plugin response counts from the same origin as this Ref.
   */
  plugins?: Record<string, number>;
  /**
   * Plugin response counts from all origins under the root origin.
   * Missing if the metadata was generated before remote counts were tracked.
   */
  remotePlugins?: Record<string, number>;
  userUrls?: string[];
  obsolete?: boolean;
}

/**
 * Sent in response to websocket subscription.
 *
 * Only includes non-private tags, metadata, and plugins.
 */
export interface MetadataUpdates {
  modified?: string;
  newResponse?: string;
  newReaction?: string;
  responses?: number;
  internalResponses?: number;
  plugins?: Record<string, number>;
  remotePlugins?: Record<string, number>;
  obsolete?: boolean;
}

export type Filter = 'obsolete';

type FilterObj = {
  [name in Filter]?: boolean | null;
};

export type RefFilter = FilterObj & {
  query?: string;
  nesting?: number,
  scheme?: string;
  userResponse?: string[];
  noUserResponse?: string[];
  url?: string;
  obsolete?: boolean | null;
  responses?: string;
  sources?: string;
  search?: string;
  /**
   * Keep Refs where the sort column is before, after or equal to the value:
   * `{sort column}/{before|after|equals}/{value}`.
   */
  filter?: string[];
};

export type RefPageArgs = RefFilter & {
  page?: number,
  size?: number,
  sort?: RefSort[],
};

export type RefSort = '' | 'rank' | 'rank,DESC' |
  'created' | 'created,ASC' | 'created,DESC' |
  'modified' | 'modified,ASC' | 'modified,DESC' |
  'published' | 'published,ASC' | 'published,DESC' |
  'url' | 'url,ASC' | 'url,DESC' |
  'obsolete' | 'obsolete,ASC' | 'obsolete,DESC' |
  'scheme' | 'scheme,ASC' | 'scheme,DESC' |
  'title' | 'title,ASC' | 'title,DESC' |
  'origin' | 'origin,ASC' | 'origin,DESC' |
  'origin:len' | 'origin:len,ASC' | 'origin:len,DESC' |
  'comment' | 'comment,ASC' | 'comment,DESC' |
  'tags:len' | 'tags:len,ASC' | 'tags:len,DESC' |
  'sources:len' | 'sources:len,ASC' | 'sources:len,DESC' |
  'alternateUrls:len' | 'alternateUrls:len,ASC' | 'alternateUrls:len,DESC' |
  `metadata->${string}` | `metadata->${string},ASC` | `metadata->${string},DESC` |
  `plugins->${string}` | `plugins->${string},ASC` | `plugins->${string},DESC` |
  `tags->${string}` | `tags->${string},ASC` | `tags->${string},DESC`;

export function mapRef(obj: any): Ref {
  obj.origin ||= '';
  obj.published &&= DateTime.fromISO(obj.published);
  obj.created &&= DateTime.fromISO(obj.created);
  obj.modifiedString = obj.modified;
  obj.modified &&= DateTime.fromISO(obj.modified);
  return obj;
}

export function mapRefOrNull(obj: any): Ref | null {
  if (!obj) return null;
  return mapRef(obj);
}

export function writeRef(ref: Ref): Ref {
  const result = { ...ref } as any;
  if (DateTime.isDateTime(ref.created)) result.created = ref.created.toUTC().toISO();
  if (DateTime.isDateTime(ref.published)) result.published = ref.published.toUTC().toISO();
  result.modified = result.modifiedString as any;
  delete result.upload;
  delete result.exists;
  delete result.metadata;
  delete result.modifiedString;
  // Added by graphing
  delete result.unloaded;
  delete result.notFound;
  delete result.index;
  delete result.x;
  delete result.y;
  delete result.vx;
  delete result.vy;
  delete result.fx;
  delete result.fy;
  return result;
}

export function writeEdit(ref: Ref): Ref {
  const result = writeRef(ref);
  delete result.origin;
  delete result.created;
  delete result.modified;
  // Empty form inputs are null, which the plugin schema rejects
  if (result.tags) result.tags = result.tags.filter(t => !!t);
  if (result.sources) result.sources = result.sources.filter(s => !!s);
  if (result.alternateUrls) result.alternateUrls = result.alternateUrls.filter(s => !!s);
  return result;
}

/**
 * Find URL in alts with file extension.
 */
export function findExtension(ending: string, ref?: Ref, repost?: Ref): Ref | undefined {
  if (!ref) return undefined;
  ending = ending.toLowerCase();
  if (repost?.url?.toLowerCase().endsWith(ending)) return repost;
  if (ref.url?.toLowerCase().endsWith(ending)) return ref;
  for (const s of ref.alternateUrls || []) {
    if (new URL(s).pathname.toLowerCase().endsWith(ending)) {
      return { url: s, origin: ref.origin };
    }
  }
  for (const s of repost?.alternateUrls || []) {
    if (new URL(s).pathname.toLowerCase().endsWith(ending)) {
      return { url: s, origin: repost!.origin };
    }
  }
  return undefined;
}

/**
 * Find URL in alts with file extension.
 */
export function findCache(ref?: Ref, repost?: Ref): Ref | undefined {
  if (!ref) return undefined;
  if (repost?.url?.startsWith('cache:')) return repost;
  if (ref.url?.startsWith('cache:')) return ref;
  for (const s of ref.alternateUrls || []) {
    if (s.startsWith('cache:')) {
      return { url: s, origin: ref.origin };
    }
  }
  for (const s of repost?.alternateUrls || []) {
    if (s.startsWith('cache:')) {
      return { url: s, origin: repost!.origin };
    }
  }
  return undefined;
}

export function isRef(a?: Ref, b?: Ref) {
  if (!a || !b) return false;
  return (a.origin === b.origin || !a.origin && !b.origin) &&
    a.url === b.url;
}

export function equalsRef(a?: Ref, b?: Ref) {
  if (!a || !b) return false;
  const compareTag = (t: string) => publicTag(t) && !hasPrefix(t, 'plugin/inbox') && !hasPrefix(t, 'plugin/outbox');
  return a.url === b.url &&
    a.title === b.title &&
    a.comment === b.comment &&
    !!a.published === !!b.published &&
    b.published && a.published && +a.published === +b.published &&
    isEqual(a.alternateUrls, b.alternateUrls) &&
    isEqual(a.sources, b.sources) &&
    isEqual(a.tags?.filter(compareTag), b.tags?.filter(compareTag)) &&
    isEqual(a.plugins, b.plugins);
}
