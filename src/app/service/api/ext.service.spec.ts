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

  const pageOf = (content: any[], totalElements = content.length) =>
    ({ content, page: { number: 0, size: content.length, totalElements, totalPages: 1 } });

  it('should prefer local origin, then hint origin, then latest in any origin', async () => {
    vi.useFakeTimers();
    store.account.origin.set('@home');

    const pLocal = firstValueFrom(service.getCachedExt('a', '@hint'));
    const pHint = firstValueFrom(service.getCachedExt('b', '@hint'));
    const pLatest = firstValueFrom(service.getCachedExt('c'));
    const pNone = firstValueFrom(service.getCachedExt('d'));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    const exact = httpMock.expectOne(r => r.url.includes('/api/v1/ext/page'));
    expect(exact.request.params.get('query')).toBe('a@home|a@hint|b@home|b@hint|c@home|d@home');
    expect(exact.request.params.get('size')).toBe('6');
    expect(exact.request.params.get('level')).toBe('1');
    exact.flush(pageOf([
      { tag: 'a', origin: '@hint', name: 'Hint A' },
      { tag: 'a', origin: '@home', name: 'Local A' },
      { tag: 'b', origin: '@hint', name: 'Hint B' },
    ]));

    const latest = httpMock.expectOne(r => r.url.includes('/api/v1/ext/page'));
    expect(latest.request.params.get('query')).toBe('c|d');
    expect(latest.request.params.getAll('sort')).toEqual(['modified,DESC']);
    latest.flush(pageOf([
      { tag: 'c', origin: '@new', name: 'New C' },
      { tag: 'c', origin: '@old', name: 'Old C' },
    ]));

    expect((await pLocal).name).toBe('Local A');
    expect((await pHint).name).toBe('Hint B');
    expect((await pLatest).name).toBe('New C');
    expect(await pNone).toEqual({ tag: 'd', origin: '', name: '' });
  });

  it('should requery tags missing from a truncated latest page', async () => {
    vi.useFakeTimers();

    const pA = firstValueFrom(service.getCachedExt('a'));
    const pB = firstValueFrom(service.getCachedExt('b'));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    httpMock.expectOne(r => r.params.get('query') === 'a@|b@').flush(pageOf([]));
    httpMock.expectOne(r => r.params.get('query') === 'a|b')
      .flush(pageOf([{ tag: 'a', origin: '@x', name: 'A' }], EXT_BATCH_SIZE + 1));
    httpMock.expectOne(r => r.params.get('query') === 'b')
      .flush(pageOf([{ tag: 'b', origin: '@y', name: 'B' }]));

    expect((await pA).name).toBe('A');
    expect((await pB).name).toBe('B');
  });

  it('should query each tag level separately and keep results when levels resolve out of order', async () => {
    vi.useFakeTimers();

    const p = firstValueFrom(service.getCachedExts(['people/alice', 'news'], ''));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    const lvl1 = httpMock.expectOne(r => r.params.get('level') === '1');
    const lvl2 = httpMock.expectOne(r => r.params.get('level') === '2');
    expect(lvl1.request.params.get('query')).toBe('news@');
    expect(lvl2.request.params.get('query')).toBe('people/alice@');
    lvl1.flush(pageOf([{ tag: 'news', origin: '', name: 'News' }]));
    lvl2.flush(pageOf([{ tag: 'people/alice', origin: '', name: 'Alice' }]));

    expect((await p).map(x => x.name)).toEqual(['Alice', 'News']);
  });

  it('should not let STOMP updates of a fallback Ext overwrite a newly created local Ext', async () => {
    vi.useFakeTimers();
    store.account.origin.set('@home');
    const updates = new Subject<Ext>();
    vi.spyOn(service['stomp'], 'watchExt').mockImplementation(tag => tag === 'news@sub' ? updates : new Subject<Ext>());

    const p = firstValueFrom(service.getCachedExt('news'));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);
    httpMock.expectOne(r => r.params.get('query') === 'news@home').flush(pageOf([]));
    httpMock.expectOne(r => r.params.get('query') === 'news').flush(pageOf([{ tag: 'news', origin: '@sub', name: 'Sub' }]));
    expect((await p).name).toBe('Sub');

    service.clearCache('news', { tag: 'news', origin: '@home', name: 'Local' });
    vi.advanceTimersByTime(EXT_UPDATE_RATE_LIMIT_MS);
    updates.next({ tag: 'news', origin: '@sub', name: 'Sub Updated' });

    expect((await firstValueFrom(service.getCachedExt('news'))).name).toBe('Local');
  });

  it('should query explicit default origin tags exactly without falling back', async () => {
    vi.useFakeTimers();

    const p = firstValueFrom(service.getCachedExt('config/home@', '@hint'));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    httpMock.expectOne(r => r.params.get('query') === 'config/home@')
      .flush(pageOf([{ tag: 'config/home', origin: '', name: 'Home' }]));

    expect((await p).name).toBe('Home');
  });

  it('should return defaults for wildcard origin selectors without querying', async () => {
    expect(await firstValueFrom(service.getCachedExt('news@*'))).toEqual({ tag: 'news', origin: '@*', name: '' });
    httpMock.expectNone(() => true);
  });

  it('should match a default origin hint written as @', async () => {
    vi.useFakeTimers();
    store.account.origin.set('@home');

    const p = firstValueFrom(service.getCachedExt('news', '@'));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);

    httpMock.expectOne(r => r.params.get('query') === 'news@home|news@')
      .flush(pageOf([{ tag: 'news', origin: '', name: 'Default' }]));

    expect((await p).name).toBe('Default');
  });

  it('should not let a late batch response overwrite a newly created local Ext', async () => {
    vi.useFakeTimers();
    store.account.origin.set('@home');

    const p = firstValueFrom(service.getCachedExt('news'));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);
    httpMock.expectOne(r => r.params.get('query') === 'news@home').flush(pageOf([]));

    service.clearCache('news', { tag: 'news', origin: '@home', name: 'Local' });
    httpMock.expectOne(r => r.params.get('query') === 'news').flush(pageOf([{ tag: 'news', origin: '@sub', name: 'Sub' }]));

    expect((await p).name).toBe('Sub');
    expect((await firstValueFrom(service.getCachedExt('news'))).name).toBe('Local');
  });

  it('should pick up an Ext created remotely after a miss was cached', async () => {
    vi.useFakeTimers();
    const updates = new Subject<Ext>();
    vi.spyOn(service['stomp'], 'watchExt').mockReturnValue(updates);

    const p = firstValueFrom(service.getCachedExt('news'));
    vi.advanceTimersByTime(EXT_BATCH_THROTTLE_MS);
    httpMock.expectOne(r => r.params.get('query') === 'news@').flush(pageOf([]));
    httpMock.expectOne(r => r.params.get('query') === 'news').flush(pageOf([]));
    expect((await p).name).toBe('');

    updates.next({ tag: 'news', origin: '', name: 'Created' });

    expect((await firstValueFrom(service.getCachedExt('news'))).name).toBe('Created');
  });
});
