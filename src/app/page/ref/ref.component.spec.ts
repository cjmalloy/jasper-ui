/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { forwardRef, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DateTime } from 'luxon';
import { EMPTY, NEVER, of, Subject, throwError } from 'rxjs';
import { RefUpdates } from '../../model/ref';

import { RefPage } from './ref.component';

describe('RefPage', () => {
  let component: RefPage;
  let fixture: ComponentFixture<RefPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [forwardRef(() => RefPage)],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RefPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('refreshes partial websocket updates with the complete Ref', () => {
    const url = 'comment:thread';
    const created = DateTime.fromISO('2026-01-01T00:00:00Z');
    const updates = new Subject<RefUpdates>();
    component.store.view.setRef({
      url,
      origin: '',
      created,
      tags: ['plugin/thread'],
    });
    vi.spyOn(component['refs'], 'count').mockReturnValue(EMPTY);
    vi.spyOn(component['stomp'], 'watchRef').mockReturnValue(updates);
    vi.spyOn(component['stomp'], 'watchResponse').mockReturnValue(EMPTY);
    const refresh = vi.spyOn(component.bus, 'refresh');

    component.reload(url);
    updates.next({
      url,
      origin: '',
      tags: ['plugin/thread', '+plugin/error'],
    });

    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({
      url,
      created,
      tags: ['plugin/thread', '+plugin/error'],
    }));
  });

  it('shows the requested browser discussion, defaulting to threads with replies', () => {
    vi.spyOn(component.admin, 'getPlugin').mockImplementation(tag => tag === 'plugin/thread' || tag === 'plugin/comment' ? { tag } : undefined);
    // Recreate so computed signals are not cached from before the plugins were mocked
    component = TestBed.createComponent(RefPage).componentInstance;
    const browseSubview = signal<string | undefined>(undefined);
    vi.spyOn(component.store.view, 'browseSubview').mockImplementation(() => browseSubview());
    component.store.view.setRef({ url: 'comment:reply', origin: '', metadata: { plugins: { 'plugin/thread': 2 } } as any });

    browseSubview.set(undefined);
    expect(component.browseDiscussion()).toBe('thread');
    browseSubview.set('comments');
    expect(component.browseDiscussion()).toBe('comments');

    component.store.view.setRef({ url: 'comment:plain', origin: '', tags: ['plugin/thread'] });
    browseSubview.set('thread');
    expect(component.browseDiscussion()).toBe('thread');
    browseSubview.set(undefined);
    expect(component.browseDiscussion()).toBe('thread');

    component.store.view.setRef({ url: 'comment:other', origin: '' });
    expect(component.browseDiscussion()).toBe('comments');
  });

  it('holds the place of the parent until it loads, and when it fails', () => {
    const url = 'comment:reply';
    const parent = 'https://example.com/parent';
    const created = DateTime.fromISO('2026-01-01T00:00:00Z');
    vi.spyOn(component.admin, 'getPlugin').mockImplementation(tag => tag === 'plugin/thread' ? { tag } : undefined);
    vi.spyOn(component['refs'], 'count').mockReturnValue(EMPTY);
    vi.spyOn(component['stomp'], 'watchRef').mockReturnValue(EMPTY);
    vi.spyOn(component['stomp'], 'watchResponse').mockReturnValue(EMPTY);
    const top = new Subject<any>();
    vi.spyOn(component['refs'], 'getCurrent').mockReturnValue(top);
    component.store.view.preloadRef({ url, origin: '', created, sources: [parent], tags: ['plugin/thread'] });

    component.reload(url, '');
    fixture.detectChanges();
    const placeholder = () => fixture.nativeElement.querySelector('.parent-placeholder');
    expect(placeholder()).toBeTruthy();
    expect(placeholder().classList).not.toContain('unavailable');
    expect(placeholder().classList).not.toContain('thread');
    expect(placeholder().querySelector('.link a').textContent).toBe(parent);

    top.error({ status: 404 });
    fixture.detectChanges();
    expect(placeholder().classList).toContain('unavailable');
    expect(placeholder().classList).not.toContain('thread');
    expect(component.store.view.ref()?.url).toBe(url);
  });

  it('retries a failed parent and ignores the earlier load', () => {
    const url = 'comment:reply';
    const parent = 'https://example.com/parent';
    const created = DateTime.fromISO('2026-01-01T00:00:00Z');
    vi.spyOn(component.admin, 'getPlugin').mockImplementation(tag => tag === 'plugin/thread' ? { tag } : undefined);
    vi.spyOn(component['refs'], 'count').mockReturnValue(EMPTY);
    vi.spyOn(component['stomp'], 'watchRef').mockReturnValue(EMPTY);
    vi.spyOn(component['stomp'], 'watchResponse').mockReturnValue(EMPTY);
    const first = new Subject<any>();
    const second = new Subject<any>();
    vi.spyOn(component['refs'], 'getCurrent').mockReturnValueOnce(first).mockReturnValueOnce(second);
    const reply = { url, origin: '', created, sources: [parent], tags: ['plugin/thread'] };
    component.store.view.preloadRef(reply);
    component.reload(url, '');
    first.error({ status: 404 });
    expect(component.parentFailed()).toBe(parent);

    component.store.view.preloadRef(reply);
    component.reload(url, '');
    expect(component.parentFailed()).toBe('');
    first.next({ url: parent, title: 'Stale' });
    expect(component.parent()).toBeUndefined();
    second.next({ url: parent, title: 'Parent' });
    expect(component.parent()?.title).toBe('Parent');
  });

  it('clears fields left out of websocket updates', () => {
    const url = 'comment:thread';
    const updates = new Subject<RefUpdates>();
    component.store.view.setRef({
      url,
      origin: '',
      title: 'Top',
      comment: 'Comment',
      sources: [url],
      tags: ['plugin/thread'],
    });
    vi.spyOn(component['refs'], 'count').mockReturnValue(EMPTY);
    vi.spyOn(component['stomp'], 'watchRef').mockReturnValue(updates);
    vi.spyOn(component['stomp'], 'watchResponse').mockReturnValue(EMPTY);

    component.reload(url);
    updates.next({
      url,
      tags: ['plugin/delete', 'internal'],
    });

    const ref = component.store.view.ref()!;
    expect(ref.origin).toBe('');
    expect(ref.title).toBeUndefined();
    expect(ref.comment).toBeUndefined();
    expect(ref.sources).toBeUndefined();
    expect(ref.tags).toEqual(['plugin/delete', 'internal']);
  });

  describe('origin query param', () => {
    const url = 'internal:secret';
    let get: ReturnType<typeof vi.spyOn>;
    let getCurrent: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      component.store.view.setRef(undefined);
      vi.spyOn(component['refs'], 'count').mockReturnValue(EMPTY);
      get = vi.spyOn(component['refs'], 'get').mockImplementation((url: string, origin = '') => of({ url, origin }));
      getCurrent = vi.spyOn(component['refs'], 'getCurrent').mockReturnValue(of({ url, origin: '@remote' }));
    });

    function route(queryParams: Record<string, string>) {
      component.store.view.route.routeSnapshot.set({
        queryParams,
        firstChild: {
          params: { url },
          url: [{ path: 'ref' }, { path: url }],
        },
      } as any);
      TestBed.tick();
    }

    it('loads the exact version for an empty origin', () => {
      route({ origin: '' });

      expect(get).toHaveBeenCalledWith(url, '');
      expect(getCurrent).not.toHaveBeenCalled();
      expect(component.store.view.ref()).toEqual({ url, origin: '' });
    });

    it('loads the exact version for a remote origin', () => {
      route({ origin: '@other' });

      expect(get).toHaveBeenCalledWith(url, '@other');
      expect(getCurrent).not.toHaveBeenCalled();
      expect(component.store.view.ref()).toEqual({ url, origin: '@other' });
    });

    it('loads the newest version without an origin', () => {
      route({});

      expect(getCurrent).toHaveBeenCalledWith(url);
      expect(get).not.toHaveBeenCalled();
      expect(component.store.view.ref()).toEqual({ url, origin: '@remote' });
    });

    it('reuses a preloaded Ref from the same origin', () => {
      component.store.view.setRef({ url, origin: '' });
      route({ origin: '' });

      expect(get).not.toHaveBeenCalled();
      expect(getCurrent).not.toHaveBeenCalled();
    });

    it('reloads when only the origin changes', () => {
      route({ origin: '' });
      route({ origin: '@other' });

      expect(get).toHaveBeenNthCalledWith(1, url, '');
      expect(get).toHaveBeenNthCalledWith(2, url, '@other');
      expect(component.store.view.ref()).toEqual({ url, origin: '@other' });
    });
  });

  describe('websocket origin', () => {
    const url = 'comment:sub';
    let watch: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      component.store.view.setRef(undefined);
      vi.spyOn(component['refs'], 'count').mockReturnValue(EMPTY);
      vi.spyOn(component['stomp'], 'watchResponse').mockReturnValue(EMPTY);
      watch = vi.spyOn(component['stomp'], 'watch').mockReturnValue(NEVER);
    });

    function topics() {
      return watch.mock.calls.map((c: any[]) => c[0] as string).filter((t: string) => t.startsWith('/topic/ref/'));
    }

    it('subscribes to the origin of a Ref loaded from a sub origin', () => {
      vi.spyOn(component['refs'], 'getCurrent').mockReturnValue(of({ url, origin: '@sub' }));

      component.reload(url, undefined);

      expect(topics()).toEqual(['/topic/ref/@sub/' + encodeURIComponent(url)]);
    });

    it('subscribes to the default origin for a local Ref', () => {
      vi.spyOn(component['refs'], 'get').mockReturnValue(of({ url, origin: '' }));

      component.reload(url, '');

      expect(topics()).toEqual(['/topic/ref/default/' + encodeURIComponent(url)]);
    });

    it('does not subscribe when the Ref is not found', () => {
      vi.spyOn(component['refs'], 'getCurrent').mockReturnValue(throwError(() => ({ status: 404 })));

      component.reload(url, undefined);

      expect(topics()).toEqual([]);
      expect(component.store.view.ref()).toEqual({ url, tags: [] });
    });

    it('does not reuse a 404 placeholder', () => {
      const getCurrent = vi.spyOn(component['refs'], 'getCurrent').mockReturnValue(throwError(() => ({ status: 404 })));
      const get = vi.spyOn(component['refs'], 'get').mockReturnValue(throwError(() => ({ status: 404 })));

      component.reload(url, undefined);
      component.reload(url, undefined);
      component.reload(url, '');

      expect(getCurrent).toHaveBeenCalledTimes(2);
      expect(get).toHaveBeenCalledTimes(1);
      expect(topics()).toEqual([]);
      expect(component.store.view.ref()).toEqual({ url, tags: [] });
    });

    it('resubscribes when the displayed copy changes origin', () => {
      vi.spyOn(component['refs'], 'get').mockImplementation((url: string, origin = '') => of({ url, origin }));

      component.reload(url, '@sub');
      component.reload(url, '@other');

      expect(topics()).toEqual([
        '/topic/ref/@sub/' + encodeURIComponent(url),
        '/topic/ref/@other/' + encodeURIComponent(url),
      ]);
    });
  });
});
