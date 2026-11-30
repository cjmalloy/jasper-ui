import { filter, find, flatMap, isArray, pickBy, uniq, without } from 'lodash-es';
import { Ref } from '../model/ref';
import { User } from '../model/user';

export function qualifyTags(tags: string[] | undefined, origin: string | undefined): string[] | undefined {
  if (!tags) return undefined;
  if (!origin) return tags;
  return tags.map(t => t + origin);
}

export function decompose(tag: string): [string, string] {
  if (!tag) return ['', ''];
  const index = tag.indexOf('@');
  if (index === -1) return [tag, ''];
  return [tag.substring(0, index), tag.substring(index)];
}

export function level(tag?: string) {
  return (tag?.match(/\//g)?.length || 0) + 1;
}

export function captures(selector: string, target: string): boolean {
  const [sTag, sOrigin] = decompose(selector);
  const [tTag, tOrigin] = decompose(target);
  if (sTag && !expandedTagsInclude(tTag, sTag)) return false;
  return sOrigin === '@*' || sOrigin === tOrigin;
}

export function capturesAny(selectors: string[] | undefined, target: string[] | undefined): string | undefined {
  if (!selectors || !target) return undefined;
  if (!selectors.length || !target.length) return undefined;
  for (const s of selectors) {
    for (const t of target) {
      if (captures(s, t)) return s;
    }
  }
  return undefined;
}

export function addHierarchicalTags(tag: string | undefined): string[]  {
  if (!tag) return [];
  const result = [tag];
  while (tag.includes('/')) {
    result.push(tag = tag.substring(0, tag.lastIndexOf('/')));
  }
  return result;
}

export function addAllHierarchicalTags(tags: string[] | undefined): string[]   {
  if (!tags || !tags.length) return [];
  return flatMap(tags, t => addHierarchicalTags(t))
}

export function getLargestPrefix(a?: string, b?: string) {
  for (const p of addHierarchicalTags(a)) {
    if (hasPrefix(b, p)) return p;
  }
  return '';
}

export function getStrictPrefix(a: string, b: string) {
  return getLargestPrefix(parentTag(a), parentTag(b));
}

export function hasDownwardsTag(tag: string | undefined, ref: Ref | string[] | undefined): boolean {
  if (!tag) return false;
  if (hasTag(tag, ref)) return true;
  if (privateTag(tag) && hasTag('+' + setPublic(tag), ref)) return true;
  return hasTag(setPublic(tag), ref);
}

export function hasTag(tag: string | undefined, ref: Ref | string[] | undefined): boolean {
  if (!tag) return false;
  if (tag.startsWith('-')) return !hasTag(tag.substring(1), ref);
  const tags = isArray(ref) ? ref : ref?.tags;
  if (!tags) return false;
  const not = tag.startsWith('!');
  if (not) tag = tag.substring(1);
  return !!find(tags, t => expandedTagsInclude(t, tag)) !== not;
}

/**
 * Secrets are tagged with `+plugin/secret` or `_plugin/secret`, or a child tag.
 */
export function isSecret(ref: Ref | string[] | undefined) {
  return hasTag('+plugin/secret', ref) || hasTag('_plugin/secret', ref);
}

/**
 * Secrets must never be public, so drop the public tag from them.
 */
export function notPublicSecret(tags: string[]) {
  return isSecret(tags) ? without(tags, 'public') : tags;
}

/**
 * Keep only plugin data for tags present on the Ref. Plugin data is kept
 * when the Ref has the plugin tag or any of its child tags.
 */
export function pickPlugins(plugins: Record<string, any> | undefined, tags: string[] | undefined): Record<string, any> {
  return pickBy(plugins, (_, tag) => hasTag(tag, tags || []));
}

/**
 * Like hasTag, but supports simple queries using : (and), | (or),
 * ! (not) and () (groups).
 */
export function hasQuery(query: string | undefined, ref: Ref | string[] | undefined): boolean {
  if (!query) return false;
  const split = (q: string, op: string) => {
    const result: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < q.length; i++) {
      if (q[i] === '(') depth++;
      if (q[i] === ')') depth--;
      if (!depth && q[i] === op) {
        result.push(q.substring(start, i));
        start = i + 1;
      }
    }
    result.push(q.substring(start));
    return result.map(s => s.trim());
  };
  const term = (t: string): boolean => {
    if (t.startsWith('!(') && t.endsWith(')')) return !hasQuery(t.substring(2, t.length - 1), ref);
    if (t.startsWith('(') && t.endsWith(')')) return hasQuery(t.substring(1, t.length - 1), ref);
    return hasTag(t, ref);
  };
  return !!split(query, '|').find(or => !split(or, ':').find(and => !term(and)));
}

export function addTags(ref: Ref, ...tags: string[]) {
  ref.tags ||= [];
  ref.tags = uniq([...ref.tags, ...tags]);
  return ref;
}

export function test(query: string, ref: Ref | string[] | undefined) {
  if (!query) return false;
  const tags = isArray(ref) ? ref : ref?.tags;
  if (!tags) return false;
  if (query.includes('(') || query.includes(':') && query.includes('|')) {
    // TODO: Parse query
    console.error('Query parsing not implemented.');
    return false;
  }
  if (query.includes('|')) {
    return query.split('|').find(s => tags.find(t => expandedTagsInclude(s, t)));
  }
  if (query.includes(':')) {
    return !query.split(':').find(s => !tags.find(t => captures(s, t)));
  }
  return tags.find(t => captures(query, t));
}

/**
 * Plugin response counts from all origins (local and remote).
 * Falls back to local counts if the metadata was generated before remote counts were tracked.
 */
export function remotePlugins(ref: Ref | undefined): Record<string, number> {
  return ref?.metadata?.remotePlugins || ref?.metadata?.plugins || {};
}

/**
 * Number of responses with this plugin from all origins (local and remote).
 */
export function pluginResponses(ref: Ref | undefined, plugin: string): number {
  return remotePlugins(ref)[plugin] || 0;
}

/**
 * Number of responses with this plugin from the same origin as the Ref.
 */
export function localPluginResponses(ref: Ref | undefined, plugin: string): number {
  return ref?.metadata?.plugins?.[plugin] || 0;
}

/**
 * Optimistically count a new plugin response.
 */
export function addPluginResponse(parent: Ref, plugin: string, local = true) {
  parent.metadata ||= {};
  if (parent.metadata.remotePlugins) {
    parent.metadata.remotePlugins[plugin] = (parent.metadata.remotePlugins[plugin] || 0) + 1;
  }
  if (local || !parent.metadata.remotePlugins) {
    parent.metadata.plugins ||= {};
    parent.metadata.plugins[plugin] = (parent.metadata.plugins[plugin] || 0) + 1;
  }
}

export function hasAnyResponse(plugin: string | undefined, ref: Ref | undefined): boolean {
  if (!plugin) return false;
  for (const p of Object.keys(remotePlugins(ref))) {
    if (hasPrefix(p, plugin)) return true;
  }
  return false;
}

export function hasResponse(plugin: string | undefined, ref: Ref | undefined): boolean {
  if (!plugin) return false;
  return !!ref?.metadata?.userUrls?.includes(plugin);
}

export function hasMedia(ref: Ref | undefined)  {
  if (!ref?.tags) return false;
  return hasTag('plugin/image', ref) ||
    hasTag('plugin/video', ref) ||
    hasTag('plugin/audio', ref) ||
    hasTag('plugin/embed', ref);
}

export function hasUserUrlResponse(tag?: string, ref?: Ref)  {
  if (!tag) return false;
  if (!ref?.metadata?.userUrls) return false;
  return !!find(ref.metadata.userUrls, t => expandedTagsInclude(t, tag));
}

export function tagIntersection(expand: string[] | undefined, targets: string[] | undefined) {
  if (!expand || !targets) return [];
  return filter(expand, target => targets.find(t => expandedTagsInclude(target, t)));
}

export function expandedTagsInclude(tag?: string, target?: string) {
  if (!tag || !target) return false;
  return tag === target || tag.startsWith(target + '/');
}

export function isAuthor(user: User, ref: Ref) {
  if (user.origin !== ref.origin) return false;
  return hasTag(user.tag, ref);
}

export function isOwner(user: User, ref: Ref) {
  if (user.origin !== ref.origin) return false;
  return hasDownwardsTag(user.tag, ref);
}

export function isAuthorTag(tag: string, ref?: Ref) {
  if (ref?.origin !== tagOrigin(tag)) return false;
  return hasTag(localTag(tag), ref);
}

export function isOwnerTag(tag: string, ref?: Ref) {
  if (publicTag(tag)) return false;
  if (ref?.origin !== tagOrigin(tag)) return false;
  return hasDownwardsTag(localTag(tag), ref);
}

export function localTag(tag?: string) {
  if (!tag) return '';
  if (!tag.includes('@')) return tag;
  return tag.substring(0, tag.indexOf('@'));
}

export function userResponse(tag?: string) {
  if (!tag) return '';
  return 'tag:/' + setPublic(localTag(tag));
}

export function tagOrigin(tag?: string) {
  if (!tag) return '';
  if (!tag.includes('@')) return '';
  const origin = tag.substring(tag.indexOf('@'));
  if (origin === '@') return '';
  return origin;
}

export function defaultOrigin(tag: string, origin?: string) {
  if (!tag) return tag;
  if (!origin) return tag;
  if (tag.includes('*')) return tag;
  if (tag.includes('@')) return tag;
  return tag + origin;
}

export function isSubOrigin(local?: string, origin?: string) {
  if (!local) return true;
  if (!origin) return false;
  return origin.startsWith(local + '.');
}

export function subOrigin(local?: string, origin?: string) {
  if (!local) local = '';
  if (!origin) origin = '';
  if (origin && !origin.startsWith('@')) origin = '@' + origin;
  if (!local) return origin;
  if (!origin) return local;
  return local + '.' + origin.substring(1);
}

export function removeParentOrigin(local?: string, parent?: string) {
  if (!parent || !local) return local || ''
  if (local.startsWith(parent + '.')) return "@" + local.substring(parent.length + 1);
  return local;
}

export function implicitLocal(tag: string, local: string) {
  if (!tag) return tag;
  if (!tag.includes('@')) return tag;
  if (tagOrigin(tag) !== local) return tag;
  return localTag(tag);
}

/**
 * Join multiple tags together.
 * Ignores visibility modifiers '+' and '_' for all but the first tag in `rest` that has one.
 * Will leave existing visibility tag on `prefix` if none are in `rest`.
 * Uses the origin from the last tag in `rest`.
 */
export function prefix(prefix: string, ...rest: string[]) {
  let restAccess = access(rest.find(tag => access(tag)));
  if (restAccess) {
    prefix = restAccess + setPublic(prefix);
  }
  const origin = tagOrigin(rest[rest.length - 1]);
  return prefix + ('/' + rest.map(r => r.startsWith('@') ? r.substring(1) : localTag(setPublic(r))).join('/'))
    .replace(/\/\//g, '/')
    .replace(/\/$/, '') + origin;
}

export function hasPrefix(tag?: string, prefix?: string) {
  if (!tag) return false;
  if (!prefix) return true;
  return tag === prefix ||
    tag === '_' + prefix ||
    tag === '+' + prefix ||
    tag.startsWith(prefix + '/') ||
    tag.startsWith('_' + prefix + '/') ||
    tag.startsWith('+' + prefix + '/') ||
    tag.startsWith(prefix + '@') ||
    tag.startsWith('_' + prefix + '@') ||
    tag.startsWith('+' + prefix + '@');
}

export function directChild(child?: string, parent?: string) {
  return hasPrefix(child, parent) && level(child) - 1 === level(parent);
}

export function removePrefix(tag: string, count = 1) {
  return access(tag) + tag.split('/').slice(count).join('/');
}

export function getPrefixes(tag: string) {
  const not = tag.startsWith('!');
  if (not) tag = tag.substring(1);
  if (tag.startsWith('_') || tag.startsWith('+')) tag = tag.substring(1);
  return [tag, '+' + tag, '_' + tag].map(t => not ? '!' + t : t);
}

export function isGroup(query: string) {
  if (!query?.startsWith('(') || !query.endsWith(')')) return false;
  let depth = 0;
  for (let i = 0; i < query.length; i++) {
    if (query[i] === '(') depth++;
    else if (query[i] === ')') depth--;
    if (!depth && i < query.length - 1) return false;
  }
  return !depth;
}

export function isNegatedGroup(query: string) {
  return !!query?.startsWith('!') && isGroup(query.substring(1));
}

export function splitTop(query: string, separator: ':' | '|') {
  const result: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < query.length; i++) {
    if (query[i] === '(') depth++;
    else if (query[i] === ')') depth--;
    else if (!depth && query[i] === separator) {
      result.push(query.substring(start, i));
      start = i + 1;
    }
  }
  result.push(query.substring(start));
  return result;
}

export function braces(query: string) {
  if (!query) return '';
  if (splitTop(fixClientQuery(query), '|').length < 2) return query;
  return `(${query})`;
}

export function andQueries(queries: string[]) {
  return queries.filter(q => !!q).map(braces).join(':');
}

export function fixClientQuery(query: string) {
  return query.toLowerCase()
      .replace(/([^+|:!(])\+/g, '$1|')
      .replace(/[\s|]+/g, '|');
}

export function isQuery(query?: string) {
  if (!query) return false;
  if (query.startsWith('@')) return true;
  if (query === '*') return true;
  return /[:|!()]/g.test(query);
}

export function isSelector(selector?: string) {
  if (selector?.startsWith('!')) return isQuery(selector.substring(1))
  return isQuery(selector);
}

export function queryTags(query?: string): string[] {
  if (!query) return [];
  return query.split(/[:|()]/);
}

export function queryPrefix(query?: string): string {
  if (!query) return '';
  const parts = query.split(/[:|()]/).filter(t => !!t);
  return parts.reduce(getLargestPrefix, parts[0]);
}

export function topAnds(query?: string): string[] {
  if (!query) return [];
  const ors = query.split('|');
  ors.pop();
  let brackets = 0;
  for (const o of ors) {
    brackets += o.match(/\(/g)?.length || 0;
    brackets -= o.match(/\)/g)?.length || 0;
    if (!brackets) return []; // Top Level OR
  }
  const as = query.split(':');
  const result = [];
  brackets = 0;
  for (const a of as) {
    if (!brackets) {
      result.push(a);
    } else {
      result[result.length - 1] += a;
    }
    brackets += a.match(/\(/g)?.length || 0;
    brackets -= a.match(/\)/g)?.length || 0;
  }
  return result;
}

export function isPlugin(query?: string) {
  if (!query) return false;
  if (isQuery(query)) return false;
  return hasPrefix(query, 'plugin');
}

export function publicTag(tag: string) {
  return !tag.startsWith('_') && !tag.startsWith('+');
}

export function setPublic(tag: string) {
  if (!tag) return '';
  if (publicTag(tag)) return tag;
  return tag.substring(1);
}

export function privateTag(tag: string) {
  return tag.startsWith('_');
}

export function setPrivate(tag: string) {
  if (!tag) return '';
  return '_' + setPublic(tag);
}

export function protectedTag(tag: string) {
  return tag.startsWith('+');
}

export function setProtected(tag: string) {
  if (!tag) return '';
  return '+' + setPublic(tag);
}

export function access(tag?: string) {
  if (!tag) return '';
  if (tag.startsWith('_')) return '_';
  if (tag.startsWith('+')) return '+';
  return '';
}

export function parentTag(tag: string): string | undefined {
  if (!tag.includes('/')) return undefined;
  return tag.substring(0, tag.lastIndexOf('/'));
}

export function removeTag(tag: string | string[] | undefined, tags: string[]): string[] {
  const ts = isArray(tag) ? tag : [tag];
  for (let t of ts) {
    while (t) {
      tags = without(tags, t);
      t = parentTag(t);
    }
  }
  return tags;
}

export function getVisibilityTags(tags?: string[]): string[] {
  if (!tags) return [];
  if (hasTag('public', tags)) return ['public'];
  return uniq(tags.filter(t => hasPrefix(t, 'user')).map(t => t.startsWith('+') ? t.substring(1) : t));
}

export function top(ref?: Ref) {
  if (!hasTag('plugin/comment', ref) && !hasTag('plugin/thread', ref)) return ref?.url || '';
  return ref!.sources?.[1] || ref!.sources?.[0] || ref!.url;
}

export function repost(ref?: Ref) {
  if (!hasTag('plugin/repost', ref)) return '';
  return ref!.sources?.[0] || '';
}

export function updateMetadata(parent: Ref, child: Ref) {
  parent.metadata ||= {};
  const local = (child.origin || '') === (parent.origin || '');
  for (const plugin of ['plugin/comment', 'plugin/thread', '+plugin/log']) {
    if (hasTag(plugin, child)) addPluginResponse(parent, plugin, local);
  }
  if (hasTag('internal', child)) {
    parent.metadata.internalResponses ||= 0;
    parent.metadata.internalResponses++;
  } else {
    parent.metadata.responses ||= 0;
    parent.metadata.responses++;
  }
}

/**
 * Is this a user URL, such as `tag:/+user/chris` or `tag:/user/chris?url=...`.
 * User URLs are always owned by the user they point to.
 */
export function isUserUrl(url?: string) {
  return !!url && /^tag:\/[_+]?user([/?@]|$)/.test(url);
}

/**
 * The URL a user URL is a response to, such as `tag:/user/bob` for `tag:/user/alice?url=tag:/user/bob`.
 */
export function userUrlTarget(url?: string) {
  if (!isUserUrl(url)) return '';
  const i = url!.indexOf('?url=');
  return i < 0 ? '' : url!.substring(i + '?url='.length);
}

/**
 * The user a user URL is about, as a protected tag (or private if the URL was private).
 * A user URL in response to another user, such as the contact `tag:/user/alice?url=tag:/user/bob`,
 * is about the other user (`+user/bob`). User URLs in response to anything else are not about a user.
 */
export function userUrlPerson(url?: string): string {
  if (!isUserUrl(url)) return '';
  if (url!.includes('?')) return userUrlPerson(userUrlTarget(url));
  const tag = url!.substring('tag:/'.length);
  return privateTag(tag) ? tag : setProtected(tag);
}

export function getUserUrl(ref: Ref) {
  if (!ref.url.startsWith('tag:/')) return '';
  if (!ref.url.includes('?')) return ref.url.substring('tag:/'.length);
  return setPublic(ref.url.substring('tag:/'.length, ref.url.indexOf('?'))) + (ref.origin || '');
}

/**
 * Value of a tag, as used by `tags->{tag}` sorts.
 * The first sub-tag after the prefix of the first tag that has one.
 */
export function tagValue(ref: Pick<Ref, 'tags'> | undefined, tag: string): string | undefined {
  const p = tag + '/';
  for (const t of ref?.tags || []) {
    if (!t.startsWith(p)) continue;
    const value = t.substring(p.length).split('/')[0];
    if (value) return value;
  }
  return undefined;
}
