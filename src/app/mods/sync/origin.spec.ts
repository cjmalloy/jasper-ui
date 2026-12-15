/// <reference types="vitest/globals" />
import { Ref } from '../../model/ref';
import { DownloadAction, downloadModel } from '../../model/tag';
import { cronPlugin } from '../system/script';
import { isReplicating, originInitFn, originOutboxFn, originPushPlugin } from './origin';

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

const runFn = async (script: string, ref?: any, users: any[] = [], refs: any[] = [], method = 'POST') => {
  const axios = {
    get: vi.fn(async (url: string, options: any) => {
      if (url.endsWith('/api/v1/ref') && !url.includes('/repl/')) {
        if (!ref) throw { response: { status: 404 } };
        return { data: ref };
      }
      if (url.endsWith('/repl/ref')) return { data: refs.filter(r => r.origin === options.params.origin) };
      return {
        data: users.filter(u => u.origin === options.params.origin && (u.tag === options.params.query || u.tag.startsWith(options.params.query + '/'))),
      };
    }),
    post: vi.fn(async () => ({ data: '' })),
  };
  const log = vi.fn();
  const request = { httpMethod: method, queryStringParameters: { url: ref?.url || 'spec:missing', refOrigin: ref?.origin || '' } };
  const require = (module: string) => ({
    'axios': axios,
    'fs': { readFileSync: () => JSON.stringify(request) },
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

  it('fails when local is blank', async () => {
    const { axios, output } = await runFn(script, { ...pull, plugins: { '+plugin/origin': {} } });
    expect(output.response.statusCode).toBe(400);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('lets signing users pull the outbox and pushes it', async () => {
    vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00.000Z'), toFake: ['Date'] });
    const { axios, output, error } = await runFn(script, pull, users);
    vi.useRealTimers();
    expect(error).toBeNull();
    expect(axios.post).toHaveBeenCalledWith('http://jasper.test/pub/api/v1/repl/user', [{
      tag: '+user/chris', origin: '@main.outbox.other', name: 'Chris', role: 'ROLE_VIEWER', modified: '2030-01-01T00:00:00.000Z',
      pubKey: 'key', authorizedKeys: 'ssh-rsa key', external: { ids: ['x'] }, readAccess: ['plugin/outbox'],
    }], {
      headers: { 'Local-Origin': '@main.outbox.other', 'User-Role': 'ROLE_ADMIN' },
      params: { origin: '@main.outbox.other' },
    });
    expect(axios.post).toHaveBeenCalledWith('http://jasper.test/pub/api/v1/repl/ref', [{
      url: 'https://other.test/',
      title: 'Other',
      tags: ['internal', '+plugin/origin', '+plugin/origin/pull'],
      plugins: { '+plugin/origin': { local: '@other', remote: '@far' } },
      modified: '1970-01-01T00:00:00.000Z',
    }], {
      headers: { 'Local-Origin': '@main.outbox.other', 'User-Role': 'ROLE_ADMIN' },
      params: { origin: '@main.outbox.other' },
    });
    expect(output).toEqual({ ref: [{
      url: 'outbox:other',
      title: 'Outbox @main.outbox.other',
      tags: ['internal', '+plugin/origin', '+plugin/origin/push', '+plugin/cron', '+user/chris'],
      plugins: {
        '+plugin/cron': cronPlugin.defaults,
        '+plugin/origin': { remote: '@main.outbox.other', proxy: 'http://jasper.test' },
        '+plugin/origin/push': { ...originPushPlugin.defaults, query: 'plugin/outbox/other' },
      },
    }] });
  });

  it('uses the default origin and does not duplicate the origin config', async () => {
    const { axios, output } = await runFn(script, { ...pull, origin: '' }, [], [{ url: pull.url, origin: '@outbox.other' }]);
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.post).toHaveBeenCalledWith('http://jasper.test/pub/api/v1/repl/user', expect.anything(), expect.anything());
    expect(output.ref[0].plugins['+plugin/origin'].remote).toBe('@outbox.other');
  });
});
