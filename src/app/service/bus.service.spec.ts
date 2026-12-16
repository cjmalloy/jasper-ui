/// <reference types="vitest/globals" />
import { Ref } from '../model/ref';
import { BusService } from './bus.service';

describe('BusService', () => {
  const ref = { url: 'https://example.com', origin: '' } as Ref;

  it('publishes events synchronously', () => {
    const bus = new BusService();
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
    const bus = new BusService();
    const listener = vi.fn();

    bus.fire('test', ref);
    bus.on('test').subscribe(listener);

    expect(listener).not.toHaveBeenCalled();
  });

  it('publishes errors without mutating the provided array', () => {
    const bus = new BusService();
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
    const bus = new BusService();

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
    const bus = new BusService();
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
});
