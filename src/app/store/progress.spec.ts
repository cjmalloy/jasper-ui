/// <reference types="vitest/globals" />
import { ProgressStore } from './progress';

describe('ProgressStore', () => {
  it('tracks progress with immutable signal updates', () => {
    const progress = new ProgressStore();

    progress.clear(2);
    progress.msg('Starting');
    const messages = progress.messages();
    progress.progress('Done');
    progress.steps();

    expect(messages).toEqual(['Starting']);
    expect(progress.messages()).not.toBe(messages);
    expect(progress.messages()).toEqual(['Starting', 'Done']);
    expect(progress.num()).toBe(1);
    expect(progress.den()).toBe(3);
  });

  it('adds to ongoing progress and resets completed progress', () => {
    const progress = new ProgressStore();
    progress.clear(1);
    progress.clear(2);
    expect(progress.den()).toBe(3);

    progress.progress('Done', 3);
    const messages = progress.messages();
    progress.clear(2);

    expect(progress.den()).toBe(2);
    expect(progress.num()).toBe(0);
    expect(progress.messages()).toEqual([]);
    expect(messages).toEqual(['Done']);
  });
});
