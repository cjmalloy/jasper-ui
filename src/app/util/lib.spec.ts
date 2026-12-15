import * as Handlebars from 'handlebars/dist/cjs/handlebars';
import '../model/tag';
import { bundledLibs, checkIntegrity, lib, libProxy, libs, libsReady, libSync, setLibRefFetcher } from './lib';

async function sri(alg: string, code: string) {
  const digest = new Uint8Array(await crypto.subtle.digest(alg, new TextEncoder().encode(code)));
  return btoa(String.fromCharCode(...digest));
}

describe('lib', () => {
  afterEach(() => vi.restoreAllMocks());

  it('should load bundled libraries once', async () => {
    const d3 = await lib('d3');
    expect(d3.select).toBeTypeOf('function');
    expect(await lib('d3')).toBe(d3);
    expect(libSync('d3')).toBe(d3);
  });

  it('should match bundled versions', async () => {
    expect((await lib('d3')).version).toBe(bundledLibs['d3'].version);
    expect((await lib('katex')).version).toBe(bundledLibs['katex'].version);
    expect((await lib('jszip')).version).toBe(bundledLibs['jszip'].version);
    expect((await lib('luxon')).VERSION).toBe(bundledLibs['luxon'].version);
    expect((await lib('xlsx')).version).toBe(bundledLibs['xlsx'].version);
    expect((await lib('hls.js')).version).toBe(bundledLibs['hls.js'].version);
  });

  it('should check major version', async () => {
    const d3Version = bundledLibs['d3'].version;
    const d3Major = d3Version.split('.')[0];
    expect(await lib(`d3@${d3Major}`)).toBe(await lib('d3'));
    await expect(lib('d3@0')).rejects.toThrow(`d3@0 requested, but ${d3Version} is available`);
  });

  it('should reject unknown libraries', async () => {
    await expect(lib('nope')).rejects.toThrow('Unknown library nope');
    expect(libSync('nope')).toBeUndefined();
  });

  it('should use the first library that loads', async () => {
    expect(await lib(['nope', 'd3@0', 'd3'])).toBe(await lib('d3'));
    await expect(lib(['nope', 'd3@0'])).rejects.toThrow('No library could be loaded');
  });

  it('should run Ref scripts as CommonJS', async () => {
    const code = 'module.exports = { twice: x => require("d3").max([x, x * 2]) };';
    setLibRefFetcher(async ref => ref === 'cache:twice' ? code : '');
    await lib('d3');
    const m = await lib({ ref: 'cache:twice', name: 'twice', integrity: 'sha256-' + await sri('SHA-256', code) });
    expect(m.twice(3)).toBe(6);
    expect(libSync('twice')).toBe(m);
  });

  it('should read a global', async () => {
    setLibRefFetcher(async () => 'window.testGlobalLib = { ok: true };');
    expect(await lib({ ref: 'cache:global', global: 'testGlobalLib' })).toEqual({ ok: true });
  });

  it('should load URL scripts', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('exports.a = 1;'));
    expect((await lib({ url: 'https://example.com/a.js' })).a).toBe(1);
  });

  it('should reject scripts that fail integrity', async () => {
    const run = vi.fn();
    (window as any).integrityRun = run;
    setLibRefFetcher(async () => 'window.integrityRun();');
    await expect(lib({ ref: 'cache:bad', integrity: 'sha384-' + await sri('SHA-384', 'other') }))
      .rejects.toThrow('integrity');
    expect(run).not.toHaveBeenCalled();
  });

  it('should accept any matching integrity hash', async () => {
    const code = 'x';
    await expect(checkIntegrity(code, 'sha256-wrong sha512-' + await sri('SHA-512', code))).resolves.toBeUndefined();
    await expect(checkIntegrity(code, 'md5-abc')).rejects.toThrow('Unsupported integrity');
  });

  it('should list versions', () => {
    expect(libs()['d3']).toBe(bundledLibs['d3'].version);
    expect(libs()['d3']).toMatch(/^\d+\.\d+\.\d+/);
    expect((window as any).jasper.lib).toBe(lib);
  });

  it('should return a stand-in that throws until loaded', async () => {
    setLibRefFetcher(async () => 'exports.value = 42;');
    const spec = { ref: 'cache:later', name: 'later' };
    const loading = lib(spec);
    const standIn = libProxy('later');
    expect(() => standIn.value).toThrow('Library later has not loaded yet');
    await loading;
    expect(standIn.value).toBe(42);
    expect(libProxy('later')).toBe(libSync('later'));
  });

  it('should register every name for a shared script', async () => {
    setLibRefFetcher(async () => 'exports.shared = true;');
    const [a, b] = await Promise.all([lib({ ref: 'cache:shared', name: 'first' }), lib({ ref: 'cache:shared', name: 'second' })]);
    expect(a).toBe(b);
    await lib({ ref: 'cache:shared', name: 'third' });
    expect(libSync('first')).toBe(a);
    expect(libSync('second')).toBe(a);
    expect(libSync('third')).toBe(a);
  });

  it('should construct with a stand-in', async () => {
    setLibRefFetcher(async () => 'module.exports = class Point { constructor(x) { this.x = x; } };');
    const loading = lib({ ref: 'cache:point', name: 'Point' });
    const Point = libProxy('Point');
    await loading;
    expect(new Point(3).x).toBe(3);
  });

  it('should forward writes through a stand-in', async () => {
    setLibRefFetcher(async () => 'exports.count = 0; exports.increment = function () { this.count++; };');
    // Unique so a retry can't find it already loaded
    const name = 'counter' + Math.random();
    const loading = lib({ ref: 'cache:' + name, name });
    const counter = libProxy(name);
    await loading;
    counter.increment();
    counter.extra = 1;
    expect(libSync(name).count).toBe(1);
    expect(counter.count).toBe(1);
    expect(libSync(name).extra).toBe(1);
  });

  it('should not mix up libraries with similar sources', async () => {
    setLibRefFetcher(async (ref, origin) => `exports.from = ${JSON.stringify([ref, origin || ''])};`);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('exports.from = "url";'));
    expect((await lib({ ref: 'https://example.com/lib.js', origin: '@a' })).from).toEqual(['https://example.com/lib.js', '@a']);
    expect((await lib({ ref: 'https://example.com/lib.js@a' })).from).toEqual(['https://example.com/lib.js@a', '']);
    expect((await lib({ url: 'https://example.com/lib.js' })).from).toBe('url');
  });

  it('should load registered libraries by name', async () => {
    setLibRefFetcher(async () => 'exports.version = "1.2.0";');
    const m = await lib({ ref: 'cache:custom', name: 'custom' });
    expect(await lib('custom')).toBe(m);
    expect(await lib('custom@1')).toBe(m);
    await expect(lib('custom@2')).rejects.toThrow('custom@2 requested, but 1.2.0 is available');
  });

  it('should check integrity against the fetched bytes', async () => {
    const bytes = new Uint8Array([0xEF, 0xBB, 0xBF, ...new TextEncoder().encode('exports.bom = true;')]);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const integrity = 'sha256-' + btoa(String.fromCharCode(...digest));
    setLibRefFetcher(async () => bytes.slice().buffer);
    expect((await lib({ ref: 'cache:bom', integrity })).bom).toBe(true);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes.slice()));
    expect((await lib({ url: 'https://example.com/bom.js', integrity })).bom).toBe(true);
  });

  it('should not replace bundled libraries', async () => {
    setLibRefFetcher(async () => 'exports.version = "8.0.0";');
    await expect(lib({ ref: 'cache:d3', name: 'd3' })).rejects.toThrow('Library d3 is bundled');
    expect(libSync('d3')?.version).not.toBe('8.0.0');
    await expect(lib('d3@8')).rejects.toThrow('d3@8 requested');
  });

  it('should not replace registered libraries', async () => {
    const name = 'taken' + Math.random();
    setLibRefFetcher(async ref => `exports.version = ${JSON.stringify(ref === 'cache:v1' ? '1.0.0' : '2.0.0')};`);
    const v1 = await lib({ ref: 'cache:v1', name });
    expect(await lib({ ref: 'cache:v1', name })).toBe(v1);
    await expect(lib({ ref: 'cache:v2', name })).rejects.toThrow(`Library ${name} is already registered`);
    expect(libSync(name)).toBe(v1);
    expect(await lib(name)).toBe(v1);
    await expect(lib(name + '@2')).rejects.toThrow('requested, but 1.0.0 is available');
  });

  it('should not run a conflicting script', async () => {
    const name = 'global' + Math.random();
    const run = vi.fn();
    setLibRefFetcher(async ref => {
      run(ref);
      return `globalThis[${JSON.stringify(name)}] = ${JSON.stringify(ref)};`;
    });
    const [v1, v2] = await Promise.allSettled([
      lib({ ref: 'cache:g1', name, global: name }),
      lib({ ref: 'cache:g2', name, global: name }),
    ]);
    expect(v1).toEqual({ status: 'fulfilled', value: 'cache:g1' });
    expect(v2.status).toBe('rejected');
    expect(run).not.toHaveBeenCalledWith('cache:g2');
    expect((globalThis as any)[name]).toBe('cache:g1');
    expect(libSync(name)).toBe('cache:g1');
  });

  it('should release a name when loading fails', async () => {
    const name = 'retry' + Math.random();
    setLibRefFetcher(async ref => {
      if (ref === 'cache:bad') throw new Error('missing');
      return 'exports.ok = true;';
    });
    await expect(lib({ ref: 'cache:bad', name })).rejects.toThrow('missing');
    expect((await lib({ ref: 'cache:good', name })).ok).toBe(true);
  });

  it('should not confuse names with source keys', async () => {
    setLibRefFetcher(async ref => `exports.ref = ${JSON.stringify(ref)};`);
    const name = JSON.stringify(['ref', 'cache:b', '', '', '']);
    const a = await lib({ ref: 'cache:a', name });
    const b = await lib({ ref: 'cache:b' });
    expect(b.ref).toBe('cache:b');
    expect(await lib({ ref: 'cache:a', name })).toBe(a);
    expect(libSync(name)).toBe(a);
    expect(await lib(name)).toBe(a);
  });

    it('should not register versioned names', async () => {
    setLibRefFetcher(async () => 'exports.version = "8.0.0";');
    await expect(lib({ ref: 'cache:d3v', name: 'd3@7' })).rejects.toThrow('cannot include a version');
    await expect(lib({ ref: 'cache:d3v', name: 'd3@' })).rejects.toThrow('cannot include a version');
    expect(libSync('d3@')?.version).not.toBe('8.0.0');
    expect(libSync('d3@7')?.version).not.toBe('8.0.0');
  });

  it('should register names on Object.prototype', async () => {
    setLibRefFetcher(async () => 'exports.custom = true;');
    const m = await lib({ ref: 'cache:ctor', name: 'constructor' });
    expect(m.custom).toBe(true);
    expect(libSync('constructor')).toBe(m);
    expect(await lib('constructor')).toBe(m);
  });

  it('should wait for libraries in {{defer}}', async () => {
    const fn = vi.fn();
    setLibRefFetcher(() => new Promise(r => setTimeout(() => r('exports.ready = true;'), 20)));
    lib({ ref: 'cache:slow', name: 'slow' });
    (Handlebars as any).helpers['defer'](document.createElement('div'), () => fn(libSync('slow').ready));
    await new Promise(r => setTimeout(r, 5));
    expect(fn).not.toHaveBeenCalled();
    await libsReady();
    await new Promise(r => setTimeout(r));
    expect(fn).toHaveBeenCalledWith(true);
  });
});
