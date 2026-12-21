/// <reference types="vitest/globals" />
import { Injectable, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject } from 'rxjs';
import { Page } from '../model/page';
import { PageStore } from './page-store';

type Item = { url: string, origin: string };
type Args = { query: string, search?: string };

@Injectable({ providedIn: 'root' })
class TestStore extends PageStore<Args, Item> {
  pending?: Subject<Page<Item>>;
  protected load(): Observable<Page<Item>> {
    return this.pending || of(Page.of([{ url: 'a', origin: '' }, { url: 'b', origin: '' }]));
  }
}

describe('PageStore', () => {
  let store: TestStore;
  let args: ReturnType<typeof signal<Args>>;

  beforeEach(() => {
    args = signal<Args>({ query: 'first' });
    store = TestBed.inject(TestStore);
    TestBed.runInInjectionContext(() => store.watch(args));
    TestBed.tick();
  });

  const selected = () => store.bulkSelectedContent().map(i => i.url);

  it('keeps unchecked items when the same page is refreshed', () => {
    store.setBulkToolsOpen(true);
    const [a, b] = store.page()!.content;
    store.setBulkSelected(b, false);
    store.refresh();
    TestBed.tick();

    expect(store.page()!.content[0]).not.toBe(a);
    expect(selected()).toEqual(['a']);
  });

  it('resets unchecked items when the query changes', () => {
    store.setBulkToolsOpen(true);
    store.setBulkSelected(store.page()!.content[1], false);
    args.set({ query: 'second' });
    TestBed.tick();

    expect(selected()).toEqual(['a', 'b']);
  });

  it('keeps unchecked items until search results replace the shown page', () => {
    store.setBulkToolsOpen(true);
    store.setBulkSelected(store.page()!.content[1], false);
    store.pending = new Subject();
    args.set({ query: 'first', search: 'x' });
    TestBed.tick();

    expect(selected()).toEqual(['a']);

    store.pending.error(new Error('failed'));
    TestBed.tick();
    expect(selected()).toEqual(['a']);
  });

  it('resets unchecked items when bulk tools are closed and reopened', () => {
    store.setBulkToolsOpen(true);
    store.setBulkSelected(store.page()!.content[1], false);
    expect(selected()).toEqual(['a']);
    store.setBulkToolsOpen(false);
    store.setBulkToolsOpen(true);

    expect(selected()).toEqual(['a', 'b']);
  });
});
