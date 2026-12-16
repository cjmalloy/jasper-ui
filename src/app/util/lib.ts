import type { Jasper } from '../jasper';
import * as luxon from 'luxon';
import { version as abcjsVersion } from '../../../node_modules/abcjs/package.json';
import { version as d3Version } from '../../../node_modules/d3/package.json';
import { version as hlsVersion } from '../../../node_modules/hls.js/package.json';
import { version as jsqrVersion } from '../../../node_modules/jsqr/package.json';
import { version as jszipVersion } from '../../../node_modules/jszip/package.json';
import { version as katexVersion } from '../../../node_modules/katex/package.json';
import { version as luxonVersion } from '../../../node_modules/luxon/package.json';
import { version as prismjsVersion } from '../../../node_modules/prismjs/package.json';
import { version as xlsxVersion } from '../../../node_modules/xlsx/package.json';
import { loadPrism } from './markdown';

/**
 * A library known by name, or a script loaded from a Ref or URL.
 * Names may require a major version: 'd3@7'.
 */
export type LibSpec = string | {
  /**
   * Ref URL of the script, fetched through the proxy (ex. cache:...).
   */
  ref?: string,
  /**
   * Origin of the Ref.
   */
  origin?: string,
  /**
   * URL of the script. Must be allowed by the connect-src CSP.
   */
  url?: string,
  /**
   * Subresource integrity hashes, separated by spaces (ex. sha384-...).
   */
  integrity?: string,
  /**
   * Read the module from this global instead of module.exports.
   */
  global?: string,
  /**
   * Register the loaded module under this name.
   */
  name?: string,
};

type Bundled = { version: string, load: () => Promise<any> };

/**
 * Libraries bundled with Jasper. Each loads as a shared lazy chunk.
 */
export const bundledLibs: Record<string, Bundled> = {
  'abcjs': { version: abcjsVersion, load: () => import('abcjs').then(m => m.default) },
  'd3': { version: d3Version, load: () => import('d3') },
  'hls.js': { version: hlsVersion, load: () => import('hls.js').then(m => m.default) },
  'jsqr': { version: jsqrVersion, load: () => import('jsqr').then(m => m.default) },
  'jszip': { version: jszipVersion, load: () => import('jszip').then(m => m.default) },
  'katex': { version: katexVersion, load: () => import('./katex').then(m => m.katex) },
  'luxon': { version: luxonVersion, load: () => Promise.resolve(luxon) },
  'prismjs': { version: prismjsVersion, load: loadPrism },
  'xlsx': { version: xlsxVersion, load: () => import('xlsx') },
};

const loaded = new Map<string, any>();
const loading = new Map<string, Promise<any>>();
const versions: Record<string, string> = {};
const pending = new Set<Promise<any>>();
const owners = new Map<string, string>();

type Script = string | ArrayBuffer | Uint8Array<ArrayBuffer>;

let fetchRef = (ref: string, origin = ''): Promise<Script> => Promise.reject(new Error(`Cannot load Ref ${ref}${origin}`));

/**
 * Set how Ref scripts are fetched. The app fetches them through the API proxy.
 */
export function setLibRefFetcher(fn: (ref: string, origin?: string) => Promise<Script>) {
  fetchRef = fn;
}

/**
 * Load a library. Given a list, returns the first one that loads.
 */
export function lib(spec: LibSpec | LibSpec[]): Promise<any> {
  if (Array.isArray(spec)) return first(spec);
  const name = typeof spec !== 'string' && spec.name;
  if (name && Object.hasOwn(bundledLibs, name)) return Promise.reject(new Error(`Library ${name} is bundled and cannot be replaced`));
  if (name && name.lastIndexOf('@') > 0) return Promise.reject(new Error(`Library name ${name} cannot include a version`));
  const key = libKey(spec);
  if (name) {
    // Reserve the name before loading so a conflicting script never runs
    if (owners.has(name) && owners.get(name) !== key) return Promise.reject(new Error(`Library ${name} is already registered`));
    owners.set(name, key);
  }
  if (!loading.has(key)) {
    const p = load(spec).then(m => {
      // Only names are public; scripts loaded from a source are cached in loading
      if (typeof spec === 'string') loaded.set(spec, m);
      return m;
    });
    p.catch(() => loading.delete(key)).finally(() => pending.delete(p));
    pending.add(p);
    loading.set(key, p);
  }
  if (!name) return loading.get(key)!;
  return loading.get(key)!.then(m => {
    loaded.set(name, m);
    versions[name] = m?.version || m?.VERSION || '';
    return m;
  }, err => {
    if (owners.get(name) === key && !loaded.has(name)) owners.delete(name);
    throw err;
  });
}

/**
 * Get a library if it has already loaded.
 */
export function libSync(name: string): any {
  return loaded.get(name);
}

/**
 * Names and versions of all available libraries.
 */
export function libs(): Record<string, string> {
  return {
    ...Object.fromEntries(Object.entries(bundledLibs).map(([n, b]) => [n, b.version])),
    ...versions,
  };
}

/**
 * Resolves when all libraries currently loading have settled.
 */
export async function libsReady(): Promise<void> {
  while (pending.size) await Promise.allSettled([...pending]);
}

/**
 * Returns the library if loaded. Otherwise starts loading it and returns a stand-in
 * that forwards to the library once it loads, and throws before then.
 */
export function libProxy(name: string): any {
  const m = libSync(name);
  if (m) return m;
  lib(name).catch(err => console.error(err));
  const get = () => {
    const m = libSync(name);
    if (!m) throw new Error(`Library ${name} has not loaded yet. Use it inside {{defer}}, or add it to config.libs.`);
    return m;
  };
  // A function target so the stand-in can be called or constructed
  return new Proxy(function () {}, {
    get: (_, p) => get()[p],
    set: (_, p, v) => Reflect.set(get(), p, v),
    deleteProperty: (_, p) => Reflect.deleteProperty(get(), p),
    has: (_, p) => p in get(),
    apply: (_, self, args) => get().apply(self, args),
    construct: (_, args) => new (get())(...args),
  });
}

function libKey(spec: LibSpec) {
  // Prefixed so a name can never match a source key
  if (typeof spec === 'string') return 'name:' + spec;
  return 'src:' + JSON.stringify(spec.ref ? ['ref', spec.ref, spec.origin || '', spec.integrity || '', spec.global || ''] : ['url', spec.url, spec.integrity || '', spec.global || '']);
}

async function first(specs: LibSpec[]) {
  const errors: any[] = [];
  for (const s of specs) {
    try {
      return await lib(s);
    } catch (e) {
      errors.push(e);
    }
  }
  throw new AggregateError(errors, 'No library could be loaded');
}

async function load(spec: LibSpec): Promise<any> {
  if (typeof spec === 'string') {
    const [name, version] = splitVersion(spec);
    if (version) {
      const have = libs()[name];
      if (!have) await lib(name);
      checkMajor(name, version, libs()[name]);
      return lib(name);
    }
    const bundled = Object.hasOwn(bundledLibs, name) ? bundledLibs[name] : undefined;
    if (!bundled) {
      // A Ref or URL library registered under this name
      if (loaded.has(name)) return loaded.get(name);
      throw new Error(`Unknown library ${name}`);
    }
    return bundled.load();
  }
  if (!spec.ref && !spec.url) throw new Error('Library needs a ref or url');
  const script = spec.ref
    ? await fetchRef(spec.ref, spec.origin)
    : await fetch(spec.url!).then(res => {
      if (!res.ok) throw new Error(`Failed to load ${spec.url}: ${res.status}`);
      return res.arrayBuffer();
    });
  // Hash the raw bytes: decoding strips a UTF-8 BOM, which would change the hash
  const data = typeof script === 'string' ? new TextEncoder().encode(script) : script;
  if (spec.integrity) await checkIntegrity(data, spec.integrity);
  return evalLib(typeof script === 'string' ? script : new TextDecoder().decode(data), spec.global);
}

function splitVersion(spec: string): [string, string] {
  const i = spec.lastIndexOf('@');
  if (i <= 0) return [spec, ''];
  return [spec.substring(0, i), spec.substring(i + 1)];
}

function checkMajor(name: string, want: string, have?: string) {
  if (!have) throw new Error(`Unknown version of library ${name}`);
  if (have.split('.')[0] !== want.split('.')[0]) {
    throw new Error(`Library ${name}@${want} requested, but ${have} is available`);
  }
}

/**
 * Check a script against subresource integrity hashes. Any matching hash passes.
 */
export async function checkIntegrity(code: string | ArrayBuffer | Uint8Array<ArrayBuffer>, integrity: string) {
  const data = typeof code === 'string' ? new TextEncoder().encode(code) : code;
  const algorithms: Record<string, string> = { sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512' };
  let checked = false;
  for (const h of integrity.trim().split(/\s+/)) {
    const i = h.indexOf('-');
    const alg = algorithms[h.substring(0, i)];
    if (!alg) continue;
    checked = true;
    const digest = new Uint8Array(await crypto.subtle.digest(alg, data));
    if (btoa(String.fromCharCode(...digest)) === h.substring(i + 1)) return;
  }
  throw new Error(checked ? 'Library failed integrity check' : `Unsupported integrity ${integrity}`);
}

/**
 * Run a script as CommonJS. require() resolves other loaded libraries.
 */
function evalLib(code: string, global?: string) {
  const module = { exports: {} as any };
  const require = (name: string) => {
    const m = libSync(name);
    if (!m) throw new Error(`Library ${name} must be loaded before it can be required`);
    return m;
  };
  new Function('module', 'exports', 'require', 'define', code)(module, module.exports, require, undefined);
  return global ? (globalThis as any)[global] : module.exports;
}

window.jasper = { ...window.jasper, lib, libSync, libs } as Jasper;
