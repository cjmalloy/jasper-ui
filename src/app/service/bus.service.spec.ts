/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Ref } from '../model/ref';
import { BusService } from './bus.service';

describe('BusService', () => {
  const ref = { url: 'https://example.com', origin: '' } as Ref;

  beforeEach(() => TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withXhr(), withInterceptorsFromDi()),
      provideHttpClientTesting(),
      provideRouter([]),
    ],
  }));

  it('publishes events synchronously', () => {
    const bus = TestBed.inject(BusService);
    const listener = vi.fn();
    bus.on('test').subscribe(listener);

    bus.fire('test', ref);

    expect(listener).toHaveBeenCalledWith({
      event: 'test',
      ref,
      repost: undefined,
    });
  });

  it('does not replay events to new subscribers', () => {
    const bus = TestBed.inject(BusService);
    const listener = vi.fn();

    bus.fire('test', ref);
    bus.on('test').subscribe(listener);

    expect(listener).not.toHaveBeenCalled();
  });

  it('publishes errors without mutating the provided array', () => {
    const bus = TestBed.inject(BusService);
    const errors = ['Failed'];
    let event;
    bus.on('errors').subscribe(value => event = value);

    bus.fireError(errors, ref);
    errors.push('Changed');

    expect(event).toEqual({
      event: 'errors',
      ref,
      repost: undefined,
      errors: ['Failed'],
    });
  });

  it('calls the server function for {method}:fn/ events', () => {
    const bus = TestBed.inject(BusService);
    const listener = vi.fn();
    bus.on('post:fn/origin/init').subscribe(listener);

    bus.fire('post:fn/origin/init', ref);

    const req = TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/api/v1/fn/origin/init'));
    expect(req.request.method).toBe('POST');
    expect(req.request.params.get('url')).toBe('https://example.com');
    expect(req.request.responseType).toBe('text');
    req.flush('Initialized');
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ event: 'post:fn/origin/init', ref }));
  });

  it('skips the server function when the event is prevented', () => {
    const bus = TestBed.inject(BusService);
    const prevent = (e: Event) => e.preventDefault();
    window.addEventListener('post:fn/origin/init', prevent);
    try {
      bus.fire('post:fn/origin/init', ref);
      TestBed.inject(HttpTestingController).expectNone(r => r.url.endsWith('/api/v1/fn/origin/init'));
    } finally {
      window.removeEventListener('post:fn/origin/init', prevent);
    }
  });

  it('passes the entity to the server function', () => {
    TestBed.inject(BusService).fireEntity('delete:fn/origin/outbox', { user: { tag: '+user/bob', origin: '@a' } as any });

    const req = TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/api/v1/fn/origin/outbox'));
    expect(req.request.method).toBe('DELETE');
    expect(req.request.params.get('type')).toBe('user');
    expect(req.request.params.get('tag')).toBe('+user/bob');
    expect(req.request.params.get('tagOrigin')).toBe('@a');
    req.flush(null);
  });

  it('strips the fn/ prefix in any case', () => {
    TestBed.inject(BusService).fire('POST:FN/hello');

    TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/api/v1/fn/hello')).flush(null);
  });

  it('passes the empty default origin to the server function', () => {
    TestBed.inject(BusService).fireEntity('post:fn/origin/outbox', { user: { tag: '+user/bob', origin: '' } as any });

    const req = TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/api/v1/fn/origin/outbox'));
    expect(req.request.params.has('tagOrigin')).toBe(true);
    expect(req.request.params.get('tagOrigin')).toBe('');
    req.flush(null);
  });

  it.each([
    [403, 'Forbidden'],
    [404, 'Not Found'],
  ])('ignores a missing Template when firing (%i)', async (status, statusText) => {
    const errors: any[] = [];
    const { config } = await import('rxjs');
    config.onUnhandledError = e => errors.push(e);
    try {
      TestBed.inject(BusService).fire('post:fn/oembed/defaults');
      TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/api/v1/fn/oembed/defaults'))
        .flush(null, { status, statusText });
      await new Promise(r => setTimeout(r));
      expect(errors).toEqual([]);
    } finally {
      config.onUnhandledError = null;
    }
  });
});
