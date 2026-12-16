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

  it('tracks progress with immutable signal updates', () => {
    const bus = TestBed.inject(BusService);

    bus.clearProgress(2);
    bus.msg('Starting');
    const messages = bus.progressMessages();
    bus.progress('Done');
    bus.steps();

    expect(messages).toEqual(['Starting']);
    expect(bus.progressMessages()).not.toBe(messages);
    expect(bus.progressMessages()).toEqual(['Starting', 'Done']);
    expect(bus.progressNum()).toBe(1);
    expect(bus.progressDen()).toBe(3);
  });

  it('adds to ongoing progress and resets completed progress', () => {
    const bus = TestBed.inject(BusService);
    bus.clearProgress(1);
    bus.clearProgress(2);
    expect(bus.progressDen()).toBe(3);

    bus.progress('Done', 3);
    const messages = bus.progressMessages();
    bus.clearProgress(2);

    expect(bus.progressDen()).toBe(2);
    expect(bus.progressNum()).toBe(0);
    expect(bus.progressMessages()).toEqual([]);
    expect(messages).toEqual(['Done']);
  });

  it('calls the server function for {method}:fn/ events', () => {
    const bus = TestBed.inject(BusService);
    const listener = vi.fn();
    bus.on('post:fn/origin/init').subscribe(listener);

    bus.fire('post:fn/origin/init', ref);

    const req = TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/api/v1/fn/origin/init'));
    expect(req.request.method).toBe('POST');
    expect(req.request.params.get('url')).toBe('https://example.com');
    req.flush(null);
    expect(listener).not.toHaveBeenCalled();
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
