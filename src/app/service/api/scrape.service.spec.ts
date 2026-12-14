/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defaultIfEmpty } from 'rxjs';
import { scrapeFnTemplate } from '../../mods/sync/scrape';
import { AdminService } from '../admin.service';

import { ScrapeService } from './scrape.service';

describe('ScrapeService', () => {
  let service: ScrapeService;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(ScrapeService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('calls fn/scrape/web when the Template is installed', () => {
    TestBed.inject(AdminService)['templateToStatus']([scrapeFnTemplate]);
    let result: any;
    service.webScrape('https://example.com').subscribe(ref => result = ref);
    httpMock.expectOne(r => r.url.endsWith('/api/v1/fn/scrape/web')).flush({ url: 'https://example.com', title: 'Example' });
    expect(result.title).toBe('Example');
  });

  it('does not call fn/scrape without the Templates', () => {
    let web: any;
    let rss: any;
    service.webScrape('https://example.com').pipe(defaultIfEmpty('empty')).subscribe(value => web = value);
    service.rss('https://example.com').subscribe(value => rss = value);
    httpMock.expectNone(r => r.url.includes('/api/v1/fn/'));
    expect(web).toBe('empty');
    expect(rss).toBe('');
  });
});
