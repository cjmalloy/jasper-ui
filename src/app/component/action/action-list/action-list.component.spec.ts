/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Store } from '../../../store/store';
import { ActionListComponent } from './action-list.component';

describe('ActionListComponent', () => {
  let component: ActionListComponent;
  let fixture: ComponentFixture<ActionListComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ActionListComponent,],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ActionListComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('ref', { url: 'test:1' });
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders plugin actions inline', () => {
    fixture.componentRef.setInput('groupedActions', {
      One: [{ event: 'one' }],
      Two: [{ event: 'two' }],
      Three: [{ event: 'three' }],
    });
    fixture.detectChanges();
    const actions = fixture.nativeElement.querySelectorAll('.list-action');
    expect(actions.length).toBe(3);
  });

  describe('regen', () => {
    let store: Store;
    let http: HttpTestingController;

    beforeEach(() => {
      store = TestBed.inject(Store);
      http = TestBed.inject(HttpTestingController);
      store.account.mod = true;
      fixture.componentRef.setInput('ref', { url: 'test:1', origin: '@a', created: {} });
      fixture.detectChanges();
    });

    it('is hidden from non mods', () => {
      store.account.mod = false;
      fixture.componentRef.setInput('ref', { url: 'test:1', origin: '@a', created: {} });
      fixture.detectChanges();
      expect(component.showRegen()).toBe(false);
    });

    it('marks for regen', () => {
      component.mark$().subscribe();
      const req = http.expectOne(r => r.url.endsWith('/api/v1/backup/mark'));
      expect(req.request.method).toBe('POST');
      expect(req.request.params.get('url')).toBe('test:1');
      expect(req.request.params.get('origin')).toBe('@a');
      req.flush(null);
    });

    it('regens immediately', () => {
      const reload = vi.spyOn(store.eventBus, 'reload');
      component.regen$().subscribe();
      const req = http.expectOne(r => r.url.endsWith('/api/v1/backup/regen'));
      expect(req.request.params.get('url')).toBe('test:1');
      expect(req.request.params.get('origin')).toBe('@a');
      req.flush(null);
      expect(reload).toHaveBeenCalled();
    });
  });
});
