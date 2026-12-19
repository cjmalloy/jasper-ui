/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { forwardRef, ViewContainerRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import * as Handlebars from 'handlebars/dist/cjs/handlebars';
import { DateTime } from 'luxon';

import { aiMod } from '../../mods/ai/ai';
import { AdminService } from '../../service/admin.service';
import { AuthzService } from '../../service/authz.service';
import { ConfigService } from '../../service/config.service';
import { WakeLockService } from '../../service/wake-lock.service';
import { Store } from '../../store/store';
import { createEmbed, EMBED_NESTING } from '../../util/embed';
import { EmbedPlaceholderComponent } from '../embed-placeholder/embed-placeholder.component';
import { ViewerComponent } from './viewer.component';
import { BusService } from '../../service/bus.service';

describe('ViewerComponent', () => {
  let component: ViewerComponent;
  let fixture: ComponentFixture<ViewerComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        forwardRef(() => ViewerComponent),
      ],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ViewerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('preview actions', () => {
    let tags: string[][];
    let comments: string[];

    beforeEach(() => {
      fixture.componentRef.setInput('preview', true);
      fixture.componentRef.setInput('tags', ['public', 'plugin/test']);
      fixture.componentRef.setInput('text', 'hello');
      tags = [];
      comments = [];
      component.tagsChange.subscribe(t => tags.push(t));
      component.comment.subscribe(c => comments.push(c));
    });

    it('toggles tags in the editor', () => {
      const api = component.uiActions();
      api.tag('plugin/test');
      expect(tags.at(-1)).toEqual(['public']);
      api.tag('plugin/test');
      expect(tags.at(-1)).toEqual(['public', 'plugin/test']);
    });

    it('patches plugin data locally and adds the plugin tag', () => {
      component.uiActions().patch!({ comment: 'bye', plugins: { 'plugin/score': { score: 3 } } });
      expect(tags.at(-1)).toEqual(['public', 'plugin/test', 'plugin/score']);
      expect(comments).toEqual(['bye']);
      expect(component.refOrDefault().plugins?.['plugin/score']).toEqual({ score: 3 });
    });

    it('keeps patched plugin data when seeded from the plugin form', () => {
      fixture.componentRef.setInput('plugins', { 'plugin/test': { a: 1 } });
      component.uiActions().patch!({ plugins: { 'plugin/score': { score: 3 } } });
      component.uiActions().tag('public');
      expect(component.refOrDefault().plugins).toEqual({ 'plugin/test': { a: 1 }, 'plugin/score': { score: 3 } });
    });

    it('has no media url without a source', () => {
      fixture.componentRef.setInput('tags', ['plugin/audio', 'plugin/video']);
      expect(component.audioUrl()).toBe('');
      expect(component.videoUrl()).toBe('');
    });

    it('toggles responses locally and clears siblings', () => {
      const api = component.uiActions();
      api.respond('plugin/user/poll/a', ['plugin/user/poll']);
      api.respond('plugin/user/poll/b', ['plugin/user/poll']);
      expect(component.refOrDefault().metadata?.userUrls).toEqual(['plugin/user/poll/b']);
      api.respond('plugin/user/poll/b', ['plugin/user/poll']);
      expect(component.refOrDefault().metadata?.userUrls).toEqual([]);
    });

    it('does not fire events or emit refs', () => {
      const bus = TestBed.inject(BusService);
      const fire = vi.spyOn(bus, 'fire');
      const http = TestBed.inject(HttpTestingController);
      const api = component.uiActions();
      api.event('test');
      api.emit({ emit: 'test' } as any);
      expect(fire).not.toHaveBeenCalled();
      http.expectNone(() => true);
    });
  });

  it('clears the container width when the layout changes', () => {
    const container = document.createElement('div');
    container.style.width = '80%';
    const iframe = document.createElement('iframe');
    iframe.style.width = '100%';
    container.appendChild(iframe);
    (component as any).iframe = () => ({ nativeElement: iframe });
    (component as any).embedSize.set({ width: 1, height: 1 });
    (component as any).resizeEmbed();
    expect(iframe.style.width).toBe('');
    expect(container.style.width).toBe('');
  });

  it('follows the zoomed oEmbed height again after entering fullscreen', () => {
    const container = document.createElement('div');
    container.classList.add('zoom');
    const iframe = document.createElement('iframe');
    container.appendChild(iframe);
    document.body.appendChild(container);
    (component as any).iframe = () => ({ nativeElement: iframe });
    (component as any).zoom = () => true;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => component.el.nativeElement });
    document.dispatchEvent(new Event('fullscreenchange'));
    window.dispatchEvent(new MessageEvent('message', { data: { jasperIframeHeight: 900 }, source: iframe.contentWindow }));
    delete (document as any).fullscreenElement;
    container.remove();
    expect(iframe.style.height).toBe('900px');
  });

  it('follows the zoomed oEmbed height again when an ancestor enters fullscreen', () => {
    const outer = document.createElement('div');
    outer.appendChild(component.el.nativeElement);
    document.body.appendChild(outer);
    const container = document.createElement('div');
    container.classList.add('zoom');
    const iframe = document.createElement('iframe');
    container.appendChild(iframe);
    component.el.nativeElement.appendChild(container);
    (component as any).iframe = () => ({ nativeElement: iframe });
    (component as any).zoom = () => true;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => outer });
    document.dispatchEvent(new Event('fullscreenchange'));
    window.dispatchEvent(new MessageEvent('message', { data: { jasperIframeHeight: 700 }, source: iframe.contentWindow }));
    delete (document as any).fullscreenElement;
    outer.remove();
    expect(iframe.style.height).toBe('700px');
  });

  it('clears derived lens state when a viewer is reused for an ordinary ref', () => {
    fixture.componentRef.setInput('ref', { url: 'tag:/science', tags: ['plugin/lens'] });
    expect(component.lens()).toBe(true);
    fixture.componentRef.setInput('ref', { url: 'https://example.com', tags: [] });
    expect(component.lens()).toBe(false);
    expect(component.lensPage()).toBeUndefined();
    expect(component.lensQuery()).toBe('');
  });

  it('does not show an image when the image mod is not installed', () => {
    vi.spyOn(TestBed.inject(AdminService), 'getPlugin').mockReturnValue(undefined);
    fixture.componentRef.setInput('ref', { url: 'https://example.com/a.png', origin: '', tags: ['plugin/image'] });
    expect(component.imageUrl()).toBe('');
  });

  it('shows an image when the image mod is installed', () => {
    vi.spyOn(TestBed.inject(AdminService), 'getPlugin').mockImplementation((tag: string) => tag === 'plugin/image' ? { tag } as any : undefined);
    fixture.componentRef.setInput('ref', { url: 'https://example.com/a.png', origin: '', tags: ['plugin/image'] });
    expect(component.imageUrl()).toBe('https://example.com/a.png');
  });

  it('scopes nesting to each embedded viewer and its descendants', () => {
    const vc = fixture.debugElement.injector.get(ViewContainerRef);
    const ref = { url: 'wiki:Nesting', origin: '' };
    const first = createEmbed(vc, ref);
    const nested = createEmbed(first.injector.get(ViewContainerRef), ref);
    const sibling = createEmbed(vc, ref);

    expect(fixture.debugElement.injector.get(EMBED_NESTING)).toBe(0);
    expect(vc.injector.get(EMBED_NESTING)).toBe(0);
    expect(first.injector.get(EMBED_NESTING)).toBe(1);
    expect(nested.injector.get(EMBED_NESTING)).toBe(2);
    expect(sibling.injector.get(EMBED_NESTING)).toBe(1);
  });

  it('creates a deferred viewer once and destroys it with its placeholder', () => {
    TestBed.inject(ConfigService).maxEmbedNesting = 1;
    const vc = fixture.debugElement.injector.get(ViewContainerRef);
    const ref = { url: 'wiki:Nesting', origin: '' };
    const first = createEmbed(vc, ref);
    const init = vi.spyOn(ViewerComponent.prototype, 'init');
    const placeholder = createEmbed(first.injector.get(ViewContainerRef), ref, true);
    expect(placeholder.instance).toBeInstanceOf(EmbedPlaceholderComponent);
    expect(init).not.toHaveBeenCalled();
    placeholder.changeDetectorRef.detectChanges();
    const button = placeholder.location.nativeElement.querySelector('.load-more') as HTMLLinkElement;
    button.click();
    button.click();
    placeholder.changeDetectorRef.detectChanges();
    expect(init).toHaveBeenCalledOnce();
    expect(placeholder.location.nativeElement.querySelector('.load-more')).toBeNull();

    const viewer = init.mock.instances[0] as ViewerComponent;
    expect(viewer.ref()).toBe(ref);
    expect(viewer.fullscreen()).toBe(true);
    const view = (placeholder.instance as EmbedPlaceholderComponent).content().get(0)!;
    const destroy = vi.fn();
    view.onDestroy(destroy);
    placeholder.destroy();
    expect(view.destroyed).toBe(true);
    expect(destroy).toHaveBeenCalledOnce();
  });

  describe('AI permission request plugin UI', () => {
    const plugin = aiMod.plugin!.find(p => p.tag === 'plugin/llm/request')!;
    const settings = { model: 'custom', role: 'ROLE_EDITOR', read: ['_old', '_notes'] };

    beforeAll(() => {
      const script = plugin.config!.snippet!.match(/<script>([\s\S]*)<\/script>/i)![1];
      new Function('Handlebars', script)(Handlebars);
    });

    function render(author = '+user/alice', writable = true) {
      const admin = TestBed.inject(AdminService);
      vi.spyOn(admin, 'getPluginUi').mockReturnValue([plugin]);
      vi.spyOn(admin, 'getPlugin').mockImplementation(tag => tag === plugin.tag ? plugin : undefined);
      vi.spyOn(TestBed.inject(AuthzService), 'writeAccess').mockReturnValue(writable);
      TestBed.inject(Store).account.tag.set('+user/alice');
      fixture.componentRef.setInput('ref', {
        url: 'spec:prompt', origin: '', modifiedString: 'cursor', modified: DateTime.now(),
        tags: [author, plugin.tag, 'plugin/llm'],
        plugins: {
          'plugin/llm': settings,
          [plugin.tag]: { role: 'ROLE_USER', read: ['_notes', '_books'], tagWrite: ['+reports'] },
        },
      });
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it.each(['approve', 'cancel'])('handles %s through the viewer patch API', async decision => {
      const el = render();
      const button = el.querySelector<HTMLButtonElement>('.ai-permission-request .' + decision)!;
      expect(el.textContent).toContain('Role: ROLE_USER; Read Access: _notes, _books; Tag Write Access: +reports');
      await vi.waitFor(() => expect(button.onclick).toBeTruthy());
      button.click();
      const req = TestBed.inject(HttpTestingController).expectOne(r => r.method === 'PATCH');
      expect(req.request.params.get('cursor')).toBe('cursor');
      expect(req.request.body).toEqual({
        tags: ['+user/alice', 'plugin/llm'],
        plugins: {
          [plugin.tag]: null,
          'plugin/llm': decision === 'approve'
            ? { ...settings, read: ['_old', '_notes', '_books'], tagWrite: ['+reports'] }
            : { ...settings, askPermission: false },
        },
      });
      req.flush('2026-01-01T00:00:00Z');
    });

    it('hides the controls from other editors', () => {
      expect(render('+user/bob').querySelector('.ai-permission-request')).toBeNull();
    });

    it('hides the controls on read-only prompts', () => {
      expect(render('+user/alice', false).querySelector('.ai-permission-request')).toBeNull();
    });
  });

  it('hydrates plugin UIs once until the Ref changes', () => {
    const hydrated = vi.fn(() => '');
    Handlebars.registerHelper('viewerSpecHydrated', hydrated);
    const admin = TestBed.inject(AdminService);
    const plugin = { tag: 'plugin/test', config: { ui: '{{viewerSpecHydrated}}' } };
    vi.spyOn(admin, 'getPluginUi').mockReturnValue([plugin]);
    vi.spyOn(admin, 'getPlugin').mockReturnValue(plugin);
    fixture.componentRef.setInput('ref', { url: 'https://example.com', tags: ['plugin/test'] });
    expect(component.uiMarkdowns().map(ui => ui.tag)).toEqual(['plugin/test']);
    component.uiMarkdowns();
    expect(hydrated).toHaveBeenCalledOnce();
  });

  it('keeps the screen on while a wake lock plugin UI is shown', () => {
    const release = vi.fn();
    const acquire = vi.spyOn(TestBed.inject(WakeLockService), 'acquire').mockReturnValue(release);
    const admin = TestBed.inject(AdminService);
    const plugin = { tag: 'plugin/test', config: { ui: '', wakeLock: true } };
    vi.spyOn(admin, 'getPluginUi').mockImplementation(tags => tags?.includes('plugin/test') ? [plugin] : []);
    vi.spyOn(admin, 'getPlugin').mockReturnValue(plugin);
    fixture.componentRef.setInput('ref', { url: 'https://example.com', tags: ['plugin/test'] });
    TestBed.tick();
    expect(acquire).toHaveBeenCalledOnce();
    expect(release).not.toHaveBeenCalled();
    fixture.componentRef.setInput('ref', { url: 'https://example.com', tags: [] });
    TestBed.tick();
    expect(release).toHaveBeenCalledOnce();
  });

  it('releases the wake lock while the viewer is off screen', () => {
    let notify!: (entries: { isIntersecting: boolean }[]) => void;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: typeof notify) { notify = cb; }
      observe = vi.fn();
      disconnect = vi.fn();
    });
    try {
      const release = vi.fn();
      const acquire = vi.spyOn(TestBed.inject(WakeLockService), 'acquire').mockReturnValue(release);
      const admin = TestBed.inject(AdminService);
      const plugin = { tag: 'plugin/test', config: { ui: '', wakeLock: true } };
      vi.spyOn(admin, 'getPluginUi').mockReturnValue([plugin]);
      vi.spyOn(admin, 'getPlugin').mockReturnValue(plugin);
      const offscreen = TestBed.createComponent(ViewerComponent);
      offscreen.componentRef.setInput('ref', { url: 'https://example.com', tags: ['plugin/test'] });
      TestBed.tick();
      expect(acquire).not.toHaveBeenCalled();
      notify([{ isIntersecting: true }]);
      TestBed.tick();
      expect(acquire).toHaveBeenCalledOnce();
      notify([{ isIntersecting: false }]);
      TestBed.tick();
      expect(release).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('holds the wake lock while the viewer is in a picture-in-picture window', () => {
    let notify!: (entries: { isIntersecting: boolean }[]) => void;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: typeof notify) { notify = cb; }
      observe = vi.fn();
      disconnect = vi.fn();
    });
    try {
      const acquire = vi.spyOn(TestBed.inject(WakeLockService), 'acquire').mockReturnValue(vi.fn());
      const admin = TestBed.inject(AdminService);
      const plugin = { tag: 'plugin/test', config: { ui: '', wakeLock: true } };
      vi.spyOn(admin, 'getPluginUi').mockReturnValue([plugin]);
      vi.spyOn(admin, 'getPlugin').mockReturnValue(plugin);
      const pip = TestBed.createComponent(ViewerComponent);
      pip.componentRef.setInput('ref', { url: 'https://example.com', tags: ['plugin/test'] });
      TestBed.tick();
      document.implementation.createHTMLDocument().body.append(pip.nativeElement);
      notify([{ isIntersecting: false }]);
      TestBed.tick();
      expect(acquire).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
