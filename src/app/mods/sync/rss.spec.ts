/// <reference types="vitest/globals" />
import { rssFeedTemplate, rssFeedWebhookTemplate } from './rss';

describe('RSS feed function', () => {
  const run = async (query: Record<string, string>, {
    refs = [] as object[],
    config = rssFeedTemplate.config as object | null,
    method = 'GET',
    headers = {},
    error = undefined as any,
  } = {}) => {
    const get = vi.fn(async (url: string) => {
      if (url.endsWith('/template')) {
        if (!config) throw { response: { status: 404 } };
        return { data: { config } };
      }
      if (error) throw error;
      return { data: { content: refs } };
    });
    const request = { httpMethod: method, path: '/pub/api/v1/webhook/rss', queryStringParameters: query, headers: { host: 'jasper.test', ...headers } };
    const require = (name: string) => ({
      axios: { get },
      fs: { readFileSync: () => JSON.stringify(request) },
    })[name];
    const log = vi.fn();
    await new Function('require', 'process', 'console', `return (async () => {${rssFeedWebhookTemplate.config!.script}})()`)(
      require, { env: { JASPER_API: 'http://api.test' } }, { log, error: vi.fn() });
    const response = JSON.parse(log.mock.calls[0][0]).response;
    const calls = get.mock.calls as any[][];
    const page = calls.find(c => c[0].endsWith('/ref/page'));
    const params: URLSearchParams | undefined = page?.[1].params;
    return { response, params, template: calls.find(c => c[0].endsWith('/template'))?.[1], headers: page?.[1].headers };
  };

  it('passes the query as is with the template filter, sort and size', async () => {
    const { params, headers, template } = await run({
      // The server decodes '+' as a space
      query: ' news|science:!(funny|silly)',
    }, {
      headers: { 'local-origin': '@home' },
      config: { filter: ['tags->rating/after/3', 'published/after/2024-01-01T00:00:00Z'], sort: ['modified,DESC', 'title'], size: 5 },
    });
    expect(template).toEqual({ headers: { 'Local-Origin': '@home', 'User-Role': 'ROLE_ANONYMOUS' }, params: { tag: 'webhook/rss@home' } });
    expect(headers).toEqual({ 'Local-Origin': '@home', 'User-Role': 'ROLE_ANONYMOUS' });
    expect(params!.get('query')).toBe('+news|science:!(funny|silly)');
    expect(params!.getAll('filter')).toEqual(['tags->rating/after/3', 'published/after/2024-01-01T00:00:00Z']);
    expect(params!.getAll('sort')).toEqual(['modified,DESC', 'title']);
    expect(params!.get('size')).toBe('5');
  });

  it('links to the query page and keeps the header origin in the self link', async () => {
    const { response } = await run({ query: '+news|science', base: 'https://ui.test/' }, { headers: { 'local-origin': '@home' } });
    expect(response.body).toContain('<link>https://ui.test/tag/+news,science</link>');
    expect(response.body).toContain('<atom:link href="http://jasper.test/pub/api/v1/webhook/rss?query=%2Bnews%7Cscience&amp;base=https%3A%2F%2Fui.test%2F&amp;origin=%40home"');
  });

  it('uses the template defaults', async () => {
    const { params } = await run({ query: 'science', filter: 'modified/after/P1D', sort: 'title', size: '3', search: 'x' });
    expect([...params!.keys()]).toEqual(['query', 'filter', 'sort', 'size']);
    const [, before] = params!.get('filter')!.match(/^published\/before\/(.*)$/)!;
    expect(Math.abs(Date.parse(before) - Date.now())).toBeLessThan(5000);
    expect(params!.getAll('sort')).toEqual(['published,DESC']);
    expect(params!.get('size')).toBe('20');
  });

  it('uses the default settings without the public template', async () => {
    const { params } = await run({ query: 'science' }, { config: null });
    expect(params!.getAll('sort')).toEqual(['published,DESC']);
    expect(params!.get('size')).toBe('20');
  });

  it('only includes responses to the url', async () => {
    const { params, response } = await run({ url: 'https://example.com/a', base: 'https://ui.test/' });
    expect(params!.get('responses')).toBe('https://example.com/a');
    expect(params!.has('query')).toBe(false);
    expect(response.body).toContain('<title>Responses to https://example.com/a</title>');
    expect(response.body).toContain('<link>https://ui.test/ref/e/https%3A%2F%2Fexample.com%2Fa</link>');
  });

  it('renders escaped RSS items', async () => {
    const { response } = await run({ query: 'science', base: 'https://ui.test' }, { refs: [{
      url: 'https://example.com/a?b=1&c=2', origin: '@home', title: 'A <b>', comment: 'x < y & <b>z</b>\nw',
      tags: ['public', 'science', '+user/alice', 'plugin/comment'], published: '2024-01-02T03:04:05Z',
    }, {
      url: 'comment:1', tags: [], published: '2024-01-01T00:00:00Z',
    }] });
    expect(response.statusCode).toBe(200);
    expect(response.headers['Content-Type']).toBe('application/rss+xml; charset=utf-8');
    const body: string = response.body;
    expect(body).toContain('<link>https://ui.test/tag/science</link>');
    expect(body).toContain('<atom:link href="http://jasper.test/pub/api/v1/webhook/rss?query=science&amp;base=https%3A%2F%2Fui.test"');
    expect(body).toContain('<title>A &lt;b&gt;</title>');
    expect(body).toContain('<link>https://example.com/a?b=1&amp;c=2</link>');
    expect(body).toContain('<guid isPermaLink="false">[&quot;https://example.com/a?b=1&amp;c=2&quot;,&quot;@home&quot;]</guid>');
    expect(body).toContain('<pubDate>Tue, 02 Jan 2024 03:04:05 GMT</pubDate>');
    expect(body).toContain('<description>x &lt; y &amp; &lt;b&gt;z&lt;/b&gt;\nw</description>');
    expect(body).toContain('<dc:creator>+user/alice</dc:creator>');
    expect(body).toContain('<category>science</category>');
    expect(body).not.toContain('<category>plugin/comment</category>');
    expect(body).toContain('<link>https://ui.test/ref/e/comment%3A1?origin=</link>');
  });

  it('passes through client errors', async () => {
    const { response } = await run({ query: 'science' }, { error: { response: { status: 400, data: { detail: 'Bad query' } } } });
    expect(response.statusCode).toBe(400);
    expect(response.body).toBe('Bad query');
  });

  it('only allows GET', async () => {
    const { response } = await run({}, { method: 'POST' });
    expect(response.statusCode).toBe(405);
  });
});
