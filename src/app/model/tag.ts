import { FormlyFieldConfig } from '@ngx-formly/core';
import * as Handlebars from 'handlebars/dist/cjs/handlebars';
import { Schema } from 'jtd';
import { cloneDeep, defer, isEmpty, isEqual, isPlainObject, omitBy, uniqWith } from 'lodash-es';
import { DateTime, Duration } from 'luxon';
import { v4 as uuid } from 'uuid';
import { dedent, formatDuration, interestingTags } from '../util/format';
import type { Type } from '../store/view';
import { LibSpec, libProxy, libsReady } from '../util/lib';
import { hasAnyResponse, hasQuery, hasResponse, hasTag, hasPrefix, prefix, remotePlugins, subOrigin } from '../util/tag';
import { filterModels } from '../util/zip';
import { Plugin, pluginSchema } from './plugin';
import { Ref } from './ref';
import { Template, templateSchema } from './template';
import { Role } from './user';

export interface Cursor {
  origin?: string;
  modified?: DateTime;
  // Saved to pass modified check since moment looses precision
  // TODO: Does luxon loose precision?
  modifiedString?: string;
  // Client-only
  upload?: boolean;
  exists?: boolean;
  outdated?: boolean;
}

export interface Tag extends Cursor {
  type?: 'ext' | 'user' | 'plugin' | 'template';
  tag: string;
  name?: string;
}

export interface Mod {
  plugin?: Plugin[];
  template?: Template[];
}

export function bundleSize(mod: Mod) {
  return (mod.plugin?.length || 0) +
    (mod.template?.length || 0);
}

export const modSchema: Schema = {
  optionalProperties: {
    plugin: { elements: pluginSchema },
    template: { elements: templateSchema },
  }
};

export type ModType = 'config' | 'icon' | 'feature' | 'lens' | 'plugin' | 'editor' | 'semantic' | 'theme' | 'tool';

export interface Config extends Tag {
  config?: {
    /**
     * Configs may only be created and edited by admin, so we allow anything.
     * Schemas are only used on non-admin config.
     */
    [record: string]: any,
    /**
     * Optional label which can be used to group plugins and templates.
     */
    mod?: string;
    /**
     * Optional category for setup screen.
     */
    type?: ModType,
    /**
     * Increment-only number to indicate version.
     */
    version?: number;
    /**
     * Flag for disabling a config without deleting.
     */
    disabled?: boolean;
    /**
     * Disable update checking.
     */
    noUpdate?: boolean;
    /**
     * Install by default on a fresh instance.
     */
    default?: boolean;
    /**
     * Mark this as an experiment. Only show on setup page if
     * plugin/experiments is installed.
     */
    experimental?: boolean;
    /**
     * Description of what this is used for.
     */
    description?: string,
    /**
     * Require user to confirm loading defaults with this message.
     */
    defaultsConfirm?: string;
    /**
     * Event fired by the load defaults button.
     * For example, `post:fn/oembed/defaults` posts to a server function.
     */
    defaultsEvent?: string;
    /**
     * Snippet added to the AI system prompt.
     */
    aiInstructions?: string,
    /**
     * Add tags when replying to this tag.
     */
    reply?: string[],
    /**
     * Optional handlebars template to use as a UI.
     */
    ui?: string,
    /**
     * Optional CSS to be added to <head> on load.
     */
    css?: string,
    /**
     * Optional libraries to load before snippets run.
     * Each entry may be a list of fallbacks.
     */
    libs?: (LibSpec | LibSpec[])[],
    /**
     * Optional script to be added to <head> on load.
     */
    snippet?: string,
    /**
     * Optional html to be added to <body> on load.
     */
    banner?: string,
    /**
     * Optional html to be added to <body> on load.
     */
    consent?: { [key: string]: string },
    /**
     * Optional buttons to add to the editor.
     */
    editorButtons?: EditorButton[],
    /**
     * Optional formly config for editing a form defined by the schema.
     */
    form?: FormlyFieldConfig[],
    /**
     * Extra formly config to hide in advanced tab.
     */
    advancedForm?: FormlyFieldConfig[],
    /**
     * Optional formly config for editing the config of this Plugin or
     * Template in the admin editor. The model is the config object.
     * If set, the raw JSON editors will be moved to the advanced tab.
     */
    adminForm?: FormlyFieldConfig[],
    /**
     * Extra formly config for the admin editor to hide in advanced tab.
     * Augments the raw JSON editors without hiding them.
     */
    advancedAdminForm?: FormlyFieldConfig[],
    /**
     * Paths of string config fields (relative to config) which should be
     * merged line-by-line instead of as a single value when merging local
     * changes with mod updates.
     */
    subDiff?: string[],
    /**
     * Optional icons to add to refs based on tag triggers.
     */
    icons?: Icon[],
    /**
     * Add query or response filters to the filter dropdown.
     */
    filters?: FilterConfig[],
    /**
     * Add an action to the actions bar of the Ref, Ext, User, Plugin or
     * Template set in the action type.
     */
    actions?: Action[],
    /**
     * Add an action to the actions overflow bar of the Ref, Ext, User, Plugin
     * or Template set in the action type.
     */
    advancedActions?: Action[],
    /**
     * Add themes.
     */
    themes?: Record<string, string>,
    /**
     * Optional default read access tags to give users. Tags will be prefixed
     * with the plugin tag.
     */
    readAccess?: string[],
    /**
     * Optional default write access tags to give users. Tags will be prefixed
     * with the plugin tag.
     */
    writeAccess?: string[],
    /**
     * Show help text for search box.
     */
    searchHelp?: string,
    /**
     * Show help text for filter box.
     */
    filterHelp?: string,
    /**
     * Show help text for sort box.
     */
    sortHelp?: string,
    /**
     * Help links to show in editor dropdown.
     */
    editorHelpLinks?: Array<{ label: string; url: string }>,
  };
  /**
   * Default config values when validating or reading. Should pass validation.
   */
  defaults?: any;
  /**
   * JTD schema for validating config.
   */
  schema?: Schema;
  // Client-only
  type?: 'plugin' | 'template';
  /**
   * Cache for compiled templates.
   */
  _cache?: any;
}


export function condition(value: string | undefined, config: any | undefined) {
  if (!value) return false;
  if (value.startsWith('!')) {
    return !config?.[value.substring(1)]
  } else {
    return config?.[value];
  }
}

export interface Visibility {
  /**
   * Optional handlebars template tooltip.
   */
  title?: string;
  /**
   * Tag to show / hide. May be a simple query using : (and), | (or),
   * ! (not) and () (groups).
   */
  if?: string;
  /**
   * Minimum role required to be visible.
   */
  role?: Role;
  /**
   * Field name of a config flag to show / hide.
   */
  condition?: string;
  /**
   * If set, limits visibility to the indicated parties.
   */
  visible?: 'author' | 'recipient' | 'participant';
  /**
   * Add this to every Ref, not just Refs with this tag.
   */
  global?: boolean;
  /**
   * Optional number to influence order relative to other items.
   * Unset or 0 has no impact on ordering.
   * Lower positive numbers will be towards the left or start, higher positive
   * numbers will be towards the right or end.
   * Negative numbers will reverse alignment. i.e. 1 will be first and -1 will
   * be last.
   */
  order?: number;

  //cache
  _parent?: Config;
}

export function visible(ref: Ref, v: Visibility, isAuthor: boolean, isRecipient: boolean) {
  if (('if' in v) && !hasQuery(v.if, ref)) return false;
  if (!v.visible) return true;
  if (isAuthor) return v.visible === 'author' || v.visible === 'participant';
  if (isRecipient) return v.visible === 'recipient' || v.visible === 'participant';
  return false;
}

export function sortOrder<T extends { order?: number, toggle?: string, _parent?: Config; }>(vs: T[]) {
  const getTag = (o: T) => o.toggle || o._parent?.tag || '';
  return vs.sort((a, b) => a.order === b.order ? getTag(b).localeCompare(getTag(a)) : (b.order || 0) - (a.order || 0));
}

export function uniqueConfigs<T extends Visibility>(vs: T[]) {
  const hiddenField = (v: string, k: string) => k.startsWith('_');
  return uniqWith(vs, (a, b) => isEqual(omitBy(a as any, hiddenField), omitBy(b as any, hiddenField)));
}

export function latest<T extends Cursor>(cs: T[]) {
  return cs.sort((a, b) => {
    return (b.modified?.valueOf() || 0) - (a.modified?.valueOf() || 0);
  });
}

export interface Icon extends Visibility {
  /**
   * Label to show in info row.
   * Will also use as default thumbnail if order is not negative.
   */
  label?: string;
  /**
   * Emoji to use as default thumbnail.
   */
  thumbnail?: string;
  /**
   * If set, makes this icon conditional on a tag.
   */
  tag?: string;
  /**
   * If set, makes this icon conditional on a plugin response from any user.
   */
  anyResponse?: `plugin/${string}` | `+plugin/${string}` | `_plugin/${string}`;
  /**
   * If set, makes this icon conditional on no plugin response from any user.
   */
  noResponse?: `plugin/${string}` | `+plugin/${string}` | `_plugin/${string}`;
  /**
   * If set, makes this icon conditional on the current user's plugin response.
   */
  response?: `plugin/user/${string}` | `+plugin/user/${string}` | `_plugin/user/${string}`;
  /**
   * If set, makes this icon conditional on a ref scheme.
   */
  scheme?: `${string}:`;
}

export interface FilterConfig {
  /**
   * Filter based on a tag query.
   * If set, no other filter types must be set.
   */
  query?: string;
  /**
   * Filter based on URL scheme.
   * If set, no other filter types must be set.
   */
  scheme?: string;
  /**
   * Filter based on sources to a Ref.
   * If set, no other filter types must be set.
   */
  sources?: string;
  /**
   * Filter based on responses to a Ref.
   * If set, no other filter types must be set.
   */
  responses?: string;
  /**
   * Filter based on plugin responses in metadata.
   * If set, query and scheme must not be set.
   */
  response?: `plugin/${string}` | `+plugin/${string}` | `_plugin/${string}` | `!plugin/${string}` | `!+plugin/${string}` | `!_plugin/${string}`;
  /**
   * Filter based on user plugin responses in metadata.
   * If set, query and scheme must not be set.
   */
  user?: `plugin/user/${string}` | `+plugin/user/${string}` | `_plugin/user/${string}` | `!plugin/user/${string}` | `!+plugin/user/${string}` | `!_plugin/user/${string}`;
  /**
   * Filter based on where the value of a sort column falls in sort order, such as `tags->plugin/duration:dur`.
   * Set before or after to the default value to compare against.
   * If set, no other filter types must be set.
   */
  sort?: `tags->${string}` | `plugins->${string}` | `metadata->${string}`;
  /**
   * Keep Refs that sort before this value.
   */
  before?: string;
  /**
   * Keep Refs that sort after this value.
   */
  after?: string;
  /**
   * Filter based on the value of a field, such as `plugins->plugin/todo->status` or `tags->plugin/status`.
   * Set equals to the default value.
   * Use for values picked from a list, where before and after don't make sense.
   * If set, no other filter types must be set.
   */
  field?: `tags->${string}` | `plugins->${string}` | `metadata->${string}`;
  /**
   * Keep Refs where the field is equal to this value.
   */
  equals?: string;
  /**
   * Filter based on a spatial plugin column, such as `plugins->plugin/geo/point:geo`.
   * Set bbox or near to the default value.
   * Approximate and unindexed without PostGIS.
   * If set, no other filter types must be set.
   */
  geo?: `plugins->${string}:geo`;
  /**
   * Filter based on a built-in date column.
   * Set before or after to the date to compare against, or leave it empty for the current time.
   * If set, no other filter types must be set.
   */
  date?: 'modified' | 'response' | 'published' | 'created';
  /**
   * Show older versions.
   * If set, no other filter types must be set.
   */
  obsolete?: boolean;
  /**
   * A query filter for each origin.
   * If set, no other filter types must be set.
   */
  origins?: boolean;
  /**
   * Keep Refs that intersect this bounding box: `{minLon};{minLat};{maxLon};{maxLat}`.
   */
  bbox?: string;
  /**
   * Keep Refs within a distance of a point: `{lon};{lat};{meters}`.
   */
  near?: string;
  /**
   * How to edit the value of a sort or field filter. Defaults to text.
   * range: a slider over built-in stops for the unit, limited to the values found on the server.
   * units: a number with a unit dropdown.
   * select: a dropdown of the options. Defaults to the options of the plugin form field.
   */
  input?: 'text' | 'range' | 'units' | 'select';
  /**
   * Values to pick from with the select input.
   */
  options?: { value: string, label?: string }[];
  /**
   * Input shown instead of a range while the hotkey is held. Defaults to text.
   * Holding the hotkey while dragging the range turns off snapping instead.
   */
  hotkeyInput?: 'text' | 'units';
  /**
   * Unit of the value of a sort filter, which sets the range stops, the unit dropdown
   * and the shorthand (like 5m or 10mb) accepted in the URL.
   * Defaults to duration for :dur columns.
   */
  unit?: 'duration' | 'bytes';
  label?: string;
  title?: string;
  group?: string;
}

export interface EditorButton {
  /**
   * Query required to show this button (default to the parent tag).
   */
  query?: string;
  /**
   * Label for editor button.
   */
  label?: string;
  /**
   * Optional tooltip.
   */
  title?: string;
  /**
   * Label for editor button when toggled.
   */
  labelOn?: string;
  /**
   * Label for editor button when un-toggled.
   */
  labelOff?: string;
  /**
   * Tag to toggle on/off.
   */
  toggle?: string;
  /**
   * Show toggle as ribbon.
   */
  ribbon?: boolean;
  /**
   * Save toggle choice as default.
   */
  remember?: boolean;
  /**
   * Event to emit when clicked.
   */
  event?: string;
  /**
   * Event to listen for to stop showing loading indicator.
   * If set, button will show loading indicator after click until this event fires.
   */
  eventDone?: string;
  /**
   * Only show button if URL is of scheme.
   */
  scheme?: `${string}:`;
  /**
   * Show button on all Refs, not just refs with this tag.
   */
  global?: boolean;
  /**
   * Optional number to influence order relative to other items.
   * Unset or 0 has no impact on ordering.
   * Lower positive numbers will be towards the left or start, higher positive
   * numbers will be towards the right or end.
   * Negative numbers will reverse alignment. i.e. 1 will be first and -1 will
   * be last.
   */
  order?: number;

  //cache
  _parent?: Config;
  _on?: boolean;
}

export type Action = (TagAction | ResponseAction | EmitAction | DownloadAction | EventAction) & {
  /**
   * Display confirm message.
   */
  confirm?: string;
  /**
   * Hide this action until the hotkey is pressed. When paired with a non-hotkey
   * action sharing the same label, the pair is merged into a single action that
   * runs the hotkey variant while the hotkey is held.
   */
  hotkey?: boolean;
  /**
   * Only show on Exts, Users, Plugins or Templates in a sub-origin of the
   * local origin, such as Users pulled from a remote origin.
   */
  remote?: boolean;
  /**
   * Show in the advanced actions menu. Only used by the user Ext actions override,
   * which lists both actions and advanced actions.
   */
  advanced?: boolean;
};

/**
 * Links shown on every Ref, such as permalink or reply.
 */
export const BUILTIN_ACTIONS = [
  'submit', 'permalink', 'top', 'parent', 'reply', 'errors', 'comments', 'responses', 'sources',
  'tag', 'repost', 'edit', 'source', 'diff', 'upload', 'remove', 'invoice',
] as const;

export type BuiltinActionName = typeof BUILTIN_ACTIONS[number];

/**
 * A built-in link, such as permalink or reply.
 * Only used by the user Ext actions override, to choose which links are shown.
 */
export interface BuiltinAction {
  builtin: BuiltinActionName;
}

export function isBuiltinAction(a: Action | BuiltinAction): a is BuiltinAction {
  return 'builtin' in a;
}

/**
 * The type of entity an action is shown on.
 */
export function actionType(a: Action): Type {
  return ('type' in a && a.type) || 'ref';
}

export interface ActionGroup {
  label: string;
  actions: Action[];
  hotkey: boolean;
}

export function resolveActions(grouped: Record<string, Action[]> | undefined, hotkey: boolean): ActionGroup[] {
  if (!grouped) return [];
  const result: ActionGroup[] = [];
  for (const label of Object.keys(grouped).sort()) {
    const group = grouped[label];
    const hotkeyActions = group.filter(a => a.hotkey);
    const normalActions = group.filter(a => !a.hotkey);
    const active = hotkey && hotkeyActions.length ? hotkeyActions : normalActions;
    if (!active.length) continue;
    result.push({
      label,
      actions: active,
      hotkey: hotkeyActions.length > 0,
    });
  }
  return result;
}

export interface TagAction extends Visibility {
  /**
   * Add a tag directly to the Ref.
   */
  tag: string;
  /**
   * Handlebars template label to show when this action has been applied.
   */
  labelOn?: string;
  /**
   * Handlebars template label to show when this action has not been applied.
   */
  labelOff?: string;
}

export interface ResponseAction extends Visibility {
  /**
   * Show this action on a Ref, Ext, User, Plugin or Template.
   * Defaults to 'ref'. Add one action for each type to show it on.
   */
  type?: Type;
  /**
   * Add a tag response to the Ref. For other action types, responds to the
   * tag:/{tag} URL of the entity.
   */
  response: `plugin/user/${string}` | `+plugin/user/${string}` | `_plugin/user/${string}` | `!plugin/user/${string}` | `!+plugin/user/${string}` | `!_plugin/user/${string}`;
  /**
   * Clear other tag responses when adding tag response.
   */
  clear?: (`plugin/user/${string}` | `+plugin/user/${string}` | `_plugin/user/${string}`)[];
  /**
   * Handlebars template label to show when this action has been applied.
   * The response plugin must have metadata generation turned on.
   */
  labelOn?: string;
  /**
   * Handlebars template label to show when this action has not been applied.
   * The response plugin must have metadata generation turned on.
   */
  labelOff?: string;
}

export interface EventAction extends Visibility {
  /**
   * Show this action on a Ref, Ext, User, Plugin or Template.
   * Defaults to 'ref'. Add one action for each type to show it on.
   */
  type?: Type;
  /**
   * Fire an event when action is triggered.
   * Events named `{method}:fn/{path}` (ex. `post:fn/hello`) also call
   * the server function enabled by the fn/{path} Template, unless a listener
   * calls preventDefault(). A Ref is sent in the url and refOrigin query
   * params, and an Ext, User, Plugin or Template in the type, tag and
   * tagOrigin query params. Runs before a download in the same action, so the
   * file is only downloaded if the function succeeds.
   */
  event: string;
  /**
   * If set, makes this icon conditional on a ref scheme.
   */
  scheme?: `${string}:`;
  /**
   * Handlebars template label.
   */
  label?: string;
}

export interface EmitAction extends Visibility {
  /**
   * Show this action on a Ref, Ext, User, Plugin or Template.
   * Defaults to 'ref'. Add one action for each type to show it on.
   */
  type?: Type;
  /**
   * Emit the templated json models. The template is given the ref, or the
   * entity for other action types.
   */
  emit: string;
  /**
   * Handlebars template label.
   */
  label?: string;
}

export interface DownloadAction extends Visibility {
  /**
   * Show this action on a Ref, Ext, User, Plugin or Template.
   * Defaults to 'ref'. Add one action for each type to show it on.
   */
  type?: Type;
  /**
   * Download the templated json as a file. The template is given the ref, or
   * the entity for other action types.
   */
  download: string;
  /**
   * Handlebars template label.
   */
  label?: string;
}

export function active(ref: Ref, o: TagAction | ResponseAction | EventAction | Icon) {
  if (('tag' in o) && !hasTag(o.tag, ref)) return false;
  if (('response' in o) && !hasResponse(o.response, ref)) return false;
  if (('anyResponse' in o) && !hasAnyResponse(o.anyResponse, ref)) return false;
  if (('noResponse' in o) && hasAnyResponse(o.noResponse, ref)) return false;
  return true;
}

// https://github.com/handlebars-lang/handlebars.js/issues/1593
// @ts-ignore
window.global = {};
window.Handlebars = Handlebars as any;

Handlebars.registerHelper('prefix', (p: string, r: string) => prefix(p, r));
Handlebars.registerHelper('uuid', () => uuid());
Handlebars.registerHelper('lib', (name: string) => libProxy(name));
Handlebars.registerHelper('defer', (el: Element, fn: () => {}) => {
  // @ts-ignore
  if (el.defered) {
    libsReady().then(fn);
  } else {
    // @ts-ignore
    el.deferred = true;
    defer(() => libsReady().then(fn));
  }
});
Handlebars.registerHelper('fromNow', (value: string) => DateTime.fromISO(value).toRelative());
Handlebars.registerHelper('formatInterval', (value: string) => Duration.fromISO(value).toHuman());
Handlebars.registerHelper('duration', (ref: Ref, tag: string) => {
  const p = tag + '/';
  const t = ref?.tags?.find(t => t.startsWith(p));
  if (!t) return undefined;
  const result = t.substring(p.length);
  const value = result.split('/')[0];
  const d = Duration.fromISO(value.toUpperCase());
  return d.isValid ? d : undefined;
});
Handlebars.registerHelper('progress', (ref: Ref, tag: string) => {
  const p = tag + '/';
  const t = ref?.tags?.find(t => t.startsWith(p));
  if (!t) return undefined;
  const [num, den = '100'] = t.substring(p.length).split('/');
  if (!/^\d+$/.test(num) || !/^\d+$/.test(den)) return undefined;
  const max = parseInt(den);
  if (!max) return undefined;
  const value = Math.min(parseInt(num), max);
  return { value, max, percent: Math.floor(100 * value / max) };
});
Handlebars.registerHelper('human', (value: any) => {
  if (!value) return '';
  if (Duration.isDuration(value)) return formatDuration(value);
  if (DateTime.isDateTime(value)) return value.toRelative() ?? '';
  if (typeof value === 'string') {
    const d = Duration.fromISO(value.toUpperCase());
    if (d.isValid) return formatDuration(d);
    const dt = DateTime.fromISO(value);
    if (dt.isValid) return dt.toRelative() ?? '';
  }
  return String(value);
});
Handlebars.registerHelper('number', (value: any) => {
  if (value === null || value === undefined || value === '') return '';
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num.toLocaleString() : '';
});
Handlebars.registerHelper('plugins', (ref: Ref, plugin: string) => remotePlugins(ref)[plugin]);
Handlebars.registerHelper('response', (ref: Ref, value: string) => ref.metadata?.userUrls?.includes(value));
Handlebars.registerHelper('includes', (array: string[], value: string) => array?.includes(value));
Handlebars.registerHelper('interestingTags', (tags: string[]) => interestingTags(tags));
Handlebars.registerHelper('hasTag', (tag: string | undefined, ref: Ref | string[] | undefined) => hasTag(tag, ref));
Handlebars.registerHelper('json', (value: any) => JSON.stringify(value ?? null));
Handlebars.registerHelper('subOrigin', (local?: string, origin?: string) => subOrigin(local, origin));
Handlebars.registerHelper('userTags', (tags: string[]) => tags?.filter(t => hasPrefix(t, '+user') || hasPrefix(t, '_user')) || []);
Handlebars.registerHelper('first', (array: any[]) => array?.[0]);
Handlebars.registerHelper('tail', (text: string) => text.split('\n').pop()!.trim());
Handlebars.registerHelper('eq', (v1, v2) => v1 === v2);
Handlebars.registerHelper('ne', (v1, v2) => v1 !== v2);
Handlebars.registerHelper('lt', (v1, v2) => v1 < v2);
Handlebars.registerHelper('gt', (v1, v2) => v1 > v2);
Handlebars.registerHelper('lte', (v1, v2) => v1 <= v2);
Handlebars.registerHelper('gte', (v1, v2) => v1 >= v2);
Handlebars.registerHelper('and', function() {
  return Array.prototype.slice.call(arguments, 0, arguments.length - 1).every(Boolean);
});
Handlebars.registerHelper('or', function() {
  return Array.prototype.slice.call(arguments, 0, arguments.length - 1).some(Boolean);
});

let hydrateError = false;
export function hydrate(config: any, field: string, model: any): string {
  if (!config[field]) return '';
  config._cache ||= {};
  config._cache[field] ||= Handlebars.compile(dedent(config[field]));
  try {
    return config._cache[field](model);
  } catch (e) {
    if (!hydrateError) console.error('hydrate error', config, field, model, e);
    hydrateError = true;
    return '';
  }
}

export function emitModels(action: EmitAction, ref?: Ref, user?: string, entity?: Tag) {
  const hydrated = hydrate(action, 'emit', {
    action: cloneDeep(action),
    ref: cloneDeep(ref),
    entity: cloneDeep(entity),
    user: user,
  });
  return filterModels(JSON.parse(hydrated));
}

export function downloadModel(action: DownloadAction, ref?: Ref, user?: string, entity?: Tag) {
  return JSON.parse(hydrate(action, 'download', {
    action: cloneDeep(action),
    ref: cloneDeep(ref),
    entity: cloneDeep(entity),
    user: user,
  }));
}

/**
 * The server omits empty defaults (`null`, `{}`, `[]` or `""`), but keeps `0` and `false`.
 */
export function emptyDefaults(defaults: any) {
  if (defaults === null || defaults === undefined || defaults === '') return true;
  if (Array.isArray(defaults)) return !defaults.length;
  return isPlainObject(defaults) && isEmpty(defaults);
}

export function clear<T extends Config>(c: T) {
  const { tag, defaults } = c;
  c = omitBy(c, i => !i) as any;
  if (tag !== undefined) c.tag = tag;
  delete c.defaults;
  if (!emptyDefaults(defaults)) c.defaults = defaults;
  c.config = omitBy(c.config, i => !i);
  delete c.config!.generated;
  delete c.config!._parent;
  delete c.type;
  delete c.origin;
  delete c.modified;
  delete c.modifiedString;
  delete c._cache;
  return c;
}

export type TagQueryArgs = {
  query?: string,
  nesting?: number,
  level?: number,
  deleted?: boolean,
  search?: string,
  /**
   * `{sort column}/{before|after|equals}/{value}`
   */
  filter?: string[],
};

export type TagPageArgs = TagQueryArgs & {
  page?: number,
  size?: number,
  sort?: TagSort[],
};

export type TagSort = '' |
  'modified' | 'modified,ASC' | 'modified,DESC' |
  'tag' | 'tag,ASC' | 'tag,DESC' |
  'tag:len' | 'tag:len,ASC' | 'tag:len,DESC' |
  'name' | 'name,ASC' | 'name,DESC' |
  'origin' | 'origin,ASC' | 'origin,DESC' |
  'origin:len' | 'origin:len,ASC' | 'origin:len,DESC' |
  `config->${string}` | `config->${string},ASC` | `config->${string},DESC`;

export type ConfigSort = TagSort |
  `defaults->${string}` | `defaults->${string},ASC` | `defaults->${string},DESC` |
  `schema->${string}` | `schema->${string},ASC` | `schema->${string},DESC`;
