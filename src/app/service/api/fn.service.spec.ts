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
});
