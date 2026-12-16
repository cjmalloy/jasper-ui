/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AppComponent } from './app.component';
import { ExtService } from './service/api/ext.service';

describe('AppComponent', () => {
  let component: AppComponent;
  let fixture: ComponentFixture<AppComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        AppComponent,
      ],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AppComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    const extService = TestBed.inject(ExtService);
    clearTimeout(extService['_batchTimer']);
    fixture.destroy();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('updates the website when debug mode changes', () => {
    component.store.account.debug.set(true);
    expect(component.website()).toBe('https://github.com/cjmalloy/jasper-ui');

    component.store.account.debug.set(false);
    expect(component.website()).toBe(
      'https://github.com/cjmalloy/jasper-ui/releases/tag/' + component.config.version,
    );
  });

  it('renders reactive progress updates', () => {
    component.store.eventBus.clearProgress(2);
    component.store.eventBus.progress('First step');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('progress').value).toBe(1);
    expect(fixture.nativeElement.querySelector('.log').textContent).toContain('First step');

    component.store.eventBus.clearProgress();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.log')).toBeNull();
  });

  it('resyncs the hotkey on pointer presses and window or iframe boundaries', () => {
    const pointer = (type: string, relatedTarget: EventTarget | null) =>
      document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget }));
    component.store.hotkey.set(true);
    document.body.classList.add('hotkey');

    pointer('pointerout', document.createElement('div'));
    pointer('pointerover', document.createElement('div'));
    expect(component.store.hotkey()).toBe(true);
    expect(document.body.classList.contains('hotkey')).toBe(true);

    pointer('pointerover', document.createElement('iframe'));
    expect(component.store.hotkey()).toBe(false);
    expect(document.body.classList.contains('hotkey')).toBe(false);

    component.store.hotkey.set(true);
    pointer('pointerout', null);
    expect(component.store.hotkey()).toBe(false);

    pointer('pointerdown', document.createElement('div'));
    expect(component.store.hotkey()).toBe(false);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, ctrlKey: true, metaKey: true }));
    expect(component.store.hotkey()).toBe(true);
  });
});
