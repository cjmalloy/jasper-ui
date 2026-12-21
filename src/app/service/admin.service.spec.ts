/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { config as rxConfig } from 'rxjs';
import { llmPlugin } from '../mods/ai/ai';
import { blogTemplate } from '../mods/blog';
import { mods } from '../mods/bundle';
import { jezzballMod } from '../mods/games/jezzball';
import { durationPlugin } from '../mods/media/duration';
import { cachePlugin } from '../mods/system/cache';
import { scrapePlugin } from '../mods/sync/scrape';
import { userTemplate } from '../mods/user';
import { configGroups, modId, ORIGIN_WILDCARD_REGEX, TAG_ORIGIN_SELECTOR_REGEX } from '../util/format';
import { builtinFilter, validFilterColumn, validSortColumn } from '../util/query';
import { BUILTIN_ACTIONS } from '../model/tag';
import { catchError, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { Store } from '../store/store';
import { AdminService, hotIndexSuggestions } from './admin.service';
import { PluginService } from './api/plugin.service';
import { TemplateService } from './api/template.service';
import { ConfigService } from './config.service';
import { BusService } from './bus.service';

describe('AdminService', () => {
  let service: AdminService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(AdminService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it.each([
    ['_config/security', 'per origin'],
    ['_config/server', 'global'],
  ])('should add maxRequestsPeriod after maxRequests in %s', (tag, scope) => {
    const form = service.getTemplateAdminForm(tag);
    const keys = form.map(f => f.key);
    const index = keys.indexOf('maxRequests');
    expect(index).toBeGreaterThanOrEqual(0);
    expect(keys[index + 1]).toBe('maxRequestsPeriod');
    expect(form[index].props?.label).toContain(scope);
    const period = form[index + 1];
    expect(period.type).toBe('duration');
    expect(period.props?.hint).toContain('unlimited');
    expect(period.props?.datalist.map((o: any) => o.value)).toEqual(
      expect.arrayContaining(['PT0.0000005S', 'PT0.1S', 'PT1S', 'PT10S', 'PT1M', 'PT1H']));
  });

  it('ignores install events without a mod bundle', async () => {
    const unhandled = vi.fn();
    rxConfig.onUnhandledError = unhandled;
    try {
      TestBed.inject(BusService).fireEntity('install', { user: { tag: '+user/bob' } as any });
      await new Promise(r => setTimeout(r));
    } finally {
      rxConfig.onUnhandledError = null;
    }
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('should not install default mods when installDefaults is disabled', async () => {
    TestBed.inject(ConfigService).installDefaults = false;
    TestBed.inject(Store).account.admin = true;
    const create = vi.spyOn(TestBed.inject(PluginService), 'create');
    await firstValueFrom(service.firstRun$);
    expect(create).not.toHaveBeenCalled();
  });

  it('should not load the bundled mods until requested', async () => {
    expect(service.mods).toEqual([]);
    expect(service.def.plugins).toEqual({});
    await firstValueFrom(service.loadBundled$());
    expect(service.mods.length).toBeGreaterThan(0);
    expect(service.def.plugins[cachePlugin.tag]).toBe(cachePlugin);
  });

  it('should flag outdated mods once the bundled mods load', async () => {
    TestBed.inject(Store).account.admin = true;
    (service as any).pluginToStatus([{ ...cachePlugin, config: { ...cachePlugin.config, version: -1 } }]);
    expect(TestBed.inject(Store).view.modUpdates().size).toBe(0);
    await firstValueFrom(service.loadBundled$());
    expect(TestBed.inject(Store).view.modUpdates().has(modId(cachePlugin))).toBe(true);
  });

  it('should install default mods for an admin on an empty origin', async () => {
    await firstValueFrom(service.loadBundled$());
    TestBed.inject(Store).account.admin = true;
    const create = vi.spyOn(TestBed.inject(PluginService), 'create').mockReturnValue(of(null as any));
    vi.spyOn(service, 'init$', 'get').mockReturnValue(of(null));
    service.firstRun$.subscribe();
    expect(create).toHaveBeenCalled();
  });

  it('should run the default mods defaults functions on the first run', async () => {
    await firstValueFrom(service.loadBundled$());
    vi.spyOn(TestBed.inject(PluginService), 'create').mockReturnValue(of(null as any));
    vi.spyOn(TestBed.inject(TemplateService), 'create').mockReturnValue(of(null as any));
    vi.spyOn(service, 'init$', 'get').mockReturnValue(of(null));
    const post = vi.spyOn(TestBed.inject(BusService), 'fire').mockImplementation(() => {});
    service.installDefaults$().subscribe();
    expect(post.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(['post:fn/oembed/defaults', 'post:fn/scrape/defaults']));
    expect(post.mock.calls.map(c => c[0])).not.toContain('post:fn/navi/defaults');
  });

  it('should show each defaults function in the same setup group as its mod', async () => {
    await firstValueFrom(service.loadBundled$());
    const all = { ...service.def.plugins, ...service.def.templates };
    for (const t of Object.values(service.def.templates).filter(t => t.tag.startsWith('fn/') && t.tag.endsWith('/defaults'))) {
      const groups = Object.values(configGroups(Object.fromEntries(Object.entries(all).filter(([, c]) => modId(c) === modId(t)))));
      expect(groups.flat().length, t.tag).toBe(1);
    }
  });

  it('should only load defaults after confirming', () => {
    const config = { tag: 'plugin/a', config: { defaultsEvent: 'post:fn/a/defaults', defaultsConfirm: 'Sure?' } };
    const post = vi.spyOn(TestBed.inject(BusService), 'fire').mockImplementation(() => {});
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    service.loadDefaults(config);
    expect(post).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    service.loadDefaults(config);
    expect(post).toHaveBeenCalledWith('post:fn/a/defaults');
  });

  it('should only report no mods when nothing but _config templates are installed', () => {
    expect(service.noMods()).toBe(true);
    (service as any).updateStatus((status: any) => status.templates['_config/server'] = { tag: '_config/server' });
    expect(service.noMods()).toBe(true);
    (service as any).updateStatus((status: any) => status.plugins['plugin/test'] = { tag: 'plugin/test' });
    expect(service.noMods()).toBe(false);
  });

  it('should install default mods on demand after the first run', async () => {
    await firstValueFrom(service.loadBundled$());
    TestBed.inject(ConfigService).installDefaults = false;
    TestBed.inject(Store).account.admin = true;
    service.firstRun$.subscribe();
    const create = vi.spyOn(TestBed.inject(PluginService), 'create').mockReturnValue(of(null as any));
    vi.spyOn(TestBed.inject(TemplateService), 'create').mockReturnValue(of(null as any));
    vi.spyOn(service, 'init$', 'get').mockReturnValue(of(null));
    service.installDefaults$().subscribe();
    expect(create).toHaveBeenCalledTimes(service.defaultPlugins.length);
  });

  it('should publish the default install as ready$ so reopened pages wait for it', () => {
    const done = new Subject<any>();
    vi.spyOn(service, 'installDefaults$').mockReturnValue(done);
    const reloaded = new Subject<any>();
    const init = vi.spyOn(service, 'init$', 'get').mockReturnValue(reloaded);
    const failed = vi.fn();
    service.installDefaultsAndReload$().pipe(catchError(err => { failed(err); return of(null); })).subscribe();
    expect(service.installingDefaults()).toBe(true);
    const ready = vi.fn();
    service.ready$.subscribe(ready);
    expect(ready).not.toHaveBeenCalled();
    done.error('offline');
    expect(init).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
    expect(service.installingDefaults()).toBe(true);
    reloaded.next(null);
    reloaded.complete();
    expect(failed).toHaveBeenCalledWith('offline');
    expect(ready).toHaveBeenCalledTimes(1);
    expect(service.installingDefaults()).toBe(false);
  });

  it('should only list PDF embeds that will embed', () => {
    (service as any).updateStatus((status: any) => {
      status.plugins['plugin/pdf'] = { tag: 'plugin/pdf', config: { embeddable: true, proxy: false } };
    });
    const external = { url: 'https://example.com/paper.pdf', tags: ['plugin/pdf/scanned'] };
    const cached = { url: 'cache:abc', tags: ['plugin/pdf/scanned'] };
    expect(service.getEmbeds(external)).toEqual([]);
    expect(service.getEmbeds(cached)).toEqual(['plugin/pdf/scanned']);
    (service as any).updateStatus((status: any) => {
      status.plugins['plugin/pdf'] = { tag: 'plugin/pdf', config: { embeddable: true, proxy: true } };
    });
    expect(service.getEmbeds(external)).toEqual(['plugin/pdf/scanned']);
  });

  it('should only embed external PDF URLs through the proxy', () => {
    (service as any).updateStatus((status: any) => {
      status.plugins['plugin/pdf'] = { tag: 'plugin/pdf', config: { embeddable: true, proxy: false, extensions: ['.pdf'] } };
    });
    expect(service.getEmbedPluginsForUrl('https://example.com/paper.pdf')).toEqual([]);
    (service as any).updateStatus((status: any) => {
      status.plugins['plugin/pdf'] = { tag: 'plugin/pdf', config: { embeddable: true, proxy: true, extensions: ['.pdf'] } };
    });
    expect(service.getEmbedPluginsForUrl('https://example.com/paper.pdf').map(p => p.tag)).toEqual(['plugin/pdf']);
  });

  it('should map recipients to their Template signature', () => {
    (service as any).updateStatus((status: any) => {
      status.templates['support'] = { tag: 'support', config: { signature: '+support' } };
    });
    expect(service.recipientSignature('support')).toBe('+support');
    expect(service.recipientSignature('support@tenant')).toBe('+support@tenant');
    expect(service.recipientSignature('other@tenant')).toBe('other@tenant');
  });

  it('should name recipients without an Ext after their Template', async () => {
    (service as any).updateStatus((status: any) => {
      status.templates['support'] = { tag: 'support', name: 'Support', config: { signature: '+support' } };
    });
    const xs = await firstValueFrom(of([
      { tag: '+support', origin: '@tenant', name: '' },
      { tag: 'other', origin: '@tenant', name: '' },
    ]).pipe(service.recipientFallback));
    expect(xs.map(x => x.name)).toEqual(['Support', undefined]);
  });

  it('should not inherit template admin forms', () => {
    (service as any).updateStatus((status: any) => {
      status.templates['parent'] = { tag: 'parent', config: { adminForm: [{ key: 'a' }], advancedAdminForm: [{ key: 'b' }] } };
      status.templates['parent/child'] = { tag: 'parent/child', config: { adminForm: [{ key: 'c' }] } };
    });
    expect(service.getTemplateAdminForm('parent/child').map(f => f.key)).toEqual(['c']);
    expect(service.getTemplateAdminForm('parent/child', 'advancedAdminForm')).toEqual([]);
    expect(service.getTemplateAdminForm('parent', 'advancedAdminForm').map(f => f.key)).toEqual(['b']);
  });

  it('should stack template uis unless overridden', () => {
    (service as any).updateStatus((status: any) => {
      status.templates['parent'] = { tag: 'parent', config: { ui: 'a' } };
      status.templates['parent/child'] = { tag: 'parent/child', config: { ui: 'b' } };
      status.templates['parent/child/leaf'] = { tag: 'parent/child/leaf', config: { ui: 'c', overrideUi: true } };
    });
    expect(service.getTemplateUi('parent/child/other').map(t => t.tag)).toEqual(['parent', 'parent/child']);
    expect(service.getTemplateUi('parent/child/leaf').map(t => t.tag)).toEqual(['parent/child/leaf']);
    expect(service.getTemplateSidebarUi('parent/child')).toEqual([]);
  });

  it('should suggest hot tags and hot plugins from mods in every origin', async () => {
    const page = <T>(content: T[], number: number, totalPages: number) => of({
      content, page: { number, size: content.length, totalElements: 0, totalPages },
    });
    const pluginPage = vi.spyOn(TestBed.inject(PluginService), 'page').mockImplementation(args => args.page === 0
      ? page([{ ...durationPlugin, origin: '@a' }], 0, 2)
      : page([{ ...cachePlugin, origin: '@b' }, ...jezzballMod.plugin!], 1, 2));
    vi.spyOn(TestBed.inject(TemplateService), 'page').mockReturnValue(page([], 0, 1));
    expect(await firstValueFrom(service.hotIndexSuggestions$())).toEqual({
      tags: ['plugin/duration:dur'],
      plugins: ['_plugin/cache->contentLength:num', 'plugin/score:num'],
      responses: [],
      remoteResponses: [],
    });
    expect(pluginPage.mock.calls.map(([args]) => [args.query, args.page])).toEqual([['@*', 0], ['@*', 1]]);
    const [hotTags, hotPlugins] = service.getTemplateAdminForm('_config/index').slice(-4);
    expect(await firstValueFrom((hotTags.fieldArray as any).props.suggestions(service))).toEqual(['plugin/duration:dur']);
    expect(await firstValueFrom((hotPlugins.fieldArray as any).props.suggestions(service))).toEqual(['_plugin/cache->contentLength:num', 'plugin/score:num']);
  });

  it('should only use Ref columns in mod Ref sorts and filters', () => {
    const plugins = mods.flatMap(m => m.plugin || []);
    const templates = mods.flatMap(m => m.template || []);
    const sorts = plugins.flatMap(p => p.config?.sorts || []).map(s => s.sort);
    const filters = [...plugins, ...templates].flatMap(p => p.config?.filters || []).map(f => f.sort || f.field).filter(c => !!c);
    expect(sorts.length).toBeGreaterThan(0);
    expect(sorts.filter(c => !validSortColumn('ref', c))).toEqual([]);
    expect(filters.filter(c => !validFilterColumn('ref', c))).toEqual([]);
    expect(sorts).not.toContain('tag:len');
    expect(sorts).toContain('tags:len');
  });

  it('should only use Ext, User, Plugin and Template columns in mod tag sorts', () => {
    const sorts = mods.flatMap(m => m.template || []).flatMap(t => t.config?.sorts || []).map(s => s.sort);
    expect(sorts).toContain('tag:len');
    for (const type of ['ext', 'user', 'plugin', 'template'] as const) {
      expect(sorts.filter(c => !validSortColumn(type, c))).toEqual([]);
    }
  });

  it('should not offer tag:len or other non-Ref columns as Ref sorts or filters', () => {
    vi.spyOn(service as any, 'pluginConfigProperty').mockReturnValue([
      { tag: 'plugin/test', config: { sorts: [{ sort: 'tag:len' }, { sort: 'name' }, { sort: 'tags:len' }, { sort: 'metadata->responses' }, { sort: 'obsolete' }, { sort: 'title' }] } },
    ]);
    vi.spyOn(service as any, 'configProperty').mockReturnValue([
      { tag: 'plugin/test', config: { filters: [{ sort: 'tag:len', after: '1' }, { field: 'config->x', equals: '1' }, { sort: 'tags->plugin/x:num', after: '1' }, { field: 'title' as any, equals: 'kiwi' }, { sort: 'tags->plugin/x:len' as any, after: '1' }, { query: 'science' }] } },
    ]);
    expect(service.refSorts().map(s => s.sort)).toEqual(['tags:len', 'metadata->responses', 'title']);
    expect(service.filters().filter(f => !builtinFilter(f)).map(f => f.sort || f.query)).toEqual(['tags->plugin/x:num', 'science', '_plugin:!+user']);
  });

  it('should suggest hot responses from response count sorts', () => {
    expect(hotIndexSuggestions([
      { tag: 'plugin/comment', config: { sorts: [{ sort: 'metadata->remotePlugins->plugin/comment' }] } },
      { tag: 'plugin/thread', config: { sorts: [{ sort: 'metadata->plugins->plugin/thread:num' }, { sort: 'metadata->newResponse' }] } },
    ] as any, [])).toEqual({ tags: [], plugins: [], responses: ['plugin/thread'], remoteResponses: ['plugin/comment'] });
  });

  it('should suggest hot indexes from field filters', () => {
    expect(hotIndexSuggestions([
      { tag: 'plugin/test', config: { filters: [{ field: 'plugins->plugin/test->status', equals: 'open' }, { field: 'tags->plugin/status', equals: 'done' }] } },
    ] as any, [])).toEqual({ tags: ['plugin/status'], plugins: ['plugin/test->status'], responses: [], remoteResponses: [] });
  });

  it('should scan for hot index suggestions again each time the form opens', async () => {
    const empty = of({ content: [], page: { number: 0, size: 0, totalElements: 0, totalPages: 1 } });
    const pluginPage = vi.spyOn(TestBed.inject(PluginService), 'page').mockReturnValueOnce(throwError(() => 'offline')).mockReturnValue(empty as any);
    vi.spyOn(TestBed.inject(TemplateService), 'page').mockReturnValue(empty as any);
    expect(await firstValueFrom(service.hotIndexSuggestions$())).toEqual({ tags: [], plugins: [], responses: [], remoteResponses: [] });
    pluginPage.mockReturnValue(of({ content: [durationPlugin], page: { number: 0, size: 1, totalElements: 1, totalPages: 1 } }) as any);
    expect(await firstValueFrom(service.hotIndexSuggestions$())).toEqual({ tags: ['plugin/duration:dur'], plugins: [], responses: [], remoteResponses: [] });
    expect(pluginPage).toHaveBeenCalledTimes(2);
  });

  it('should share one hot index scan between fields rendered together', async () => {
    const pages = new Subject<any>();
    const pluginPage = vi.spyOn(TestBed.inject(PluginService), 'page').mockReturnValue(pages);
    vi.spyOn(TestBed.inject(TemplateService), 'page').mockReturnValue(of({ content: [], page: { number: 0, size: 0, totalElements: 0, totalPages: 1 } }) as any);
    const both = Promise.all([firstValueFrom(service.hotIndexSuggestions$()), firstValueFrom(service.hotIndexSuggestions$())]);
    pages.next({ content: [durationPlugin], page: { number: 0, size: 1, totalElements: 1, totalPages: 1 } });
    pages.complete();
    expect((await both)[1].tags).toEqual(['plugin/duration:dur']);
    expect(pluginPage).toHaveBeenCalledTimes(1);
  });

  it('should fall back to hard coded config admin forms', () => {
    expect(service.getTemplateAdminForm('_config/index').map(f => f.key)).toEqual([
      'tags', 'sources', 'alts', 'responses', 'internalResponses', 'fulltext', 'fulltextLanguage', 'fuzzy', 'published', 'modified', 'created', 'title', 'origin', 'newResponse', 'newReaction',
      'ignored', 'cascade', 'regen', 'hotTags', 'hotPlugins', 'hotResponses', 'hotRemoteResponses',
    ]);
    expect(service.getTemplateAdminForm('_config/security').map(f => f.key)).toContain('minRole');
    expect(service.getTemplateAdminForm('_config/security/saml').map(f => f.key)).toContain('samlCertificate');
    expect(service.getTemplateAdminForm('_config/security').find(f => f.key === 'mode')?.props?.options).toContainEqual(expect.objectContaining({ value: 'saml' }));
    expect(service.getTemplateAdminForm('_config/server').map(f => f.key)).toContain('scriptSelectors');
    expect(service.getTemplateAdminForm('_config/server/worker').map(f => f.key)).toContain('scriptSelectors');
    expect(service.getTemplateAdminForm('_config/server', 'advancedAdminForm')).toEqual([]);
    expect(service.getTemplateAdminForm('_config/other')).toEqual([]);
    (service as any).updateStatus((status: any) => {
      status.templates['_config/server'] = { tag: '_config/server', config: { adminForm: [{ key: 'a' }] } };
    });
    expect(service.getTemplateAdminForm('_config/server').map(f => f.key)).toEqual(['a']);
  });

  it('should edit the per origin concurrent request limit in the security config fallback form', () => {
    expect(service.getTemplateAdminForm('_config/security').map(f => f.key)).toContain('maxConcurrentRequests');
  });

  it('should edit per origin script limits in the security config fallback form', () => {
    expect(service.getTemplateAdminForm('_config/security').find(f => f.key === 'scriptLimits')?.type).toBe('tagOriginSelectorMap');
  });

  it('should edit audit, SSH keys and storage routes in the server config fallback form', () => {
    const form = service.getTemplateAdminForm('_config/server');
    expect(form.map(f => f.key)).toEqual(expect.arrayContaining(['audit', 'keyType', 'keySize', 'storageRoutes']));
    const routes = form.find(f => f.key === 'storageRoutes')!;
    expect((routes.fieldArray as any).fieldGroup.map((f: any) => f.key)).toEqual(['storage', 'bucket', 'namespaces', 'tenants', 'cdnBaseUrl']);
  });

  it('should allow wildcard web origins in the server config fallback form', () => {
    const webOrigins = service.getTemplateAdminForm('_config/server').find(f => f.key === 'webOrigins')!;
    expect(webOrigins.type).toBe('originSelectorList');
    for (const value of ['', '@', '@*', '@company', '@company.*', '@a.b.*']) {
      expect(ORIGIN_WILDCARD_REGEX.test(value)).toBe(true);
    }
    for (const value of ['*', '@.*', '@company.', '@company*', 'company']) {
      expect(ORIGIN_WILDCARD_REGEX.test(value)).toBe(false);
    }
  });

  it('should allow wildcard origins but not negation in script selectors in the server config fallback form', () => {
    const scriptSelectors = service.getTemplateAdminForm('_config/server').find(f => f.key === 'scriptSelectors')!;
    expect(scriptSelectors.type).toBe('tagOriginSelectors');
    for (const value of ['', '@', '@origin', 'plugin/script', 'plugin/script@', 'plugin/script@a.b', '+plugin/cron@origin',
      '@*', '@origin.*', '@a.b.*', 'plugin/script@*', '_plugin/delta/scrape@navi.*']) {
      expect(TAG_ORIGIN_SELECTOR_REGEX.test(value)).toBe(true);
    }
    for (const value of ['*', 'plugin/*', '@.*', '@origin*', '@origin.', '@*.origin', '!plugin/script', '!@origin', '@.origin']) {
      expect(TAG_ORIGIN_SELECTOR_REGEX.test(value)).toBe(false);
    }
  });

  it('should include a markdown editor for ai instructions in built-in mods', () => {
    expect(userTemplate.config?.adminForm?.find(f => f.key === 'aiInstructions')?.type).toBe('editor');
  });

  it('should keep formly expressions serializable for built-in mods', () => {
    expect(userTemplate.config?.form?.find(f => f.key === 'subscriptions')?.expressions?.hide).toBe('!formState.admin.hasHome');
    expect(blogTemplate.config?.form?.find(f => f.key === 'tags')?.expressions?.hide).toBe('!field.parent.model.filterTags');
    expect(llmPlugin.config?.advancedForm?.find(f => f.key === 'bundle')?.expressions?.hide).toBe('!model.json');
    expect(scrapePlugin.config?.form?.find(f => f.key === 'textSelectors')?.expressions?.hide).toBe('!field.parent.model.text');
  });

  it('should not mutate installed plugin icons or buttons', () => {
    const icon = { label: '🧪️' };
    const button = { label: '🧪️', ribbon: true };
    (service as any).updateStatus((status: any) => status.plugins['plugin/test'] = {
      tag: 'plugin/test',
      name: 'Test',
      config: { icons: [icon], editorButtons: [button] },
    });
    const icons = service.getIcons(['plugin/test']);
    expect(icons.length).toBe(1);
    expect(icons[0].tag).toBe('plugin/test');
    expect(icons[0].title).toBe('Test');
    expect(icons[0]._parent?.tag).toBe('plugin/test');
    expect(icon).toEqual({ label: '🧪️' });
    const buttons = service.getEditorButtons(['plugin/test']);
    expect(buttons[0].toggle).toBe('plugin/test');
    expect(button).toEqual({ label: '🧪️', ribbon: true });
  });

  it('should only show actions on their type', () => {
    (service as any).updateStatus((status: any) => status.templates['fn/test'] = {
      tag: 'fn/test',
      config: {
        actions: [{ event: 'test', label: 'ref', global: true }, { type: 'user', event: 'test', label: 'user', global: true }],
        advancedActions: [{ type: 'ext', event: 'test', label: 'ext', global: true }],
      },
    });
    expect(service.getActions([]).map((a: any) => a.label)).toEqual(['ref']);
    expect(service.getActions(['+user/bob'], undefined, 'user').map((a: any) => a.label)).toEqual(['user']);
    expect(service.getActions(['bob'], undefined, 'ext')).toEqual([]);
    expect(service.getAdvancedActions(['bob'], undefined, 'ext').map((a: any) => a.label)).toEqual(['ext']);
  });

  it('should only show remote actions when remote', () => {
    (service as any).updateStatus((status: any) => status.templates['fn/test'] = {
      tag: 'fn/test',
      config: { actions: [{ type: 'user', remote: true, event: 'test', label: 'test', global: true }] },
    });
    expect(service.getActions(['+user/bob'], undefined, 'user', true).map((a: any) => a.label)).toEqual(['test']);
    expect(service.getActions(['+user/bob'], undefined, 'user')).toEqual([]);
  });

  it('should replace mod filters, sorts and actions with the user Ext overrides', () => {
    (service as any).updateStatus((status: any) => {
      status.plugins['plugin/test'] = {
        tag: 'plugin/test',
        config: {
          sorts: [{ sort: 'title' }],
          filters: [{ query: 'science' }],
          actions: [{ event: 'server', label: 'server' }],
          advancedActions: [{ event: 'more', label: 'more' }],
        },
      };
    });
    expect(service.refSorts().map(s => s.sort)).toEqual(['title']);
    expect(service.filters()[0]).toEqual({ query: 'science' });
    expect(service.filters().some(f => f.date === 'modified')).toBe(true);
    expect(service.filters().some(f => f.obsolete)).toBe(true);
    expect(service.filters().some(f => f.origins)).toBe(true);
    expect(service.getActions(['plugin/test']).map((a: any) => a.label)).toEqual(['server']);
    expect(service.getAdvancedActions(['plugin/test']).map((a: any) => a.label)).toEqual(['more']);
    expect(service.builtin('reply')).toBe(true);
    expect(service.serverActions()).toEqual({
      '': BUILTIN_ACTIONS.map(builtin => ({ builtin })),
      'plugin/test': [{ event: 'server', label: 'server' }, { event: 'more', label: 'more', advanced: true }],
    });

    TestBed.inject(Store).account.ext.set({ tag: '+user/bob', config: {
      sorts: [{ sort: 'url' }, { sort: 'tag:len' }],
      filters: [{ query: 'funny' }],
      actions: {
        '': [{ builtin: 'permalink' }],
        'plugin/test': [{ event: 'mine', label: 'mine' }, { event: 'extra', label: 'extra', advanced: true }],
      },
    } });
    expect(service.refSorts().map(s => s.sort)).toEqual(['url']);
    expect(service.filters()).toEqual([{ query: 'funny' }]);
    expect(service.getActions(['plugin/test']).map((a: any) => a.label)).toEqual(['mine']);
    expect(service.getAdvancedActions(['plugin/test']).map((a: any) => a.label)).toEqual(['extra']);
    expect(service.builtin('permalink')).toBe(true);
    expect(service.builtin('reply')).toBe(false);
    expect(service.getActions(['plugin/test'])[0]._parent?.tag).toBe('plugin/test');
    expect(service.getActions(['science'])).toEqual([]);
    expect(service.serverRefSorts().map(s => s.sort)).toEqual(['title']);
  });
});
