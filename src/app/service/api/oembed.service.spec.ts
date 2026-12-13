/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { config } from 'rxjs';

import { Store } from '../../store/store';
import { OEmbedService } from './oembed.service';

describe('OEmbedService', () => {
  let service: OEmbedService;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(OEmbedService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('resolves relative author_url against provider_url for YouTube playlists', () => {
    let result: any;
    service.get('https://www.youtube.com/playlist?list=PL123').subscribe(res => result = res);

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
    service.get('https://www.youtube.com/playlist?list=PL123').subscribe(res => result = res);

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
