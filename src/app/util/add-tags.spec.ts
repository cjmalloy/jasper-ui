/// <reference types="vitest/globals" />
import { Plugin } from '../model/plugin';
import { getAddTags } from './add-tags';

describe('getAddTags', () => {
  it('adds a submitText plugin tag', () => {
    const plugin = { tag: 'plugin/tab', config: { submitText: true } } as Plugin;
    expect(getAddTags('plugin/tab', plugin, undefined)).toEqual(['public', 'plugin/tab']);
  });

  it('does not add a plugin tag without submit or submitText', () => {
    const plugin = { tag: 'plugin/comment', config: {} } as Plugin;
    expect(getAddTags('plugin/comment', plugin, undefined)).toEqual(['public']);
  });
});
