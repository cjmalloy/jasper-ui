/// <reference types="vitest/globals" />
import { HttpErrorResponse, provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { Ext } from '../../model/ext';
import { Page } from '../../model/page';
import { Ref } from '../../model/ref';
import { ExtStore } from '../../store/ext';
import { QueryStore } from '../../store/query';

import { BulkComponent } from './bulk.component';

describe('BulkComponent', () => {
  let component: BulkComponent;
  let fixture: ComponentFixture<BulkComponent>;
  let refPage: ReturnType<typeof signal<Page<Ref> | undefined>>;
  let extPage: ReturnType<typeof signal<Page<Ext> | undefined>>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BulkComponent],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    refPage = signal<Page<Ref> | undefined>(undefined);
    extPage = signal<Page<Ext> | undefined>(undefined);
    TestBed.runInInjectionContext(() => {
      TestBed.inject(QueryStore).show(refPage);
      TestBed.inject(ExtStore).show(extPage);
    });

    fixture = TestBed.createComponent(BulkComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('switches query stores immediately when type changes', () => {
    expect(component.queryStore()).toBe(component.query);
    fixture.componentRef.setInput('type', 'ext');
    expect(component.queryStore()).toBe(component.ext);
  });

  it('cancels obsolete defaults requests', async () => {
    const first = new Subject<any>();
    const second = new Subject<any>();
    vi.spyOn(component['refs'], 'getDefaults').mockImplementation((...tags) => tags.includes('first') ? first : second);
    fixture.componentRef.setInput('viewExt', { tag: 'first' });
    TestBed.tick();
    expect(first.observed).toBe(true);
    fixture.componentRef.setInput('viewExt', { tag: 'second' });
    TestBed.tick();
    expect(first.observed).toBe(false);
    second.next({ ref: { title: 'Latest defaults' } });
    await vi.waitFor(() => expect(component.defaults()?.title).toBe('Latest defaults'));
  });

  it('renders a defaults request failure without throwing', async () => {
    vi.spyOn(component['refs'], 'getDefaults').mockReturnValue(throwError(() =>
      new HttpErrorResponse({ status: 500, statusText: 'Defaults unavailable' })));
    fixture.componentRef.setInput('viewExt', { tag: 'failed-defaults' });
    TestBed.tick();
    await vi.waitFor(() => expect(component.defaultsError().length).toBeGreaterThan(0));
    expect(component.defaults()).toBeUndefined();
    expect(() => fixture.detectChanges()).not.toThrow();
  });

  it('derives common action tags from the selected store', () => {
    const actions = vi.spyOn(component.admin, 'getActions').mockReturnValue([]);
    refPage.set(Page.of([{ url: 'https://example.com', tags: ['ref-topic'] }]));
    component.actions();
    expect(actions).toHaveBeenLastCalledWith(['ref-topic']);
    extPage.set(Page.of([{ tag: 'ext-topic' }]));
    fixture.componentRef.setInput('type', 'ext');
    component.actions();
    expect(actions).toHaveBeenLastCalledWith([]);
  });

  it('uses only checked refs for bulk urls', () => {
    const checked = { url: 'checked', origin: 'origin' } as Ref;
    const unchecked = { url: 'unchecked', origin: 'origin' } as Ref;
    refPage.set(Page.of([checked, unchecked]));
    component.query.setBulkToolsOpen(true);
    component.query.setBulkSelected(unchecked, false);

    expect(component.urls()).toEqual(['checked']);
  });

  it('runs batch actions only on checked refs', () => {
    const checked = { url: 'checked', origin: 'origin' } as Ref;
    const unchecked = { url: 'unchecked', origin: 'origin' } as Ref;
    const urls: string[] = [];
    refPage.set(Page.of([checked, unchecked]));
    component.query.setBulkToolsOpen(true);
    component.query.setBulkSelected(unchecked, false);

    component.batch$<Ref>(ref => {
      urls.push(ref.url);
      return of(null);
    }).subscribe();

    expect(urls).toEqual(['checked']);
  });

  it('does not add the open ref back when it is unchecked in the list', () => {
    const open = { url: 'open', origin: 'origin' } as Ref;
    const other = { url: 'other', origin: 'origin' } as Ref;
    refPage.set(Page.of([open, other]));
    component.store.view.ref.set(open);
    component.query.setBulkToolsOpen(true);
    component.query.setBulkSelected(open, false);

    expect(component.items().content).toEqual([other]);
  });

  it('prepends the open ref when it is not in the list', () => {
    const open = { url: 'open', origin: 'origin' } as Ref;
    const other = { url: 'other', origin: 'origin' } as Ref;
    refPage.set(Page.of([other]));
    component.store.view.ref.set(open);

    expect(component.items().content).toEqual([open, other]);
  });

  it('is empty when all refs are unchecked', () => {
    const ref = { url: 'unchecked', origin: 'origin' } as Ref;
    refPage.set(Page.of([ref]));
    component.query.setBulkToolsOpen(true);
    component.query.setBulkSelected(ref, false);

    expect(component.empty()).toBe(true);
  });

  it('synchronizes open bulk tools when type changes to ref', () => {
    fixture.componentRef.setInput('type', 'ext');
    fixture.detectChanges();
    const details = fixture.nativeElement.querySelector('details') as HTMLDetailsElement;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));

    fixture.componentRef.setInput('type', 'ref');
    fixture.detectChanges();

    expect(component.query.bulkToolsOpen()).toBe(true);
    expect(component.ext.bulkToolsOpen()).toBe(false);
  });

  it('runs Ext batch actions only on checked Exts', () => {
    const checked = { tag: 'checked', origin: '' } as Ext;
    const unchecked = { tag: 'unchecked', origin: '' } as Ext;
    const tags: string[] = [];
    fixture.componentRef.setInput('type', 'ext');
    fixture.detectChanges();
    extPage.set(Page.of([checked, unchecked]));
    component.ext.setBulkToolsOpen(true);
    component.ext.setBulkSelected(unchecked, false);

    component.batch$<Ext>(ext => {
      tags.push(ext.tag);
      return of(null);
    }).subscribe();

    expect(tags).toEqual(['checked']);
  });

  it('closes bulk selection when destroyed', () => {
    const details = fixture.nativeElement.querySelector('details') as HTMLDetailsElement;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    expect(component.query.bulkToolsOpen()).toBe(true);

    fixture.destroy();

    expect(component.query.bulkToolsOpen()).toBe(false);
  });
});
