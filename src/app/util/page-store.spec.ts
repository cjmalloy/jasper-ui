/// <reference types="vitest/globals" />
import { Injectable, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { Page } from '../model/page';
import { PageStore } from './page-store';

type Item = { url: string, origin: string };

@Injectable({ providedIn: 'root' })
class TestStore extends PageStore<{ query: string }, Item> {
  protected load() {
    return of(Page.of([{ url: 'a', origin: '' }, { url: 'b', origin: '' }]));
  }
}

describe('PageStore', () => {
  let store: TestStore;
  const args = signal({ query: 'first' });

  beforeEach(() => {
    store = TestBed.inject(TestStore);
    TestBed.runInInjectionContext(() => store.watch(args));
    TestBed.tick();
  });

  it('keeps unchecked items when the same page is refreshed', () => {
    store.setBulkToolsOpen(true);
    const [a, b] = store.page()!.content;
    store.setBulkSelected(b, false);
    store.refresh();
    TestBed.tick();

    expect(store.page()!.content[0]).not.toBe(a);
    expect(store.bulkSelectedContent().map(i => i.url)).toEqual(['a']);
  });

  it('resets unchecked items when the query changes', () => {
    store.setBulkToolsOpen(true);
    store.setBulkSelected(store.page()!.content[1], false);
    args.set({ query: 'second' });
    TestBed.tick();

    expect(store.bulkSelectedContent().map(i => i.url)).toEqual(['a', 'b']);
  });
});
