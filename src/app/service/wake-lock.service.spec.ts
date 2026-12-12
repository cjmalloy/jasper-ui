/// <reference types="vitest/globals" />
import { TestBed } from '@angular/core/testing';

import { WakeLockService } from './wake-lock.service';

describe('WakeLockService', () => {
  let request: ReturnType<typeof vi.fn>;
  let sentinels: { released: boolean, release: ReturnType<typeof vi.fn> }[];

  beforeEach(() => {
    sentinels = [];
    request = vi.fn(async () => {
      const sentinel = { released: false, release: vi.fn(async () => { sentinel.released = true; }) };
      sentinels.push(sentinel);
      return sentinel;
    });
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    delete (navigator as any).wakeLock;
  });

  it('holds one lock until every holder releases it', async () => {
    const service = TestBed.inject(WakeLockService);
    const a = service.acquire();
    const b = service.acquire();
    await Promise.resolve();
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith('screen');
    a();
    a();
    expect(sentinels[0].release).not.toHaveBeenCalled();
    b();
    expect(sentinels[0].release).toHaveBeenCalledOnce();
  });

  it('releases a lock granted after every holder released it', async () => {
    const service = TestBed.inject(WakeLockService);
    service.acquire()();
    await vi.waitFor(() => expect(sentinels[0]?.release).toHaveBeenCalledOnce());
  });

  it('requests the lock again when the page becomes visible', async () => {
    const service = TestBed.inject(WakeLockService);
    service.acquire();
    await new Promise(r => setTimeout(r));
    sentinels[0].released = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('requests the lock again when the page became visible during a rejected request', async () => {
    request.mockRejectedValueOnce(new DOMException('Hidden', 'NotAllowedError'));
    const service = TestBed.inject(WakeLockService);
    service.acquire();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(sentinels.length).toBe(1));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does not retry an ordinary denial', async () => {
    request.mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    const service = TestBed.inject(WakeLockService);
    service.acquire();
    await new Promise(r => setTimeout(r));
    expect(request).toHaveBeenCalledOnce();
  });
});
