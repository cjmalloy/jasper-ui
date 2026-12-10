/// <reference types="vitest/globals" />
import { DateTime } from 'luxon';
import { Plugin } from '../model/plugin';
import { Ref } from '../model/ref';
import { clearMod, equalBundle, formatBundleDiff, formatDiff, merge3, mergeBundle, receiptMatches } from './diff';

describe('Diff Utils', () => {
  describe('equalBundle', () => {
    it('should ignore empty defaults the server does not return', () => {
      expect(equalBundle({ plugin: [{ tag: 'plugin/a', defaults: {} }] }, { plugin: [{ tag: 'plugin/a' }] })).toBe(true);
    });

    it('should compare scalar defaults', () => {
      expect(equalBundle({ plugin: [{ tag: 'plugin/a', defaults: 0 }] }, { plugin: [{ tag: 'plugin/a', defaults: 5 }] })).toBe(false);
      expect(equalBundle({ plugin: [{ tag: 'plugin/a', defaults: 0 }] }, { plugin: [{ tag: 'plugin/a' }] })).toBe(false);
    });
  });

  describe('formatDiff', () => {
    it('should format a ref excluding modified and created fields', () => {
      const ref: Ref = {
        url: 'https://example.com',
        origin: '@local',
        title: 'Test',
        comment: 'Test comment',
        tags: ['test'],
        modifiedString: '2025-01-01T00:00:00Z',
        modified: DateTime.fromISO('2025-01-01T00:00:00Z'),
        created: DateTime.fromISO('2025-01-01T00:00:00Z'),
      };

      const formatted = formatDiff(ref as any);
      const parsed = JSON.parse(formatted);

      expect(parsed.url).toBe('https://example.com');
      expect(parsed.title).toBe('Test');
      expect(parsed.comment).toBe('Test comment');
      expect(parsed.modified).toBeUndefined();
      expect(parsed.created).toBeUndefined();
    });

    it('should order fields consistently', () => {
      const ref: Ref = {
        url: 'https://example.com',
        origin: '@local',
        comment: 'Comment',
        title: 'Title',
        tags: ['b', 'a'],
        modifiedString: '2025-01-01T00:00:00Z',
      };

      const formatted = formatDiff(ref as any);
      const keys = Object.keys(JSON.parse(formatted));

      expect(keys[0]).toBe('url');
      expect(keys[1]).toBe('title');
      expect(keys[2]).toBe('comment');
      expect(keys[3]).toBe('tags');
    });

    it('should sort plugin keys alphabetically', () => {
      const ref: Ref = {
        url: 'https://example.com',
        origin: '@local',
        modifiedString: '2025-01-01T00:00:00Z',
        plugins: {
          'zebra': { value: 1 },
          'alpha': { value: 2 },
          'beta': { value: 3 },
        },
      };

      const formatted = formatDiff(ref as any);
      const parsed = JSON.parse(formatted);
      const pluginKeys = Object.keys(parsed.plugins);

      expect(pluginKeys).toEqual(['alpha', 'beta', 'zebra']);
    });
  });

  describe('formatBundleDiff', () => {
    it('should recursively sort fields', () => {
      const plugin: Plugin = {
        tag: 'plugin/test',
        config: {
          zebra: {
            last: true,
            first: true,
          },
          alpha: true,
          mod: 'Test',
          version: 1,
        },
      };

      const formatted = JSON.parse(formatBundleDiff({ plugin: [plugin] }));
      const config = formatted.plugin[0].config;

      expect(Object.keys(config)).toEqual(['version', 'mod', 'alpha', 'zebra']);
      expect(Object.keys(config.zebra)).toEqual(['first', 'last']);
    });

    it('should clear internal fields without mutating the mod', () => {
      const cache = { compiled: () => true };
      const plugin: Plugin = {
        tag: 'plugin/test',
        config: {
          _cache: cache,
          nested: {
            _parent: { tag: 'plugin/parent' },
            value: true,
          },
        },
      };

      const formatted = JSON.parse(formatBundleDiff({ plugin: [plugin] }));

      expect(formatted.plugin[0].config).toEqual({ nested: { value: true } });
      expect(plugin.config?._cache).toBe(cache);
      expect((plugin.config?.nested as any)._parent).toEqual({ tag: 'plugin/parent' });
    });

    it('should ignore internal fields when comparing bundles', () => {
      const plugin: Plugin = {
        tag: 'plugin/test',
        config: {
          value: true,
        },
      };
      const cachedPlugin: Plugin = {
        tag: 'plugin/test',
        config: {
          value: true,
          _cache: { compiled: () => true },
        },
      };

      expect(equalBundle({ plugin: [plugin] }, { plugin: [cachedPlugin] })).toBe(true);
    });

    it('should use formatted diff normalization when comparing bundles', () => {
      const plugin: Plugin = {
        tag: 'plugin/test',
        config: {
          value: true,
        },
      };
      const pluginWithUndefined: Plugin = {
        tag: 'plugin/test',
        config: {
          value: true,
          optional: undefined,
        },
      };
      const original = { plugin: [plugin] };
      const modified = { plugin: [pluginWithUndefined] };

      expect(formatBundleDiff(original)).toBe(formatBundleDiff(modified));
      expect(equalBundle(original, modified)).toBe(true);
    });
  });

  describe('tryMergeRefComment', () => {
    it('should accept theirs if ours is unchanged', () => {
      const base = 'Original';
      const theirs = 'Their change';
      const ours = 'Original';

      const { result } = merge3(ours, base, theirs);
      expect(result).toBe('Their change');
    });

    it('should accept ours if theirs is unchanged', () => {
      const base = 'Original';
      const theirs = 'Original';
      const ours = 'Our change';

      const { result } = merge3(ours, base, theirs);
      expect(result).toBe('Our change');
    });

    it('should accept if both made the same change', () => {
      const base = 'Original';
      const theirs = 'Same change';
      const ours = 'Same change';

      const { result } = merge3(ours, base, theirs);
      expect(result).toBe('Same change');
    });

    it('should return undefined mergedComment on conflict', () => {
      const base = 'Original';
      const theirs = 'Their change';
      const ours = 'Our change';

      const { result, conflict } = merge3(ours, base, theirs);
      expect(result).toBeUndefined();
      expect(conflict).toBeTruthy();
      expect(conflict).toEqual(expect.any(Array));
    });

    it('should handle empty base', () => {
      const base = '';
      const theirs = 'Their change';
      const ours = 'Our change';

      const { result, conflict } = merge3(ours, base, theirs);
      expect(result).toBeUndefined();
      expect(conflict).toBeTruthy();
      expect(conflict).toEqual(expect.any(Array));
    });

    it('should handle empty comments', () => {
      const base = '';
      const theirs = '';
      const ours = 'New comment';

      const { result } = merge3(ours, base, theirs);
      expect(result).toBe('New comment');
    });

    it('should merge non-conflicting multi-line changes', () => {
      const base = 'Line 1\nLine 2\nLine 3';
      const theirs = 'Line 1 modified\nLine 2\nLine 3';
      const ours = 'Line 1\nLine 2\nLine 3 modified';

      const { result } = merge3(ours, base, theirs);
      expect(result).toBe('Line 1 modified\nLine 2\nLine 3 modified');
    });

    it('should detect conflicting multi-line changes', () => {
      const base = 'Line 1\nLine 2\nLine 3';
      const theirs = 'Line 1 their change\nLine 2\nLine 3';
      const ours = 'Line 1 our change\nLine 2\nLine 3';

      const { result, conflict } = merge3(ours, base, theirs);
      expect(result).toBeUndefined();
      expect(conflict).toBeTruthy();
      expect(conflict).toEqual(expect.any(Array));
    });

    it('should merge additions at different positions', () => {
      const base = 'Line 1\nLine 2';
      const theirs = 'Line 0\nLine 1\nLine 2';
      const ours = 'Line 1\nLine 2\nLine 3';

      const { result } = merge3(ours, base, theirs);
      expect(result).toBe('Line 0\nLine 1\nLine 2\nLine 3');
    });

    it('should merge with space delimiter', () => {
      const base = 'r o';
      const theirs = 'r r o';
      const ours = 'r o o';

      const { result } = merge3(ours, base, theirs, ' ');
      expect(result).toBe('r r o o');
    });

    it('should merge with space delimiter when changes at different positions', () => {
      const base = 'r o';
      const theirs = 'r r o';
      const ours = 'r o r';

      const { result, conflict } = merge3(ours, base, theirs, ' ');
      expect(result).toBe('r r o r');
      expect(conflict).toBeUndefined();
    });

    it('should handle ninja triangle merges with space delimiter for non-conflicting additions', () => {
      // Simulating a simplified ninja triangle row: r = red, o = empty
      // Both users add at different ends
      const base = 'r o';
      const theirs = 'r r o'; // User A adds at position 1
      const ours = 'r o o'; // User B adds at position 2

      const { result } = merge3(ours, base, theirs, ' ');
      expect(result).toBe('r r o o');
    });
  });

  describe('receiptMatches', () => {
    const mod = (version?: number) => ({ plugin: [{ tag: 'plugin/test', config: { version } }] } as any);

    it('should not match a receipt logged for a different version', () => {
      expect(receiptMatches(mod(1), mod(1))).toBe(true);
      expect(receiptMatches(mod(1), mod(2))).toBe(false);
      expect(receiptMatches(mod(), mod())).toBe(true);
      expect(receiptMatches(mod(1), {})).toBe(true);
    });
  });

  describe('mergeBundle', () => {
    const bundle = (script: string, extra: any = {}, subDiff = ['script']) => ({
      plugin: [{ tag: 'plugin/test', config: { mod: 'Test', subDiff, script, ...extra } }],
    } as any);

    it('should conflict on whole-line string changes without subDiff', () => {
      const base = bundle('a\nb\nc\nd\ne', {}, []);
      const ours = bundle('a\nB\nc\nd\ne', {}, []);
      const theirs = bundle('a\nb\nc\nD\ne', {}, []);
      expect(mergeBundle(ours, base, theirs).conflict).toBe(true);
    });

    it('should merge subDiff fields line-by-line', () => {
      const base = bundle('a\nb\nc\nd\ne');
      const ours = bundle('a\nB\nc\nd\ne');
      const theirs = bundle('a\nb\nc\nD\ne', { version: 2 });
      const { result, conflict } = mergeBundle(ours, base, theirs);
      expect(conflict).toBeFalsy();
      expect(result!.plugin![0].config!.script).toBe('a\nB\nc\nD\ne');
      expect(result!.plugin![0].config!.version).toBe(2);
    });

    it('should support nested subDiff paths', () => {
      const nested = (s: string) => ({ plugin: [{ tag: 'plugin/test', config: { subDiff: ['a.script'], a: { script: s } } }] } as any);
      const { result } = mergeBundle(nested('a\nB\nc\nd\ne'), nested('a\nb\nc\nd\ne'), nested('a\nb\nc\nD\ne'));
      expect(result!.plugin![0].config!.a.script).toBe('a\nB\nc\nD\ne');
    });

    it('should merge indexed subDiff paths inside arrays line-by-line', () => {
      const indexed = (s: string, steps: any[] = []) => ({ plugin: [{ tag: 'plugin/test', config: { subDiff: ['steps[0].script'], steps: [{ name: 'run', script: s }, ...steps] } }] } as any);
      const { result, conflict } = mergeBundle(
        indexed('a\nB\nc\nd\ne'),
        indexed('a\nb\nc\nd\ne'),
        indexed('a\nb\nc\nD\ne', [{ name: 'added' }]));
      expect(conflict).toBeFalsy();
      expect(result!.plugin![0].config!.steps).toEqual([{ name: 'run', script: 'a\nB\nc\nD\ne' }, { name: 'added' }]);
    });

    it('should conflict on the same line of an indexed subDiff path', () => {
      const indexed = (s: string) => ({ plugin: [{ tag: 'plugin/test', config: { subDiff: ['steps[0].script'], steps: [{ script: s }] } }] } as any);
      expect(mergeBundle(indexed('a\nB\nc'), indexed('a\nb\nc'), indexed('a\nX\nc')).conflict).toBe(true);
    });

    it('should merge subDiff paths that are array elements line-by-line', () => {
      const scripts = (s: string, ...rest: string[]) => ({ plugin: [{ tag: 'plugin/test', config: { subDiff: ['scripts[0]'], scripts: [s, ...rest] } }] } as any);
      const { result, conflict } = mergeBundle(
        scripts('a\nB\nc\nd\ne'),
        scripts('a\nb\nc\nd\ne'),
        scripts('a\nb\nc\nD\ne', 'added'));
      expect(conflict).toBeFalsy();
      expect(result!.plugin![0].config!.scripts).toEqual(['a\nB\nc\nD\ne', 'added']);
      expect(mergeBundle(scripts('a\nB\nc'), scripts('a\nb\nc'), scripts('a\nX\nc')).conflict).toBe(true);
    });

    it('should conflict when an edited indexed subDiff element is deleted', () => {
      const steps = (...steps: any[]) => ({ plugin: [{ tag: 'plugin/test', config: { subDiff: ['steps[0].script'], steps } }] } as any);
      expect(mergeBundle(
        steps({ name: 'a', script: 'x\nY' }, { name: 'b', script: 'x\ny' }),
        steps({ name: 'a', script: 'x\ny' }, { name: 'b', script: 'x\ny' }),
        steps({ name: 'b', script: 'x\ny' })).conflict).toBe(true);
      expect(mergeBundle(
        steps({ script: 'a\nB' }, { script: 'c\nd' }),
        steps({ script: 'a\nb' }, { script: 'c\nd' }),
        steps({ script: 'c\nd' })).conflict).toBe(true);
    });

    it('should take one-sided subDiff changes', () => {
      const base = bundle('a\nb');
      const ours = bundle('a\nb');
      const theirs = bundle('x\ny');
      expect(mergeBundle(ours, base, theirs).result!.plugin![0].config!.script).toBe('x\ny');
    });

    it('should conflict when the same line is changed', () => {
      const base = bundle('a\nb\nc\nd\ne');
      const ours = bundle('a\nX\nc\nd\ne');
      const theirs = bundle('a\nY\nc\nd\ne');
      expect(mergeBundle(ours, base, theirs).conflict).toBe(true);
    });

    it('should remove a subDiff field deleted on both sides', () => {
      const base = bundle('a');
      const ours = { plugin: [{ tag: 'plugin/test', config: { mod: 'Test', subDiff: ['script'] } }] } as any;
      const { result } = mergeBundle(ours, base, ours);
      expect(result!.plugin![0].config!.script).toBeUndefined();
    });

    it('should prune containers introduced for deleted nested subDiff fields', () => {
      const base = { plugin: [{ tag: 'plugin/test', config: { subDiff: ['a.script'], a: { script: 'a' } } }] } as any;
      const ours = { plugin: [{ tag: 'plugin/test', config: { subDiff: ['a.script'] } }] } as any;
      const { result } = mergeBundle(ours, base, ours);
      expect(result!.plugin![0].config).toEqual({ subDiff: ['a.script'] });
    });

    it('should not leave placeholder artifacts when config is deleted on both sides', () => {
      const base = { plugin: [{ tag: 'plugin/test', config: { subDiff: ['a.script'], a: { script: 'a' } } }] } as any;
      const ours = { plugin: [{ tag: 'plugin/test' }] } as any;
      const { result } = mergeBundle(ours, base, ours);
      expect(result).toEqual(clearMod(ours));
    });

    it('should keep pre-existing empty containers', () => {
      const base = { plugin: [{ tag: 'plugin/test', config: { subDiff: ['a.script'], a: { script: 'a' } } }] } as any;
      const ours = { plugin: [{ tag: 'plugin/test', config: { subDiff: ['a.script'], a: {} } }] } as any;
      const { result } = mergeBundle(ours, base, ours);
      expect(result!.plugin![0].config!.a).toEqual({});
    });

    it('should merge changes to adjacent fields', () => {
      const base = bundle('s', { a: 'a', b: 'b', c: 'c' }, []);
      const ours = bundle('s', { a: 'X', b: 'b', c: 'c' }, []);
      const theirs = bundle('s', { a: 'a', b: 'Y', c: 'c', version: 2 }, []);
      const { result, conflict } = mergeBundle(ours, base, theirs);
      expect(conflict).toBeFalsy();
      expect(result!.plugin![0].config).toEqual(expect.objectContaining({ a: 'X', b: 'Y', c: 'c', version: 2 }));
    });

    it('should merge a local change with a field added by the update', () => {
      const base = bundle('s', { a: 'a', b: 'b' }, []);
      const ours = bundle('s', { a: 'a', b: 'X' }, []);
      const theirs = bundle('s', { a: 'a', b: 'b', c: 'new' }, []);
      const { result, conflict } = mergeBundle(ours, base, theirs);
      expect(conflict).toBeFalsy();
      expect(result!.plugin![0].config).toEqual(expect.objectContaining({ b: 'X', c: 'new' }));
    });

    it('should merge subDiff scripts alongside other changes in the same plugin', () => {
      const base = bundle('a\nb\nc\nd\ne', { timeoutMs: 1 });
      const ours = bundle('a\nB\nc\nd\ne', { timeoutMs: 2 });
      const theirs = bundle('a\nb\nc\nD\ne', { timeoutMs: 1, version: 2, description: 'new' });
      const { result, conflict } = mergeBundle(ours, base, theirs);
      expect(conflict).toBeFalsy();
      expect(result!.plugin![0].config).toEqual(expect.objectContaining({
        script: 'a\nB\nc\nD\ne',
        timeoutMs: 2,
        version: 2,
        description: 'new',
      }));
    });

    it('should add and remove entities from the update', () => {
      const base = { plugin: [{ tag: 'plugin/old', config: { mod: 'Test' } }, { tag: 'plugin/test', config: { mod: 'Test' } }] } as any;
      const ours = { plugin: [{ tag: 'plugin/old', config: { mod: 'Test' } }, { tag: 'plugin/test', config: { mod: 'Test', custom: true } }] } as any;
      const theirs = { plugin: [{ tag: 'plugin/new', config: { mod: 'Test' } }, { tag: 'plugin/test', config: { mod: 'Test' } }] } as any;
      const { result, conflict } = mergeBundle(ours, base, theirs);
      expect(conflict).toBeFalsy();
      expect(result!.plugin!.map(p => p.tag)).toEqual(['plugin/new', 'plugin/test']);
      expect(result!.plugin![1].config!.custom).toBe(true);
    });

    it('should take the version from the update', () => {
      const base = bundle('a\nb\nc\nd\ne', { version: 1 });
      const ours = bundle('a\nB\nc\nd\ne', { version: 2 });
      const theirs = bundle('a\nb\nc\nD\ne', { version: 3 });
      const { result, conflict } = mergeBundle(ours, base, theirs);
      expect(conflict).toBeFalsy();
      expect(result!.plugin![0].config).toMatchObject({ script: 'a\nB\nc\nD\ne', version: 3 });
    });

    it('should keep the version of local entities', () => {
      const local = { tag: 'plugin/local', config: { mod: 'Test', version: 4 } };
      const ours = { plugin: [...bundle('s').plugin, local] } as any;
      const { result } = mergeBundle(ours, bundle('s'), bundle('s', { version: 2 }));
      expect(result!.plugin![0].config!.version).toBe(4);
    });

    it('should ignore server fields', () => {
      const base = bundle('s');
      const ours = { plugin: [{ ...base.plugin[0], origin: '', modified: '2026-01-01T00:00:00Z', modifiedString: '2026-01-01T00:00:00Z' }] } as any;
      const theirs = bundle('s', { version: 2 });
      const { result, conflict } = mergeBundle(ours, base, theirs);
      expect(conflict).toBeFalsy();
      expect(result).toEqual(clearMod(theirs));
    });
  });
});
