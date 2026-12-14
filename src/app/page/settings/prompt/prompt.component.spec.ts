/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { naviQueryPlugin } from '../../../mods/ai/navi';
import { AdminService } from '../../../service/admin.service';

import { SettingsPromptPage } from './prompt.component';

describe('SettingsPromptPage', () => {
  let component: SettingsPromptPage;
  let fixture: ComponentFixture<SettingsPromptPage>;
  let admin: AdminService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SettingsPromptPage],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    admin = TestBed.inject(AdminService);
    fixture = TestBed.createComponent(SettingsPromptPage);
    component = fixture.componentInstance;
  });

  it('lists the system prompts', () => {
    component.store.view.route.routeSnapshot.set({
      queryParams: {},
      firstChild: {
        routeConfig: { path: 'settings' },
        params: {},
        url: [{ path: 'settings' }],
        firstChild: { routeConfig: { path: 'prompt' }, params: {} },
      },
    } as any);
    fixture.detectChanges();

    expect(component.query.args()!.query).toBe('+system/prompt@');
  });

  it('has no defaults without an installed AI mod', () => {
    expect(component.defaults()).toEqual([]);
  });

  it('loads the system prompts of installed plugins', () => {
    admin['pluginToStatus']([naviQueryPlugin]);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const load = vi.spyOn(admin, 'loadDefaultRefs$').mockReturnValue(of([]));

    component.loadDefaults();

    expect(load).toHaveBeenCalledWith(naviQueryPlugin.config!.defaultRefs);
  });
});
