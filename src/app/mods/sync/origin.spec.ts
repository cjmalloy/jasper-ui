/// <reference types="vitest/globals" />
import { Ref } from '../../model/ref';
import { DownloadAction, downloadModel } from '../../model/tag';
import { cronPlugin } from '../system/script';
import { isReplicating, originInitFn, originOutboxFn, originPlugin, originPushPlugin } from './origin';

describe('OriginPlugin', () => {
  const ref = (url: string, origin: string, target: string, source = ''): Ref => ({
    url,
    origin,
    tags: ['+plugin/origin/pull'],
    plugins: {'+plugin/origin': {
        local: target,
        remote: source,
      }
    }
  });
  const api = (url: string, remote = '') => new Map([[url, remote]]);
  it('isReplicating', () => {
    expect(isReplicating('', ref('spec:test', '@other', '@main'), api('spec:test'))).toBeTruthy();
    expect(isReplicating('', ref('spec:test', '@other', '@main'), api('spec:other'))).toBeFalsy();
    expect(isReplicating('@mt', ref('spec:test', '@other', '@main', '@mt'), api('spec:test', '@mt'))).toBeTruthy();
    expect(isReplicating('@mt', ref('spec:test', '@other', '@main', '@diff'), api('spec:test', '@mt'))).toBeFalsy();
  });
});

const runFn = async (script: string, ref?: any, users: any[] = [], refs: any[] = [], method = 'POST', query?: any, post = async (url: string, _body: any, _options: any): Promise<any> => ({ data: url }), plugins: any[] = []) => {
  const axios = {
    get: vi.fn(async (url: string, options: any) => {
      if (url.endsWith('/api/v1/ref') && !url.includes('/repl/')) {
        if (!ref) throw { response: { status: 404 } };
        return { data: ref };
      }
      if (url.endsWith('/repl/ref')) return { data: refs.filter(r => r.origin === options.params.origin) };
      if (url.endsWith('/repl/plugin')) return { data: plugins.filter(p => p.origin === options.params.origin && p.tag.startsWith(options.params.query)) };
      return {
        data: users.filter(u => u.origin === options.params.origin && (u.tag === options.params.query || u.tag.startsWith(options.params.query + '/'))),
      };
    }),
    post: vi.fn(post),
  };
  const log = vi.fn();
  const request = { httpMethod: method, queryStringParameters: query || { url: ref?.url || 'spec:missing', refOrigin: ref?.origin || '' } };
  const require = (module: string) => ({
    'axios': axios,
    'fs': { readFileSync: () => JSON.stringify(request) },
    'crypto': { randomUUID: () => 'csrf' },
  } as any)[module];
  const fn = new Function('require', 'process', 'console', `return (async () => {${script}})()`);
  const error = await fn(require, { env: { JASPER_API: 'http://jasper.test' } }, { log, error: vi.fn() })
    .then(() => null, (e: any) => e);
  const output = log.mock.calls.length ? JSON.parse(log.mock.calls[0][0]) : undefined;
  return { axios, output, error };
};

const chris = {
  tag: '+user/chris', origin: '@main', name: 'Chris', role: 'ROLE_USER', modified: '2020-01-01T00:00:00Z',
  readAccess: ['a'], writeAccess: ['b'], tagReadAccess: ['c'], tagWriteAccess: ['d'],
  pubKey: 'key', authorizedKeys: 'ssh-rsa key', external: { ids: ['x'] },
};
const users = [chris, {
  tag: '+user/chris/child', origin: '@main', name: 'Child',
}, {
  tag: '_user/bob', origin: '@main.sub', role: 'ROLE_USER', modified: '2021-01-01T00:00:00Z',
}];

describe('originPlugin connect', () => {
  const script = originPlugin.config!.snippet!.match(/<script>([\s\S]*)<\/script>/)![1];
  const connect = (api: string, user: { tag: string, origin?: string }, origins: Ref[] = []) => {
    const target = new EventTarget();
    const download = vi.fn();
    const store = { origins: { origins: () => origins } };
    new Function('addEventListener', 'jasper', script)(
      target.addEventListener.bind(target), { store, config: { api }, actions: { download } });
    target.dispatchEvent(new CustomEvent('origin/connect', { detail: { event: 'origin/connect', user } }));
    return downloadModel(download.mock.calls[0][0]);
  };

  it('downloads a connection ref for the user and origin', () => {
    expect(connect('https://remote.example/api', { tag: '+user/test', origin: '@example' })).toEqual({
      url: 'https://remote.example/api',
      title: '@example',
      tags: ['public', 'internal', '+plugin/cron', '+plugin/origin/pull', '+plugin/origin/tunnel'],
      plugins: {
        '+plugin/cron': cronPlugin.defaults,
        '+plugin/origin': { remote: '@example', local: '@example' },
        '+plugin/origin/tunnel': { remoteUser: '+user/test@example' },
      },
    });
  });

  it.each([
    ['https://jasper.example/api', '@jasper.example'],
    ['https://jasper.example/~test/api', '@test'],
  ])('recommends a local alias from %s for the default origin', (api, local) => {
    expect(connect(api, { tag: '+user/test', origin: '' }).plugins['+plugin/origin']).toEqual({ remote: '', local });
  });

  it('templates a connection from an existing origin Ref', () => {
    expect(connect('https://jasper.example/api', { tag: '+user/test', origin: '@example' }, [{
      url: 'https://origin.example/custom-api',
      origin: '',
      title: 'Example origin',
      plugins: { '+plugin/origin': { local: '@example', remote: '@jasper' } },
    }])).toEqual(expect.objectContaining({
      url: 'https://origin.example/custom-api',
      title: 'Example origin',
      plugins: expect.objectContaining({ '+plugin/origin': { remote: '@example', local: '@jasper' } }),
    }));
  });
});

describe('originInitFn', () => {
  const script = originInitFn.config!.script;

  it('only accepts POST', async () => {
    const { axios, output } = await runFn(script, undefined, [], [], 'GET');
    expect(output.response.statusCode).toBe(405);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('fails when the ref is not an origin', async () => {
    const { axios, output } = await runFn(script);
    expect(output.response.statusCode).toBe(400);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('fails when local is blank', async () => {
    const { axios, output } = await runFn(script, { url: 'spec:o', origin: '', tags: ['+plugin/origin', '+user/chris'], plugins: { '+plugin/origin': { local: '' } } });
    expect(output.response.statusCode).toBe(400);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('fails when the origin has no plugins', async () => {
    const { axios, output } = await runFn(script, { url: 'spec:o', origin: '', tags: ['+plugin/origin', '+user/chris'] });
    expect(output.response.statusCode).toBe(400);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('accepts origin child tags without the parent tag', async () => {
    const { axios, error } = await runFn(script, { url: 'spec:o', origin: '', tags: ['+plugin/origin/tunnel', '+user/chris'], plugins: { '+plugin/origin': { local: '@sub' } } }, users);
    expect(error).toBeNull();
    expect(axios.post).toHaveBeenCalledTimes(1);
  });

  it('rejects tags that only share the origin prefix', async () => {
    const { axios, output } = await runFn(script, { url: 'spec:o', origin: '', tags: ['+plugin/originx', '+user/chris'], plugins: { '+plugin/origin': { local: '@sub' } } }, users);
    expect(output.response.statusCode).toBe(400);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('copies users as admins in the sub-origin without changing the ref', async () => {
    vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00.000Z'), toFake: ['Date'] });
    const { axios, output, error } = await runFn(script, {
      url: 'spec:o',
      origin: '@main',
      tags: ['+plugin/origin', '+user/chris', '_user/bob', 'public', '+user/chris'],
      plugins: { '+plugin/origin': { local: '@sub' } },
    }, users);
    vi.useRealTimers();
    expect(error).toBeNull();
    expect(output).toBeUndefined();
    expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/ref', {
      headers: { 'Local-Origin': '@main', 'User-Role': 'ROLE_ADMIN' },
      params: { url: 'spec:o', origin: '@main' },
    });
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.post).toHaveBeenCalledWith('http://jasper.test/pub/api/v1/repl/user', [{
      tag: '+user/chris', origin: '@main.sub', name: 'Chris', role: 'ROLE_ADMIN', modified: '2030-01-01T00:00:00.000Z',
      pubKey: 'key', authorizedKeys: 'ssh-rsa key', external: { ids: ['x'] },
    }, {
      tag: '_user/bob', origin: '@main.sub', role: 'ROLE_ADMIN', modified: '2030-01-01T00:00:00.001Z',
    }], {
      headers: { 'Local-Origin': '@main.sub', 'User-Role': 'ROLE_ADMIN' },
      params: { origin: '@main.sub' },
    });
  });

  it('downloads a template origin ref that pushes to the sub-origin', () => {
    const model = downloadModel(originInitFn.config!.advancedActions![0] as DownloadAction, {
      url: 'https://jasper.test/',
      origin: '@main',
      tags: ['+plugin/origin', 'public', '+user/chris', '_user/bob'],
      plugins: { '+plugin/origin': { local: '@sub' } },
    });
    expect(model).toEqual({
      url: 'https://jasper.test/',
      title: '@main.sub',
      tags: ['public', 'internal', '+plugin/cron', '+plugin/origin/push', '+plugin/origin/tunnel'],
      plugins: {
        '+plugin/cron': cronPlugin.defaults,
        '+plugin/origin': { remote: '@main.sub' },
        '+plugin/origin/push': originPushPlugin.defaults,
        '+plugin/origin/tunnel': { remoteUser: '+user/chris@main.sub' },
      },
    });
  });
});

describe('originOutboxFn', () => {
  const script = originOutboxFn.config!.script;
  const pull = {
    url: 'https://other.test/',
    origin: '@main',
    title: 'Other',
    tags: ['+plugin/origin', '+plugin/origin/pull', '+user/chris'],
    plugins: { '+plugin/origin': { local: '@other', remote: '@far' } },
  };
  const bob = {
    tag: '+user/bob', origin: '@main.other', name: 'Bob', role: 'ROLE_ADMIN', modified: '2021-01-01T00:00:00Z',
    readAccess: ['a'], pubKey: 'key',
  };
  const user = (tag: string, tagOrigin: string) => ({ type: 'user', tag, tagOrigin });
  const originConfig = { tag: '+plugin/origin', origin: '@main', name: 'Origin', schema: { properties: {} }, modified: '2020-01-01T00:00:00Z' };
  const installed = [originConfig, { ...originConfig, origin: '@main.outbox.other' }];
  const ok = async (url: string): Promise<any> => ({ data: url });

  it('only targets remote users', async () => {
    for (const query of [user('+user/bob', ''), user('plugin/bob', '@main.other'), { type: 'ext', tag: '+user/bob', tagOrigin: '@main.other' }]) {
      const { axios, output } = await runFn(script, undefined, [bob], [pull], 'POST', query);
      expect(output.response.statusCode).toBe(400);
      expect(axios.post).not.toHaveBeenCalled();
    }
  });

  it('fails without a pull Ref for the user origin', async () => {
    const { axios, output } = await runFn(script, undefined, [bob], [{ ...pull, plugins: { '+plugin/origin': { local: '@else' } } }], 'POST', user('+user/bob', '@main.other'));
    expect(output.response.statusCode).toBe(400);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('lets the remote user pull their mailbox and pushes the outbox', async () => {
    vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00.000Z'), toFake: ['Date'] });
    const { axios, output, error } = await runFn(script, undefined, [bob], [pull], 'POST', user('+user/bob', '@main.other'), ok, installed);
    vi.useRealTimers();
    expect(error).toBeNull();
    expect(output).toBeUndefined();
    expect(axios.post).toHaveBeenCalledWith('http://jasper.test/pub/api/v1/repl/user', [{
      tag: '+user/bob', origin: '@main.outbox.other', name: 'Bob', role: 'ROLE_VIEWER', modified: '2030-01-01T00:00:00.000Z',
      pubKey: 'key', readAccess: ['plugin/outbox/other/user/bob'],
    }], {
      headers: { 'Local-Origin': '@main.outbox.other', 'User-Role': 'ROLE_ADMIN' },
      params: { origin: '@main.outbox.other' },
    });
    expect(axios.post).toHaveBeenCalledWith('http://jasper.test/pub/api/v1/repl/ref', [{
      url: 'https://other.test/',
      title: 'Other',
      tags: ['internal', '+plugin/origin', '+plugin/origin/pull', '+user/bob'],
      plugins: { '+plugin/origin': { local: '@other', remote: '@far' } },
      modified: '1970-01-01T00:00:00.000Z',
    }], {
      headers: { 'Local-Origin': '@main.outbox.other', 'User-Role': 'ROLE_ADMIN' },
      params: { origin: '@main.outbox.other' },
    });
    expect(axios.post).toHaveBeenCalledWith('http://jasper.test/api/v1/ref', {
      url: 'outbox:other',
      origin: '@main',
      title: 'Outbox @main.outbox.other',
      tags: ['internal', '+plugin/origin', '+plugin/origin/push', '+plugin/cron', '+user/chris'],
      plugins: {
        '+plugin/cron': cronPlugin.defaults,
        '+plugin/origin': { remote: '@main.outbox.other', proxy: 'http://jasper.test' },
        '+plugin/origin/push': { ...originPushPlugin.defaults, query: 'plugin/outbox/other' },
      },
    }, {
      headers: { 'Local-Origin': '@main', 'User-Role': 'ROLE_ADMIN', 'X-XSRF-TOKEN': 'csrf', Cookie: 'XSRF-TOKEN=csrf' },
    });
  });

  it('finds the pull Ref in the default origin and adds the user to the origin config', async () => {
    const copy = { url: pull.url, origin: '@outbox.other', tags: ['internal', '+plugin/origin', '+plugin/origin/pull', '_user/alice'] };
    const { axios, error } = await runFn(script, undefined, [{ ...bob, origin: '@other' }], [{ ...pull, origin: '' }, copy], 'POST', user('+user/bob', '@other'), ok, [{ ...originConfig, origin: '@outbox.other' }]);
    expect(error).toBeNull();
    expect(axios.post.mock.calls.find(c => c[0].endsWith('/repl/ref'))![1][0].tags)
      .toEqual(['internal', '+plugin/origin', '+plugin/origin/pull', '_user/alice', '+user/bob']);
    expect(axios.post.mock.calls.find(c => c[0].endsWith('/api/v1/ref'))![1].plugins['+plugin/origin'].remote).toBe('@outbox.other');
  });

  it('does not duplicate the origin config or fail when the push Ref exists', async () => {
    const copy = { url: pull.url, origin: '@main.outbox.other', tags: ['+user/bob'] };
    const { axios, error } = await runFn(script, undefined, [bob], [pull, copy], 'POST', user('+user/bob', '@main.other'), async url => {
      if (url.endsWith('/api/v1/ref')) throw { response: { status: 409 } };
      return { data: '' };
    }, installed);
    expect(error).toBeNull();
    expect(axios.post.mock.calls.some(c => c[0].endsWith('/api/v1/ref'))).toBe(true);
    expect(axios.post.mock.calls.some(c => c[0].endsWith('/repl/ref'))).toBe(false);
    expect(axios.post.mock.calls.some(c => c[0].endsWith('/repl/plugin'))).toBe(false);
  });

  it('copies the origin plugin into a new outbox before writing to it', async () => {
    const { axios, error } = await runFn(script, undefined, [bob], [pull], 'POST', user('+user/bob', '@main.other'), ok, [originConfig]);
    expect(error).toBeNull();
    expect(axios.post.mock.calls[0]).toEqual(['http://jasper.test/pub/api/v1/repl/plugin', [{ ...originConfig, origin: '@main.outbox.other' }], {
      headers: { 'Local-Origin': '@main.outbox.other', 'User-Role': 'ROLE_ADMIN' },
      params: { origin: '@main.outbox.other' },
    }]);
    expect(axios.post.mock.calls.map(c => c[0])).toEqual([
      'http://jasper.test/pub/api/v1/repl/plugin',
      'http://jasper.test/pub/api/v1/repl/user',
      'http://jasper.test/pub/api/v1/repl/ref',
      'http://jasper.test/api/v1/ref',
    ]);
  });

  it('fails before writing when the origin plugin is not installed', async () => {
    const { axios, output } = await runFn(script, undefined, [bob], [pull], 'POST', user('+user/bob', '@main.other'));
    expect(output.response.statusCode).toBe(400);
    expect(axios.post).not.toHaveBeenCalled();
  });
});
