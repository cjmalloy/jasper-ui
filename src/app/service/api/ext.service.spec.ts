/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom, Subject } from 'rxjs';
import { Ext } from '../../model/ext';
import { Store } from '../../store/store';

import { EXT_BATCH_SIZE, EXT_BATCH_THROTTLE_MS, EXT_UPDATE_RATE_LIMIT_MS, ExtService } from './ext.service';

describe('ExtService', () => {
  let service: ExtService;
  let httpMock: HttpTestingController;
  let store: Store;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(ExtService);
    httpMock = TestBed.inject(HttpTestingController);
    store = TestBed.inject(Store);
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

  it('should prefer local origin and fall back to sub-origins when local origin is non-empty', async () => {
    vi.useFakeTimers();
    store.account.origin.set('@home');

    const localPreferred = firstValueFrom(service.getCachedExt('both'));
    const subFallback = firstValueFrom(service.getCachedExt('subonly'));
    const depthFallback = firstValueFrom(service.getCachedExt('depth'));
    const latestFallback = firstValueFrom(service.getCachedExt('tie'));
    const siblingIgnored = firstValueFrom(service.getCachedExt('sibling'));

    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    const req = httpMock.expectOne(r => r.url.includes('/api/v1/ext/page'));
    // Unqualified tags must not be locked to @home so sub-origins are returned
    expect(req.request.params.get('query')).toBe('both|subonly|depth|tie|sibling');
    expect(req.request.params.get('level')).toBe('1');
    expect(req.request.params.getAll('sort')).toEqual(['origin:len,ASC', 'modified,DESC']);

    req.flush({
      content: [
        { tag: 'both', origin: '@home.sub', name: 'Sub Both', modified: '2024-02-01T00:00:00Z' },
        { tag: 'both', origin: '@home', name: 'Local Both', modified: '2024-01-01T00:00:00Z' },
        { tag: 'subonly', origin: '@home.sub', name: 'Sub Only', modified: '2024-01-01T00:00:00Z' },
        { tag: 'depth', origin: '@home.a.deep', name: 'Deep', modified: '2024-02-01T00:00:00Z' },
        { tag: 'depth', origin: '@home.a', name: 'Shallow', modified: '2024-01-01T00:00:00Z' },
        { tag: 'tie', origin: '@home.a', name: 'Older', modified: '2024-01-01T00:00:00Z' },
        { tag: 'tie', origin: '@home.b', name: 'Newer', modified: '2024-02-01T00:00:00Z' },
        { tag: 'sibling', origin: '@other', name: 'Sibling', modified: '2024-01-01T00:00:00Z' },
      ],
      page: { number: 0, size: 8, totalElements: 8, totalPages: 1 },
    });

    expect((await localPreferred).origin).toBe('@home');
    expect((await subFallback).origin).toBe('@home.sub');
    expect((await depthFallback).origin).toBe('@home.a');
    expect((await latestFallback).origin).toBe('@home.b');
    expect((await siblingIgnored).name).toBe('');
  });

  it('should prefer local origin, then hint origin, then sub-origins', async () => {
    vi.useFakeTimers();
    store.account.origin.set('@home');

    const pLocal = firstValueFrom(service.getCachedExt('localwins', '@home.b'));
    const pHint = firstValueFrom(service.getCachedExt('hintwins', '@home.b'));
    const pFallback = firstValueFrom(service.getCachedExt('fallback', '@home.missing'));

    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    const req = httpMock.expectOne(r => r.url.includes('/api/v1/ext/page'));
    expect(req.request.params.get('query')).toBe('localwins|hintwins|fallback');

    req.flush({
      content: [
        { tag: 'localwins', origin: '@home', name: 'Local', modified: '2024-01-01T00:00:00Z' },
        { tag: 'localwins', origin: '@home.b', name: 'Hint', modified: '2024-02-01T00:00:00Z' },
        { tag: 'hintwins', origin: '@home.a', name: 'Other Sub', modified: '2024-02-01T00:00:00Z' },
        { tag: 'hintwins', origin: '@home.b', name: 'Hint', modified: '2024-01-01T00:00:00Z' },
        { tag: 'fallback', origin: '@home.a', name: 'Fallback Sub', modified: '2024-01-01T00:00:00Z' },
      ],
      page: { number: 0, size: 5, totalElements: 5, totalPages: 1 },
    });

    expect((await pLocal).origin).toBe('@home');
    expect((await pHint).origin).toBe('@home.b');
    expect((await pFallback).origin).toBe('@home.a');
  });

  it('should not fall back to sub-origins when an explicit origin is specified', async () => {
    vi.useFakeTimers();

    const pDefault = firstValueFrom(service.getCachedExt('config/home@'));
    const pRemote = firstValueFrom(service.getCachedExt('config/remote@sub'));

    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    const req = httpMock.expectOne(r => r.url.includes('/api/v1/ext/page'));
    expect(req.request.params.get('query')).toBe('config/home@|config/remote@sub');
    expect(req.request.params.get('level')).toBe('2');

    req.flush({
      content: [
        { tag: 'config/home', origin: '@sub', name: 'Sub Home', modified: '2024-01-01T00:00:00Z' },
        { tag: 'config/remote', origin: '', name: 'Local Remote', modified: '2024-01-01T00:00:00Z' },
        { tag: 'config/remote', origin: '@sub', name: 'Sub Remote', modified: '2024-01-01T00:00:00Z' },
      ],
      page: { number: 0, size: 3, totalElements: 3, totalPages: 1 },
    });

    expect(await pDefault).toEqual({ tag: 'config/home', origin: '', name: '' });
    expect((await pRemote).origin).toBe('@sub');
    expect((await pRemote).name).toBe('Sub Remote');
  });

  it('should group batched requests by tag level to avoid child tag pollution', async () => {
    vi.useFakeTimers();

    const p1 = firstValueFrom(service.getCachedExt('news'));
    const p2 = firstValueFrom(service.getCachedExt('people/alice'));

    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    const reqs = httpMock.match(r => r.url.includes('/api/v1/ext/page'));
    expect(reqs.length).toBe(2);

    const lvl1 = reqs.find(r => r.request.params.get('level') === '1')!;
    const lvl2 = reqs.find(r => r.request.params.get('level') === '2')!;
    expect(lvl1.request.params.get('query')).toBe('news');
    expect(lvl2.request.params.get('query')).toBe('people/alice');

    lvl1.flush({
      content: [{ tag: 'news', origin: '', name: 'News', modified: '2024-01-01T00:00:00Z' }],
      page: { number: 0, size: 1, totalElements: 1, totalPages: 1 },
    });
    lvl2.flush({
      content: [{ tag: 'people/alice', origin: '', name: 'Alice', modified: '2024-01-01T00:00:00Z' }],
      page: { number: 0, size: 1, totalElements: 1, totalPages: 1 },
    });

    expect((await p1).name).toBe('News');
    expect((await p2).name).toBe('Alice');
  });

  it('should cache and update STOMP changes on the fallback cache key', async () => {
    vi.useFakeTimers();
    store.account.origin.set('@home');
    const updates = new Subject<Ext>();
    vi.spyOn(service['stomp'], 'watchExt').mockReturnValue(updates);

    const p = firstValueFrom(service.getCachedExt('news'));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    const req = httpMock.expectOne(r => r.url.includes('/api/v1/ext/page'));
    req.flush({
      content: [{ tag: 'news', origin: '@home.sub', name: 'Sub News', modified: '2024-01-01T00:00:00Z' }],
      page: { number: 0, size: 1, totalElements: 1, totalPages: 1 },
    });

    expect((await p).name).toBe('Sub News');

    vi.advanceTimersByTime(EXT_UPDATE_RATE_LIMIT_MS);
    updates.next({ tag: 'news', origin: '@home.sub', name: 'Updated Sub News' });

    expect((await firstValueFrom(service.getCachedExt('news'))).name).toBe('Updated Sub News');
  });

  it('should not let a remote prefillCache override a local origin lookup', async () => {
    vi.useFakeTimers();
    store.account.origin.set('@home');
    service.prefillCache({ tag: 'news', origin: '@home.sub', name: 'Remote News' });

    // Exact qualified lookup hits cache immediately
    expect((await firstValueFrom(service.getCachedExt('news@home.sub'))).name).toBe('Remote News');

    // Unqualified lookup with hint origin still checks for local origin
    const p = firstValueFrom(service.getCachedExt('news', '@home.sub'));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    const req = httpMock.expectOne(r => r.url.includes('/api/v1/ext/page'));
    req.flush({
      content: [
        { tag: 'news', origin: '@home', name: 'Local News', modified: '2024-01-01T00:00:00Z' },
        { tag: 'news', origin: '@home.sub', name: 'Remote News', modified: '2024-01-01T00:00:00Z' },
      ],
      page: { number: 0, size: 2, totalElements: 2, totalPages: 1 },
    });

    expect((await p).name).toBe('Local News');
  });

  it('should fall back to sub-origins during init$ prefetch', async () => {
    store.account.origin.set('@home');
    localStorage.setItem('loaded:ext', 'news:');

    const initDone = firstValueFrom(service.init$);

    const req = httpMock.expectOne(r => r.url.includes('/api/v1/ext/page'));
    expect(req.request.params.get('query')).toBe('news');
    expect(req.request.params.get('level')).toBe('1');
    req.flush({
      content: [{ tag: 'news', origin: '@home.sub', name: 'Prefetched Sub', modified: '2024-01-01T00:00:00Z' }],
      page: { number: 0, size: 1, totalElements: 1, totalPages: 1 },
    });

    await initDone;
    expect((await firstValueFrom(service.getCachedExt('news'))).name).toBe('Prefetched Sub');
  });
});
