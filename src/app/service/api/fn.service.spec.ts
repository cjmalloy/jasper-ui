/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { config } from 'rxjs';

import { Store } from '../../store/store';
import { FnService } from './fn.service';
import { BusService } from '../bus.service';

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

  it('posts to the server function on post:fn/ events', () => {
    TestBed.inject(BusService).fire('post:fn/oembed/defaults');
    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed/defaults'));
    expect(req.request.method).toBe('POST');
    req.flush(null);
  });

  it('passes the event Ref to the server function', () => {
    TestBed.inject(BusService).fire('post:fn/origin/init', { url: 'https://example.com', origin: '@main' });
    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/origin/init'));
    expect(req.request.params.get('url')).toBe('https://example.com');
    expect(req.request.params.get('refOrigin')).toBe('@main');
    req.flush(null);
  });

  it('passes the event entity to the server function', () => {
    TestBed.inject(BusService).fireEntity('post:fn/origin/outbox', { user: { tag: '+user/bob', origin: '@main.other' } });
    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/origin/outbox'));
    expect(req.request.params.get('type')).toBe('user');
    expect(req.request.params.get('tag')).toBe('+user/bob');
    expect(req.request.params.get('tagOrigin')).toBe('@main.other');
    req.flush(null);
  });

  it.each([
    [403, 'Forbidden'],
    [404, 'Not Found'],
  ])('ignores a missing Template on post:fn/ events (%i)', async (status, statusText) => {
    const errors: any[] = [];
    config.onUnhandledError = e => errors.push(e);
    try {
      TestBed.inject(BusService).fire('post:fn/oembed/defaults');
      httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed/defaults'))
        .flush(null, { status, statusText });
      await new Promise(r => setTimeout(r));
      expect(errors).toEqual([]);
    } finally {
      config.onUnhandledError = null;
    }
  });
});
