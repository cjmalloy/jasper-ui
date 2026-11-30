/// <reference types="vitest/globals" />
import { DateTime } from 'luxon';
import { of, Subject } from 'rxjs';
import { Ref } from '../model/ref';
import { RefService } from '../service/api/ref.service';
import { StompService } from '../service/api/stomp.service';
import { isNewResponse, watchResponses } from './response';

describe('isNewResponse', () => {
  const created = DateTime.fromISO('2024-01-01T00:00:00.000Z');

  it('should accept a newly created Ref', () => {
    expect(isNewResponse({ url: 'comment:a', created, modified: created.plus({ milliseconds: 10 }) })).toBe(true);
  });

  it('should reject an edited Ref', () => {
    expect(isNewResponse({ url: 'comment:a', created, modified: created.plus({ minutes: 5 }) })).toBe(false);
  });
});

describe('watchResponses', () => {
  const created = DateTime.fromISO('2024-01-01T00:00:00.000Z');
  let notices: Subject<string>;
  let current: Record<string, Ref>;
  let results: { ref: Ref, isNew: boolean }[];

  beforeEach(() => {
    notices = new Subject<string>();
    current = {};
    results = [];
    const stomp = { watchResponse: () => notices } as unknown as StompService;
    const refs = { getCurrent: (url: string) => of(current[url]) } as unknown as RefService;
    watchResponses(stomp, refs, 'comment:top').subscribe(r => results.push(r));
  });

  it('should emit edits to a new response', () => {
    current['comment:a'] = { url: 'comment:a', comment: 'placeholder', created, modified: created.plus({ milliseconds: 10 }) };
    notices.next('comment:a');
    current['comment:a'] = { url: 'comment:a', comment: 'answer', created, modified: created.plus({ seconds: 5 }) };
    notices.next('comment:a');
    expect(results.map(r => [r.ref.comment, r.isNew])).toEqual([['placeholder', true], ['answer', false]]);
  });

  it('should not treat a duplicate notice as new', () => {
    current['comment:a'] = { url: 'comment:a', created, modified: created.plus({ milliseconds: 10 }) };
    notices.next('comment:a');
    notices.next('comment:a');
    expect(results.map(r => r.isNew)).toEqual([true, false]);
  });

  it('should not treat an edit to an existing response as new', () => {
    current['comment:a'] = { url: 'comment:a', created, modified: created.plus({ minutes: 5 }) };
    notices.next('comment:a');
    expect(results.map(r => r.isNew)).toEqual([false]);
  });

  it('should ignore the parent and tag responses', () => {
    notices.next('comment:top');
    notices.next('tag:/user/a');
    expect(results).toEqual([]);
  });

  it('should treat a response edited while its first fetch is pending as new', () => {
    vi.useFakeTimers();
    try {
      const pending = new Subject<string>();
      const fetches: Subject<Ref>[] = [];
      const stomp = { watchResponse: () => pending } as unknown as StompService;
      const refs = { getCurrent: () => { const f = new Subject<Ref>(); fetches.push(f); return f; } } as unknown as RefService;
      const delayed: { ref: Ref, isNew: boolean }[] = [];
      watchResponses(stomp, refs, 'comment:top').subscribe(r => delayed.push(r));
      pending.next('comment:b');
      vi.advanceTimersByTime(5_000);
      pending.next('comment:b');
      fetches[0].next({ url: 'comment:b', comment: 'placeholder', created, modified: created.plus({ milliseconds: 10 }) });
      fetches[1].next({ url: 'comment:b', comment: 'answer', created, modified: created.plus({ seconds: 5 }) });
      expect(delayed.map(r => [r.ref.comment, r.isNew])).toEqual([['answer', true]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should not treat a response edited before its first notice as new when the fetch is slow', () => {
    vi.useFakeTimers();
    try {
      const pending = new Subject<string>();
      const fetch = new Subject<Ref>();
      const stomp = { watchResponse: () => pending } as unknown as StompService;
      const refs = { getCurrent: () => fetch } as unknown as RefService;
      const delayed: { ref: Ref, isNew: boolean }[] = [];
      watchResponses(stomp, refs, 'comment:top').subscribe(r => delayed.push(r));
      pending.next('comment:c');
      vi.advanceTimersByTime(1_500);
      fetch.next({ url: 'comment:c', created, modified: created.plus({ seconds: 2 }) });
      expect(delayed.map(r => r.isNew)).toEqual([false]);
    } finally {
      vi.useRealTimers();
    }
  });
});
