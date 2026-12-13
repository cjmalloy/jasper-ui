/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { config, finalize } from 'rxjs';

import { rssFnTemplate } from '../../mods/sync/feed';
import { scrapeFnTemplate } from '../../mods/sync/scrape';
import { oembedDefaultsFnTemplate, oembedFnTemplate } from '../../mods/system/oembed';
import { Store } from '../../store/store';
import { AdminService } from '../admin.service';
import { FnService } from './fn.service';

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
    TestBed.inject(AdminService)['templateToStatus']([scrapeFnTemplate, rssFnTemplate, oembedFnTemplate, oembedDefaultsFnTemplate]);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('calls a server function by its fn/ Template', () => {
    TestBed.inject(AdminService)['templateToStatus']([{ tag: 'fn/custom', config: {} }, { tag: '_fn/private', config: {} }]);
    service.post('fn/custom', { a: 1 }).subscribe();
    httpMock.expectOne(r => r.method === 'POST' && r.url.endsWith('/api/v1/fn/custom')).flush(null);
    service.get('fn/private').subscribe();
    service.get('fn/missing').subscribe();
    httpMock.expectNone(r => r.url.includes('/api/v1/fn/'));
  });

  it('does not scrape without the fn/scrape/web Template', () => {
    TestBed.inject(AdminService)['updateStatus']((s: any) => delete s.templates['fn/scrape/web']);
    const next = vi.fn();
    const complete = vi.fn();
    service.scrapeWeb('https://example.com').pipe(finalize(complete)).subscribe(next);
    httpMock.expectNone(r => r.url.endsWith('/api/v1/fn/scrape/web'));
    expect(next).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalled();
  });

  it('does not find feeds without the fn/scrape/rss Template', () => {
    TestBed.inject(AdminService)['updateStatus']((s: any) => delete s.templates['fn/scrape/rss']);
    let result: string | undefined = 'unset';
    service.scrapeRss('https://example.com').subscribe(r => result = r);
    httpMock.expectNone(r => r.url.endsWith('/api/v1/fn/scrape/rss'));
    expect(result).toBeUndefined();
  });

  it('scrapes with the fn/scrape/web and fn/scrape/rss Templates', () => {
    service.scrapeWeb('https://example.com').subscribe();
    service.scrapeRss('https://example.com').subscribe();
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/scrape/web')).flush({ url: 'https://example.com' });
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/scrape/rss')).flush('https://example.com/rss');
  });

  it('does not install oEmbed defaults without the fn/oembed/defaults Template', () => {
    TestBed.inject(AdminService)['updateStatus']((s: any) => delete s.templates['fn/oembed/defaults']);
    TestBed.inject(Store).eventBus.fire('*:defaults');
    httpMock.expectNone(r => r.url.endsWith('/api/v1/fn/oembed/defaults'));
  });

  it('fetches oEmbeds again unless the fn/oembed Template sets cache', () => {
    const url = 'https://www.youtube.com/watch?v=abc';
    service.oembed(url).subscribe();
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed')).flush({ type: 'video' });
    service.oembed(url).subscribe();
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed')).flush({ type: 'video' });
  });

  it('caches oEmbeds when the fn/oembed Template sets cache', () => {
    TestBed.inject(AdminService)['templateToStatus']([{ ...oembedFnTemplate, config: { ...oembedFnTemplate.config, cache: true } }]);
    const url = 'https://www.youtube.com/watch?v=abc';
    let result: any;
    service.oembed(url).subscribe();
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed')).flush({ type: 'video', title: 'Cached' });
    service.oembed(url).subscribe(o => result = o);
    httpMock.expectNone(r => r.url.endsWith('/api/v1/fn/oembed'));
    expect(result.title).toBe('Cached');
  });

  it('does not request oEmbed without the fn/oembed Template', () => {
    TestBed.inject(AdminService)['updateStatus']((s: any) => delete s.templates['fn/oembed']);
    let result: any = 'unset';
    service.oembed('https://www.youtube.com/watch?v=abc').subscribe(res => result = res);
    httpMock.expectNone(r => r.url.endsWith('/api/v1/fn/oembed'));
    expect(result).toBeNull();
  });

  it('resolves relative author_url against provider_url for YouTube playlists', () => {
    let result: any;
    service.oembed('https://www.youtube.com/playlist?list=PL123').subscribe(res => result = res);

    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed'));
    req.flush({
      version: '1.0',
      type: 'video',
      title: 'My Playlist',
      author_name: 'Channel Name',
      author_url: '/@channelName',
      provider_name: 'YouTube',
      provider_url: 'https://www.youtube.com/',
      thumbnail_url: '/vi/abc/hqdefault.jpg',
    });

    expect(result.author_url).toBe('https://www.youtube.com/@channelName');
    expect(result.thumbnail_url).toBe('https://www.youtube.com/vi/abc/hqdefault.jpg');
  });

  it('falls back to the requested url when provider_url is missing', () => {
    let result: any;
    service.oembed('https://www.youtube.com/playlist?list=PL123').subscribe(res => result = res);

    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed'));
    req.flush({
      version: '1.0',
      type: 'photo',
      url: '/images/pic.jpg',
      author_url: '/@channelName',
    });

    expect(result.author_url).toBe('https://www.youtube.com/@channelName');
    expect(result.url).toBe('https://www.youtube.com/images/pic.jpg');
  });

  it.each([
    [403, 'Forbidden'],
    [404, 'Not Found'],
  ])('ignores a missing oEmbed defaults function when installing defaults (%i)', async (status, statusText) => {
    const errors: any[] = [];
    config.onUnhandledError = e => errors.push(e);
    try {
      TestBed.inject(Store).eventBus.fire('*:defaults');
      httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed/defaults'))
        .flush(null, { status, statusText });
      await new Promise(r => setTimeout(r));
      expect(errors).toEqual([]);
    } finally {
      config.onUnhandledError = null;
    }
  });
});
