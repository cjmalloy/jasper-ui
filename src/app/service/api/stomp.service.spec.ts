/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DateTime } from 'luxon';
import { of, Subject } from 'rxjs';
import { Ref } from '../../model/ref';

import { StompService } from './stomp.service';

describe('StompService', () => {
  let service: StompService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(StompService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should construct hostUrl correctly without duplicating port', () => {
    // Set config api to a specific value to avoid the local path
    service['config'].api = '//example.com:8080';

    const hostUrl = service.hostUrl;

    // Should use the configured API without location.host + location.port
    expect(hostUrl).toBe('ws://example.com:8080');
  });

  it('should handle local API configuration correctly', () => {
    // Test the specific case where the bug was present
    service['config'].api = '.';

    const hostUrl = service.hostUrl;

    // Should use location.host which already includes port, not duplicate it
    // The actual value will depend on the test environment, but importantly
    // it should not contain obviously doubled ports
    expect(hostUrl).toMatch(/^ws:\/\/[^:]+(:[\d]+)?$/);
    // More specific check - should not have more than 5 consecutive digits (which would indicate port duplication)
    expect(hostUrl).not.toMatch(/:\d{5,}/);
  });

  it('should configure the broker URL when initialized', () => {
    service['config'].api = '//configured.example:8080';
    const configure = vi.spyOn(service, 'configure');

    service.initialize();

    expect(configure).toHaveBeenCalledWith(expect.objectContaining({
      brokerURL: 'ws://configured.example:8080/api/stomp/websocket',
    }));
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
      vi.spyOn(service, 'watchResponse').mockReturnValue(notices);
      vi.spyOn(service['refs'], 'getCurrent').mockImplementation(url => of(current[url]));
      service.watchResponses('comment:top').subscribe(r => results.push(r));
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
  });
});
