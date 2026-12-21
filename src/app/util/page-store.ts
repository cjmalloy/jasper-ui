import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { isEqual, omit } from 'lodash-es';
import { Observable } from 'rxjs';
import { Page } from '../model/page';

interface LoadedPage<A, T> {
  args?: A;
  page?: Page<T>;
  loading: boolean;
}

/**
 * A root store holding the page of entities for the current route.
 * Pages call {@link watch} once with a reactive function returning the args.
 */
export abstract class PageStore<A, T> {
  private readonly source = signal<() => A | undefined>(() => undefined);
  private readonly shown = signal<(() => Page<T> | undefined) | undefined>(undefined);

  readonly args = computed(() => this.source()(), { equal: isEqual });

  protected readonly resource = rxResource({
    params: () => this.args(),
    stream: ({ params }) => this.load(params),
  });

  /**
   * The loaded page, keeping the previous page visible while a search-only change reloads.
   */
  private readonly loaded = linkedSignal<LoadedPage<A, T>, LoadedPage<A, T>>({
    source: () => ({
      args: this.args(),
      page: this.resource.hasValue() ? this.resource.value() : undefined,
      loading: this.resource.isLoading(),
    }),
    computation: (current, previous) => {
      if (current.page || !previous?.value.page) return current;
      if (!isEqual(omit(current.args as object, 'search'), omit(previous.value.args as object, 'search'))) return current;
      return { ...current, args: previous.value.args, page: previous.value.page };
    },
  });

  /**
   * The args that loaded {@link page}, which lag {@link args} while a search-only change reloads.
   * Undefined when the page is shown by a component.
   */
  readonly pageArgs = computed(() => this.shown() ? undefined : this.loaded().args);

  readonly page = computed(() => {
    const shown = this.shown();
    if (shown) return shown();
    return this.loaded().page;
  });
  readonly error = computed(() => this.resource.error() as HttpErrorResponse | undefined);

  /**
   * When bulk tools are open, items in {@link page} can be unchecked to exclude them from bulk actions.
   */
  private readonly _bulkToolsOpen = signal(false);
  readonly bulkToolsOpen = this._bulkToolsOpen.asReadonly();

  /**
   * Pages loaded from args keep their bulk selection when refreshed and reset when results for
   * new args are shown, while pages shown by a component are scoped to the page object.
   */
  private readonly bulkScope = computed(() => this.shown() ? this.page() : this.pageArgs());

  /**
   * Keys of unchecked items, reset when the shown results change or bulk tools are toggled.
   */
  private readonly bulkDeselected = linkedSignal<unknown, Set<string>>({
    source: () => this.bulkScope(),
    computation: () => new Set<string>(),
  });

  /**
   * Items in {@link page} that bulk actions apply to.
   */
  readonly bulkSelectedContent = computed(() => {
    const content = this.page()?.content || [];
    if (!this.bulkToolsOpen()) return content;
    const deselected = this.bulkDeselected();
    return content.filter(item => !deselected.has(this.bulkKey(item)));
  });

  protected abstract load(args: A): Observable<Page<T>>;

  /**
   * Load pages for the given args until the calling component is destroyed.
   * Must be called in an injection context.
   */
  watch(args: () => A | undefined) {
    this.source.set(args);
    inject(DestroyRef).onDestroy(() => {
      if (this.source() === args) this.source.set(() => undefined);
    });
  }

  /**
   * Show a page loaded by the calling component instead of loading pages from args,
   * until the calling component is destroyed.
   * Must be called in an injection context.
   */
  show(page: () => Page<T> | undefined) {
    this.shown.set(page);
    inject(DestroyRef).onDestroy(() => {
      if (this.shown() === page) this.shown.set(undefined);
    });
  }

  refresh() {
    this.resource.reload();
  }

  setBulkToolsOpen(open: boolean) {
    if (this._bulkToolsOpen() === open) return;
    this._bulkToolsOpen.set(open);
    this.bulkDeselected.set(new Set<string>());
  }

  isBulkSelected(item: T) {
    return !this.bulkDeselected().has(this.bulkKey(item));
  }

  setBulkSelected(item: T, selected: boolean) {
    const key = this.bulkKey(item);
    this.bulkDeselected.update(keys => {
      const result = new Set(keys);
      if (selected) {
        result.delete(key);
      } else {
        result.add(key);
      }
      return result;
    });
  }

  protected bulkKey(item: T) {
    const i = item as { origin?: string, url?: string, tag?: string };
    return (i.origin || '') + '@' + (i.url ?? i.tag);
  }
}
