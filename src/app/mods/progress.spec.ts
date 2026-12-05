import * as Handlebars from 'handlebars/dist/cjs/handlebars';
import { describe, expect, it } from 'vitest';
import { getPluginScope } from '../model/plugin';
import { hydrate } from '../model/tag';
import { progressPlugin } from './progress';

describe('progressPlugin', () => {
  const render = (tags: string[]) => hydrate(progressPlugin.config, 'infoUi', getPluginScope(progressPlugin, { url: '', tags }));

  it('draws a progress bar from the tag', () => {
    const html = render(['public', 'plugin/progress/3/12']);
    expect(html).toContain('<progress max="12" value="3"></progress> 25%');
    expect(html).toContain('title="3 / 12"');
  });

  it('is not shadowed by global helpers with the same names', () => {
    for (const name of ['percent', 'value', 'max']) Handlebars.registerHelper(name, () => 0);
    try {
      const html = render(['plugin/progress/260/500']);
      expect(html).toContain('<progress max="500" value="260"></progress> 52%');
      expect(html).toContain('title="260 / 500"');
    } finally {
      for (const name of ['percent', 'value', 'max']) (Handlebars as any).unregisterHelper(name);
    }
  });

  it('draws nothing without a valid progress tag', () => {
    expect(render(['public']).trim()).toBe('');
    expect(render(['plugin/progress']).trim()).toBe('');
  });
});
