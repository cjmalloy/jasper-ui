/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom, Subject } from 'rxjs';
import { Ext } from '../../model/ext';

import { EXT_BATCH_SIZE, EXT_BATCH_THROTTLE_MS, EXT_UPDATE_RATE_LIMIT_MS, ExtService } from './ext.service';

describe('ExtService', () => {
  let service: ExtService;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(ExtService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    vi.useRealTimers();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('cancels queued batches and cached update subscriptions when destroyed', () => {
    vi.useFakeTimers();
    const updates = new Subject<Ext>();
    vi.spyOn(service['stomp'], 'watchExt').mockReturnValue(updates);
    service.prefillCache({ tag: 'cached', origin: '' });
    const page = vi.spyOn(service, 'page');
    service.getCachedExt('pending', '').subscribe();

    TestBed.resetTestingModule();
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    expect(page).not.toHaveBeenCalled();
    expect(updates.observed).toBe(false);
  });

  it('should return cached ext immediately', async () => {
    const testExt = { tag: 'test', origin: '', name: 'Test' };
    service.prefillCache(testExt);

    const start = Date.now();
    const ext = await firstValueFrom(service.getCachedExt('test', ''));
    const elapsed = Date.now() - start;

    expect(ext).toEqual(testExt);
    expect(elapsed).toBeLessThan(10); // Should be immediate
  });

  it('should stop caching Ext updates after two updates within one minute', async () => {
    vi.useFakeTimers();
    const updates = new Subject<Ext>();
    vi.spyOn(service['stomp'], 'watchExt').mockReturnValue(updates);
    service.prefillCache({ tag: 'test', origin: '', name: 'Initial' });

    updates.next({ tag: 'test', origin: '', name: 'First' });
    vi.advanceTimersByTime(EXT_UPDATE_RATE_LIMIT_MS - 1);
    updates.next({ tag: 'test', origin: '', name: 'Second' });

    expect(await firstValueFrom(service.getCachedExt('test', ''))).toEqual({ tag: 'test', origin: '', name: 'First' });
    expect(updates.observed).toBe(false);
  });

  it('should keep caching Ext updates at least one minute apart', async () => {
    vi.useFakeTimers();
    const updates = new Subject<Ext>();
    vi.spyOn(service['stomp'], 'watchExt').mockReturnValue(updates);
    service.prefillCache({ tag: 'test', origin: '', name: 'Initial' });

    updates.next({ tag: 'test', origin: '', name: 'First' });
    vi.advanceTimersByTime(EXT_UPDATE_RATE_LIMIT_MS);
    updates.next({ tag: 'test', origin: '', name: 'Second' });

    expect(await firstValueFrom(service.getCachedExt('test', ''))).toEqual({ tag: 'test', origin: '', name: 'Second' });
    expect(updates.observed).toBe(true);
  });

  it('should share the refreshed cache entry for origin qualified tags', async () => {
    vi.useFakeTimers();
    const updates = new Subject<Ext>();
    vi.spyOn(service['stomp'], 'watchExt').mockReturnValue(updates);
    service.prefillCache({ tag: 'test', origin: '@remote', name: 'Initial' });

    vi.advanceTimersByTime(EXT_UPDATE_RATE_LIMIT_MS);
    updates.next({ tag: 'test', origin: '@remote', name: 'Renamed' });

    expect(await firstValueFrom(service.getCachedExt('test@remote', '@remote'))).toEqual({ tag: 'test', origin: '@remote', name: 'Renamed' });
  });

  it('should batch uncached ext requests', async () => {
    // Request multiple exts
    const promise1 = firstValueFrom(service.getCachedExt('tag1', ''));
    const promise2 = firstValueFrom(service.getCachedExt('tag2', ''));
    const promise3 = firstValueFrom(service.getCachedExt('tag3', ''));

    // Wait for batch throttle
    await new Promise(resolve => setTimeout(resolve, EXT_BATCH_THROTTLE_MS + 50));

    // Verify only one request is made
    const requests = httpMock.match(req => req.url.includes('/api/v1/ext/page'));
    expect(requests.length).toBe(1);

    // Verify the query includes all three tags
    const query = requests[0].request.params.get('query');
    expect(query).toContain('tag1');
    expect(query).toContain('tag2');
    expect(query).toContain('tag3');

    // Respond with the data
    requests[0].flush({
      content: [
        { tag: 'tag1', origin: '', name: 'Tag 1', modified: '2024-01-01T00:00:00Z' },
        { tag: 'tag2', origin: '', name: 'Tag 2', modified: '2024-01-01T00:00:00Z' },
        { tag: 'tag3', origin: '', name: 'Tag 3', modified: '2024-01-01T00:00:00Z' },
      ],
      page: { number: 0, size: 3, totalElements: 3, totalPages: 1 }
    });

    // Verify all subscribers received their results
    const [result1, result2, result3] = await Promise.all([promise1, promise2, promise3]);
    expect(result1.tag).toBe('tag1');
    expect(result2.tag).toBe('tag2');
    expect(result3.tag).toBe('tag3');
  });

  it('should use the closest sub-origin Ext when the tag has no local Ext', async () => {
    service['store'].account.origin.set('@city');
    const promise = firstValueFrom(service.getCachedExt('edu/music/piano', '@city'));

    await new Promise(resolve => setTimeout(resolve, EXT_BATCH_THROTTLE_MS + 50));

    const req = httpMock.expectOne(req => req.url.includes('/api/v1/ext/page'));
    expect(req.request.params.get('query')).toBe('edu/music/piano@city.*|edu/music/piano@city');
    expect(req.request.params.getAll('sort')).toEqual(['origin:len', 'modified,DESC']);
    req.flush({
      content: [
        { tag: 'edu/music/piano', origin: '@city.farm', name: 'Piano', modified: '2024-01-01T00:00:00Z' },
        { tag: 'edu/music/piano', origin: '@city.farm.barn', name: 'Barn Piano', modified: '2024-02-01T00:00:00Z' },
      ],
      page: { number: 0, size: 2, totalElements: 2, totalPages: 1 }
    });

    expect(await promise).toMatchObject({ origin: '@city.farm', name: 'Piano' });
  });

  it('should prefer the local origin Ext over sub-origins', async () => {
    service['store'].account.origin.set('@city');
    const promise = firstValueFrom(service.getCachedExt('edu/music', '@city.farm'));

    await new Promise(resolve => setTimeout(resolve, EXT_BATCH_THROTTLE_MS + 50));

    httpMock.expectOne(req => req.url.includes('/api/v1/ext/page')).flush({
      content: [
        { tag: 'edu/music', origin: '@city.farm', name: 'Farm Music', modified: '2024-02-01T00:00:00Z' },
        { tag: 'edu/music', origin: '@city', name: 'Music', modified: '2024-01-01T00:00:00Z' },
      ],
      page: { number: 0, size: 2, totalElements: 2, totalPages: 1 }
    });

    expect(await promise).toMatchObject({ origin: '@city', name: 'Music' });
  });

  it('should process multiple batches when queue exceeds EXT_BATCH_SIZE', async () => {
    // Request more than EXT_BATCH_SIZE exts (e.g., 55 exts for batch size of 50)
    const numExts = EXT_BATCH_SIZE + 5;
    const promises: Promise<any>[] = [];

    for (let i = 0; i < numExts; i++) {
      promises.push(firstValueFrom(service.getCachedExt(`tag${i}`, '')));
    }

    // Wait for first batch throttle
    await new Promise(resolve => setTimeout(resolve, EXT_BATCH_THROTTLE_MS + 50));

    // Get the first batch request
    const firstRequest = httpMock.expectOne(req => {
      const query = req.params.get('query');
      return req.url.includes('/api/v1/ext/page') &&
             query !== null && query.includes('tag0'); // Make sure it's from this test
    });

    // Respond with the first batch data
    const firstBatchContent = [];
    for (let i = 0; i < EXT_BATCH_SIZE; i++) {
      firstBatchContent.push({
        tag: `tag${i}`,
        origin: '',
        name: `Tag ${i}`,
        modified: '2024-01-01T00:00:00Z'
      });
    }
    firstRequest.flush({
      content: firstBatchContent,
      page: { number: 0, size: EXT_BATCH_SIZE, totalElements: EXT_BATCH_SIZE, totalPages: 1 }
    });

    // Wait for second batch throttle
    await new Promise(resolve => setTimeout(resolve, EXT_BATCH_THROTTLE_MS + 50));

    // Get the second batch request
    const secondRequest = httpMock.expectOne(req => {
      const query = req.params.get('query');
      return req.url.includes('/api/v1/ext/page') &&
             query !== null && query.includes(`tag${EXT_BATCH_SIZE}`); // Should have tag from second batch
    });

    // Respond with the second batch data (remaining 5 items)
    const secondBatchContent = [];
    for (let i = EXT_BATCH_SIZE; i < numExts; i++) {
      secondBatchContent.push({
        tag: `tag${i}`,
        origin: '',
        name: `Tag ${i}`,
        modified: '2024-01-01T00:00:00Z'
      });
    }
    secondRequest.flush({
      content: secondBatchContent,
      page: { number: 0, size: 5, totalElements: 5, totalPages: 1 }
    });

    // Verify all subscribers received their results
    const results = await Promise.all(promises);
    expect(results.length).toBe(numExts);
    for (let i = 0; i < numExts; i++) {
      expect(results[i].tag).toBe(`tag${i}`);
    }
  });
});
