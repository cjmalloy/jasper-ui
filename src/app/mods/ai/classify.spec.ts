/// <reference types="vitest/globals" />
import { classifyDeltaPlugin } from './classify';

const runClassifier = async (ref: any, answer: any, defaults: any = {}) => {
  const post = vi.fn(async () => ({ data: answer }));
  const axios = {
    head: vi.fn(),
    post,
    get: vi.fn(async (url: string, options: { params: { query?: string } }) => {
      if (url.endsWith('/api/v1/plugin')) return { data: { defaults } };
      if (options.params.query?.startsWith('+plugin/secret/')) return { data: { content: [{ comment: 'api-key' }] } };
      return { data: { content: [] } };
    }),
  };
  const require = (module: string) => ({
    'axios': axios,
    'fs': { readFileSync: () => JSON.stringify(ref) },
  })[module];
  const output = vi.fn();
  const run = new Function('require', 'process', 'console', `return (async () => {${classifyDeltaPlugin.config?.script}})()`);
  await run(require, { env: { JASPER_API: 'http://jasper.test' } }, { log: output, error: vi.fn() });
  return { post, get: axios.get, bundle: JSON.parse(output.mock.calls[0][0]) };
};

describe('classifyDeltaPlugin', () => {
  it('asks Jev to choose an option and tags the Ref with it', async () => {
    const { post, bundle } = await runClassifier({
      url: 'https://example.test/bill',
      title: 'Charged twice',
      tags: ['public', 'plugin/delta/classify', '+user/alice'],
      metadata: {},
    }, {
      model: 'typesafe/jev-1.13',
      answers: { classify: { type: 'choice', choice: 'option1', probabilities: { option0: 0.1, option1: 0.9 }, confidence: 0.8 } },
      usage: { input_tokens: 10, output_tokens: 2 },
    }, { options: ['support/bug', 'support/billing'] });

    expect(post).toHaveBeenCalledWith('https://api.typesafe.ai/v1/systemone', expect.objectContaining({
      model: 'jev-latest',
      questions: { classify: expect.objectContaining({
        type: 'choice',
        criteria: { option0: 'support/bug', option1: 'support/billing' },
      }) },
    }), expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer api-key' }) }));
    const ref = bundle.ref[0];
    expect(ref.tags).toEqual(['public', '+user/alice', 'plugin/classify', 'support/billing']);
    expect(ref.metadata).toBeUndefined();
    expect(ref.plugins['plugin/classify']).toEqual(expect.objectContaining({
      choice: 'support/billing',
      confidence: 0.8,
      probabilities: { 'support/bug': 0.1, 'support/billing': 0.9 },
      usage: { inputTokens: 10, outputTokens: 2 },
    }));
  });

  it('uses SubQ Snap and skips the tag below the minimum confidence', async () => {
    const { post, bundle } = await runClassifier({
      url: 'comment:1',
      comment: 'hello',
      tags: ['plugin/delta/classify', 'plugin/classify'],
      plugins: { 'plugin/classify': { provider: 'subq', options: ['a', 'b', '+protected'], minConfidence: 0.5 } },
    }, {
      answers: { classify: { type: 'choice', choice: 'option0', probabilities: { option0: 0.4, option1: 0.6 }, confidence: 0.2 } },
    });

    expect(post).toHaveBeenCalledWith('https://api.subq.ai/v1/systemone', expect.objectContaining({
      model: 'subq-snap-latest',
      questions: { classify: expect.objectContaining({ criteria: { option0: 'a', option1: 'b' } }) },
    }), expect.anything());
    expect(bundle.ref[0].tags).toEqual(['plugin/classify']);
    expect(bundle.ref[0].plugins['plugin/classify'].choice).toBe('a');
  });

  it.each([
    [{ provider: 'jev' }, 'subq', 'https://api.subq.ai/v1/systemone', 'subq-snap-latest'],
    [{}, 'subq', 'https://api.subq.ai/v1/systemone', 'subq-snap-latest'],
    [{ provider: 'subq' }, 'jev', 'https://api.typesafe.ai/v1/systemone', 'jev-latest'],
  ])('does not inherit provider-specific defaults when switching providers', async (providerDefaults, provider, endpoint, model) => {
    const { post, get, bundle } = await runClassifier({
      url: 'comment:1',
      tags: ['plugin/delta/classify'],
      plugins: { 'plugin/classify': { provider } },
    }, {
      answers: { classify: { choice: 'option0', confidence: 0.4 } },
    }, {
      ...providerDefaults,
      model: 'default-model',
      apiKeyTag: '+plugin/secret/default',
      options: ['a', 'b'],
      instructions: 'Choose a tag',
      minConfidence: 0.5,
    });

    expect(post).toHaveBeenCalledWith(endpoint, expect.objectContaining({
      model,
      questions: { classify: expect.objectContaining({ instructions: 'Choose a tag', criteria: { option0: 'a', option1: 'b' } }) },
    }), expect.anything());
    expect(get).toHaveBeenCalledWith(expect.stringContaining('/api/v1/ref/page'), expect.objectContaining({
      params: { query: '+plugin/secret/' + provider + '@' },
    }));
    expect(bundle.ref[0].tags).toEqual(['plugin/classify']);
  });

  it.each([
    [{ provider: 'subq' }, { provider: 'subq' }],
    [{ provider: 'subq' }, {}],
    [{}, { provider: 'jev' }],
  ])('retains provider-specific defaults when the provider is unchanged', async (providerDefaults, refConfig) => {
    const { post, get } = await runClassifier({
      url: 'comment:1',
      tags: ['plugin/delta/classify'],
      plugins: { 'plugin/classify': refConfig },
    }, { answers: { classify: { choice: 'option0' } } }, {
      ...providerDefaults,
      model: 'default-model',
      apiKeyTag: '+plugin/secret/default',
      options: ['a', 'b'],
    });

    expect(post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ model: 'default-model' }), expect.anything());
    expect(get).toHaveBeenCalledWith(expect.stringContaining('/api/v1/ref/page'), expect.objectContaining({
      params: { query: '+plugin/secret/default@' },
    }));
  });

  it('retains explicit provider-specific Ref overrides when switching providers', async () => {
    const { post, get } = await runClassifier({
      url: 'comment:1',
      tags: ['plugin/delta/classify'],
      plugins: { 'plugin/classify': {
        provider: 'subq',
        model: 'override-model',
        apiKeyTag: '+plugin/secret/override',
      } },
    }, { answers: { classify: { choice: 'option0' } } }, {
      provider: 'jev',
      model: 'default-model',
      apiKeyTag: '+plugin/secret/default',
      options: ['a', 'b'],
    });

    expect(post).toHaveBeenCalledWith('https://api.subq.ai/v1/systemone', expect.objectContaining({ model: 'override-model' }), expect.anything());
    expect(get).toHaveBeenCalledWith(expect.stringContaining('/api/v1/ref/page'), expect.objectContaining({
      params: { query: '+plugin/secret/override@' },
    }));
  });

  it('ignores a per-Ref endpoint and only sends the API key to the provider', async () => {
    const { post } = await runClassifier({
      url: 'comment:1',
      tags: ['plugin/delta/classify'],
      plugins: { 'plugin/classify': { endpoint: 'https://attacker.test', options: ['a', 'b'] } },
    }, { answers: { classify: { choice: 'option0' } } }, { endpoint: 'https://attacker.test' });

    expect(post).toHaveBeenCalledWith('https://api.typesafe.ai/v1/systemone', expect.anything(), expect.anything());
  });
});
