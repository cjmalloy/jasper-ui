/// <reference types="vitest/globals" />
import { Component, ElementRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ConfigService } from '../service/config.service';
import { ResizeHandleDirective } from './resize-handle.directive';

describe('ResizeHandleDirective', () => {
  it('should create an instance', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ConfigService, useValue: {} },
        { provide: ElementRef, useValue: { nativeElement: {} } },
      ],
    });
    const directive = TestBed.runInInjectionContext(() => new ResizeHandleDirective());
    expect(directive).toBeTruthy();
  });
});

describe('ResizeHandleDirective hit test', () => {
  function create(el: HTMLElement) {
    TestBed.configureTestingModule({
      providers: [
        { provide: ConfigService, useValue: { mobile: () => false } },
        { provide: ElementRef, useValue: { nativeElement: el } },
      ],
    });
    return TestBed.runInInjectionContext(() => new ResizeHandleDirective());
  }

  it('should start dragging from the corner of an element inside a scrolled container', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetTop', { value: 3000 });
    Object.defineProperty(el, 'offsetWidth', { value: 400 });
    Object.defineProperty(el, 'offsetHeight', { value: 300 });
    el.getBoundingClientRect = () => ({ left: 100, top: 400, right: 500, bottom: 700, width: 400, height: 300 } as DOMRect);
    const directive = create(el);
    const event = { button: 0, clientX: 495, clientY: 695, preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as any;
    directive.onPointerDown(event);
    expect(directive.dragging()).toBe(true);
    expect(directive.start?.width).toBe(400);
    expect(directive.start?.height).toBe(300);
  });

  it('should only resize the height on mobile', () => {
    const el = document.createElement('div');
    el.style.width = '100%';
    Object.defineProperty(el, 'offsetWidth', { value: 400 });
    Object.defineProperty(el, 'offsetHeight', { value: 300 });
    el.getBoundingClientRect = () => ({ left: 100, top: 400, right: 500, bottom: 700, width: 400, height: 300 } as DOMRect);
    TestBed.configureTestingModule({
      providers: [
        { provide: ConfigService, useValue: { mobile: () => true } },
        { provide: ElementRef, useValue: { nativeElement: el } },
      ],
    });
    const directive = TestBed.runInInjectionContext(() => new ResizeHandleDirective());
    const event = (x: number, y: number) => ({ button: 0, clientX: x, clientY: y, preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as any);
    directive.onPointerDown(event(495, 695));
    directive.onPointerMove(event(395, 795));
    expect(el.style.width).toBe('100%');
    expect(el.style.height).toBe('400px');
  });

  it('should only resize the height when vertical', () => {
    const el = document.createElement('div');
    el.style.width = '100%';
    Object.defineProperty(el, 'offsetWidth', { value: 400 });
    Object.defineProperty(el, 'offsetHeight', { value: 300 });
    el.getBoundingClientRect = () => ({ left: 100, top: 400, right: 500, bottom: 700, width: 400, height: 300 } as DOMRect);
    const directive = create(el);
    TestBed.runInInjectionContext(() => (directive as any).vertical = () => true);
    const event = (x: number, y: number) => ({ button: 0, clientX: x, clientY: y, preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as any);
    directive.onPointerDown(event(495, 695));
    directive.onPointerMove(event(395, 795));
    expect(el.style.width).toBe('100%');
    expect(el.style.height).toBe('400px');
  });

  it('should start dragging from the mobile grip away from the corner', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetWidth', { value: 400 });
    Object.defineProperty(el, 'offsetHeight', { value: 300 });
    el.getBoundingClientRect = () => ({ left: 100, top: 400, right: 500, bottom: 700, width: 400, height: 300 } as DOMRect);
    // Grip 24x48 drawn 22px from the right, hanging 25px below the bottom (x 454-478, y 677-725)
    const computed = vi.spyOn(window, 'getComputedStyle').mockImplementation(() =>
      ({ width: '24px', height: '48px', right: '22px', bottom: '-25px' }) as any);
    TestBed.configureTestingModule({
      providers: [
        { provide: ConfigService, useValue: { mobile: () => true } },
        { provide: ElementRef, useValue: { nativeElement: el } },
      ],
    });
    const directive = TestBed.runInInjectionContext(() => new ResizeHandleDirective());
    const event = (x: number, y: number) => ({ button: 0, clientX: x, clientY: y, preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as any);
    directive.onPointerDown(event(300, 690));
    expect(directive.dragging()).toBe(false);
    directive.onPointerDown(event(466, 685));
    expect(directive.dragging()).toBe(true);
    computed.mockRestore();
  });

  it('should scale the mobile grip by the zoom', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetWidth', { value: 400 });
    Object.defineProperty(el, 'offsetHeight', { value: 300 });
    Object.defineProperty(el, 'currentCSSZoom', { value: 2 });
    el.getBoundingClientRect = () => ({ left: 100, top: 400, right: 500, bottom: 700, width: 400, height: 300 } as DOMRect);
    // At 2x the grip is 48x96, 44px from the right, hanging 50px below (x 408-456, y 654-750)
    const computed = vi.spyOn(window, 'getComputedStyle').mockImplementation(() =>
      ({ width: '24px', height: '48px', right: '22px', bottom: '-25px' }) as any);
    TestBed.configureTestingModule({
      providers: [
        { provide: ConfigService, useValue: { mobile: () => true } },
        { provide: ElementRef, useValue: { nativeElement: el } },
      ],
    });
    const directive = TestBed.runInInjectionContext(() => new ResizeHandleDirective());
    const event = (x: number, y: number) => ({ button: 0, clientX: x, clientY: y, preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as any);
    directive.onPointerDown(event(432, 730));
    expect(directive.dragging()).toBe(true);
    computed.mockRestore();
  });

  it('should not collapse below the minimum size', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetWidth', { value: 400 });
    Object.defineProperty(el, 'offsetHeight', { value: 300 });
    el.getBoundingClientRect = () => ({ left: 100, top: 400, right: 500, bottom: 700, width: 400, height: 300 } as DOMRect);
    const directive = create(el);
    const event = (x: number, y: number) => ({ button: 0, clientX: x, clientY: y, preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as any);
    directive.onPointerDown(event(495, 695));
    directive.onPointerMove(event(0, 0));
    expect(el.style.width).toBe('48px');
    expect(el.style.height).toBe('48px');
  });

  it('should mark the host resized before measuring the first move', () => {
    // Stand in for a 2x zoom and the fullscreen `:not(.resized) { height: auto }` rule
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetWidth', { value: 200 });
    Object.defineProperty(el, 'offsetHeight', { value: 150 });
    el.getBoundingClientRect = () => {
      const height = el.classList.contains('resized') && el.style.height ? parseFloat(el.style.height) : 150;
      return { left: 100, top: 400, right: 500, bottom: 400 + height * 2, width: 400, height: height * 2 } as DOMRect;
    };
    const directive = create(el);
    const event = (x: number, y: number) => ({ button: 0, clientX: x, clientY: y, preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as any);
    directive.onPointerDown(event(495, 695));
    directive.onPointerMove(event(495, 795));
    expect(el.style.height).toBe('200px');
  });

  it('should ignore pointer down away from the corner', () => {
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({ left: 100, top: 400, right: 500, bottom: 700, width: 400, height: 300 } as DOMRect);
    const directive = create(el);
    directive.onPointerDown({ button: 0, clientX: 300, clientY: 500 } as any);
    expect(directive.dragging()).toBe(false);
  });
});

describe('ResizeHandleDirective container', () => {
  @Component({
    template: `
      <div appResizeHandle [child]="child">
        <iframe #child [style.width]="width" style="height: 67vh"></iframe>
      </div>`,
    imports: [ResizeHandleDirective],
  })
  class HostComponent {
    width = '80%';
  }

  function setup(width: string) {
    TestBed.configureTestingModule({
      providers: [{ provide: ConfigService, useValue: { mobile: () => false } }],
    });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.width = width;
    fixture.detectChanges();
    const container = fixture.nativeElement.querySelector('div') as HTMLElement;
    const iframe = fixture.nativeElement.querySelector('iframe') as HTMLIFrameElement;
    const directive = fixture.debugElement.query(By.directive(ResizeHandleDirective)).injector.get(ResizeHandleDirective);
    return { container, iframe, directive };
  }

  it('should move a percentage width to the container so the handle lines up with the child', () => {
    const { container, iframe, directive } = setup('80%');
    directive.shrinkContainer();
    expect(container.style.width).toBe('80%');
    expect(iframe.style.width).toBe('100%');
    expect(container.style.height).toBe('67vh');
    directive.shrinkContainer();
    expect(container.style.width).toBe('80%');
    expect(iframe.style.width).toBe('100%');
  });

  it('should copy fixed sizes to the container', () => {
    const { container, iframe, directive } = setup('400px');
    directive.shrinkContainer();
    expect(container.style.width).toBe('400px');
    expect(iframe.style.width).toBe('400px');
  });
});
