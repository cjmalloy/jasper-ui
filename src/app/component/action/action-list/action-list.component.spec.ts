/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AdminService } from '../../../service/admin.service';
import { TaggingService } from '../../../service/api/tagging.service';
import { BusService } from '../../../service/bus.service';
import { Store } from '../../../store/store';
import { ActionListComponent } from './action-list.component';

describe('ActionListComponent', () => {
  let component: ActionListComponent;
  let fixture: ComponentFixture<ActionListComponent>;
  let store: Store;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ActionListComponent,],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();
    store = TestBed.inject(Store);
    store.hotkey.set(false);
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

  it('hides hotkey-only actions until the hotkey is pressed', () => {
    fixture.componentRef.setInput('groupedActions', {
      Normal: [{ event: 'normal' }],
      Secret: [{ event: 'secret', hotkey: true }],
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.list-action').length).toBe(1);

    store.hotkey.set(true);
    fixture.detectChanges();
    const actions = fixture.nativeElement.querySelectorAll('.list-action');
    expect(actions.length).toBe(2);
    expect(actions[1].classList.contains('hotkey-action')).toBe(true);
  });

  it('hides the overflow trigger when all advanced actions require the hotkey', () => {
    fixture.componentRef.setInput('groupedAdvancedActions', {
      Secret: [{ event: 'secret', hotkey: true }],
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.show-more')).toBeNull();

    store.hotkey.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.show-more')).not.toBeNull();
  });

  describe('merged hotkey/non-hotkey pair (regen)', () => {
    let http: HttpTestingController;

    beforeEach(() => {
      http = TestBed.inject(HttpTestingController);
      fixture.componentRef.setInput('ref', { url: 'test:1', origin: '@a', created: {} });
      fixture.componentRef.setInput('groupedAdvancedActions', {
        regen: [
          { event: 'regen:mark', label: 'regen', title: 'Mark for background metadata regeneration', role: 'ROLE_MOD', global: true },
          { event: 'regen', label: 'regen', title: 'Regenerate metadata now', role: 'ROLE_MOD', hotkey: true, global: true },
        ],
      });
      fixture.detectChanges();
    });

    it('merges the pair into one action group and marks for regen by default', () => {
      const visible = component.visibleAdvancedActions();
      expect(visible.length).toBe(1);
      expect(visible[0].label).toBe('regen');
      expect(visible[0].hotkey).toBe(true);

      const reload = vi.spyOn(TestBed.inject(BusService), 'reload');
      component.apply$(visible[0].actions)().subscribe();
      const req = http.expectOne(r => r.url.endsWith('/api/v1/backup/mark'));
      expect(req.request.method).toBe('POST');
      expect(req.request.params.get('url')).toBe('test:1');
      expect(req.request.params.get('origin')).toBe('@a');
      req.flush(null);
      expect(reload).not.toHaveBeenCalled();
    });

    it('switches to immediate regen when the hotkey is pressed', () => {
      store.hotkey.set(true);
      fixture.detectChanges();

      const visible = component.visibleAdvancedActions();
      expect(visible.length).toBe(1);
      expect(visible[0].label).toBe('regen');
      expect(visible[0].hotkey).toBe(true);

      const reload = vi.spyOn(TestBed.inject(BusService), 'reload');
      component.apply$(visible[0].actions)().subscribe();
      const req = http.expectOne(r => r.url.endsWith('/api/v1/backup/regen'));
      expect(req.request.params.get('url')).toBe('test:1');
      expect(req.request.params.get('origin')).toBe('@a');
      req.flush(null);
      expect(reload).toHaveBeenCalled();
    });
  });

  describe('entity responses', () => {
    const action = { response: 'plugin/user/star', labelOff: 'Star', labelOn: 'Unstar', _parent: { tag: 'fn/test' } } as const;

    beforeEach(() => {
      const admin = TestBed.inject(AdminService);
      vi.spyOn(admin, 'getActions').mockReturnValue([action]);
      vi.spyOn(admin, 'getAdvancedActions').mockReturnValue([action]);
      fixture.componentRef.setInput('entity', { tag: '+user/bob' });
      fixture.componentRef.setInput('type', 'user');
    });

    it('hides both lists of response actions and skips the lookup below ROLE_USER', () => {
      store.account.user = false;
      const lookup = vi.spyOn(TestBed.inject(TaggingService), 'getResponse');
      fixture.detectChanges();
      expect(component.visibleActions()).toEqual([]);
      expect(component.visibleAdvancedActions()).toEqual([]);
      expect(lookup).not.toHaveBeenCalled();
    });

    it('reloads the response state when the action fails', async () => {
      store.account.user = true;
      const tags = TestBed.inject(TaggingService);
      const lookup = vi.spyOn(tags, 'getResponse').mockReturnValue(of({ url: 'tag:/+user/bob', tags: [] }));
      vi.spyOn(tags, 'respond').mockReturnValue(throwError(() => new Error('Failed')));
      fixture.detectChanges();
      await fixture.whenStable();
      const calls = lookup.mock.calls.length;
      component.apply$(component.visibleActions()[0].actions)().subscribe({ error: vi.fn() });
      fixture.detectChanges();
      await fixture.whenStable();
      expect(lookup.mock.calls.length).toBeGreaterThan(calls);
    });

    it('reloads the response state when another row responds to the same url', async () => {
      store.account.user = true;
      const lookup = vi.spyOn(TestBed.inject(TaggingService), 'getResponse').mockReturnValue(of({ url: 'tag:/+user/bob', tags: [] }));
      fixture.detectChanges();
      await fixture.whenStable();
      const calls = lookup.mock.calls.length;
      TestBed.inject(BusService).fireResponse('tag:/+user/alice');
      await fixture.whenStable();
      expect(lookup.mock.calls.length).toBe(calls);
      TestBed.inject(BusService).fireResponse('tag:/+user/bob');
      await fixture.whenStable();
      expect(lookup.mock.calls.length).toBeGreaterThan(calls);
    });

    it('retries a failed add without toggling it off and clears the error on success', async () => {
      store.account.user = true;
      const tags = TestBed.inject(TaggingService);
      vi.spyOn(tags, 'getResponse').mockReturnValue(of({ url: 'tag:/+user/bob', tags: [] }));
      const respond = vi.spyOn(tags, 'respond').mockReturnValueOnce(throwError(() => new Error('Failed')))
        .mockReturnValue(of(undefined));
      const errors = vi.fn();
      component.error.subscribe(errors);
      fixture.detectChanges();
      await fixture.whenStable();
      const apply = component.apply$(component.visibleActions()[0].actions);
      apply().subscribe({ error: vi.fn() });
      expect(errors).toHaveBeenCalledWith(expect.arrayContaining([expect.any(String)]));
      await fixture.whenStable();
      apply().subscribe();
      expect(respond).toHaveBeenCalledTimes(2);
      expect(errors).toHaveBeenLastCalledWith([]);
    });
  });

  it('shows actions for an entity type and posts the entity to the function', () => {
    const http = TestBed.inject(HttpTestingController);
    (TestBed.inject(AdminService) as any).updateStatus((status: any) => status.templates['fn/test'] = {
      tag: 'fn/test',
      config: {
        actions: [
          { event: 'post:fn/ref', label: 'ref', global: true },
          { type: 'user', event: 'post:fn/test', label: 'user', global: true },
          { type: 'ext', event: 'post:fn/test', label: 'ext', global: true },
        ],
      },
    });
    fixture.componentRef.setInput('entity', { tag: '+user/bob', origin: '@a' });
    fixture.componentRef.setInput('type', 'user');
    fixture.detectChanges();

    const visible = component.visibleActions();
    expect(visible.map(a => a.label)).toEqual(['user']);
    component.apply$(visible[0].actions)().subscribe();
    const req = http.expectOne(r => r.url.endsWith('/api/v1/fn/test'));
    expect(req.request.method).toBe('POST');
    expect(req.request.params.get('type')).toBe('user');
    expect(req.request.params.get('tag')).toBe('+user/bob');
    expect(req.request.params.get('tagOrigin')).toBe('@a');
    req.flush(null);
  });
});
