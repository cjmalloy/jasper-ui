/// <reference types="vitest/globals" />
import { Buffer } from 'node:buffer';
import { neoQueryPlugin } from './neo-banana';

describe('neoQueryPlugin', () => {
  const runScript = async (tags: string[], plugins?: Record<string, any>) => {
    const axios = {
      get: vi.fn(async () => ({ data: { content: [{ comment: 'api-key' }] } })),
      post: vi.fn(async () => ({ data: { url: 'cache:image', tags: ['_plugin/cache'] } })),
    };
    const generateContent = vi.fn(async () => ({
      candidates: [{
        content: {
          parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from('image').toString('base64') } }],
        },
      }],
    }));
    class GoogleGenAI {
      models = { generateContent };
    }
    const require = (module: string) => ({
      'axios': axios,
      'node:buffer': { Buffer },
      '@google/genai': { GoogleGenAI, Modality: { TEXT: 'TEXT', IMAGE: 'IMAGE' } },
      'fs': { readFileSync: () => JSON.stringify({ url: 'spec:prompt', comment: 'Draw', tags, plugins }) },
    })[module];
    const output = vi.fn();
    const run = new Function(
      'require',
      'process',
      'console',
      `return (async () => {${neoQueryPlugin.config?.script}})()`,
    );
    await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });
    return { bundle: JSON.parse(output.mock.calls[0][0]), generateContent };
  };

  it('defaults to gemini-nano-banana-3', async () => {
    expect(neoQueryPlugin.defaults?.model).toBe('gemini-nano-banana-3');
    const { generateContent } = await runScript(['plugin/delta/neo']);
    expect(generateContent).toHaveBeenCalledWith(expect.objectContaining({
      model: 'gemini-nano-banana-3',
    }));
  });

  it('adds public user tags to non-public images', async () => {
    const { bundle } = await runScript(['plugin/delta/neo', '+user/chris', '_user/bob']);
    expect(bundle.ref[0].tags).toEqual(expect.arrayContaining(['user/chris', 'user/bob', 'plugin/inbox/user/chris']));
  });

  it('does not add user tags to public images', async () => {
    const { bundle } = await runScript(['public', 'plugin/delta/neo', '+user/chris']);
    expect(bundle.ref[0].tags).not.toContain('user/chris');
  });
});
