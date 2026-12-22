/// <reference types="vitest/globals" />
import { rssFeedFnTemplate } from './feed';

describe('RSS feed function', () => {
  const run = async (query: Record<string, string>, { refs = [] as object[], method = 'GET', headers = {}, error = undefined as any } = {}) => {
    const get = vi.fn(async () => {
      if (error) throw error;
      return { data: { content: refs } };
    });
    const request = { httpMethod: method, path: '/api/v1/fn/rss', queryStringParameters: query, headers: { host: 'jasper.test', ...headers } };
    const require = (name: string) => ({
      axios: { get },
      fs: { readFileSync: () => JSON.stringify(request) },
    })[name];
    const log = vi.fn();
    await new Function('require', 'process', 'console', `return (async () => {${rssFeedFnTemplate.config!.script}})()`)(
      require, { env: { JASPER_API: 'http://api.test' } }, { log, error: vi.fn() });
    const response = JSON.parse(log.mock.calls[0][0]).response;
    const call = get.mock.calls[0] as any[] | undefined;
    const params: URLSearchParams | undefined = call?.[1].params;
    return { response, params, headers: call?.[1].headers };
  };

  it('converts a bookmark to an anonymous page request in the request origin', async () => {
    const { params, headers } = await run({
      // The server decodes '+' as a space
      query: ' news,science?filter=query/!(funny|silly)&filter=plugin/comment&filter=!obsolete&filter=tags->rating/after/3&sort=published',
    }, { headers: { 'local-origin': '@home' } });
    expect(headers).toEqual({ 'Local-Origin': '@home', 'User-Role': 'ROLE_ANONYMOUS' });
    expect(params!.get('query')).toBe('(+news|science):!internal:!plugin/delete:!(funny|silly)');
    expect(params!.getAll('filter')).toEqual(['metadata->plugins->plugin/comment/after/0', 'tags->rating/after/3']);
    expect(params!.getAll('sort')).toEqual(['published,DESC']);
    expect(params!.has('obsolete')).toBe(false);
    expect(params!.get('size')).toBe('20');
  });

  it('accepts separate params and converts relative dates', async () => {
    const { params } = await run({ query: 'science', filter: 'modified/after/P1D', sort: 'title,ASC', search: 'a b', origin: '' },
      { headers: { 'local-origin': '@home' } });
    expect(params!.get('query')).toBe('science:!internal:!plugin/delete');
    expect(params!.get('search')).toBe('a b');
    expect(params!.getAll('sort')).toEqual(['title,ASC']);
    expect(params!.get('obsolete')).toBe('false');
    const after = Date.parse(params!.get('filter')!.substring('modified/after/'.length));
    expect(Math.abs(Date.now() - 24 * 60 * 60 * 1000 - after)).toBeLessThan(60_000);
  });

  it('hides internal and deleted Refs like the tag page', async () => {
    expect((await run({ query: 'plugin/comment' })).params!.get('query')).toBe('plugin/comment:!plugin/delete');
    expect((await run({ query: 'science?filter=query/internal&filter=query/plugin/delete' })).params!.get('query'))
      .toBe('science:plugin/delete');
  });

  it('converts value filter shorthand', async () => {
    const { params } = await run({
      query: 'science?filter=tags->plugin/duration:dur/before/1h30m&filter=plugins->plugin/file->size:num/after/10mb&filter=tag:len/after/3&filter=tags->x/equals/a,b',
    });
    expect(params!.getAll('filter')).toEqual([
      'tags->plugin/duration:dur/before/pt5400s',
      'plugins->plugin/file->size:num/after/10485760',
      'tags:len/after/3',
    ]);
  });

  it('returns an empty feed for user response filters', async () => {
    const { response, params } = await run({ query: 'science?filter=user/plugin/user/read' });
    expect(params).toBeUndefined();
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain('<item>');
  });

  it('renders escaped RSS items', async () => {
    const { response } = await run({ query: 'science', base: 'https://ui.test' }, { refs: [{
      url: 'https://example.com/a?b=1&c=2', origin: '@home', title: 'A <b>', comment: 'x < y\nz',
      tags: ['public', 'science', '+user/alice', 'plugin/comment'], published: '2024-01-02T03:04:05Z',
    }, {
      url: 'comment:1', tags: [], published: '2024-01-01T00:00:00Z',
    }] });
    expect(response.statusCode).toBe(200);
    expect(response.headers['Content-Type']).toBe('application/rss+xml; charset=utf-8');
    const body: string = response.body;
    expect(body).toContain('<link>https://ui.test/tag/science</link>');
    expect(body).toContain('<atom:link href="http://jasper.test/api/v1/fn/rss?query=science&amp;base=https%3A%2F%2Fui.test"');
    expect(body).toContain('<title>A &lt;b&gt;</title>');
    expect(body).toContain('<link>https://example.com/a?b=1&amp;c=2</link>');
    expect(body).toContain('<guid isPermaLink="false">https://example.com/a?b=1&amp;c=2@home</guid>');
    expect(body).toContain('<pubDate>Tue, 02 Jan 2024 03:04:05 GMT</pubDate>');
    expect(body).toContain('<description>x &amp;lt; y&lt;br&gt;\nz</description>');
    expect(body).toContain('<dc:creator>+user/alice</dc:creator>');
    expect(body).toContain('<category>science</category>');
    expect(body).not.toContain('<category>plugin/comment</category>');
    expect(body).toContain('<link>https://ui.test/ref/comment%3A1</link>');
  });

  it('passes through client errors', async () => {
    const { response } = await run({ query: 'science', sort: 'bad' }, { error: { response: { status: 400, data: { detail: 'Bad sort' } } } });
    expect(response.statusCode).toBe(400);
    expect(response.body).toBe('Bad sort');
  });

  it('only allows GET', async () => {
    const { response } = await run({}, { method: 'POST' });
    expect(response.statusCode).toBe(405);
  });
});
