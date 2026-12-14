import { Ext } from '../model/ext';
import { Ref } from '../model/ref';
import { Template } from '../model/template';

/**
 * Add a script to a fn/{path}/defaults Template that loads a set of default Refs and Exts.
 * Default functions run on the first run, and from the load defaults button in settings.
 */
export function defaultsFn(fn: Template, bundle: { ref?: Ref[], ext?: Ext[] }): Template {
  return {
    ...fn,
    config: {
      language: 'javascript',
      script: `console.log(JSON.stringify(${JSON.stringify(bundle)}));`,
      ...fn.config,
    },
  };
}

/**
 * True for the fn/{path}/defaults functions run on the first run.
 */
export function isDefaultsFn(tag: string) {
  return tag.startsWith('fn/') && tag.endsWith('/defaults');
}
