/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import * as Handlebars from 'handlebars/dist/cjs/handlebars';
import { provideRouter } from '@angular/router';

import { hydrate } from '../../model/tag';
import { chatCallingFnTemplate, chatroomPlugin } from '../../mods/chat';
import { FN_RECURSION_WARNING, FnService } from './fn.service';

describe('FnService', () => {
  let service: FnService;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(FnService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('calls the server function for the fn/ Template', () => {
    let result: any;
    service.run('fn/scrape/web', { params: { url: 'https://example.com' } }).subscribe(r => result = r);
    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/scrape/web'));
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('url')).toBe('https://example.com');
    req.flush({ url: 'https://example.com' });
    expect(result).toEqual({ url: 'https://example.com' });
  });

  it('reads text responses', () => {
    let result: any;
    service.run('fn/scrape/rss', { text: true }).subscribe(r => result = r);
    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/scrape/rss'));
    expect(req.request.responseType).toBe('text');
    req.flush('https://example.com/rss');
    expect(result).toBe('https://example.com/rss');
  });

  describe('fn helper', () => {
    const fnUrl = (r: { url: string }) => r.url.endsWith('/api/v1/fn/test');
    const tick = () => new Promise(r => setTimeout(r));

    it('renders the placeholder until the function responds', async () => {
      const template = Handlebars.compile(`{{#fn 'test' url=ref.url}}<i>{{ref.title}}</i>{{/fn}}`);
      const model = { ref: { url: 'comment:1', title: 'loading' }, name: 'Bob' };
      const rendered = computed(() => template(model));
      expect(rendered()).toBe('<i>loading</i>');
      await tick();
      const req = httpMock.expectOne(fnUrl);
      expect(req.request.method).toBe('GET');
      expect(req.request.params.get('url')).toBe('comment:1');
      expect(req.request.responseType).toBe('text');
      req.flush('**{{name}}** is calling');
      expect(rendered()).toBe('**Bob** is calling');
    });

    it('keeps the placeholder on error', async () => {
      const template = Handlebars.compile(`{{#fn 'test'}}fallback{{/fn}}`);
      const rendered = computed(() => template({}));
      expect(rendered()).toBe('fallback');
      await tick();
      httpMock.expectOne(fnUrl).flush('', { status: 500, statusText: 'Error' });
      expect(rendered()).toBe('fallback');
    });

    it('sends empty strings and zeros', async () => {
      Handlebars.compile(`{{#fn 'test' origin='' count=0 missing=nope}}{{/fn}}`)({});
      await tick();
      const req = httpMock.expectOne(fnUrl);
      expect(req.request.params.get('origin')).toBe('');
      expect(req.request.params.get('count')).toBe('0');
      expect(req.request.params.has('missing')).toBe(false);
      req.flush('');
    });

    it('retries failed functions after a while', () => {
      vi.useFakeTimers();
      try {
        const template = Handlebars.compile(`{{#fn 'test'}}fallback{{/fn}}`);
        template({});
        vi.advanceTimersByTime(0);
        httpMock.expectOne(fnUrl).flush('', { status: 503, statusText: 'Unavailable' });
        template({});
        vi.advanceTimersByTime(0);
        httpMock.expectNone(fnUrl);
        vi.advanceTimersByTime(30_000);
        expect(template({})).toBe('fallback');
        vi.advanceTimersByTime(0);
        httpMock.expectOne(fnUrl).flush('ok');
        expect(template({})).toBe('ok');
      } finally {
        vi.useRealTimers();
      }
    });

    it('renders recursive function calls', async () => {
      const template = Handlebars.compile(`{{#fn 'test'}}a{{/fn}}`);
      const rendered = computed(() => template({}));
      expect(rendered()).toBe('a');
      await tick();
      httpMock.expectOne(fnUrl).flush(`b{{#fn 'test'}}c{{/fn}}`);
      expect(rendered()).toBe('bc');
      await tick();
      httpMock.expectOne(fnUrl).flush('d');
      expect(rendered()).toBe('bd');
    });

    it(`warns after ${FN_RECURSION_WARNING} nested calls without a delay`, async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const template = Handlebars.compile(`{{#fn 'test'}}{{/fn}}`);
        const rendered = computed(() => template({}));
        for (let i = 1; i < FN_RECURSION_WARNING; i++) {
          rendered();
          await tick();
          httpMock.expectOne(fnUrl).flush(`{{#fn 'test'}}{{/fn}}`);
        }
        expect(warn).not.toHaveBeenCalled();
        rendered();
        expect(warn).toHaveBeenCalledTimes(1);
        await tick();
        httpMock.expectOne(fnUrl).flush('done');
        expect(rendered()).toBe('done');
      } finally {
        warn.mockRestore();
      }
    });

    it('does not warn when recursion is delayed', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.useFakeTimers();
      try {
        const template = Handlebars.compile(`{{#fn 'test'}}{{/fn}}`);
        const rendered = computed(() => template({}));
        for (let i = 0; i < FN_RECURSION_WARNING + 10; i++) {
          rendered();
          vi.advanceTimersByTime(1000);
          httpMock.expectOne(fnUrl).flush(i % 50 ? `{{#fn 'test'}}{{/fn}}` : `{{#fn 'test' delay=1000}}{{/fn}}`);
        }
        expect(warn).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
        warn.mockRestore();
      }
    });
  });

  describe('chatroom infoUi', () => {
    const scope = (lobby: number) => ({ ref: { url: 'comment:1', origin: '@a', metadata: { modified: '1', plugins: { 'plugin/user/lobby': lobby } } } });

    it('shows who is calling with 1 participant', async () => {
      const config = { ...chatroomPlugin.config };
      const rendered = computed(() => hydrate(config, 'infoUi', scope(1)));
      expect(rendered()).toBe('<span>👥️ 1 in lobby</span>');
      await new Promise(r => setTimeout(r));
      const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/chat/calling'));
      expect(req.request.params.get('url')).toBe('comment:1');
      expect(req.request.params.get('refOrigin')).toBe('@a');
      req.flush('<span>📞️ Alice is calling</span>');
      expect(rendered()).toBe('<span>📞️ Alice is calling</span>');
    });

    it('counts participants without calling a function', () => {
      expect(hydrate({ ...chatroomPlugin.config }, 'infoUi', scope(2))).toBe('<span>👥️ 2 in lobby</span>');
    });
  });

  describe('chatCallingFnTemplate', () => {
    const run = async (query: any, lobby: any[] = [], ext?: any, method = 'GET') => {
      const axios = {
        get: vi.fn(async (url: string) => url.endsWith('/ref/page')
          ? { data: { content: lobby } }
          : ext ? { data: ext } : Promise.reject({ response: { status: 404 } })),
      };
      const log = vi.fn();
      const require = (module: string) => ({
        axios,
        fs: { readFileSync: () => JSON.stringify({ httpMethod: method, queryStringParameters: query }) },
      } as any)[module];
      await new Function('require', 'process', 'console', `return (async () => {${chatCallingFnTemplate.config!.script}})()`)(
        require, { env: { JASPER_API: 'http://jasper.test' } }, { log, error: vi.fn() });
      return { axios, response: JSON.parse(log.mock.calls[0][0]).response };
    };

    it('only accepts GET', async () => {
      expect((await run({ url: 'comment:1' }, [], undefined, 'POST')).response.statusCode).toBe(405);
    });

    it('requires a url', async () => {
      expect((await run({})).response.statusCode).toBe(400);
    });

    it('returns who is calling', async () => {
      const { axios, response } = await run({ url: 'comment:1', refOrigin: '@a' }, [{ url: 'tag:/user/alice?url=comment:1', origin: '@a' }], { name: 'Alice <3' });
      expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/ref/page', expect.objectContaining({
        headers: { 'Local-Origin': 'default', 'User-Role': 'ROLE_USER' },
        params: { query: 'plugin/user/lobby', responses: 'comment:1', sort: 'modified,DESC', size: 50 },
      }));
      expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/ext', expect.objectContaining({
        headers: { 'Local-Origin': '@a', 'User-Role': 'ROLE_USER' },
        params: { tag: '+user/alice@a' },
      }));
      expect(response).toEqual(expect.objectContaining({ statusCode: 200, body: '<span>📞️ Alice &#60;3 is calling</span>' }));
    });

    it('escapes HTML, Markdown and Handlebars in caller names', async () => {
      const { response } = await run({ url: 'comment:1' }, [{ url: 'tag:/user/eve?url=comment:1', origin: '' }], { name: '{{ref.url}} <b> [x](https://e.test) ![](https://e.test/p)' });
      expect(response.body).toBe('<span>📞️ &#123;&#123;ref&#46;url&#125;&#125; &#60;b&#62; &#91;x&#93;&#40;https&#58;&#47;&#47;e&#46;test&#41; &#33;&#91;&#93;&#40;https&#58;&#47;&#47;e&#46;test&#47;p&#41; is calling</span>');
      expect(Handlebars.compile(response.body)({ ref: { url: 'https://example.com/room2' } })).toBe(response.body);
    });

    it('prefers callers in the room origin', async () => {
      const { response } = await run({ url: 'comment:1', refOrigin: '@a' }, [
        { url: 'tag:/user/bob?url=comment:1', origin: '' },
        { url: 'tag:/user/alice?url=comment:1', origin: '@a' },
      ]);
      expect(response.body).toBe('<span>📞️ alice is calling</span>');
    });

    it('finds callers in other origins counted by remotePlugins', async () => {
      const { axios, response } = await run({ url: 'comment:1' }, [{ url: 'tag:/user/alice?url=comment:1', origin: '@remote' }], { name: 'Alice' });
      expect(axios.get).toHaveBeenCalledWith('http://jasper.test/api/v1/ext', expect.objectContaining({
        params: { tag: '+user/alice@remote' },
      }));
      expect(response.body).toBe('<span>📞️ Alice is calling</span>');
    });

    it('falls back to the user tag without an Ext', async () => {
      const { response } = await run({ url: 'comment:1' }, [{ url: 'tag:/user/bob?url=comment:1', origin: '' }]);
      expect(response.body).toBe('<span>📞️ bob is calling</span>');
    });

    it('responds 404 when nobody is in the lobby', async () => {
      expect((await run({ url: 'comment:1' })).response.statusCode).toBe(404);
    });
  });
});
