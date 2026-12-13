/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { catchError, config, EMPTY } from 'rxjs';

import { Store } from '../../store/store';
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

  it('calls again unless cache is set', () => {
    service.run('fn/oembed', { params: { url: 'a' } }).subscribe();
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed')).flush({});
    service.run('fn/oembed', { params: { url: 'a' } }).subscribe();
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed')).flush({});
  });

  it('shares cached calls with the same arguments', () => {
    let result: any;
    service.run('fn/oembed', { params: { url: 'a' }, cache: true }).subscribe();
    service.run('fn/oembed', { params: { url: 'a' }, cache: true }).subscribe(r => result = r);
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed')).flush({ title: 'Cached' });
    service.run('fn/oembed', { params: { url: 'a' }, cache: true }).subscribe();
    httpMock.expectNone(r => r.url.endsWith('/api/v1/fn/oembed'));
    expect(result).toEqual({ title: 'Cached' });
    service.run('fn/oembed', { params: { url: 'b' }, cache: true }).subscribe();
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed')).flush({});
  });

  it('does not cache failed calls', () => {
    service.run('fn/oembed', { cache: true }).pipe(catchError(() => EMPTY)).subscribe();
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed')).flush(null, { status: 500, statusText: 'Error' });
    service.run('fn/oembed', { cache: true }).subscribe();
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed')).flush({});
  });

  it('posts to the server function on post:fn/ events', () => {
    TestBed.inject(Store).eventBus.fire('post:fn/oembed/defaults');
    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed/defaults'));
    expect(req.request.method).toBe('POST');
    req.flush(null);
  });

  it.each([
    [403, 'Forbidden'],
    [404, 'Not Found'],
  ])('ignores a missing Template on post:fn/ events (%i)', async (status, statusText) => {
    const errors: any[] = [];
    config.onUnhandledError = e => errors.push(e);
    try {
      TestBed.inject(Store).eventBus.fire('post:fn/oembed/defaults');
      httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed/defaults'))
        .flush(null, { status, statusText });
      await new Promise(r => setTimeout(r));
      expect(errors).toEqual([]);
    } finally {
      config.onUnhandledError = null;
    }
  });
});
