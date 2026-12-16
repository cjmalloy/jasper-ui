/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule, UntypedFormArray, UntypedFormControl, UntypedFormGroup } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { DateTime, Settings } from 'luxon';
import { provideJasperFormly } from '../../formly/formly.config';
import { oembedFnTemplate } from '../../mods/system/oembed';
import { scrapeFnTemplate } from '../../mods/sync/scrape';
import { AdminService } from '../../service/admin.service';
import { PluginsFormComponent } from '../plugins/plugins.component';

import { RefFormComponent } from './ref.component';

describe('RefFormComponent', () => {
  let component: RefFormComponent;
  let fixture: ComponentFixture<RefFormComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        ReactiveFormsModule,
        RefFormComponent
      ],
      providers: [
        provideJasperFormly(),
        PluginsFormComponent,
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RefFormComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    TestBed.inject(AdminService)['templateToStatus']([scrapeFnTemplate, oembedFnTemplate]);
    fixture.componentRef.setInput('group', new UntypedFormGroup({
      url: new UntypedFormControl(),
      published: new UntypedFormControl(),
      title: new UntypedFormControl(),
      comment: new UntypedFormControl(),
      sources: new UntypedFormArray([]),
      alternateUrls: new UntypedFormArray([]),
      tags: new UntypedFormArray([]),
      plugins: new UntypedFormGroup({}),
    }));
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock?.verify();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('fills published as a valid datetime-local value in any locale', () => {
    const locale = Settings.defaultLocale;
    Settings.defaultLocale = 'ja';
    try {
      component.setRef({ url: 'https://example.com', published: DateTime.fromISO('2025-01-02T03:04:05') });
      expect(component.group().get('published')!.value).toBe('2025-01-02T03:04:05');
    } finally {
      Settings.defaultLocale = locale;
    }
  });

  it('shows a thumbnail preview only when creating a Ref with thumbnail data', () => {
    vi.spyOn(component.admin, 'getPlugin').mockImplementation(tag => {
      return tag === 'plugin/thumbnail' ? {} as any : undefined;
    });
    component.tags().push(new UntypedFormControl('plugin/thumbnail'));

    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.thumbnail-preview')).toBeNull();

    fixture.componentRef.setInput('creating', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.thumbnail-preview .thumbnail')).not.toBeNull();
  });

  it('includes the disabled URL in creation thumbnail data', () => {
    component.url().setValue('cache:image-id');
    component.url().disable();

    expect(component.thumbnailRefs()[0].url).toBe('cache:image-id');
  });

  it('should extract title from filename when scrape returns no title', async () => {
    // Set a URL to a PDF file
    component.url().setValue('https://example.com/my-document.pdf');

    // Call scrapeTitle
    component.scrapeTitle();

    // Mock the scrape request to return empty title
    const req = httpMock.expectOne(request => request.url.includes('/api/v1/fn/scrape/web'));
    req.flush({ url: 'https://example.com/my-document.pdf', title: undefined });

    // Mock the oembed request (it will fail)
    const oembedReq = httpMock.expectOne(request => request.url.includes('/api/v1/fn/oembed'));
    oembedReq.flush(null, { status: 404, statusText: 'Not Found' });

    // Give the observable time to complete
    await new Promise(resolve => setTimeout(resolve, 100));

    // Check that title was extracted from filename (with extension and separators preserved)
    expect(component.title().value).toBe('my-document.pdf');
  });

  it('should extract title from filename without the fn Templates', async () => {
    TestBed.inject(AdminService)['updateStatus']((s: any) => s.templates = {});
    component.url().setValue('https://example.com/my-document.pdf');

    component.scrapeTitle();

    httpMock.expectNone(request => request.url.includes('/api/v1/fn/'));
    await new Promise(resolve => setTimeout(resolve));
    expect(component.title().value).toBe('my-document.pdf');
    expect(component.scrapingTitle()).toBe(false);
  });

  it('should not scrape a repost before its source is in the form', async () => {
    component.url().setValue('https://example.com/feed.xml');
    component.tags().push(new UntypedFormControl('plugin/repost'));

    component.scrapeTitle();

    httpMock.expectNone(request => request.url.includes('/api/v1/fn/scrape/web'));
    httpMock.expectOne(request => request.url.includes('/api/v1/fn/oembed')).flush({ title: 'Feed' });
    await new Promise(resolve => setTimeout(resolve));
    expect(component.title().value).toBe('Feed');
  });

  it('should use scraped title when available', async () => {
    component.url().setValue('https://example.com/my-document.pdf');

    component.scrapeTitle();

    // Mock the scrape request to return a title
    const req = httpMock.expectOne(request => request.url.includes('/api/v1/fn/scrape/web'));
    req.flush({ url: 'https://example.com/my-document.pdf', title: 'Scraped Title' });

    // Mock the oembed request (it will fail)
    const oembedReq = httpMock.expectOne(request => request.url.includes('/api/v1/fn/oembed'));
    oembedReq.flush(null, { status: 404, statusText: 'Not Found' });

    await new Promise(resolve => setTimeout(resolve, 100));

    // Check that scraped title was used instead of filename
    expect(component.title().value).toBe('Scraped Title');
  });

  it('should not replace an edited title when scraping automatically', async () => {
    component.url().setValue('https://example.com/page');
    component.title().setValue('My Title');
    component.title().markAsDirty();

    component.scrapeTitle();

    httpMock.expectOne(request => request.url.includes('/api/v1/fn/scrape/web'))
      .flush({ url: 'https://example.com/page', title: 'Scraped Title' });
    httpMock.expectOne(request => request.url.includes('/api/v1/fn/oembed'))
      .flush(null, { status: 404, statusText: 'Not Found' });

    await new Promise(resolve => setTimeout(resolve, 100));

    expect(component.title().value).toBe('My Title');
  });

  it('should replace an edited title when scraping explicitly', async () => {
    component.url().setValue('https://example.com/page');
    component.title().setValue('My Title');
    component.title().markAsDirty();

    component.scrapeTitle(true);

    httpMock.expectOne(request => request.url.includes('/api/v1/fn/scrape/web'))
      .flush({ url: 'https://example.com/page', title: 'Scraped Title' });
    httpMock.expectOne(request => request.url.includes('/api/v1/fn/oembed'))
      .flush(null, { status: 404, statusText: 'Not Found' });

    await new Promise(resolve => setTimeout(resolve, 100));

    expect(component.title().value).toBe('Scraped Title');
  });

  it('should not replace a title edited while an explicit scrape is pending', async () => {
    component.url().setValue('https://example.com/page');

    component.scrapeTitle(true);
    component.title().setValue('Typed While Pending');
    component.title().markAsDirty();

    httpMock.expectOne(request => request.url.includes('/api/v1/fn/scrape/web'))
      .flush({ url: 'https://example.com/page', title: 'Scraped Title' });
    httpMock.expectOne(request => request.url.includes('/api/v1/fn/oembed'))
      .flush(null, { status: 404, statusText: 'Not Found' });

    await new Promise(resolve => setTimeout(resolve, 100));

    expect(component.title().value).toBe('Typed While Pending');
  });

  it('scrapes plugins from a source that was just added', () => {
    const channel = 'https://www.youtube.com/@channel';
    component.url().setValue('https://www.youtube.com/feeds/videos.xml?channel_id=abc');
    component.tagsFormComponent().addTag('plugin/repost');
    component.sourcesFormComponent().addLink(channel);

    component.scrapePlugins(channel);

    const req = httpMock.expectOne(request => request.url.includes('/api/v1/fn/scrape/web'));
    expect(req.request.params.get('url')).toBe(channel);
    req.flush({ url: channel, tags: [], plugins: { 'plugin/thumbnail': { url: 'https://yt3.example/thumb.jpg' } } });

    expect(component.ref()?.plugins?.['plugin/thumbnail']).toEqual({ url: 'https://yt3.example/thumb.jpg' });
  });

  it('merges plugin defaults under scraped plugins', () => {
    const channel = 'https://www.youtube.com/@channel';
    component.url().setValue('https://www.youtube.com/feeds/videos.xml?channel_id=abc');
    component.tagsFormComponent().addTag('plugin/repost');
    component.sourcesFormComponent().addLink(channel);

    component.scrapePlugins(channel, { 'plugin/thumbnail': { radius: 24 } });

    httpMock.expectOne(request => request.url.includes('/api/v1/fn/scrape/web'))
      .flush({ url: channel, tags: [], plugins: { 'plugin/thumbnail': { url: 'https://yt3.example/thumb.jpg' } } });

    expect(component.ref()?.plugins?.['plugin/thumbnail']).toEqual({ url: 'https://yt3.example/thumb.jpg', radius: 24 });
  });

  it('adds derived plugins from the scraped plugins', () => {
    const site = 'https://blog.example';
    component.url().setValue('https://blog.example/feed.xml');

    component.scrapePlugins(site, { 'plugin/thumbnail': { radius: 4 } }, scraped => ({
      'plugin/script/feed': { defaultThumbnail: scraped['plugin/thumbnail'] },
    }));

    httpMock.expectOne(request => request.url.includes('/api/v1/fn/scrape/web'))
      .flush({ url: site, tags: [], plugins: { 'plugin/thumbnail': { url: 'https://blog.example/icon.png' } } });

    expect(component.ref()?.plugins?.['plugin/script/feed']).toEqual({
      defaultThumbnail: { url: 'https://blog.example/icon.png', radius: 4 },
    });
  });
});
