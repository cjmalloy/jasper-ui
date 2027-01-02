/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { forwardRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AdminService } from '../../service/admin.service';
import { ExtService } from '../../service/api/ext.service';
import { AuthzService } from '../../service/authz.service';
import { ConfigService } from '../../service/config.service';
import { QueryStore } from '../../store/query';
import { Store } from '../../store/store';

import { SidebarComponent } from './sidebar.component';

describe('SidebarComponent', () => {
  let component: SidebarComponent;
  let fixture: ComponentFixture<SidebarComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        forwardRef(() => SidebarComponent),
      ],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SidebarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it.each([
    { origin: '', apiTag: 'config/home' },
    { origin: '@home', apiTag: 'config/home@home' },
  ])('should save and reload defaults using API tag $apiTag', ({ origin, apiTag }) => {
    const store = TestBed.inject(Store);
    const ext = { tag: 'config/home', origin, modifiedString: '2027-01-02T00:00:00Z' };
    store.account.origin.set(origin);
    store.view.exts.set([ext]);
    vi.spyOn(store.view, 'current').mockReturnValue('home');
    vi.spyOn(store.view, 'type').mockReturnValue('ref');
    vi.spyOn(store.view, 'sort').mockReturnValue(['title']);
    vi.spyOn(TestBed.inject(AuthzService), 'tagWriteAccess').mockReturnValue(true);
    const exts = TestBed.inject(ExtService);
    const merge = vi.spyOn(exts, 'merge').mockReturnValue(of(''));
    const get = vi.spyOn(exts, 'get').mockReturnValue(of({
      ...ext,
      modifiedString: '2027-01-02T00:00:01Z',
      config: { defaultSort: ['title'] },
    }));
    const sidebar = TestBed.createComponent(SidebarComponent);
    sidebar.componentRef.setInput('expanded', true);
    sidebar.detectChanges();
    (sidebar.nativeElement.querySelector('.save-view-defaults') as HTMLButtonElement).click();

    expect(merge).toHaveBeenCalledWith(apiTag, ext.modifiedString, { config: { defaultSort: ['title'] } });
    expect(get).toHaveBeenCalledWith(apiTag);
  });

  it('should show one submit per plugin in a merged settings tab', () => {
    vi.spyOn(TestBed.inject(AuthzService), 'canAddTag').mockReturnValue(true);
    fixture.componentRef.setInput('tag', '+plugin/secret');
    fixture.componentRef.setInput('group', [
      { tag: '+plugin/secret', name: 'Secret', config: { submit: 'secret', genId: true, internal: true, inputTags: ['+plugin,_plugin/secret/<Name>'] } },
      { tag: '_plugin/secret', name: 'Private Secret', config: { submit: 'private secret', genId: true, internal: true, inputTags: ['_plugin,+plugin/secret/<Name>'] } },
    ]);

    // The settings tab Ext is the +plugin/secret Plugin
    vi.spyOn(component, 'rootConfig').mockReturnValue({ inputTags: ['+plugin,_plugin/secret/<Name>'] });
    const submits = component.pluginSubmits();
    expect(submits.map(s => s.label)).toEqual(['secret', 'private secret']);
    expect(submits.map(s => s.link)).toEqual(['/submit/text', '/submit/text']);
    expect(submits.map(s => (s.params as any).inputTag)).toEqual([
      ['+plugin,_plugin/secret/<Name>'],
      ['_plugin,+plugin/secret/<Name>'],
    ]);
    for (const s of submits) {
      expect(s.params.tag).not.toContain('+plugin/secret');
      expect(s.params.tag).not.toContain('_plugin/secret');
      expect(s.params.tag).toContain('internal');
      expect((s.params as any).url).toMatch(/^internal:/);
    }
    expect((submits[0].params as any).url).not.toBe((submits[1].params as any).url);
  });

  it('should submit with the Ext stencils', () => {
    vi.spyOn(TestBed.inject(AuthzService), 'canAddTag').mockReturnValue(true);
    vi.spyOn(component, 'rootConfig').mockReturnValue({ addTags: ['public', 'car'], inputTags: ['car/<Make>/<Model>'] });
    fixture.componentRef.setInput('tag', 'car');

    expect(component.submitInputTags()).toEqual(['car/<Make>/<Model>']);
    const params = component.submitTextParams() as any;
    expect(params.inputTag).toEqual(['car/<Make>/<Model>']);
    expect(params.tag).toContain('public');
    expect(params.tag).not.toContain('car');
  });

  it('should submit with the Ext hierarchical stencils', () => {
    vi.spyOn(TestBed.inject(AuthzService), 'canAddTag').mockReturnValue(true);
    vi.spyOn(component, 'rootConfig').mockReturnValue({ addTags: ['public', 'car'], hierarchicalTags: ['car/<Make>/<Model>'] });
    fixture.componentRef.setInput('tag', 'car');

    expect(component.submitInputTags()).toEqual(['car/<Make>/<Model>']);
    const params = component.submitTextParams() as any;
    expect(params.hierarchicalTag).toEqual(['car/<Make>/<Model>']);
    expect(params.inputTag).toBeUndefined();
    expect(params.tag).toContain('public');
    expect(params.tag).not.toContain('car');
  });

  it('should hold the subscribe state until saving finishes', () => {
    const store = TestBed.inject(Store);
    fixture.componentRef.setInput('tag', 'cooking');
    expect(component.inSubs()).toBe(false);

    component.savingSub.set(true);
    store.account.ext.set({ tag: '+user', config: { subscriptions: ['cooking'] } } as any);
    expect(component.inSubs()).toBe(false);

    component.savingSub.set(false);
    expect(component.inSubs()).toBe(true);
  });

  it('should bookmark the all page only with a filter', () => {
    const store = TestBed.inject(Store);
    fixture.componentRef.setInput('tag', '@*');
    store.view.route.url.set('/tag/@*?pageSize=20');
    expect(component.bookmarkParams()).toBe('');

    store.view.route.url.set('/tag/@*?filter=query/science&pageSize=20');
    expect(component.bookmark()).toBe('@*?filter=query/science');
  });

  it('should link to the RSS feed of the query or ref responses', () => {
    const store = TestBed.inject(Store);
    const query = TestBed.inject(QueryStore);
    const config = TestBed.inject(ConfigService);
    const getTemplate = vi.spyOn(TestBed.inject(AdminService), 'getTemplate').mockReturnValue({ tag: 'fn/rss' });
    config.api = '//api.test';
    vi.spyOn(config, 'base', 'get').mockReturnValue('https://ui.test/');
    const args = vi.spyOn(query, 'args').mockReturnValue({ query: '+news|science:!internal' });
    const current = vi.spyOn(store.view, 'current').mockReturnValue('query');
    store.account.origin.set('@home');
    // The mocks are not signals, so use a new component for each case
    const rss = () => TestBed.createComponent(SidebarComponent).componentInstance.rss();
    expect(rss()).toBe('https://api.test/api/v1/fn/rss?query=%2Bnews%7Cscience%3A%21internal&origin=%40home');

    // Kanban and chat views load the query as related args
    args.mockReturnValue(undefined);
    vi.spyOn(query, 'relatedArgs').mockReturnValue({ query: 'science:!internal' });
    expect(rss()).toBe('https://api.test/api/v1/fn/rss?query=science%3A%21internal&origin=%40home');

    current.mockReturnValue('ref/summary');
    expect(rss()).toBe('');

    store.view.ref.set({ url: 'https://example.com/a', title: 'A' });
    expect(rss()).toBe('https://api.test/api/v1/fn/rss?url=https%3A%2F%2Fexample.com%2Fa&title=A&origin=%40home');
    store.view.ref.set(undefined);

    current.mockReturnValue('query');
    getTemplate.mockReturnValue(undefined);
    expect(rss()).toBe('');
  });

  it('should not split the submit button for a single plugin', () => {
    fixture.componentRef.setInput('group', [{ tag: '+plugin/secret', config: { submit: 'secret' } }]);
    expect(component.pluginSubmits()).toEqual([]);
  });
});
