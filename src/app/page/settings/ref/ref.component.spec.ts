/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { forwardRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { of } from 'rxjs';
import { FnService } from '../../../service/api/fn.service';
import { SettingsRefPage } from './ref.component';

describe('SettingsRefPage', () => {
  let component: SettingsRefPage;
  let fixture: ComponentFixture<SettingsRefPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [forwardRef(() => SettingsRefPage)],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsRefPage);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();

    expect(component).toBeTruthy();
  });

  for (const filter of [[], ['obsolete'], ['!obsolete'], ['!obsolete', 'obsolete']]) {
    it(`should always show obsolete versions with filter ${JSON.stringify(filter)}`, () => {
      component.store.view.route.routeSnapshot.set({
        queryParams: { filter },
        firstChild: {
          params: { tag: 'plugin/test' },
          url: [{ path: 'settings' }, { path: 'ref' }],
        },
      } as any);

      fixture.detectChanges();

      const args = component.query.args()!;
      expect('obsolete' in args).toBe(true);
      expect(args.obsolete).toBeNull();
    });
  }

  for (const showRemotes of [false, true]) {
    it(`should query every plugin in a merged settings tab with showRemotes ${showRemotes}`, () => {
      component.store.view.settingsTabs.set([
        { tag: '+plugin/secret', origin: '', config: { settings: 'secrets' } },
        { tag: '_plugin/secret', origin: '', config: { settings: 'secrets' } },
        { tag: 'plugin/other', origin: '', config: { settings: 'other' } },
      ] as any);
      component.store.view.route.routeSnapshot.set({
        queryParams: showRemotes ? { showRemotes: 'true' } : {},
        firstChild: {
          routeConfig: { path: 'settings' },
          params: {},
          url: [{ path: 'settings' }],
          firstChild: {
            routeConfig: { path: 'ref/:tag' },
            params: { tag: '_plugin/secret' },
          },
        },
      } as any);

      fixture.detectChanges();

      expect(component.query.args()!.query).toBe(showRemotes
        ? '+plugin/secret|_plugin/secret'
        : '+plugin/secret@|_plugin/secret@');
      expect(component.plugin()!.tag).toBe('+plugin/secret');
    });
  }

  function route(tag: string) {
    component.store.view.route.routeSnapshot.set({
      queryParams: {},
      firstChild: {
        routeConfig: { path: 'settings' },
        params: {},
        url: [{ path: 'settings' }],
        firstChild: {
          routeConfig: { path: 'ref/:tag' },
          params: { tag },
        },
      },
    } as any);
  }

  it('fires the defaults event of each plugin after confirming', () => {
    component.store.view.settingsTabs.set([
      { tag: '+plugin/oembed', origin: '', config: { settings: 'defaults', defaultsFn: 'oembed/defaults' } },
      { tag: '+plugin/scrape', origin: '', config: { settings: 'defaults', defaultsConfirm: 'Sure?', defaultsFn: 'scrape/defaults' } },
    ] as any);
    route('+plugin/oembed');
    const post = vi.spyOn(TestBed.inject(FnService), 'post$').mockReturnValue(of(null));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    component.loadDefaults();

    expect(post.mock.calls.map(c => c[0])).toEqual(['oembed/defaults', 'scrape/defaults']);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});
