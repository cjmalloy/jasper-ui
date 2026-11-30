import { Ref } from '../model/ref';
import {
  addPluginResponse,
  andQueries,
  braces,
  hasAnyResponse,
  hasQuery,
  isGroup,
  isNegatedGroup,
  isSecret,
  notPublicSecret,
  localPluginResponses,
  pickPlugins,
  pluginResponses,
  removeTag,
  setPrivate,
  setProtected,
  tagValue,
  updateMetadata,
  userUrlPerson
} from './tag';

describe('Tag Utils', () => {
  it('hasQuery', () => {
    const tags = ['+plugin/origin', '+user/chris', 'public'];
    expect(hasQuery('+plugin/origin', tags)).toBe(true);
    expect(hasQuery('+plugin', tags)).toBe(true);
    expect(hasQuery('!+plugin/origin/push', tags)).toBe(true);
    expect(hasQuery('+plugin/origin:!+plugin/origin/push:!+plugin/origin/pull:(+user|_user)', tags)).toBe(true);
    expect(hasQuery('+plugin/origin:!+plugin/origin/push:!+plugin/origin/pull:(+user|_user)', [...tags, '+plugin/origin/pull'])).toBe(false);
    expect(hasQuery('+plugin/origin:(+user|_user)', ['+plugin/origin', '_user/bob'])).toBe(true);
    expect(hasQuery('+plugin/origin:(+user|_user)', ['+plugin/origin'])).toBe(false);
    expect(hasQuery('missing|public', tags)).toBe(true);
    expect(hasQuery('public:!(missing|+user)', tags)).toBe(false);
  });

  describe('isGroup', () => {
    it('should detect groups covering the whole query', () => {
      expect(isGroup('(a|b)')).toBe(true);
      expect(isGroup('((a|b):c)')).toBe(true);
      expect(isGroup('(a|b):(c|d)')).toBe(false);
      expect(isGroup('a|b')).toBe(false);
      expect(isGroup('!(a|b)')).toBe(false);
    });

    it('should detect negated groups covering the whole query', () => {
      expect(isNegatedGroup('!(a|b)')).toBe(true);
      expect(isNegatedGroup('!(a|b):(c)')).toBe(false);
      expect(isNegatedGroup('!a')).toBe(false);
    });
  });

  describe('braces', () => {
    it('should wrap OR queries', () => {
      expect(braces('a|b')).toBe('(a|b)');
      expect(braces('a:b')).toBe('a:b');
    });

    it('should not wrap whole query groups', () => {
      expect(braces('(a|b)')).toBe('(a|b)');
      expect(braces('!(a|b)')).toBe('!(a|b)');
      expect(braces('!(a|b):c|d')).toBe('(!(a|b):c|d)');
    });

    it('should only wrap top level OR queries', () => {
      expect(braces('(a|b):c')).toBe('(a|b):c');
      expect(braces('!(a|b):(c|d)')).toBe('!(a|b):(c|d)');
    });
  });

  describe('andQueries', () => {
    it('should join with braces', () => {
      expect(andQueries(['a|b', '', 'c'])).toBe('(a|b):c');
      expect(andQueries(['(a|b):c', 'd'])).toBe('(a|b):c:d');
    });

    it('should nest top level OR queries with groups', () => {
      expect(andQueries(['!(a|b)|c', 'd'])).toBe('(!(a|b)|c):d');
      expect(andQueries(['!(a|b)|c', 'd|e'])).toBe('(!(a|b)|c):(d|e)');
    });
  });

  describe('removeTag', () => {
    it('should remove a single tag from array', () => {
      const tags = ['science', 'funny', 'news'];
      const result = removeTag('funny', tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should remove a tag and its parent tags', () => {
      const tags = ['science', 'people/murray/anne', 'news'];
      const result = removeTag('people/murray/anne', tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should remove hierarchical parent tags when removing child tag', () => {
      const tags = ['science', 'people', 'people/murray', 'people/murray/anne', 'news'];
      const result = removeTag('people/murray/anne', tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should handle undefined tag', () => {
      const tags = ['science', 'funny', 'news'];
      const result = removeTag(undefined, tags);
      expect(result).toEqual(['science', 'funny', 'news']);
    });

    it('should handle empty tags array', () => {
      const tags: string[] = [];
      const result = removeTag('science', tags);
      expect(result).toEqual([]);
    });

    it('should handle tag not in array', () => {
      const tags = ['science', 'funny', 'news'];
      const result = removeTag('sports', tags);
      expect(result).toEqual(['science', 'funny', 'news']);
    });

    // Tests for array of tags
    it('should remove multiple tags from array', () => {
      const tags = ['science', 'funny', 'news', 'sports'];
      const result = removeTag(['funny', 'sports'], tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should remove multiple hierarchical tags', () => {
      const tags = ['science', 'people/murray/anne', 'people/smith/john', 'news'];
      const result = removeTag(['people/murray/anne', 'people/smith/john'], tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should remove multiple tags with their parent tags', () => {
      const tags = ['science', 'people', 'people/murray', 'people/murray/anne', 'people/smith', 'people/smith/john', 'news'];
      const result = removeTag(['people/murray/anne', 'people/smith/john'], tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should handle empty array of tags', () => {
      const tags = ['science', 'funny', 'news'];
      const result = removeTag([], tags);
      expect(result).toEqual(['science', 'funny', 'news']);
    });

    it('should handle array with undefined elements', () => {
      const tags = ['science', 'funny', 'news'];
      // Testing runtime behavior when array contains undefined (bypassing type check)
      const result = removeTag([undefined, 'funny', undefined] as unknown as string[], tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should handle array with mix of valid and invalid tags', () => {
      const tags = ['science', 'funny', 'news', 'sports'];
      const result = removeTag(['funny', 'invalid', 'sports'], tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should handle overlapping hierarchical tags in array', () => {
      const tags = ['people', 'people/murray', 'people/murray/anne', 'science', 'news'];
      const result = removeTag(['people/murray', 'people/murray/anne'], tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should remove tags with common parent hierarchies', () => {
      const tags = ['people', 'people/murray', 'people/murray/anne', 'people/murray/bill', 'science'];
      const result = removeTag(['people/murray/anne', 'people/murray/bill'], tags);
      expect(result).toEqual(['science']);
    });

    it('should handle deep hierarchical tags', () => {
      const tags = ['a/b/c/d/e/f', 'science'];
      const result = removeTag('a/b/c/d/e/f', tags);
      expect(result).toEqual(['science']);
    });

    it('should not remove unrelated tags with similar prefixes', () => {
      const tags = ['science', 'scientist', 'science/physics'];
      const result = removeTag('science/physics', tags);
      // 'science' is removed because it's a parent of 'science/physics'
      // 'scientist' is kept because it's not a hierarchical tag
      expect(result).toEqual(['scientist']);
    });

    it('should handle array with duplicate tags', () => {
      const tags = ['science', 'funny', 'funny', 'news'];
      const result = removeTag('funny', tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should handle multiple removals of the same tag', () => {
      const tags = ['science', 'funny', 'news'];
      const result = removeTag(['funny', 'funny'], tags);
      expect(result).toEqual(['science', 'news']);
    });

    it('should preserve order of remaining tags', () => {
      const tags = ['zebra', 'science', 'apple', 'funny', 'news'];
      const result = removeTag('funny', tags);
      expect(result).toEqual(['zebra', 'science', 'apple', 'news']);
    });

    it('should handle tags with special prefixes', () => {
      const tags = ['_private', '+protected', 'public'];
      const result = removeTag('_private', tags);
      expect(result).toEqual(['+protected', 'public']);
    });

    it('should handle hierarchical tags with special prefixes', () => {
      const tags = ['_private/data', '_private', 'public'];
      const result = removeTag('_private/data', tags);
      expect(result).toEqual(['public']);
    });
  });

  describe('setPrivate', () => {
    it('should add private prefix to public tag', () => {
      const result = setPrivate('science');
      expect(result).toEqual('_science');
    });

    it('should handle already private tag', () => {
      const result = setPrivate('_science');
      expect(result).toEqual('_science');
    });

    it('should handle protected tag by converting to private', () => {
      const result = setPrivate('+science');
      expect(result).toEqual('_science');
    });

    it('should handle empty string', () => {
      const result = setPrivate('');
      expect(result).toEqual('');
    });

    it('should handle hierarchical tags', () => {
      const result = setPrivate('people/murray/anne');
      expect(result).toEqual('_people/murray/anne');
    });

    it('should handle hierarchical tags with existing private prefix', () => {
      const result = setPrivate('_people/murray/anne');
      expect(result).toEqual('_people/murray/anne');
    });

    it('should handle hierarchical tags with protected prefix', () => {
      const result = setPrivate('+people/murray/anne');
      expect(result).toEqual('_people/murray/anne');
    });

    it('should handle tags with origins', () => {
      const result = setPrivate('science@origin');
      expect(result).toEqual('_science@origin');
    });

    it('should handle tags with origins and existing prefix', () => {
      const result = setPrivate('_science@origin');
      expect(result).toEqual('_science@origin');
    });

    it('should handle nested tags', () => {
      const result = setPrivate('a/b/c/d/e');
      expect(result).toEqual('_a/b/c/d/e');
    });
  });

  describe('setProtected', () => {
    it('should add protected prefix to public tag', () => {
      const result = setProtected('science');
      expect(result).toEqual('+science');
    });

    it('should handle already protected tag', () => {
      const result = setProtected('+science');
      expect(result).toEqual('+science');
    });

    it('should handle private tag by converting to protected', () => {
      const result = setProtected('_science');
      expect(result).toEqual('+science');
    });

    it('should handle empty string', () => {
      const result = setProtected('');
      expect(result).toEqual('');
    });

    it('should handle hierarchical tags', () => {
      const result = setProtected('people/murray/anne');
      expect(result).toEqual('+people/murray/anne');
    });

    it('should handle hierarchical tags with existing protected prefix', () => {
      const result = setProtected('+people/murray/anne');
      expect(result).toEqual('+people/murray/anne');
    });

    it('should handle hierarchical tags with private prefix', () => {
      const result = setProtected('_people/murray/anne');
      expect(result).toEqual('+people/murray/anne');
    });

    it('should handle tags with origins', () => {
      const result = setProtected('science@origin');
      expect(result).toEqual('+science@origin');
    });

    it('should handle tags with origins and existing prefix', () => {
      const result = setProtected('+science@origin');
      expect(result).toEqual('+science@origin');
    });

    it('should handle nested tags', () => {
      const result = setProtected('a/b/c/d/e');
      expect(result).toEqual('+a/b/c/d/e');
    });
  });

  describe('pickPlugins', () => {
    it('keeps plugin data for parent tags', () => {
      const plugins = {
        'plugin/delta': { a: 1 },
        'plugin/thumbnail': { url: 'x' },
        'plugin/image': { url: 'y' },
      };
      expect(pickPlugins(plugins, ['plugin/delta/ai', 'plugin/thumbnail'])).toEqual({
        'plugin/delta': { a: 1 },
        'plugin/thumbnail': { url: 'x' },
      });
    });

    it('handles missing plugins and tags', () => {
      expect(pickPlugins(undefined, ['public'])).toEqual({});
      expect(pickPlugins({ 'plugin/image': {} }, undefined)).toEqual({});
    });
  });

  describe('plugin responses', () => {
    it('uses remote counts for responses and local counts for logs', () => {
      const ref: Ref = { url: 'test:', metadata: {
        plugins: { '+plugin/log': 1, 'plugin/comment': 1 },
        remotePlugins: { '+plugin/log': 3, 'plugin/comment': 4, 'plugin/thread': 2 },
      } };
      expect(pluginResponses(ref, 'plugin/comment')).toBe(4);
      expect(pluginResponses(ref, 'plugin/thread')).toBe(2);
      expect(localPluginResponses(ref, '+plugin/log')).toBe(1);
      expect(localPluginResponses(ref, 'plugin/thread')).toBe(0);
      expect(hasAnyResponse('plugin/thread', ref)).toBe(true);
    });

    it('falls back to local counts without remote counts', () => {
      const ref: Ref = { url: 'test:', metadata: { plugins: { 'plugin/comment': 2 } } };
      expect(pluginResponses(ref, 'plugin/comment')).toBe(2);
      expect(pluginResponses(undefined, 'plugin/comment')).toBe(0);
    });

    it('counts new responses', () => {
      const ref: Ref = { url: 'test:', metadata: { plugins: {}, remotePlugins: {} } };
      addPluginResponse(ref, 'plugin/comment');
      addPluginResponse(ref, 'plugin/comment', false);
      expect(ref.metadata!.plugins).toEqual({ 'plugin/comment': 1 });
      expect(ref.metadata!.remotePlugins).toEqual({ 'plugin/comment': 2 });

      const old: Ref = { url: 'test:' };
      addPluginResponse(old, 'plugin/comment', false);
      expect(old.metadata!.plugins).toEqual({ 'plugin/comment': 1 });
      expect(old.metadata!.remotePlugins).toBeUndefined();
    });

    it('updateMetadata only counts local responses locally', () => {
      const parent: Ref = { url: 'test:', origin: '@a', metadata: { plugins: {}, remotePlugins: {} } };
      updateMetadata(parent, { url: 'comment:1', origin: '@a', tags: ['plugin/comment'] });
      updateMetadata(parent, { url: 'comment:2', origin: '@b', tags: ['plugin/comment'] });
      expect(localPluginResponses(parent, 'plugin/comment')).toBe(1);
      expect(pluginResponses(parent, 'plugin/comment')).toBe(2);
    });
  });

  it('isSecret', () => {
    expect(isSecret(['+plugin/secret'])).toBe(true);
    expect(isSecret(['_plugin/secret/openai'])).toBe(true);
    expect(isSecret(['plugin/secret'])).toBe(false);
    expect(isSecret(['public'])).toBe(false);
    expect(isSecret(undefined)).toBe(false);
  });

  it('notPublicSecret', () => {
    expect(notPublicSecret(['public', '+plugin/secret/openai'])).toEqual(['+plugin/secret/openai']);
    expect(notPublicSecret(['public', 'science'])).toEqual(['public', 'science']);
  });

  it('tagValue', () => {
    expect(tagValue({ tags: ['plugin/title/hello'] }, 'plugin/title')).toBe('hello');
    expect(tagValue({ tags: ['plugin/progress', 'plugin/progress/37/100'] }, 'plugin/progress')).toBe('37');
    expect(tagValue({ tags: ['plugin/progressive/1'] }, 'plugin/progress')).toBeUndefined();
    expect(tagValue({ tags: [] }, 'plugin/progress')).toBeUndefined();
    expect(tagValue(undefined, 'plugin/progress')).toBeUndefined();
  });

  it('should find the user a user URL is about', () => {
    expect(userUrlPerson('tag:/user/bob')).toBe('+user/bob');
    expect(userUrlPerson('tag:/+user/bob@other')).toBe('+user/bob@other');
    expect(userUrlPerson('tag:/_user/bob')).toBe('_user/bob');
    expect(userUrlPerson('tag:/user/alice?url=tag:/user/bob')).toBe('+user/bob');
    expect(userUrlPerson('tag:/user/alice?url=https://example.com')).toBe('');
    expect(userUrlPerson('tag:/users')).toBe('');
    expect(userUrlPerson('https://example.com')).toBe('');
    expect(userUrlPerson(undefined)).toBe('');
  });
});
