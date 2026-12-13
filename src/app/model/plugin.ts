import { FormlyFieldConfig } from '@ngx-formly/core';
import { Schema } from 'jtd';
import { cloneDeep } from 'lodash-es';
import { DateTime } from 'luxon';
import { Observable } from 'rxjs';
import { Ref, RefSort, RefUpdates } from './ref';
import { Config, DownloadAction, EmitAction } from './tag';

export interface Plugin extends Config {
  config?: Config['config'] & {
    /**
     * Optional flag adding this plugin to the Ref form Add Plugin dropdown.
     */
    add?: boolean,
    /**
     * Optional handlebars template to use as an info UI.
     */
    infoUi?: string,
    /**
     * Add plugin to submit dropdown.
     */
    submit?: string,
    /**
     * Autogenerate URL when submitting.
     */
    genId?: boolean,
    /**
     * This plugin should be used in combination with the internal tag so it
     * does not show up on the home page or search.
     */
    internal?: boolean,
    /**
     * Add a button to the response buttons in the editor for a new response.
     * If there is only one option, no UI will be shown.
     * If there are two or more options a toggle will be shown in the editor.
     */
    responseButton?: string,
    /**
     * Add a DM tab to the submit page to create a DM to this tag.
     */
    submitDm?: boolean,
    /**
     * Add plugin to text dropdown.
     */
    submitText?: boolean,
    /**
     * Keep the screen on while the plugin UI is shown in a viewer,
     * such as sheet music being read while playing.
     */
    wakeLock?: boolean,
    /**
     * Submit with the text page, showing inputs for these tag templates,
     * such as `+plugin/secret/<Name>`. See the inputTag query param.
     */
    inputTags?: string[],
    /**
     * Nest this plugin within its parent.
     */
    submitChild?: string,
    /**
     * Hide this plugin from the child plugin dropdown of its parent plugin,
     * unless it is already selected. It can still be added in other ways,
     * such as a feature of a FeatureCollection.
     */
    hideChild?: boolean,
    /**
     * Add to the sort dropdown.
     */
    sorts?: SortConfig[],
    /**
     * Add tab on the inbox page for this plugin using this label.
     */
    inbox?: string,
    /**
     * Add tab on the settings page for this plugin using this label.
     */
    settings?: string,
    /**
     * Provides custom editor.
     */
    editor?: boolean;
    /**
     * This plugin can be exported to a self-contained html file.
     */
    export?: boolean,
    /**
     * Show plugin as signature for existing tag.
     */
    signature?: string,
    /**
     * Copy this plugin into responses.
     */
    inherit?: boolean,
    /**
     * List of file extensions that match this plugin.
     */
    extensions?: string[],
    /**
     * List of url prefixes that match this plugin.
     */
    prefix?: string[],
    /**
     * List of web hosts that match this plugin.
     */
    hosts?: string[],
    /**
     * List of URL schemes that match this plugin.
     */
    schemes?: string[],
    /**
     * Optionally customise the meaning of the published field.
     */
    published?: string;
    /**
     * Has built in defaults available. Should respond to the event `${tag}:defaults`.
     */
    hasDefaults?: boolean;
    /**
     * Require user to confirm resetting defaults with this message.
     */
    defaultsConfirm?: string;
    /**
     * Event to fire instead of `${tag}:defaults`, also fired after installing the default mods.
     * For example, `post:fn/oembed/defaults` posts to a server function.
     */
    defaultsEvent?: string;
    /**
     * Label for clear cache button. Set this if clear cache method available.
     * Should respond to the event `${tag}:clear-cache`.
     */
    hasClearCache?: string;
    /**
     * Require user to confirm clearing the cache with this message.
     */
    clearCacheConfirm?: string;
    /**
     * Optional formly config for editing a form defined by the schema in bulk tools.
     *
     * Set to true to reuse the existing form.
     */
    bulkForm?: FormlyFieldConfig[] | true,
  };
  // Client-only
  type?: 'plugin';
}

export interface SortConfig {
  sort: RefSort;
  label: string;
  title?: string;
}

export const pluginSchema: Schema = {
  optionalProperties: {
    tag: { type: 'string' },
    name: { type: 'string' },
    config: {},
    defaults: {},
    schema: {},
  }
};

export interface PluginApi {
  comment: (comment: string) => void;
  event: (event: string) => void;
  emit: (a: EmitAction) => void;
  download: (a: DownloadAction) => void;
  patch?: (patch: Partial<Ref>) => void;
  tag: (tag: string) => void;
  respond: (response: string, clear?: string[]) => void;
  watch: (delimiter?: string) => { ref$: Observable<RefUpdates>, comment$: (comment: string) => Observable<string> },
  append: (delimiter?: string) => { updates$: Observable<string>, append$: (value: string) => Observable<string> },
}

export function mapPlugin(obj: any): Plugin {
  obj.type = 'plugin';
  obj.origin ||= '';
  obj.modifiedString = obj.modified;
  obj.modified &&= DateTime.fromISO(obj.modified);
  return obj;
}

export function maybePlugin(obj: any): Plugin | undefined {
  if (!obj) return undefined;
  return mapPlugin(obj);
}

export function writePlugin(plugin: Plugin): Plugin {
  const result = { ...plugin };
  result.modified = result.modifiedString as any;
  delete result.type;
  delete result.upload;
  delete result.exists;
  delete result.outdated;
  delete result.modifiedString;
  delete result.config?._cache;
  return result;
}

export interface PluginScope {
  [record: string]: any,
  ref: Ref;
  plugin: Plugin;
}

export function getPluginScope(plugin?: Config, ref: Ref = { url: '' }, el?: Element, actions?: PluginApi, preview = false): PluginScope {
  return {
    el,
    actions,
    preview,
    ref: cloneDeep(ref),
    plugin: cloneDeep(plugin),
    ...cloneDeep(plugin && ref.plugins?.[plugin.tag || ''] || {}),
  };
}
