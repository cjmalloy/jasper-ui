/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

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

  it('posts to the server function', () => {
    service.post$('oembed/defaults').subscribe();
    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed/defaults'));
    expect(req.request.method).toBe('POST');
    req.flush(null);
  });

  it('passes params to the server function', () => {
    service.post$('origin/outbox', { type: 'user', tag: '+user/bob' }).subscribe();
    const req = httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/origin/outbox'));
    expect(req.request.params.get('type')).toBe('user');
    expect(req.request.params.get('tag')).toBe('+user/bob');
    req.flush(null);
  });

  it.each([
    [403, 'Forbidden'],
    [404, 'Not Found'],
  ])('ignores a missing Template (%i)', (status, statusText) => {
    const next = vi.fn();
    const error = vi.fn();
    service.post$('oembed/defaults').subscribe({ next, error });
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/oembed/defaults'))
      .flush(null, { status, statusText });
    expect(next).toHaveBeenCalledWith(null);
    expect(error).not.toHaveBeenCalled();
  });
});
