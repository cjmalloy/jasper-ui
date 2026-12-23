/// <reference types="vitest/globals" />
import { Buffer } from 'node:buffer';
import * as crypto from 'node:crypto';
import { aiQueryPlugin, llmPlugin } from './ai';
import { naviQueryPlugin } from './navi';

describe('Navi Jasper tools', () => {
  const run = async (settings: object, adminConfig = {}, {
    askPermission = true, state, request, requestFirst = false, tag = 'plugin/delta/ai/navi', tags = [], plugins = {}, docs,
    calls, answer = 'Answer', expired, who = {}, parent, sourceModified, image,
  }: {
    askPermission?: boolean, state?: object, parent?: object, sourceModified?: string, image?: boolean, request?: object, requestFirst?: boolean, tag?: string,
    tags?: string[], plugins?: Record<string, unknown>, docs?: object[], calls?: { name: string, args: object }[],
    answer?: string, expired?: boolean, who?: object,
  } = {}) => {
    const prompt = {
      url: 'spec:question', origin: '@test', tags: ['+user/alice', tag, ...tags],
      comment: 'Question', sources: ['ai:parent'], plugins: { 'plugin/llm': settings, ...plugins },
    };
    const axios = {
      get: vi.fn(async (url: string, { params }) => {
        if (url.endsWith('/plugin')) return { data: { config: params.tag === tag + '@test' ? adminConfig : { askPermission } } };
        if (url.endsWith('/user/whoami')) return { data: { tag: '+user/alice@test', viewer: true, user: true, ...who } };
        if (url.endsWith('/user')) return { data: params.tag.startsWith('_')
          ? { readAccess: ['_notes/art@test', '_other@elsewhere', '_exact@', '_all@*'] } : { readAccess: ['_books'] } };
        if (url.endsWith('/template')) return { data: { config: { auth: ['+reports'], role: 'ROLE_EDITOR' } } };
        if (url.endsWith('/ref')) return { data: parent || { plugins: { '_plugin/ai': state } } };
        if (params.query.startsWith('+plugin/placeholder')) return { data: { content: [{
          url: 'ai:reply', tags: ['+plugin/placeholder'], sources: ['spec:question', 'ai:parent'],
        }] } };
        if (params.query.startsWith('+plugin/secret')) return { data: { content: [{ comment: 'test-key' }] } };
        return { data: { content: params.query === '!+system/prompt' ? [{ url: 'ai:parent', comment: 'Old', modified: sourceModified }, prompt] : [] } };
      }),
      post: vi.fn(async () => ({ data: { url: 'cache:image', tags: [] } })),
      request: vi.fn().mockRejectedValueOnce({ response: {
        status: 403, data: Buffer.from(JSON.stringify({ detail: 'Cannot read notes' })),
      } })
        .mockResolvedValueOnce({ status: 200 }).mockResolvedValueOnce({ status: 200 }).mockResolvedValueOnce({ status: 200 })
        .mockRejectedValueOnce({ response: { status: 403 } }),
    };
    const create = vi.fn();
    const retrieve = vi.fn(async (id: string) => ({ id, output: [{ type: 'image_generation_call', result: 'png' }] }));
    if (!requestFirst) create.mockResolvedValueOnce({
      id: 'intermediate',
      output: [
        { method: 'GET', path: '/api/v1/ref/page?query=_notes' },
        { method: 'PATCH', path: '/api/v1/ref?url=spec:note&cursor=2026-01-01T00:00:00Z', body: '[{"op":"add","path":"/title","value":"x"}]' },
        { method: 'POST', path: '/pub/api/v1/../../../api/v1/ref' },
        { method: 'HEAD', path: 'https://outside.test/' },
        { method: 'POST', path: '/pub/api/v1/repl/ref', body: '[]' },
        { method: 'HEAD', path: '/api/v1/ext?tag=public' },
        { method: 'GET', path: '/api/v1/fn/reports' },
      ].map((args, i) => ({ type: 'function_call', call_id: String(i), name: 'jasper', arguments: JSON.stringify(args) })),
    });
    if (request) create.mockResolvedValueOnce({
      id: 'auth', output: [{ type: 'function_call', call_id: 'auth-call', name: 'request_auth', arguments: JSON.stringify(request) },
        ...image ? [{ type: 'image_generation_call', result: 'png' }] : []],
    });
    if (docs) create.mockResolvedValueOnce({ id: 'docs', output: docs.map((args, i) => ({
      type: 'function_call', call_id: 'docs' + i, name: 'jasper_docs', arguments: JSON.stringify(args),
    })) });
    if (calls) create.mockResolvedValueOnce({ id: 'calls', output: calls.map(({ name, args }, i) => ({
      type: 'function_call', call_id: 'call' + i, name, arguments: JSON.stringify(args),
    })) });
    if (expired) create.mockRejectedValueOnce(Object.assign(new Error('Previous response with id last not found.'), { status: 400 }));
    create.mockResolvedValueOnce({ id: 'last', output_text: answer });
    const require = (name: string) => ({
      buffer: { Buffer }, fs: { readFileSync: () => JSON.stringify(prompt) }, axios, crypto,
      uuid: { v4: () => 'test-id' }, openai: class { responses = { create, retrieve }; },
    })[name];
    const log = vi.fn();
    const exit = new Error('exit');
    await new Function('require', 'process', 'console', `return (async () => {${aiQueryPlugin.config?.script}})()`)(
      require, { env: { JASPER_API: 'http://jasper.test' }, exit: () => { throw exit; } }, { log, error: vi.fn() })
      .catch((e: unknown) => { if (e !== exit) throw e; });
    const bundle = log.mock.calls.length ? JSON.parse(log.mock.calls[0][0]) : {};
    return { axios, create, retrieve, bundle, refs: bundle.ref || [] };
  };

  it('caps grants, confines calls and records only the narrower permissions chosen by the model', async () => {
    const { axios, create, refs } = await run({
      role: 'ROLE_ADMIN', read: ['_books/art', '_bookshelf', '_notes'], write: ['_books'], aiUserTag: '+user/root',
    }, {}, { request: { read: ['_notes/art'] } });
    expect(axios.request).toHaveBeenCalledTimes(5);
    expect(axios.request.mock.calls[0][0].headers).toEqual({
      'Local-Origin': '@test', 'User-Role': 'ROLE_USER', 'Read-Access': '_books/art@test',
    });
    expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/user/whoami',
      expect.objectContaining({ headers: expect.objectContaining({ 'User-Tag': '+user/alice' }) }));
    const patch = axios.request.mock.calls[1][0];
    expect(patch).toMatchObject({ method: 'PATCH', data: [{ op: 'add', path: '/title', value: 'x' }] });
    expect(patch.headers['Content-Type']).toBe('application/json-patch+json');
    expect(patch.headers.Cookie).toBe('XSRF-TOKEN=' + patch.headers['X-XSRF-TOKEN']);
    expect(patch.headers['X-XSRF-TOKEN']).toMatch(/^[0-9a-f-]{36}$/);
    expect(axios.request.mock.calls[2][0]).toMatchObject({ method: 'POST', data: [], maxRedirects: 0 });
    expect(axios.request.mock.calls[2][0].headers.Cookie).toBeUndefined();
    expect(create.mock.calls[1][0].previous_response_id).toBe('intermediate');
    expect(create.mock.calls[1][0].tools).toContainEqual(expect.objectContaining({ name: 'request_auth' }));
    expect(JSON.parse(create.mock.calls[1][0].input[0].output)).toEqual({
      error: 'Cannot read notes', status: 403, recommended: { read: ['_notes'] },
    });
    expect(JSON.parse(create.mock.calls[1][0].input[6].output).recommended).toEqual({
      tagWrite: ['+reports'], role: 'ROLE_EDITOR',
    });
    expect(create).toHaveBeenCalledTimes(2);
    expect(refs).toEqual([expect.objectContaining({
      url: 'spec:question', comment: 'Question', tags: expect.arrayContaining(['plugin/llm/request']),
      plugins: expect.objectContaining({ 'plugin/llm/request': { read: ['_notes/art'] } }),
    })]);
  });

  it('serves the inlined API docs by section', async () => {
    const { create, axios } = await run({}, {}, { requestFirst: true, docs: [{}, { section: 'repl' }, { section: 'x' }] });
    expect(create.mock.calls[0][0].tools).toContainEqual(expect.objectContaining({ name: 'jasper_docs' }));
    expect(axios.request).not.toHaveBeenCalled();
    const [all, repl, invalid] = create.mock.calls[1][0].input.map((i: { output: string }) => i.output);
    for (const section of ['# types', '# ref', '# tag', '# repl', '# other']) expect(all).toContain(section);
    expect(all).toContain('GET /api/v1/ref/page');
    expect(repl).toContain('GET /pub/api/v1/repl/{type}/cursor');
    expect(repl).not.toContain('# ref');
    expect(JSON.parse(invalid).error).toBe('Invalid section');
  });

  it.each([false, true])('logs each tool call in debug mode (paused: %s)', async paused => {
    const { refs } = await run({}, {}, { tags: ['+plugin/debug'], ...paused ? { request: { read: ['_notes'] } } : {} });
    const log = refs.find((r: { title?: string }) => r.title === 'Jasper tool calls');
    expect(log).toMatchObject({ sources: [paused ? 'spec:question' : 'ai:reply'], tags: expect.arrayContaining(['internal', '+plugin/log']) });
    const calls = JSON.parse(log.comment.replace(/^```json\n|\n```$/g, ''));
    expect(calls).toHaveLength(paused ? 8 : 7);
    expect(calls[0]).toMatchObject({ name: 'jasper', args: JSON.stringify({ method: 'GET', path: '/api/v1/ref/page?query=_notes' }) });
    expect(JSON.parse(calls[0].output)).toMatchObject({ status: 403 });
    if (paused) expect(calls[7].name).toBe('request_auth');
  });

  it('does not log tool calls without debug', async () => {
    const { refs } = await run({});
    expect(refs.some((r: { title?: string }) => r.title === 'Jasper tool calls')).toBe(false);
  });

  it('lists every tool call in the usage data', async () => {
    const { refs } = await run({});
    const tools = refs[0].plugins['plugin/llm'].tools;
    expect(tools).toHaveLength(7);
    expect(tools[0]).toBe('GET /api/v1/ref/page?query=_notes');
    expect(tools[3]).toBe('HEAD https://outside.test/');
  });

  it('keeps tool calls from before a pause in the usage data', async () => {
    const paused = (await run({}, {}, { request: { read: ['_notes'] } })).refs[0].plugins['_plugin/ai'];
    expect(paused.tools).toHaveLength(8);
    const { refs } = await run({ read: ['_notes'] }, {}, {
      requestFirst: true, tags: ['_plugin/ai'], plugins: { '_plugin/ai': paused },
      calls: [{ name: 'jasper_docs', args: { section: 'repl' } }],
    });
    const tools = refs[0].plugins['plugin/llm'].tools;
    expect(tools).toEqual([...paused.tools, 'jasper_docs repl']);
    expect(tools[7]).toBe('request_auth');
  });

  it('does not modify the prompt when the model skips asking', async () => {
    const skipped = await run({});
    expect(skipped.refs).toHaveLength(1);
    expect(skipped.create.mock.calls[0][0].tools).toContainEqual(expect.objectContaining({ name: 'request_auth' }));
  });

  it.each([true, false])('quits without a reply after a permission request (requestFirst: %s)', async requestFirst => {
    const request = { role: 'ROLE_USER', write: ['_drafts'] };
    const { refs, create, axios } = await run({}, {}, { request, requestFirst });
    if (requestFirst) expect(axios.request).not.toHaveBeenCalled();
    // A reply would be a +plugin/delta signature and stop the prompt from running again once answered.
    expect(create).toHaveBeenCalledTimes(requestFirst ? 1 : 2);
    expect(refs).toHaveLength(1);
    expect(refs[0].url).toBe('spec:question');
    expect(refs[0].plugins['plugin/llm/request']).toEqual(request);
    expect(refs[0].plugins['_plugin/ai']).toMatchObject({ previousResponseId: 'auth', pending: [{ callId: 'auth-call' }] });
  });

  it('waits while a permission request is pending', async () => {
    const { refs, create } = await run({}, {}, { tags: ['plugin/llm/request'], request: { read: ['_notes'] } });
    expect(create).not.toHaveBeenCalled();
    expect(refs).toHaveLength(0);
  });

  it.each([true, false])('resumes the paused turn with the user decision (approved: %s)', async approved => {
    const paused = (await run({}, {}, { request: { read: ['_notes'] } })).refs[0].plugins['_plugin/ai'];
    const settings = approved ? { read: ['_notes'] } : { askPermission: false };
    const { refs, create } = await run(settings, {}, { requestFirst: true, tags: ['_plugin/ai'], plugins: { '_plugin/ai': paused } });
    const call = create.mock.calls[0][0];
    expect(call.previous_response_id).toBe('auth');
    expect(call.input).toEqual([expect.objectContaining({ type: 'function_call_output', call_id: 'auth-call' })]);
    expect(JSON.parse(call.input[0].output).granted).toBe(approved);
    expect(call.tools.some((t: { name: string }) => t.name === 'request_auth')).toBe(approved);
    // Writing the prompt again would leave the author's edit cursor stale after approving.
    expect(refs.map((r: { url: string }) => r.url)).not.toContain('spec:question');
  });

  it('keeps images generated before a pause', async () => {
    const paused = (await run({}, {}, { request: { read: ['_notes'] }, image: true })).refs[0].plugins['_plugin/ai'];
    expect(paused.images).toEqual(['auth']);
    const { retrieve, axios } = await run({ read: ['_notes'] }, {}, {
      requestFirst: true, tags: ['_plugin/ai'], plugins: { '_plugin/ai': paused }, answer: '![Art](ai:part1)',
    });
    expect(retrieve).toHaveBeenCalledWith('auth');
    expect(axios.post).toHaveBeenCalledWith('http://jasper.test/pub/api/v1/repl/cache', Buffer.from('png', 'base64'), expect.anything());
  });

  it('ignores forged paused turns', async () => {
    const paused = (await run({}, {}, { request: { read: ['_notes'] } })).refs[0].plugins['_plugin/ai'];
    const forged = { ...paused, previousResponseId: 'someone-else' };
    const { create } = await run({}, {}, { requestFirst: true, tags: ['_plugin/ai'], plugins: { '_plugin/ai': forged } });
    expect(create.mock.calls[0][0].previous_response_id).not.toBe('someone-else');
  });

  it('does not resume a paused turn after the author loses permissions', async () => {
    const paused = (await run({}, {}, { request: { read: ['_notes'] } })).refs[0].plugins['_plugin/ai'];
    const { create } = await run({ read: ['_notes'] }, {}, {
      requestFirst: true, tags: ['_plugin/ai'], plugins: { '_plugin/ai': paused }, who: { user: false },
    });
    expect(create.mock.calls[0][0].previous_response_id).not.toBe('auth');
  });

  it('does not resume a paused turn after an attachment changes', async () => {
    const paused = (await run({}, {}, { request: { read: ['_notes'] } })).refs[0].plugins['_plugin/ai'];
    const { create } = await run({ read: ['_notes'] }, {}, {
      requestFirst: true, tags: ['_plugin/ai'], plugins: { '_plugin/ai': paused }, sourceModified: '2026-02-01T00:00:00Z',
    });
    expect(create.mock.calls[0][0].previous_response_id).toBeUndefined();
    expect(create.mock.calls[0][0].input.some((i: { type?: string }) => i.type === 'function_call_output')).toBe(false);
  });

  it('treats webhook GETs as writes for the replay guard', async () => {
    const { create } = await run({ provider: 'bedrock' }, {}, { requestFirst: true, calls: [
      { name: 'jasper', args: { method: 'GET', path: '/api/v1/ref/page?query=_notes' } },
      { name: 'jasper', args: { method: 'GET', path: '/api/v1/webhook/mail' } },
      { name: 'request_auth', args: { read: ['_notes'] } },
    ] });
    expect(JSON.parse(create.mock.calls[1][0].input.at(-1).output).error).toContain('Cannot request permissions after a write');
  });

  it('refuses permission requests after a write when the provider cannot resume the turn', async () => {
    const { create, refs } = await run({ provider: 'bedrock' }, {}, { requestFirst: true, calls: [
      { name: 'jasper', args: { method: 'GET', path: '/api/v1/ref/page?query=_notes' } },
      { name: 'jasper', args: { method: 'POST', path: '/pub/api/v1/repl/ref', body: '[]' } },
      { name: 'request_auth', args: { read: ['_notes'] } },
    ] });
    expect(JSON.parse(create.mock.calls[1][0].input.at(-1).output).error).toContain('Cannot request permissions after a write');
    expect(refs[0].url).toBe('ai:reply');
  });

  it('rejects tool writes to the prompt and its response', async () => {
    const { axios, create } = await run({}, {}, { requestFirst: true, calls: [
      { name: 'jasper', args: { method: 'PATCH', path: '/api/v1/ref?url=spec:question', body: '{"plugins":{"plugin/llm":{"role":"ROLE_ADMIN"}}}' } },
      { name: 'jasper', args: { method: 'PUT', path: '/api/v1/ref', body: '{"url":"ai:reply"}' } },
      { name: 'jasper', args: { method: 'PATCH', path: '/api/v1/ref?url=spec:note', body: '[{"op":"replace","path":"/url","value":"spec:question"}]' } },
      { name: 'jasper', args: { method: 'PATCH', path: '/api/v1/ref?url=spec:note', body: '[{"op":"move","from":"/title","path":""}]' } },
    ] });
    expect(axios.request).not.toHaveBeenCalled();
    const errors = create.mock.calls[1][0].input.map(({ output }: { output: string }) => JSON.parse(output).error);
    expect(errors).toEqual([...Array(2).fill('Tools cannot modify the prompt or its response'),
      ...Array(2).fill('JSON Patch cannot change the url or origin')]);
  });

  it('routes cache calls through the repl cache instead of the proxy', async () => {
    const { axios, create } = await run({}, {}, { requestFirst: true, calls: [
      { name: 'jasper', args: { method: 'GET', path: '/api/v1/proxy?url=https://outside.test/' } },
      { name: 'jasper', args: { method: 'GET', path: '/api/v1//Proxy/prefetch/a.html?url=https://outside.test/' } },
      { name: 'jasper', args: { method: 'POST', path: '/api/v1/proxy', body: 'cG5n' } },
      { name: 'jasper', args: { method: 'POST', path: '/pub/api/v1/repl/cache?mime=image/png', body: 'cG5n' } },
    ] });
    expect(axios.request).toHaveBeenCalledTimes(1);
    expect(axios.request.mock.calls[0][0]).toMatchObject({
      url: 'http://jasper.test/pub/api/v1/repl/cache?mime=image/png', data: Buffer.from('png'),
    });
    const errors = create.mock.calls[1][0].input.slice(0, 3).map(({ output }: { output: string }) => JSON.parse(output).error);
    expect(errors).toEqual(Array(3).fill('Use /pub/api/v1/repl/cache instead of the proxy'));
  });

  it('rejects proactive requests when the admin disables them', async () => {
    const { refs, create } = await run({}, {}, { askPermission: false, requestFirst: true, request: { read: ['_notes'] } });
    expect(refs).toHaveLength(1);
    expect(JSON.parse(create.mock.calls[1][0].input[0].output).error).toBeTruthy();
  });

  it('sets the selected User-Tag unless the admin enables author tag inheritance', async () => {
    const selected = await run({}, { aiUserTag: '_user/helper' });
    expect(selected.axios.request.mock.calls[0][0].headers['User-Tag']).toBe('_user/helper');
    const inherited = await run({}, { aiUserTag: '_user/helper', inheritUserTag: true });
    expect(inherited.axios.request.mock.calls[0][0].headers['User-Tag']).toBe('+user/alice');
    await expect(run({}, { aiUserTag: 'public' })).rejects.toThrow('Invalid AI user tag');
  });

  it('keeps direct AI tool identity out of prompt permissions', async () => {
    const prompt = { aiUserTag: '+user/root', inheritUserTag: true };
    const restricted = await run(prompt, {}, { tag: 'plugin/delta/ai' });
    const headers = restricted.axios.request.mock.calls[0][0].headers;
    expect(headers['User-Tag']).toBeUndefined();
    expect(headers['User-Role']).toBeUndefined();
    const selected = await run(prompt, { aiUserTag: '+user/helper' }, { tag: 'plugin/delta/ai' });
    expect(selected.axios.request.mock.calls[0][0].headers['User-Tag']).toBe('+user/helper');
  });

  it('rejects requests for full user identity', async () => {
    const { refs, create } = await run({}, {}, { request: { inheritUserTag: true } });
    expect(refs).toHaveLength(1);
    expect(JSON.parse(create.mock.calls[2][0].input[0].output).error).toBeTruthy();
  });

  it('inherits only the admin-selected identity, disables asking and resumes the author’s response', async () => {
    const admin = { aiUserTag: '+user/navi' };
    const { refs, create, axios } = await run({}, admin, { askPermission: false });
    expect(axios.request.mock.calls[0][0].headers).toEqual({ 'Local-Origin': '@test', 'User-Tag': '+user/navi' });
    expect(JSON.parse(create.mock.calls[1][0].input[0].output)).toEqual({ error: 'Cannot read notes', status: 403 });
    expect(create.mock.calls[0][0].tools).not.toContainEqual(expect.objectContaining({ name: 'request_auth' }));
    expect(create.mock.calls[1][0].tools).not.toContainEqual(expect.objectContaining({ name: 'request_auth' }));
    expect(refs).toHaveLength(1);
    expect(refs[0].url).toBe('ai:reply');
    expect(refs[0].tags).toContain('_plugin/ai');
    const state = refs[0].plugins['_plugin/ai'];
    expect(state.previousResponseId).toBe('last');
    const resumed = await run({}, admin, { askPermission: false, parent: refs[0] });
    expect(resumed.axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/ref',
      expect.objectContaining({ params: { origin: '@test', url: 'ai:parent' } }));
    expect(resumed.create.mock.calls[0][0].previous_response_id).toBe('last');
    expect(resumed.create.mock.calls[0][0].input).toHaveLength(1);
    const changed = await run({}, {}, { askPermission: false, parent: refs[0] });
    expect(changed.create.mock.calls[0][0].previous_response_id).toBeUndefined();
    const edited = await run({}, admin, { askPermission: false, parent: { ...refs[0], comment: 'Corrected' } });
    expect(edited.create.mock.calls[0][0].previous_response_id).toBeUndefined();
  });

  it('skips other calls once permission is requested in the same batch', async () => {
    const { axios, refs } = await run({}, {}, { requestFirst: true, tags: ['+plugin/debug'], calls: [
      { name: 'request_auth', args: { read: ['_notes'] } },
      { name: 'jasper', args: { method: 'DELETE', path: '/api/v1/ref?url=spec:note' } },
    ] });
    expect(axios.request).not.toHaveBeenCalled();
    const log = refs.find((r: { title?: string }) => r.title === 'Jasper tool calls');
    expect(JSON.parse(log.comment.replace(/^```json\n|\n```$/g, ''))[1].output).toContain('Skipped while waiting for permission');
  });

  it('saves bundle Exts and existing Refs through the capped jasper tool', async () => {
    const { axios, bundle, refs } = await run({ json: true }, {}, { requestFirst: true, answer: JSON.stringify({
      ref: [{ title: 'Re: Question', comment: 'Done' }, { url: 'https://example.com', title: 'Bookmark' }],
      ext: [{ tag: 'books', name: 'Books' }],
    }) });
    expect(bundle.ext).toBeUndefined();
    expect(refs.map((r: { url: string }) => r.url)).not.toContain('https://example.com');
    expect(axios.request.mock.calls.map(([c]) => [c.method, c.url, c.data])).toEqual([
      ['POST', 'http://jasper.test/api/v1/ref', expect.objectContaining({ url: 'https://example.com', tags: ['user/alice'] })],
      ['POST', 'http://jasper.test/api/v1/ext', { tag: 'books', name: 'Books' }],
    ]);
    expect(axios.request.mock.calls[0][0].headers['X-XSRF-TOKEN']).toBeTruthy();
    expect(refs).toContainEqual(expect.objectContaining({ comment: 'Could not save https://example.com: Cannot read notes' }));
  });

  it('restarts with the full context when the saved conversation is gone', async () => {
    const admin = { aiUserTag: '+user/navi' };
    const { refs } = await run({ systemPrompt: 'Be brief' }, admin, { requestFirst: true });
    const { create } = await run({ systemPrompt: 'Be brief' }, admin, { requestFirst: true, parent: refs[0], expired: true });
    expect(create.mock.calls[0][0].previous_response_id).toBe('last');
    expect(create.mock.calls[1][0].previous_response_id).toBeUndefined();
    expect(create.mock.calls[1][0].input.length).toBeGreaterThan(create.mock.calls[0][0].input.length);
    expect(create.mock.calls[0][0].input.some((m: { role: string }) => m.role === 'system')).toBe(false);
    expect(create.mock.calls[0][0].instructions).toContain('Be brief');
  });

  it('merges user variants and origin-qualified grants into the ceiling', async () => {
    const { axios } = await run({ read: ['_notes/art', '_books', '_other', '_exact', '_all/x', '_user/alice'] }, {}, { requestFirst: true, calls: [
      { name: 'jasper', args: { method: 'GET', path: '/api/v1/ref/page?query=_notes' } },
    ] });
    expect(axios.request.mock.calls[0][0].headers['Read-Access']).toBe('_notes/art@test,_books@test,_all/x@test');
  });

  it('uses admin Navi overrides, not Navi defaults or per-Ref Navi fields', async () => {
    const get = vi.fn(async (url: string, { params }) => {
      if (url.endsWith('/plugin')) return { data: params.tag === 'plugin/llm'
        ? { defaults: { role: 'ROLE_VIEWER', provider: 'openai', model: 'global' } }
        : { config: { llm: { model: 'navi', maxTokens: 75 } }, defaults: { model: 'ignored' } } };
      return { data: { content: [] } };
    });
    const require = (name: string) => ({
      fs: { readFileSync: () => JSON.stringify({
        url: 'spec:test', tags: ['plugin/delta/ai/navi'],
        plugins: { 'plugin/llm': { maxTokens: 50 }, 'plugin/delta/ai/navi': { maxTokens: 100 } },
      }) },
      axios: { get }, uuid: { v4: () => 'test-id' },
    })[name];
    const log = vi.fn();
    await new Function('require', 'process', 'console', `return (async () => {${naviQueryPlugin.config?.script}})()`)(
      require, { env: { JASPER_API: 'http://jasper.test' } }, { log, error: vi.fn() });
    expect(JSON.parse(log.mock.calls[0][0]).ref[0].plugins['plugin/llm']).toMatchObject({
      role: 'ROLE_VIEWER', provider: 'openai', model: 'navi', maxTokens: 50,
    });
  });

  it('ignores a missing plugin/llm and drops lower layer provider settings when switching providers', async () => {
    const get = vi.fn(async (url: string, { params }) => {
      if (url.endsWith('/plugin')) {
        if (params.tag === 'plugin/llm') throw { response: { status: 404 } };
        return { data: { config: { llm: { provider: 'anthropic', model: 'claude', apiKeyTag: '+plugin/secret/claude' } } } };
      }
      return { data: { content: [] } };
    });
    const require = (name: string) => ({
      fs: { readFileSync: () => JSON.stringify({
        url: 'spec:test', tags: ['plugin/delta/ai/navi'], plugins: { 'plugin/llm': { provider: 'openai' } },
      }) },
      axios: { get }, uuid: { v4: () => 'test-id' },
    })[name];
    const log = vi.fn();
    await new Function('require', 'process', 'console', `return (async () => {${naviQueryPlugin.config?.script}})()`)(
      require, { env: { JASPER_API: 'http://jasper.test' } }, { log, error: vi.fn() });
    const config = JSON.parse(log.mock.calls[0][0]).ref[0].plugins['plugin/llm'];
    expect(config.provider).toBe('openai');
    expect(config.model).toBeUndefined();
    expect(config.apiKeyTag).toBeUndefined();
  });
});

describe('aiQueryPlugin', () => {
  it('downloads media and retries without it when the provider rejects it', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['https://example.test/image.png'],
      plugins: { 'plugin/llm': { provider: 'gemini' } },
    };
    const source = {
      url: 'https://example.test/image.png',
      title: 'Image',
      comment: '',
      tags: ['public', 'plugin/image'],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (url.endsWith('/repl/cache')) {
          return { data: Buffer.from('image'), headers: { 'content-type': 'image/png' } };
        }
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [source] } };
        return { data: { content: [] } };
      }),
    };
    const generateContent = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('unsupported media'), { status: 415 }))
      .mockResolvedValueOnce({
        candidates: [{ content: { parts: [{ text: 'Fallback answer' }] } }],
        usageMetadata: {
          promptTokenCount: 2,
          candidatesTokenCount: 3,
          totalTokenCount: 5,
        },
      });
    class GoogleGenAI {
      models = { generateContent };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(generateContent.mock.calls[0][0].contents)
      .toEqual(expect.arrayContaining([expect.objectContaining({
        parts: expect.arrayContaining([expect.objectContaining({
          inlineData: expect.objectContaining({ mimeType: 'image/png' }),
        })]),
      })]));
    expect(generateContent.mock.calls[1][0].contents)
      .not.toEqual(expect.arrayContaining([expect.objectContaining({
        parts: expect.arrayContaining([expect.objectContaining({ inlineData: expect.anything() })]),
      })]));
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref).toContainEqual(expect.objectContaining({
      sources: [bundle.ref[0].url],
      comment: expect.stringContaining('rejected the media input'),
      tags: expect.arrayContaining(['internal', '+plugin/log']),
    }));
  });

  it('uploads generated media and rewrites its references', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: [],
      modified: 'placeholder-cursor',
      plugins: { 'plugin/llm': { provider: 'gemini', json: true } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query: string } }) => {
        const query = options.params.query;
        if (query.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        return { data: { content: [] } };
      }),
      post: vi.fn()
        .mockResolvedValueOnce({
          data: {
            url: 'cache:image',
            tags: ['_plugin/cache'],
            modified: 'cache-cursor',
            metadata: { ignored: true },
          },
        })
        .mockResolvedValueOnce({
          data: { url: 'cache:pdf', tags: ['_plugin/cache'], metadata: { ignored: true } },
        }),
    };
    class GoogleGenAI {
      models = {
        generateContent: async () => ({
          candidates: [{
            content: {
              parts: [
                { text: JSON.stringify({
                  ref: [{
                    url: 'ai:part1',
                    title: 'Generated image',
                    comment: '![Generated](ai:part1)',
                    sources: ['ai:part1'],
                    tags: ['plugin/image'],
                    plugins: { 'plugin/image': { url: 'ai:part1', width: 512 } },
                  }, {
                    url: 'add:pdf',
                    tags: ['plugin/image'],
                    plugins: { 'plugin/image': { url: 'ai:part2' } },
                  }],
                }) },
                { inlineData: { mimeType: 'image/png', data: Buffer.from('image').toString('base64') } },
                { inlineData: { mimeType: 'application/pdf', data: Buffer.from('pdf').toString('base64') } },
              ],
            },
          }],
          usageMetadata: {
            promptTokenCount: 2,
            candidatesTokenCount: 3,
            totalTokenCount: 5,
          },
        }),
      };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(axios.post).toHaveBeenCalledTimes(2);
    expect(axios.post.mock.calls.map(call => call[1].toString())).toEqual(['image', 'pdf']);
    expect(bundle.ref[0].comment).toBe('![Generated](cache:image)');
    expect(bundle.ref[0].sources).toContain('cache:image');
    expect(bundle.ref[0].plugins['plugin/image']).toEqual({
      url: 'cache:image',
      width: 512,
    });
    expect(bundle.ref[0]).toMatchObject({
      url: 'ai:response',
      modified: 'placeholder-cursor',
    });
    expect(bundle.ref[1].plugins['plugin/image'].url).toBe('cache:pdf');
    expect(bundle.ref[2]).toMatchObject({
      url: 'cache:image',
      modified: 'cache-cursor',
      tags: expect.arrayContaining(['_plugin/cache']),
    });
    expect(bundle.ref[0].plugins['plugin/image'].url).toBe(bundle.ref[2].url);
  });

  it('adds generated media embedded in the response as sources', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['spec:question'],
      plugins: { 'plugin/llm': { provider: 'gemini', json: true } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query: string } }) => {
        const query = options.params.query;
        if (query.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        return { data: { content: [] } };
      }),
      post: vi.fn().mockResolvedValueOnce({ data: { url: 'cache:image', tags: ['_plugin/cache'] } }),
    };
    class GoogleGenAI {
      models = {
        generateContent: async () => ({
          candidates: [{
            content: {
              parts: [
                { text: JSON.stringify({
                  ref: [{
                    title: 'Here is your image',
                    comment: 'Done: ![Cat](ai:part1)',
                  }, {
                    url: 'ai:part1',
                    title: 'Cat',
                    tags: ['plugin/image'],
                  }],
                }) },
                { inlineData: { mimeType: 'image/png', data: Buffer.from('image').toString('base64') } },
              ],
            },
          }],
          usageMetadata: {
            promptTokenCount: 2,
            candidatesTokenCount: 3,
            totalTokenCount: 5,
          },
        }),
      };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('Done: ![Cat](cache:image)');
    expect(bundle.ref[0].sources).toEqual(['spec:question', 'cache:image']);
    const image = bundle.ref.find((r: any) => r.url === 'cache:image');
    expect(image.sources || []).not.toContain('cache:image');
  });

  it('adds public user tags from the parent ref to non-public assets', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: [],
      plugins: { 'plugin/llm': { provider: 'gemini', json: true } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query: string } }) => {
        const query = options.params.query;
        if (query.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        return { data: { content: [] } };
      }),
      post: vi.fn()
        .mockResolvedValueOnce({ data: { url: 'cache:image', tags: ['_plugin/cache'] } })
        .mockResolvedValueOnce({ data: { url: 'cache:embedded', tags: ['_plugin/cache'] } }),
    };
    class GoogleGenAI {
      models = {
        generateContent: async () => ({
          candidates: [{
            content: {
              parts: [
                { text: JSON.stringify({
                  ref: [{
                    url: 'ai:part1',
                    title: 'Generated image',
                    tags: ['plugin/image'],
                  }, {
                    url: 'add:private',
                    tags: ['note'],
                  }, {
                    url: 'add:public',
                    tags: ['public', 'note'],
                  }, {
                    url: 'add:embedded',
                    tags: ['plugin/image', 'embedded'],
                    plugins: { 'plugin/image': { url: 'ai:part2' } },
                  }, {
                    url: 'add:missing',
                    tags: ['plugin/image', 'missing'],
                    plugins: { 'plugin/image': { url: 'ai:part' } },
                  }],
                }) },
                { inlineData: { mimeType: 'image/png', data: Buffer.from('image').toString('base64') } },
                { inlineData: { mimeType: 'image/png', data: Buffer.from('embedded').toString('base64') } },
              ],
            },
          }],
          usageMetadata: {
            promptTokenCount: 2,
            candidatesTokenCount: 3,
            totalTokenCount: 5,
          },
        }),
      };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai', '+plugin/debug', '+user/chris', '_user/bob', 'user/alice', 'users'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    const bundle = JSON.parse(output.mock.calls[0][0]);
    const userTags = ['user/chris', 'user/bob', 'user/alice'];
    expect(bundle.ref[0].tags).toEqual(expect.arrayContaining(userTags));
    expect(bundle.ref.find((r: any) => r.title === undefined && r.tags.includes('note') && !r.tags.includes('public')).tags)
      .toEqual(expect.arrayContaining(['note', ...userTags]));
    const publicRef = bundle.ref.find((r: any) => r.tags.includes('public'));
    expect(publicRef.tags).toEqual(['public', 'note']);
    const cache = bundle.ref.find((r: any) => r.url === 'cache:image');
    expect(cache.tags).toEqual(expect.arrayContaining(['_plugin/cache', ...userTags]));
    expect(cache.tags).not.toContain('users');
    const embedded = bundle.ref.find((r: any) => r.url === 'cache:embedded');
    expect(embedded.tags).toEqual(expect.arrayContaining(['_plugin/cache', ...userTags]));
    const log = bundle.ref.find((r: any) => r.tags.includes('+plugin/log'));
    expect(log.tags).toEqual(expect.arrayContaining(['internal', '+plugin/log', ...userTags]));
    const debug = bundle.ref.find((r: any) => r.title === 'Debugging sources');
    expect(debug.tags).toEqual(expect.arrayContaining(['internal', '+plugin/log', ...userTags]));
  });

  it('logs unavailable generated media parts', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: [],
      plugins: { 'plugin/llm': { provider: 'gemini', json: true } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query: string } }) => {
        const query = options.params.query;
        if (query.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        return { data: { content: [] } };
      }),
      post: vi.fn(),
    };
    class GoogleGenAI {
      models = {
        generateContent: async () => ({
          candidates: [{
            content: {
              parts: [{ text: JSON.stringify({
                ref: [{
                  title: 'Missing image',
                  comment: '![Missing](ai:part2) ![Invalid](ai:part)',
                  sources: ['ai:part'],
                  tags: ['plugin/image'],
                  plugins: { 'plugin/image': { url: 'ai:part' } },
                }, {
                  url: 'ai:part2',
                  tags: ['plugin/image'],
                }, {
                  url: 'ai:part',
                  tags: ['plugin/image'],
                }],
              }) }],
            },
          }],
          usageMetadata: {
            promptTokenCount: 2,
            candidatesTokenCount: 3,
            totalTokenCount: 5,
          },
        }),
      };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(axios.post).not.toHaveBeenCalled();
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).not.toContain('(ai:part)');
    expect(bundle.ref[0].sources).not.toContain('ai:part');
    expect(bundle.ref[0].tags).not.toContain('plugin/image');
    expect(bundle.ref[0].plugins['plugin/image']).toBeUndefined();
    expect(bundle.ref).not.toContainEqual(expect.objectContaining({ url: 'ai:part' }));
    expect(bundle.ref).toContainEqual(expect.objectContaining({
      sources: ['ai:part2'],
      comment: 'AI response referenced unavailable media asset ai:part2',
      tags: expect.arrayContaining(['internal', '+plugin/log']),
    }));
    expect(bundle.ref).toContainEqual(expect.objectContaining({
      sources: ['ai:part'],
      comment: 'AI response referenced unavailable media asset ai:part',
      tags: expect.arrayContaining(['internal', '+plugin/log']),
    }));
  });

  it('generates with Muse Wonder through the Meta Model API', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['https://example.test/image.png'],
      plugins: { 'plugin/llm': { provider: 'meta' } },
    };
    const source = {
      url: 'https://example.test/image.png',
      title: 'Image',
      comment: 'What is this?',
      tags: ['public', 'plugin/image'],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (url.endsWith('/repl/cache')) {
          return { data: Buffer.from('image'), headers: { 'content-type': 'image/png' } };
        }
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'meta-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [source] } };
        return { data: { content: [] } };
      }),
    };
    const create = vi.fn(async () => ({
      output_text: 'A test image',
      usage: { input_tokens: 5, output_tokens: 3, total_tokens: 8 },
    }));
    const clientOptions = vi.fn();
    class OpenAi {
      responses = { create };
      constructor(options: unknown) {
        clientOptions(options);
      }
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/ref/page', expect.objectContaining({
      params: { query: '+plugin/secret/meta@' },
    }));
    expect(clientOptions).toHaveBeenCalledWith({ apiKey: 'meta-key', baseURL: 'https://api.meta.ai/v1' });
    expect(create).toHaveBeenCalledTimes(1);
    const request = (create.mock.calls[0] as unknown[])[0] as any;
    expect(request.model).toBe('muse-wonder-1.0');
    expect(request.input).toContainEqual(expect.objectContaining({
      role: 'user',
      content: expect.arrayContaining([expect.objectContaining({
        type: 'input_image',
        image_url: expect.stringMatching(/^data:image\/png;base64,/),
      })]),
    }));
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('A test image');
    expect(bundle.ref[0].plugins['plugin/llm']).toEqual(expect.objectContaining({
      provider: 'meta',
      model: 'muse-wonder-1.0',
    }));
  });

  it('generates with Amazon Ergo by default through the Bedrock Responses API', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['spec:prev', 'https://example.test/image.png'],
      plugins: { 'plugin/llm': { provider: 'bedrock', json: true } },
    };
    const sources = [
      {
        url: 'spec:prev',
        title: 'Previous',
        comment: 'Earlier reply',
        tags: ['public', '+plugin/delta/ai'],
      },
      {
        url: 'https://example.test/image.png',
        title: 'Image',
        comment: 'Describe this',
        tags: ['public', 'plugin/image'],
      },
    ];
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'bedrock-key' }] } };
        if (query === '!+system/prompt') return { data: { content: sources } };
        return { data: { content: [] } };
      }),
    };
    const create = vi.fn(async () => ({
      output_text: '{"ref":[{"title":"Ergo","comment":"Bedrock answer"}]}',
      usage: {
        input_tokens: 10,
        output_tokens: 4,
        total_tokens: 14,
        input_tokens_details: { cached_tokens: 3 },
      },
    }));
    const clientOptions = vi.fn();
    class OpenAi {
      responses = { create };
      constructor(options: unknown) {
        clientOptions(options);
      }
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai', 'plugin/llm/search'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/ref/page', expect.objectContaining({
      params: { query: '+plugin/secret/bedrock@' },
    }));
    expect(axios.get).not.toHaveBeenCalledWith('http://jasper.test/pub/api/v1/repl/cache', expect.anything());
    expect(clientOptions).toHaveBeenCalledWith({
      apiKey: 'bedrock-key',
      baseURL: 'https://bedrock-runtime.us-west-2.amazonaws.com/openai/v1',
    });
    expect(create).toHaveBeenCalledTimes(1);
    const request = (create.mock.calls[0] as unknown[])[0] as any;
    expect(request.model).toBe('global.amazon.ergo-1.0');
    expect(request.store).toBe(false);
    expect(request.tools).toBeUndefined();
    expect(request.text.format.type).toBe('json_object');
    expect(request.instructions).toContain('system:json-prompt');
    expect(request.input.some((m: any) => m.role === 'system')).toBe(false);
    expect(request.input).toContainEqual(expect.objectContaining({
      role: 'assistant',
      content: [expect.objectContaining({ type: 'output_text' })],
    }));
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('Bedrock answer');
    expect(bundle.ref[0].plugins['plugin/llm']).toEqual(expect.objectContaining({
      provider: 'bedrock',
      model: 'global.amazon.ergo-1.0',
      thinking: true,
      usage: {
        promptTokens: 7,
        completionTokens: 4,
        totalTokens: 14,
        cacheCreationTokens: 0,
        cacheReadTokens: 3,
      },
    }));
    expect(bundle.ref).toContainEqual(expect.objectContaining({
      comment: 'bedrock (global.amazon.ergo-1.0) does not support plugin/image input.',
    }));
  });

  it('generates with Kimi through Chat Completions with image input', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['https://example.test/image.png'],
      plugins: { 'plugin/llm': { provider: 'kimi', json: true } },
    };
    const image = {
      url: 'https://example.test/image.png',
      title: 'Image',
      comment: 'Describe this',
      tags: ['public', 'plugin/image'],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
        if (url.endsWith('/repl/cache')) return { data: 'png', headers: { 'content-type': 'image/png' } };
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'kimi-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [image] } };
        return { data: { content: [] } };
      }),
    };
    const create = vi.fn(async () => ({
      choices: [{ message: { content: '{"ref":[{"title":"Kimi","comment":"Kimi answer"}]}' } }],
      usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14, cached_tokens: 3 },
    }));
    const clientOptions = vi.fn();
    class OpenAi {
      chat = { completions: { create } };
      constructor(options: unknown) {
        clientOptions(options);
      }
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(clientOptions).toHaveBeenCalledWith({ apiKey: 'kimi-key', baseURL: 'https://api.moonshot.ai/v1' });
    const request = (create.mock.calls[0] as unknown[])[0] as any;
    expect(request.model).toBe('kimi-k3.1-pro');
    expect(request.response_format).toEqual({ type: 'json_object' });
    expect(request.messages.find((m: any) => m.role === 'system').content).toEqual(expect.any(String));
    expect(request.messages.find((m: any) => m.role === 'user').content).toContainEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,' + Buffer.from('png').toString('base64') },
    });
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('Kimi answer');
    expect(bundle.ref[0].plugins['plugin/llm'].usage).toEqual(expect.objectContaining({
      promptTokens: 7,
      cacheReadTokens: 3,
    }));
  });

  it('generates with GLM 5.4 by default through Z.AI Chat Completions with multimodal input', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: [
        'https://example.test/image.png',
        'https://example.test/clip.mp4',
        'https://example.test/report.pdf',
      ],
      plugins: { 'plugin/llm': { provider: 'glm', json: true } },
    };
    const image = {
      url: 'https://example.test/image.png',
      title: 'Image',
      comment: 'Describe this',
      tags: ['public', 'plugin/image'],
    };
    const video = {
      url: 'https://example.test/clip.mp4',
      title: 'Video',
      comment: 'Watch this',
      tags: ['public', 'plugin/video'],
    };
    const pdf = {
      url: 'https://example.test/report.pdf',
      title: 'Report',
      comment: 'Read this',
      tags: ['public', 'plugin/pdf'],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string; url?: string } }) => {
        if (url.endsWith('/repl/cache')) {
          if (options.params.url?.endsWith('.mp4')) return { data: 'mp4', headers: { 'content-type': 'video/mp4' } };
          if (options.params.url?.endsWith('.pdf')) return { data: 'pdf', headers: { 'content-type': 'application/pdf' } };
          return { data: 'png', headers: { 'content-type': 'image/png' } };
        }
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'glm-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [image, video, pdf] } };
        return { data: { content: [] } };
      }),
    };
    const create = vi.fn(async () => ({
      choices: [{ message: { content: '{"ref":[{"title":"GLM","comment":"GLM answer"}]}' } }],
      usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17, prompt_tokens_details: { cached_tokens: 4 } },
    }));
    const clientOptions = vi.fn();
    class OpenAi {
      chat = { completions: { create } };
      constructor(options: unknown) {
        clientOptions(options);
      }
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/ref/page', expect.objectContaining({
      params: { query: '+plugin/secret/glm@' },
    }));
    expect(clientOptions).toHaveBeenCalledWith({ apiKey: 'glm-key', baseURL: 'https://api.z.ai/api/paas/v4' });
    const request = (create.mock.calls[0] as unknown[])[0] as any;
    expect(request.model).toBe('glm-5.4');
    expect(request.max_tokens).toBe(64_000);
    expect(request.response_format).toEqual({ type: 'json_object' });
    const userMessages = request.messages.filter((m: any) => m.role === 'user');
    expect(userMessages[0].content).toContainEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,' + Buffer.from('png').toString('base64') },
    });
    expect(userMessages[1].content).toContainEqual({
      type: 'video_url',
      video_url: { url: 'data:video/mp4;base64,' + Buffer.from('mp4').toString('base64') },
    });
    expect(userMessages[2].content).toContainEqual({
      type: 'file',
      file: {
        filename: 'report.pdf',
        file_data: 'data:application/pdf;base64,' + Buffer.from('pdf').toString('base64'),
      },
    });
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('GLM answer');
    expect(bundle.ref[0].plugins['plugin/llm']).toEqual(expect.objectContaining({
      provider: 'glm',
      model: 'glm-5.4',
      thinking: true,
      usage: expect.objectContaining({
        promptTokens: 8,
        completionTokens: 5,
        totalTokens: 17,
        cacheReadTokens: 4,
      }),
    }));
  });

  it('treats text-only GLM 5.3 models as text-only by default', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['https://example.test/image.png'],
      plugins: { 'plugin/llm': { provider: 'glm', model: 'glm-5.3' } },
    };
    const image = {
      url: 'https://example.test/image.png',
      title: 'Image',
      comment: 'Describe this',
      tags: ['public', 'plugin/image'],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
        if (url.endsWith('/repl/cache')) return { data: 'png', headers: { 'content-type': 'image/png' } };
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'glm-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [image] } };
        return { data: { content: [] } };
      }),
    };
    const create = vi.fn(async () => ({
      choices: [{ message: { content: 'GLM 5.3 answer' } }],
      usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
    }));
    class OpenAi {
      chat = { completions: { create } };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    const request = (create.mock.calls[0] as unknown[])[0] as any;
    expect(request.model).toBe('glm-5.3');
    expect(request.messages.find((m: any) => m.role === 'user').content).toEqual(expect.any(String));
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref).toContainEqual(expect.objectContaining({
      title: 'AI media ingestion',
      comment: 'glm (glm-5.3) does not support plugin/image input.',
    }));
  });

  it('generates with SubQ Savant through Chat Completions with image and PDF input', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: [
        'https://example.test/image.png',
        'https://example.test/report.pdf',
      ],
      plugins: { 'plugin/llm': { provider: 'subq', json: true } },
    };
    const image = {
      url: 'https://example.test/image.png',
      title: 'Image',
      comment: 'Describe this',
      tags: ['public', 'plugin/image'],
    };
    const pdf = {
      url: 'https://example.test/report.pdf',
      title: 'Report',
      comment: 'Read this',
      tags: ['public', 'plugin/pdf'],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string; url?: string } }) => {
        if (url.endsWith('/repl/cache')) {
          if (options.params.url?.endsWith('.pdf')) return { data: 'pdf', headers: { 'content-type': 'application/pdf' } };
          return { data: 'png', headers: { 'content-type': 'image/png' } };
        }
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'subq-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [image, pdf] } };
        return { data: { content: [] } };
      }),
    };
    const create = vi.fn(async () => ({
      choices: [{ message: { content: '{"ref":[{"title":"Savant","comment":"Savant answer"}]}' } }],
      usage: { prompt_tokens: 15, completion_tokens: 6, total_tokens: 21, prompt_tokens_details: { cached_tokens: 5 } },
    }));
    const clientOptions = vi.fn();
    class OpenAi {
      chat = { completions: { create } };
      constructor(options: unknown) {
        clientOptions(options);
      }
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/ref/page', expect.objectContaining({
      params: { query: '+plugin/secret/subq@' },
    }));
    expect(clientOptions).toHaveBeenCalledWith({ apiKey: 'subq-key', baseURL: 'https://api.subq.ai/v1' });
    const request = (create.mock.calls[0] as unknown[])[0] as any;
    expect(request.model).toBe('subq-savant-latest');
    expect(request.max_tokens).toBe(64_000);
    expect(request.response_format).toEqual({ type: 'json_object' });
    const userMessages = request.messages.filter((m: any) => m.role === 'user');
    expect(userMessages[0].content).toContainEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,' + Buffer.from('png').toString('base64') },
    });
    expect(userMessages[1].content).toContainEqual({
      type: 'file',
      file: {
        filename: 'report.pdf',
        file_data: 'data:application/pdf;base64,' + Buffer.from('pdf').toString('base64'),
      },
    });
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('Savant answer');
    expect(bundle.ref[0].plugins['plugin/llm']).toEqual(expect.objectContaining({
      provider: 'subq',
      model: 'subq-savant-latest',
      thinking: true,
      usage: expect.objectContaining({
        promptTokens: 10,
        completionTokens: 6,
        totalTokens: 21,
        cacheReadTokens: 5,
      }),
    }));
  });

  it('supports custom AWS regions, other Bedrock models, and rejects invalid regions', async () => {
    const runBedrock = async (region?: string, model?: string) => {
      const response = {
        url: 'ai:response',
        title: 'Response',
        comment: '',
        tags: ['+plugin/placeholder'],
        sources: ['https://example.test/image.png'],
        plugins: { 'plugin/llm': { provider: 'bedrock', region, model } },
      };
      const image = {
        url: 'https://example.test/image.png',
        title: 'Image',
        comment: 'Describe this',
        tags: ['public', 'plugin/image'],
      };
      const axios = {
        get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
          if (url.endsWith('/repl/cache')) return { data: 'png', headers: { 'content-type': 'image/png' } };
          const query = options.params.query;
          if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
          if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'bedrock-key' }] } };
          if (query === '!+system/prompt') return { data: { content: [image] } };
          return { data: { content: [] } };
        }),
      };
      const create = vi.fn(async () => ({
        output_text: 'Regional answer',
        usage: { input_tokens: 2, output_tokens: 3, total_tokens: 5 },
      }));
      const clientOptions = vi.fn();
      class OpenAi {
        responses = { create };
        constructor(options: unknown) {
          clientOptions(options);
        }
      }
      const require = (module: string) => ({
        'buffer': { Buffer },
        'uuid': { v4: () => 'test-id' },
        'axios': axios,
        'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
        'openai': OpenAi,
      })[module];
      const output = vi.fn();
      const run = new Function(
        'require',
        'process',
        'console',
        `return (async () => {${aiQueryPlugin.config?.script}})()`,
      );
      await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });
      return { clientOptions, create, bundle: JSON.parse(output.mock.calls[0][0]) };
    };

    const { clientOptions, create, bundle } = await runBedrock('us-east-1', 'us.anthropic.claude-opus-5-5-v1:0');
    expect(clientOptions).toHaveBeenCalledWith({
      apiKey: 'bedrock-key',
      baseURL: 'https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1',
    });
    const request = (create.mock.calls[0] as unknown[])[0] as any;
    expect(request.model).toBe('us.anthropic.claude-opus-5-5-v1:0');
    expect(request.input[0].content).toContainEqual(expect.objectContaining({ type: 'input_image' }));
    expect(bundle.ref[0].plugins['plugin/llm']).toEqual(expect.objectContaining({
      region: 'us-east-1',
      thinking: false,
    }));

    await expect(runBedrock('us-east-1.attacker.example#')).rejects.toThrow('Invalid AWS region');
  });

  const runSearch = async (outputText: string) => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['spec:question'],
      plugins: { 'plugin/llm': { provider: 'openai', json: true } },
    };
    const source = {
      url: 'spec:question',
      title: 'Question',
      comment: 'What is the news?',
      tags: ['public', 'plugin/llm/search'],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [source] } };
        return { data: { content: [] } };
      }),
    };
    const create = vi.fn(async () => ({
      output_text: outputText,
      usage: { input_tokens: 5, output_tokens: 3, total_tokens: 8 },
    }));
    class OpenAi {
      responses = { create };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai', 'plugin/llm/search'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );
    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });
    return { create, output };
  };

  it('falls back to text when web search returns non-JSON', async () => {
    const { create, output } = await runSearch('Plain text answer with [citation](https://example.test)');
    const request = (create.mock.calls[0] as unknown[])[0] as any;
    expect(request.tools).toContainEqual({ type: 'web_search' });
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].title).toBe('Response');
    expect(bundle.ref[0].comment).toBe('Plain text answer with [citation](https://example.test)');
    expect(bundle.ref[0].tags).toContain('plugin/llm/search');
  });

  it('parses JSON wrapped in a code fence when web search is enabled', async () => {
    const { output } = await runSearch('```json\n{"ref":[{"title":"Fenced","comment":"From search"}]}\n```');
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].title).toBe('Fenced');
    expect(bundle.ref[0].comment).toBe('From search');
  });

  it('does not fall back to text when web search returns truncated JSON', async () => {
    await expect(runSearch('{"ref":[{"title":"Cut","comment":"This is cut o')).rejects.toThrow();
  });

  const runApiKey = async (apiKeyTag: string, canReadTag = true) => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['spec:question'],
      plugins: { 'plugin/llm': { provider: 'openai', apiKeyTag } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { headers: Record<string, string>, params: { query?: string } }) => {
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith(apiKeyTag) && options.headers['User-Role'] === 'ROLE_ADMIN') return { data: { content: [{ comment: 'api-key' }] } };
        return { data: { content: [] } };
      }),
      head: vi.fn(async (_url: string, options: { validateStatus: (status: number) => boolean }) => {
        const status = canReadTag ? 404 : 403;
        if (!options.validateStatus(status)) throw Object.assign(new Error('Forbidden'), { response: { status } });
        return { status };
      }),
    };
    const create = vi.fn(async () => ({
      output_text: 'Answer',
      usage: { input_tokens: 5, output_tokens: 3, total_tokens: 8 },
    }));
    const clientOptions = vi.fn();
    class OpenAi {
      responses = { create };
      constructor(options: unknown) {
        clientOptions(options);
      }
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai', '+user/alice'] }) },
      'openai': OpenAi,
      'crypto': crypto,
    })[module];
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );
    const result = run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: vi.fn(), error: vi.fn() });
    const keyRequests = () => axios.get.mock.calls.filter(call => call[1].params.query?.startsWith(apiKeyTag)).map(call => call[1]);
    return { result, keyRequests, clientOptions, head: axios.head };
  };

  it('reads protected API keys without checking tag access', async () => {
    const { result, keyRequests, clientOptions, head } = await runApiKey('+plugin/secret/openai');
    await result;
    expect(head).not.toHaveBeenCalled();
    expect(keyRequests()).toEqual([expect.objectContaining({ headers: expect.objectContaining({ 'User-Role': 'ROLE_ADMIN' }) })]);
    expect(clientOptions).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'api-key' }));
  });

  it('reads private API keys when the author can read the tag', async () => {
    const { result, keyRequests, clientOptions, head } = await runApiKey('_plugin/secret/openai');
    await result;
    expect(head).toHaveBeenCalledWith('http://jasper.test/api/v1/ext', expect.objectContaining({
      headers: expect.objectContaining({ 'User-Tag': '+user/alice' }),
      params: { tag: '_plugin/secret/openai' },
    }));
    expect(keyRequests()).toEqual([expect.objectContaining({ headers: expect.objectContaining({ 'User-Role': 'ROLE_ADMIN' }) })]);
    expect(clientOptions).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'api-key' }));
  });

  it('refuses private API keys when the author cannot read the tag', async () => {
    const { result, keyRequests, clientOptions } = await runApiKey('_plugin/secret/openai', false);
    await expect(result).rejects.toThrow();
    expect(keyRequests()).toHaveLength(0);
    expect(clientOptions).not.toHaveBeenCalled();
  });

  it('refuses public API key tags', async () => {
    const { result, keyRequests, clientOptions, head } = await runApiKey('secret/openai');
    await expect(result).rejects.toThrow('API key tag must be protected or private');
    expect(head).not.toHaveBeenCalled();
    expect(keyRequests()).toHaveLength(0);
    expect(clientOptions).not.toHaveBeenCalled();
  });

  it('refuses API key tags that are queries', async () => {
    const { result, keyRequests, clientOptions, head } = await runApiKey('+plugin/secret/missing|_plugin/secret/alice');
    await expect(result).rejects.toThrow('API key tag must be protected or private');
    expect(head).not.toHaveBeenCalled();
    expect(keyRequests()).toHaveLength(0);
    expect(clientOptions).not.toHaveBeenCalled();
  });

  const runMedia = async (llm: Record<string, unknown>, create: ReturnType<typeof vi.fn>) => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['https://example.test/image.png'],
      plugins: { 'plugin/llm': llm },
    };
    const source = {
      url: 'https://example.test/image.png',
      title: 'Image',
      comment: '',
      tags: ['public', 'plugin/image'],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (url.endsWith('/repl/cache')) {
          return { data: Buffer.from('image'), headers: { 'content-type': 'image/png' } };
        }
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [source] } };
        return { data: { content: [] } };
      }),
    };
    class OpenAi {
      responses = { create };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );
    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });
    return { axios, bundle: JSON.parse(output.mock.calls[0][0]) };
  };
  const openAiAnswer = { output_text: 'Answer', output: [], usage: { input_tokens: 2, output_tokens: 3, total_tokens: 5 } };
  const imageParts = (call: any[]) => call[0].input.flatMap((m: any) => m.content).filter((c: any) => c.type === 'input_image');

  it('sends images to OpenAI models it does not know about', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);

    const { bundle } = await runMedia({ provider: 'openai', model: 'gpt-9-nova' }, create);

    expect(create).toHaveBeenCalledTimes(1);
    expect(imageParts(create.mock.calls[0])).toEqual([
      { type: 'input_image', image_url: 'data:image/png;base64,' + Buffer.from('image').toString('base64') },
    ]);
    expect(create.mock.calls[0][0].tools).toEqual([{ type: 'image_generation' }]);
    expect(bundle.ref).not.toContainEqual(expect.objectContaining({ title: 'AI media ingestion' }));
  });

  it('drops the OpenAI image_generation tool when another image provider is set', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);

    await runMedia({ provider: 'openai', model: 'gpt-9-nova', imageProvider: 'gemini' }, create);

    expect(create.mock.calls[0][0].tools ?? []).not.toContainEqual({ type: 'image_generation' });
    expect(create.mock.calls[0][0].input).toContainEqual(expect.objectContaining({
      role: 'system',
      content: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining('ai:image/N') })]),
    }));
  });

  it('retries OpenAI without images when the model rejects them and logs it', async () => {
    const create = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('image input not supported'), { status: 400 }))
      .mockResolvedValueOnce(openAiAnswer);

    const { bundle } = await runMedia({ provider: 'openai', model: 'gpt-9-nova-mini' }, create);

    expect(create).toHaveBeenCalledTimes(2);
    expect(imageParts(create.mock.calls[0])).toHaveLength(1);
    expect(imageParts(create.mock.calls[1])).toHaveLength(0);
    expect(create.mock.calls[0][0].tools).toBeUndefined();
    expect(bundle.ref[0].comment).toBe('Answer');
    expect(bundle.ref).toContainEqual(expect.objectContaining({
      comment: 'openai (gpt-9-nova-mini) rejected the media input.',
      tags: expect.arrayContaining(['internal', '+plugin/log']),
    }));
  });

  it('skips images for models without vision', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);

    const { axios, bundle } = await runMedia({ provider: 'x', model: 'grok-2' }, create);

    expect(axios.get).not.toHaveBeenCalledWith('http://jasper.test/pub/api/v1/repl/cache', expect.anything());
    expect(imageParts(create.mock.calls[0])).toHaveLength(0);
    expect(bundle.ref).toContainEqual(expect.objectContaining({
      comment: 'x (grok-2) does not support plugin/image input.',
    }));
  });

  it('sends images when vision is on', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);

    const { bundle } = await runMedia({ provider: 'x', model: 'grok-2', vision: true }, create);

    expect(imageParts(create.mock.calls[0])).toHaveLength(1);
    expect(bundle.ref).not.toContainEqual(expect.objectContaining({ title: 'AI media ingestion' }));
  });

  it('asks for JSON in JSON mode without any system prompts', async () => {
    const create = vi.fn().mockResolvedValueOnce({ ...openAiAnswer, output_text: '{"ref":[{"comment":"Answer"}]}' });

    const { bundle } = await runMedia({ provider: 'openai', json: true }, create);

    const request = create.mock.calls[0][0];
    expect(request.text.format.type).toBe('json_object');
    expect(request.input.some((m: any) => m.role === 'system' && m.content.some((c: any) => /json/i.test(c.text)))).toBe(true);
    expect(bundle.ref[0].comment).toBe('Answer');
  });

  it('does not offer image generation to OpenAI audio models', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);

    await runMedia({ provider: 'openai', model: 'gpt-audio' }, create);

    expect(imageParts(create.mock.calls[0])).toHaveLength(0);
    expect(create.mock.calls[0][0].tools).toBeUndefined();
  });

  const runAnthropic = async (llm: Record<string, unknown>) => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: [],
      plugins: { 'plugin/llm': llm },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query: string } }) => {
        const query = options.params.query;
        if (query.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        return { data: { content: [] } };
      }),
    };
    const create = vi.fn().mockResolvedValueOnce({
      content: [{ type: 'text', text: 'Answer' }],
      usage: { input_tokens: 2, output_tokens: 3 },
    });
    class Anthropic {
      messages = { create };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@anthropic-ai/sdk': Anthropic,
    })[module];
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );
    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: vi.fn(), error: vi.fn() });
    return create.mock.calls[0][0];
  };

  it('uses adaptive thinking on current Claude models', async () => {
    const request = await runAnthropic({ provider: 'anthropic', thinking: true });
    expect(request.model).toBe('claude-opus-5-5');
    expect(request.thinking).toEqual({ type: 'adaptive' });
  });

  it('uses a thinking budget on older Claude models', async () => {
    for (const model of ['claude-opus-4-5-20251101', 'claude-sonnet-4-20250514', 'claude-haiku-4-5', 'claude-3-7-sonnet-latest']) {
      const request = await runAnthropic({ provider: 'anthropic', model, thinking: true, thinkingTokens: 1000 });
      expect(request.thinking).toEqual({ type: 'enabled', budget_tokens: 1000 });
    }
    for (const model of ['claude-opus-4-6', 'claude-sonnet-4-6', 'claude-fable-5-2', 'claude-haiku-5-5']) {
      const request = await runAnthropic({ provider: 'anthropic', model, thinking: true });
      expect(request.thinking).toEqual({ type: 'adaptive' });
    }
  });

  it('does not configure thinking when it is off', async () => {
    const request = await runAnthropic({ provider: 'anthropic' });
    expect(request).not.toHaveProperty('thinking');
  });

  it('defaults Gemini to gemini-4-neon with image and URL context support', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['https://example.test/image.png'],
      plugins: { 'plugin/llm': { provider: 'gemini' } },
    };
    const source = {
      url: 'https://example.test/image.png',
      title: 'Image',
      comment: '',
      tags: ['public', 'plugin/image'],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (url.endsWith('/repl/cache')) {
          return { data: Buffer.from('image'), headers: { 'content-type': 'image/png' } };
        }
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [source] } };
        return { data: { content: [] } };
      }),
    };
    const generateContent = vi.fn().mockResolvedValueOnce({
      candidates: [{ content: { parts: [{ text: 'Neon answer' }] } }],
      usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3, totalTokenCount: 5 },
    });
    class GoogleGenAI {
      models = { generateContent };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai', 'plugin/llm/search'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    const request = generateContent.mock.calls[0][0];
    expect(request.model).toBe('gemini-4-neon');
    expect(request.config.tools).toEqual([{ googleSearch: {} }, { urlContext: {} }]);
    expect(request.config.systemInstruction).toContain('ai:image/N');
    expect(request.config.systemInstruction).toContain('- https://example.test/image.png (Image)');
    expect(request.contents).toContainEqual(expect.objectContaining({
      parts: expect.arrayContaining([expect.objectContaining({
        inlineData: expect.objectContaining({ mimeType: 'image/png' }),
      })]),
    }));
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].plugins['plugin/llm'].model).toBe('gemini-4-neon');
  });

  it('generates and chains image edits from placeholders after a single Gemini call', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['cache:original'],
      plugins: { 'plugin/llm': { provider: 'gemini', json: true } },
    };
    const source = {
      url: 'cache:original',
      title: 'Original',
      comment: 'Make the sky purple',
      tags: ['public', 'plugin/image'],
    };
    const uploads: Buffer[] = [];
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (url.endsWith('/repl/cache')) {
          return { data: Buffer.from('original-bytes'), headers: { 'content-type': 'image/png' } };
        }
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/gemini')) return { data: { content: [{ comment: 'gemini-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [source] } };
        return { data: { content: [] } };
      }),
      post: vi.fn(async (_url: string, body: Buffer) => {
        uploads.push(body);
        return { data: { url: 'cache:generated-' + uploads.length, tags: ['_plugin/cache'], plugins: { '_plugin/cache': {} } } };
      }),
    };
    const imagePart = (data: string) => ({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from(data).toString('base64') } }] } }],
    });
    const generateContent = vi.fn()
      .mockResolvedValueOnce({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                ref: [
                  {
                    title: 'Re: Original',
                    comment: 'Day: ![A purple sky](ai:image/1?edit=cache:original&aspect=16:9) Night: ![The same sky at night](ai:image/2?edit=ai:image/1)',
                  },
                  { url: 'ai:image/1', title: 'Purple sky', tags: ['public', 'plugin/image'] },
                ],
              }),
            }],
          },
        }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
      })
      .mockResolvedValueOnce(imagePart('purple'))
      .mockResolvedValueOnce(imagePart('night'));
    class GoogleGenAI {
      models = { generateContent };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(generateContent).toHaveBeenCalledTimes(3);
    expect(generateContent.mock.calls[0][0].model).toBe('gemini-4-neon');
    expect(generateContent.mock.calls[1][0].model).toBe('gemini-nano-banana-3');
    expect(generateContent.mock.calls[1][0].config.imageConfig).toEqual({ aspectRatio: '16:9' });
    expect(generateContent.mock.calls[1][0].contents[0].parts).toEqual([
      { text: 'A purple sky' },
      { inlineData: { mimeType: 'image/png', data: Buffer.from('original-bytes').toString('base64') } },
    ]);
    expect(generateContent.mock.calls[2][0].config.imageConfig).toBeUndefined();
    expect(generateContent.mock.calls[2][0].contents[0].parts).toEqual([
      { text: 'The same sky at night' },
      { inlineData: { mimeType: 'image/png', data: Buffer.from('purple').toString('base64') } },
    ]);
    expect(uploads.map(String)).toEqual(['purple', 'night']);
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('Day: ![A purple sky](cache:generated-1) Night: ![The same sky at night](cache:generated-2)');
    expect(bundle.ref[0].plugins['plugin/llm'].usage.totalTokens).toBe(15);
    expect(bundle.ref[1].url).toBe('cache:generated-1');
  });

  it('generates placeholder images on Anthropic with Gemini without tool calls', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['spec:question'],
      plugins: { 'plugin/llm': { provider: 'anthropic', imageProvider: 'gemini', imageModel: 'gemini-nano-banana-2.1', json: true } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/anthropic')) return { data: { content: [{ comment: 'claude-key' }] } };
        if (query?.startsWith('+plugin/secret/gemini')) return { data: { content: [{ comment: 'gemini-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [{ url: 'spec:question', title: 'Q', comment: 'Draw a cat', tags: ['public'] }] } };
        return { data: { content: [] } };
      }),
      post: vi.fn(async () => ({ data: { url: 'cache:cat-1', tags: ['_plugin/cache'], plugins: { '_plugin/cache': {} } } })),
    };
    const create = vi.fn().mockResolvedValueOnce({
      content: [{
        type: 'tool_use',
        id: 'toolu_1',
        name: 'bundle',
        input: {
          ref: [
            { title: 'Re: Q', comment: '![A cat](ai:image/1)' },
            { url: 'ai:image/1', title: 'Cat', tags: ['public', 'plugin/image'] },
          ],
        },
      }],
      usage: { input_tokens: 10, output_tokens: 5 },
    });
    class Anthropic {
      messages = { create };
    }
    const generateContent = vi.fn().mockResolvedValueOnce({
      candidates: [{
        content: {
          parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from('cat-png').toString('base64') } }],
        },
      }],
    });
    class GoogleGenAI {
      models = { generateContent };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@anthropic-ai/sdk': Anthropic,
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].tools.map((t: any) => t.name)).toEqual(['bundle']);
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(generateContent.mock.calls[0][0].contents[0].parts).toEqual([{ text: 'A cat' }]);
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('![A cat](cache:cat-1)');
    expect(bundle.ref[1].url).toBe('cache:cat-1');
  });

  it('uses the configured Gemini key for images and uploads Markdown-only generated images', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['spec:question'],
      plugins: { 'plugin/llm': { provider: 'gemini', apiKeyTag: '+plugin/secret/mygemini' } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/mygemini')) return { data: { content: [{ comment: 'my-key' }] } };
        if (query?.startsWith('+plugin/secret/gemini')) return { data: { content: [{ comment: 'wrong-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [{ url: 'spec:question', title: 'Q', comment: 'Draw a cat', tags: ['public'] }] } };
        return { data: { content: [] } };
      }),
      post: vi.fn(async () => ({ data: { url: 'cache:cat-1', tags: ['_plugin/cache'], plugins: { '_plugin/cache': {} } } })),
    };
    const keys: string[] = [];
    const generateContent = vi.fn()
      .mockResolvedValueOnce({
        candidates: [{ content: { parts: [{ text: 'Here: ![A cat](ai:image/1)' }] } }],
      })
      .mockResolvedValueOnce({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from('cat').toString('base64') } }] } }],
      });
    class GoogleGenAI {
      models = { generateContent };
      constructor(options: { apiKey: string }) { keys.push(options.apiKey); }
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(keys.length).toBeGreaterThan(1);
    expect(keys.every(k => k === 'my-key')).toBe(true);
    expect(axios.post).toHaveBeenCalledTimes(1);
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('Here: ![A cat](cache:cat-1)');
    expect(bundle.ref.find((r: any) => r.url === 'cache:cat-1').tags).toContain('plugin/image');
  });

  it('drops placeholders with cyclic or unknown edit references and logs them', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['spec:question'],
      plugins: { 'plugin/llm': { provider: 'anthropic', imageProvider: 'gemini', imageApiKeyTag: '+plugin/secret/images', json: true } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/anthropic')) return { data: { content: [{ comment: 'claude-key' }] } };
        if (query?.startsWith('+plugin/secret/images')) return { data: { content: [{ comment: 'image-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [{ url: 'spec:question', title: 'Q', comment: 'Draw a cat', tags: ['public'] }] } };
        return { data: { content: [] } };
      }),
      post: vi.fn(async () => ({ data: { url: 'cache:cat-1', tags: ['_plugin/cache'], plugins: { '_plugin/cache': {} } } })),
    };
    const create = vi.fn().mockResolvedValueOnce({
      content: [{
        type: 'tool_use',
        id: 'toolu_1',
        name: 'bundle',
        input: {
          ref: [
            { title: 'Re: Q', comment: 'A![a](ai:image/1?edit=ai:image/2) B![b](ai:image/2?edit=ai:image/1) C![c](ai:image/3?edit=cache:missing) D![A cat](ai:image/4)' },
            { url: 'ai:image/3', title: 'Missing', tags: ['public', 'plugin/image'] },
          ],
        },
      }],
      usage: { input_tokens: 10, output_tokens: 5 },
    });
    class Anthropic {
      messages = { create };
    }
    const keys: string[] = [];
    const generateContent = vi.fn().mockResolvedValueOnce({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from('cat').toString('base64') } }] } }],
    });
    class GoogleGenAI {
      models = { generateContent };
      constructor(options: { apiKey: string }) { keys.push(options.apiKey); }
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@anthropic-ai/sdk': Anthropic,
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(keys).toEqual(['image-key']);
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('A B C D![A cat](cache:cat-1)');
    expect(bundle.ref.some((r: any) => r.title === 'Missing')).toBe(false);
    const logs = JSON.stringify(bundle.ref);
    expect(logs).toContain('Could not generate image ai:image/1');
    expect(logs).toContain('Could not generate image ai:image/2');
    expect(logs).toContain('Image to edit not found: cache:missing');
    expect(bundle.ref[0].plugins['plugin/llm'].imageApiKeyTag).toBe('+plugin/secret/images');
  });

  it('disables OpenAI built-in image generation when imageProvider is none', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);
    await runMedia({ provider: 'openai', model: 'gpt-5.6-sol', imageProvider: 'none' }, create);

    expect(create.mock.calls[0][0].tools).toBeUndefined();
    expect(JSON.stringify(create.mock.calls[0][0].input)).not.toContain('ai:image/N');
  });

  it('uses OpenAI built-in image generation when imageProvider or OpenAI imageModel is blanked', async () => {
    const createBlankProvider = vi.fn().mockResolvedValueOnce(openAiAnswer);
    await runMedia({ provider: 'openai', model: 'gpt-5.6-sol', imageProvider: '', imageModel: 'gemini-nano-banana-2.1' }, createBlankProvider);
    expect(createBlankProvider.mock.calls[0][0].tools).toEqual([{ type: 'image_generation' }]);

    const createBlankModel = vi.fn().mockResolvedValueOnce(openAiAnswer);
    await runMedia({ provider: 'openai', model: 'gpt-5.6-sol', imageProvider: 'openai', imageModel: '' }, createBlankModel);
    expect(createBlankModel.mock.calls[0][0].tools).toEqual([{ type: 'image_generation' }]);
  });

  it('prompts OpenAI with image placeholders when configured with Gemini Nano Banana defaults', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);
    await runMedia({ provider: 'openai', model: 'gpt-5.6-sol', ...llmPlugin.defaults }, create);

    expect(create.mock.calls[0][0].tools).toBeUndefined();
    expect(JSON.stringify(create.mock.calls[0][0].input)).toContain('ai:image/N');
  });

  it('uses OpenAI built-in image generation when imageProvider is switched to OpenAI with the Gemini default model', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);
    await runMedia({ provider: 'openai', model: 'gpt-5.6-sol', ...llmPlugin.defaults, imageProvider: 'openai' }, create);

    expect(create.mock.calls[0][0].tools).toEqual([{ type: 'image_generation' }]);
  });

  it('supports cross-provider OpenAI image generation on Chat Completions providers', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['spec:question'],
      plugins: { 'plugin/llm': { provider: 'ds', imageProvider: 'openai', json: true } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/ds')) return { data: { content: [{ comment: 'ds-key' }] } };
        if (query?.startsWith('+plugin/secret/openai')) return { data: { content: [{ comment: 'openai-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [{ url: 'spec:question', title: 'Q', comment: 'Draw a star', tags: ['public'] }] } };
        return { data: { content: [] } };
      }),
      post: vi.fn(async () => ({ data: { url: 'cache:star-1', tags: ['_plugin/cache'], plugins: { '_plugin/cache': {} } } })),
    };
    const chatCreate = vi.fn().mockResolvedValueOnce({
      choices: [{
        message: {
          role: 'assistant',
          content: JSON.stringify({
            ref: [
              { title: 'Re: Q', comment: '![A gold star](ai:image/1?aspect=16:9)' },
            ],
          }),
        },
      }],
      usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
    });
    const imagesGenerate = vi.fn().mockResolvedValueOnce({
      data: [{ b64_json: Buffer.from('star-png').toString('base64') }],
    });
    class OpenAi {
      chat = { completions: { create: chatCreate } };
      images = { generate: imagesGenerate };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(chatCreate).toHaveBeenCalledTimes(1);
    expect(chatCreate.mock.calls[0][0].tools).toBeUndefined();
    expect(imagesGenerate).toHaveBeenCalledWith({ model: 'gpt-image-1.5', prompt: 'A gold star', size: '1536x1024' });
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('![A gold star](cache:star-1)');
    expect(bundle.ref.some((r: any) => r.url === 'cache:star-1')).toBe(true);
  });

  it('uses the plugin/llm defaults when the query has no LLM config', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: [],
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string, tag?: string } }) => {
        const query = options.params.query;
        if (url.endsWith('/api/v1/plugin') && options.params.tag === 'plugin/llm') {
          return { data: { tag: 'plugin/llm', defaults: { provider: 'gemini', model: 'gemini-custom', maxSources: 5 } } };
        }
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        return { data: { content: [] } };
      }),
    };
    const generateContent = vi.fn().mockResolvedValueOnce({
      candidates: [{ content: { parts: [{ text: 'Default answer' }] } }],
      usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3, totalTokenCount: 5 },
    });
    class GoogleGenAI {
      models = { generateContent };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai', 'folder/work'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/plugin', expect.objectContaining({
      params: { tag: 'plugin/llm' },
    }));
    expect(generateContent.mock.calls[0][0].model).toBe('gemini-custom');
    expect(axios.get).toHaveBeenCalledWith(expect.stringMatching(/\/api\/v1\/ref\/page$/), expect.objectContaining({
      params: expect.objectContaining({ query: 'folder/work@', size: 5 }),
    }));
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].plugins['plugin/llm']).toEqual(expect.objectContaining({
      provider: 'gemini',
      model: 'gemini-custom',
    }));
  });

  it('does not load the plugin/llm defaults when the query has LLM config', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: [],
      plugins: { 'plugin/llm': { provider: 'gemini' } },
    };
    const axios = {
      get: vi.fn(async (url: string, options: { params: { query?: string, tag?: string } }) => {
        const query = options.params.query;
        if (url.endsWith('/api/v1/plugin')) {
          return { data: { tag: 'plugin/llm', defaults: { provider: 'openai', model: 'gpt-custom', maxSources: 5 } } };
        }
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        return { data: { content: [] } };
      }),
    };
    const generateContent = vi.fn().mockResolvedValueOnce({
      candidates: [{ content: { parts: [{ text: 'Answer' }] } }],
      usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3, totalTokenCount: 5 },
    });
    class GoogleGenAI {
      models = { generateContent };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: vi.fn(), error: vi.fn() });

    expect(axios.get).not.toHaveBeenCalledWith('http://jasper.test/api/v1/plugin', expect.anything());
    expect(generateContent.mock.calls[0][0].model).toBe('gemini-4-neon');
  });

  it('drops Gemini thought parts from the completion', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: [],
      plugins: { 'plugin/llm': { provider: 'gemini', model: 'gemini-custom', json: true } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
        return { data: { content: [] } };
      }),
    };
    const generateContent = vi.fn().mockResolvedValueOnce({
      candidates: [{
        content: {
          parts: [
            { thought: true, text: 'internal reasoning' },
            { text: '{"ref":[{"comment":"Default JSON answer"}]}' },
          ],
        },
      }],
      usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3, totalTokenCount: 5 },
    });
    class GoogleGenAI {
      models = { generateContent };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('Default JSON answer');
  });

  it('sends string content for DeepSeek Chat Completions messages', async () => {
    const response = {
      url: 'ai:response',
      title: 'Response',
      comment: '',
      tags: ['+plugin/placeholder'],
      sources: ['spec:question'],
      plugins: { 'plugin/llm': { provider: 'ds', json: true } },
    };
    const axios = {
      get: vi.fn(async (_url: string, options: { params: { query?: string } }) => {
        const query = options.params.query;
        if (query?.startsWith('+plugin/placeholder')) return { data: { content: [response] } };
        if (query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'ds-key' }] } };
        if (query === '!+system/prompt') return { data: { content: [{ url: 'spec:question', comment: 'Hi', tags: ['public'] }] } };
        return { data: { content: [] } };
      }),
    };
    const create = vi.fn(async () => ({
      choices: [{ message: { content: '{"ref":[{"comment":"DeepSeek answer"}]}' } }],
      usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
    }));
    class OpenAi {
      chat = { completions: { create } };
    }
    const require = (module: string) => ({
      'buffer': { Buffer },
      'uuid': { v4: () => 'test-id' },
      'axios': axios,
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:question', tags: ['plugin/delta/ai'] }) },
      'openai': OpenAi,
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${aiQueryPlugin.config?.script}})()`,
    );

    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });

    const request = (create.mock.calls[0] as unknown[])[0] as any;
    expect(request.messages.every((m: any) => typeof m.content === 'string')).toBe(true);
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('DeepSeek answer');
  });
});
