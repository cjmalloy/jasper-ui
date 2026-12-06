/// <reference types="vitest/globals" />
import { Buffer } from 'node:buffer';
import { aiQueryPlugin, llmPlugin } from './ai';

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
    expect(request.config.tools).toEqual([
      { googleSearch: {} },
      { urlContext: {} },
      expect.objectContaining({
        functionDeclarations: [expect.objectContaining({ name: 'generate_image' })],
      }),
    ]);
    expect(request.contents).toContainEqual(expect.objectContaining({
      parts: expect.arrayContaining([expect.objectContaining({
        inlineData: expect.objectContaining({ mimeType: 'image/png' }),
      })]),
    }));
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].plugins['plugin/llm'].model).toBe('gemini-4-neon');
  });

  it('generates and edits images via the generate_image tool on Gemini by default', async () => {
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
    const uploads: Array<{ url: string, body: Buffer }> = [];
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
      post: vi.fn(async (url: string, body: Buffer) => {
        uploads.push({ url, body });
        return { data: { url: 'cache:generated-1', tags: ['_plugin/cache'], plugins: { '_plugin/cache': {} } } };
      }),
    };
    const generateContent = vi.fn()
      .mockResolvedValueOnce({
        candidates: [{
          content: {
            parts: [{
              functionCall: {
                id: 'call-1',
                name: 'generate_image',
                args: { prompt: 'Make the sky purple', aspect_ratio: '16:9', edit_images: true },
              },
            }],
          },
        }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
      })
      .mockResolvedValueOnce({
        candidates: [{
          content: {
            parts: [{
              inlineData: { mimeType: 'image/png', data: Buffer.from('edited-image').toString('base64') },
            }],
          },
        }],
      })
      .mockResolvedValueOnce({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                ref: [
                  { title: 'Re: Original', comment: 'Here it is: ![](ai:part1)' },
                  { url: 'ai:part1', title: 'Purple sky', tags: ['public', 'plugin/image'] },
                ],
              }),
            }],
          },
        }],
        usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10, totalTokenCount: 30 },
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

    expect(generateContent).toHaveBeenCalledTimes(3);
    expect(generateContent.mock.calls[0][0].model).toBe('gemini-4-neon');
    expect(generateContent.mock.calls[0][0].config.tools).toContainEqual(expect.objectContaining({
      functionDeclarations: [expect.objectContaining({ name: 'generate_image' })],
    }));
    // Second call invokes Nano Banana with the conversation image attached for editing
    expect(generateContent.mock.calls[1][0].model).toBe('gemini-nano-banana-2.1');
    expect(generateContent.mock.calls[1][0].config.imageConfig).toEqual({ aspectRatio: '16:9' });
    expect(generateContent.mock.calls[1][0].contents[0].parts).toContainEqual({
      inlineData: { mimeType: 'image/png', data: Buffer.from('original-bytes').toString('base64') },
    });
    expect(uploads).toHaveLength(1);
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('Here it is: ![](cache:generated-1)');
    expect(bundle.ref[0].plugins['plugin/llm'].usage.totalTokens).toBe(45);
    expect(bundle.ref[1].url).toBe('cache:generated-1');
  });

  it('supports cross-provider image generation tool calls on Anthropic with Gemini', async () => {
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
    const create = vi.fn()
      .mockResolvedValueOnce({
        content: [{ type: 'tool_use', id: 'toolu_1', name: 'generate_image', input: { prompt: 'A cat' } }],
        usage: { input_tokens: 10, output_tokens: 5 },
      })
      .mockResolvedValueOnce({
        content: [{
          type: 'tool_use',
          id: 'toolu_2',
          name: 'bundle',
          input: {
            ref: [
              { title: 'Re: Q', comment: '![](ai:part1)' },
              { url: 'ai:part1', title: 'Cat', tags: ['public', 'plugin/image'] },
            ],
          },
        }],
        usage: { input_tokens: 20, output_tokens: 10 },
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

    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].tools).toContainEqual(expect.objectContaining({ name: 'generate_image' }));
    expect(generateContent).toHaveBeenCalledTimes(1);
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('![](cache:cat-1)');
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
        candidates: [{ content: { parts: [{ functionCall: { id: 'call-1', name: 'generate_image', args: { prompt: 'A cat' } } }] } }],
      })
      .mockResolvedValueOnce({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from('cat').toString('base64') } }] } }],
      })
      .mockResolvedValueOnce({
        candidates: [{ content: { parts: [{ text: 'Here: ![](ai:part1)' }] } }],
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
    expect(bundle.ref[0].comment).toBe('Here: ![](cache:cat-1)');
    expect(bundle.ref.find((r: any) => r.url === 'cache:cat-1').tags).toContain('plugin/image');
  });

  it('answers every Claude tool use when bundle and generate_image are called together', async () => {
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
    const create = vi.fn()
      .mockResolvedValueOnce({
        content: [
          { type: 'tool_use', id: 'toolu_1', name: 'bundle', input: { ref: [{ title: 'Re: Q', comment: '![](ai:part1)' }] } },
          { type: 'tool_use', id: 'toolu_2', name: 'generate_image', input: { prompt: 'A cat' } },
        ],
        usage: { input_tokens: 10, output_tokens: 5 },
      })
      .mockResolvedValueOnce({
        content: [{ type: 'text', text: 'Done' }],
        usage: { input_tokens: 20, output_tokens: 10 },
      });
    class Anthropic {
      messages = { create };
    }
    const generateContent = vi.fn().mockResolvedValueOnce({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from('cat').toString('base64') } }] } }],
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

    const toolResults = create.mock.calls[1][0].messages.at(-1).content;
    expect(toolResults.map((r: any) => r.tool_use_id)).toEqual(['toolu_1', 'toolu_2']);
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('![](cache:cat-1)');
    expect(bundle.ref[0].plugins['plugin/llm'].imageApiKeyTag).toBe('+plugin/secret/images');
  });

  it('disables OpenAI built-in image generation when imageProvider is none', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);
    await runMedia({ provider: 'openai', model: 'gpt-5.6-sol', imageProvider: 'none' }, create);

    expect(create.mock.calls[0][0].tools).toBeUndefined();
  });

  it('uses OpenAI built-in image generation when imageProvider or OpenAI imageModel is blanked', async () => {
    const createBlankProvider = vi.fn().mockResolvedValueOnce(openAiAnswer);
    await runMedia({ provider: 'openai', model: 'gpt-5.6-sol', imageProvider: '', imageModel: 'gemini-nano-banana-2.1' }, createBlankProvider);
    expect(createBlankProvider.mock.calls[0][0].tools).toEqual([{ type: 'image_generation' }]);

    const createBlankModel = vi.fn().mockResolvedValueOnce(openAiAnswer);
    await runMedia({ provider: 'openai', model: 'gpt-5.6-sol', imageProvider: 'openai', imageModel: '' }, createBlankModel);
    expect(createBlankModel.mock.calls[0][0].tools).toEqual([{ type: 'image_generation' }]);
  });

  it('uses generate_image tool on OpenAI when configured with Gemini Nano Banana defaults', async () => {
    const create = vi.fn().mockResolvedValueOnce(openAiAnswer);
    await runMedia({ provider: 'openai', model: 'gpt-5.6-sol', ...llmPlugin.defaults }, create);

    expect(create.mock.calls[0][0].tools).toEqual([
      expect.objectContaining({ type: 'function', name: 'generate_image' }),
    ]);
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
    const chatCreate = vi.fn()
      .mockResolvedValueOnce({
        choices: [{
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'generate_image', arguments: '{"prompt":"A gold star"}' } }],
          },
        }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      })
      .mockResolvedValueOnce({
        choices: [{
          message: {
            role: 'assistant',
            content: JSON.stringify({
              ref: [
                { title: 'Re: Q', comment: '![](ai:part1)' },
                { url: 'ai:part1', title: 'Star', tags: ['public', 'plugin/image'] },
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

    expect(chatCreate).toHaveBeenCalledTimes(2);
    expect(imagesGenerate).toHaveBeenCalledWith({ model: 'gpt-image-1.5', prompt: 'A gold star', size: 'auto' });
    const bundle = JSON.parse(output.mock.calls[0][0]);
    expect(bundle.ref[0].comment).toBe('![](cache:star-1)');
    expect(bundle.ref[1].url).toBe('cache:star-1');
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
