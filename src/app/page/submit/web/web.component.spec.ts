/// <reference types="vitest/globals" />
import { HttpErrorResponse, provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { throwError } from 'rxjs';
import { LinksFormComponent } from '../../../form/links/links.component';
import { RefFormComponent } from '../../../form/ref/ref.component';
import { TagsFormComponent } from '../../../form/tags/tags.component';
import { provideJasperFormly } from '../../../formly/formly.config';
import { feedPlugin } from '../../../mods/sync/feed';
import { thumbnailPlugin } from '../../../mods/thumbnail';
import { AdminService } from '../../../service/admin.service';

import { SubmitWebPage } from './web.component';

describe('SubmitWebPage', () => {
  let component: SubmitWebPage;
  let fixture: ComponentFixture<SubmitWebPage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        ReactiveFormsModule,
        SubmitWebPage,
        RefFormComponent,
        TagsFormComponent,
        LinksFormComponent,
      ],
      providers: [
        provideJasperFormly(),
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SubmitWebPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('converts an already existing ref into a repost before resubmitting', async () => {
    component.url = 'https://example.com';
    await new Promise(resolve => setTimeout(resolve, 10));
    vi.spyOn(component.webForm, 'valid', 'get').mockReturnValue(true);
    vi.spyOn(component, 'syncEditor').mockImplementation(() => {});
    vi.spyOn(component, 'writeRef').mockReturnValue({ tags: [] } as any);
    vi.spyOn(component['refs'], 'create').mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 409,
      error: { detail: 'Already exists' },
    })));

    component.submit();

    expect(component.alreadyExists()).toBe(true);
    expect(component.serverError()).toEqual(['Already exists']);

    const addTag = vi.spyOn(component, 'addTag');
    const setLinks = vi.spyOn(component.refForm.sourcesFormComponent(), 'setLinks');
    component.prepareRepost();
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(component.url).toMatch(/^internal:/);
    expect(addTag).toHaveBeenCalledWith('plugin/repost');
    expect(setLinks).toHaveBeenCalledWith(['https://example.com']);
    expect(component.alreadyExists()).toBe(false);
    expect(component.submitted()).toBe(false);
  });

  it('does not offer a repost when publishing a draft conflicts', async () => {
    component.url = 'https://example.com';
    await new Promise(resolve => setTimeout(resolve, 10));
    component['cursor'] = '2026-01-01T00:00:00Z';
    vi.spyOn(component.webForm, 'valid', 'get').mockReturnValue(true);
    vi.spyOn(component, 'syncEditor').mockImplementation(() => {});
    vi.spyOn(component, 'writeRef').mockReturnValue({ tags: [] } as any);
    vi.spyOn(component['refs'], 'update').mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 409,
      error: { detail: 'Ref already modified' },
    })));

    component.submit();
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(component.alreadyExists()).toBe(false);
    expect(component.submitting()).toBe(false);
    expect(component.serverError()).toEqual(['Ref already modified']);
  });

  it('only fills the feed default thumbnail while it is empty', async () => {
    await new Promise(resolve => setTimeout(resolve, 10));
    component.addTag('plugin/script/feed');
    const plugins = component.webForm.get('plugins') as FormGroup;
    if (!plugins.get('plugin/script/feed')) plugins.addControl('plugin/script/feed', new FormGroup({}));
    const feed = plugins.get('plugin/script/feed') as FormGroup;
    if (!feed.get('defaultThumbnail')) feed.addControl('defaultThumbnail', new FormGroup({ url: new FormControl('') }));
    const thumbnail = { url: 'https://blog.example/icon.png', radius: 4 };

    expect(component['feedDefaultThumbnail']({ 'plugin/thumbnail': thumbnail })['plugin/script/feed'].defaultThumbnail)
      .toEqual(expect.objectContaining(thumbnail));

    feed.get(['defaultThumbnail', 'url'])!.setValue('cache:uploaded');
    expect(component['feedDefaultThumbnail']({ 'plugin/thumbnail': thumbnail })).toEqual({});
  });

  it('keeps every feed tag added before the feed form renders', async () => {
    TestBed.inject(AdminService)['pluginToStatus']([feedPlugin]);
    await new Promise(resolve => setTimeout(resolve, 10));
    component.addTag('plugin/script/feed');
    component['addFeedTags']('public');
    component['addFeedTags']('news');
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(component.writeRef().plugins['plugin/script/feed'].addTags).toEqual(['public', 'news']);
  });

  it('opens collapsed plugins, scrolls to the invalid field, and shows the Formly validation popup on submit', async () => {
    TestBed.inject(AdminService)['pluginToStatus']([thumbnailPlugin]);
    await new Promise(resolve => setTimeout(resolve, 10));
    component.url = 'https://example.com';
    component.addPlugin('plugin/thumbnail', { url: '/@channelName' });
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 10));
    fixture.detectChanges();

    const details = fixture.nativeElement.querySelector('details.plugin_thumbnail') as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);

    const input = details.querySelector('input.ng-invalid') as HTMLInputElement;
    expect(input).toBeTruthy();
    const scrollIntoView = vi.fn();
    input.scrollIntoView = scrollIntoView;
    const reportValidity = vi.spyOn(input, 'reportValidity');

    component.submit();

    expect(details.open).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
    expect(input.validationMessage).toBe('Must be a valid URI (see RFC 3986).');
    expect(reportValidity).toHaveBeenCalled();

    input.dispatchEvent(new Event('input'));
    expect(input.validity.customError).toBe(false);
  });

  it('re-enables submit for new errors once the previous errors are fixed', async () => {
    TestBed.inject(AdminService)['pluginToStatus']([thumbnailPlugin]);
    await new Promise(resolve => setTimeout(resolve, 10));
    component.url = 'https://example.com';
    component.addPlugin('plugin/thumbnail', { url: '/@channelName' });
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 10));
    fixture.detectChanges();
    const button = () => fixture.nativeElement.querySelector('button[type=submit]') as HTMLButtonElement;
    fixture.nativeElement.querySelector('details.plugin_thumbnail input').scrollIntoView = vi.fn();

    component.submit();
    fixture.detectChanges();
    expect(button().disabled).toBe(true);

    const control = component.webForm.get(['plugins', 'plugin/thumbnail', 'url'])!;
    control.setValue('https://example.com/thumbnail.png');
    fixture.detectChanges();
    expect(button().disabled).toBe(false);

    control.setValue('/@channelName');
    fixture.detectChanges();
    expect(component.webForm.valid).toBe(false);
    expect(button().disabled).toBe(false);
  });

  it('keeps a more specific validation message already set on the input', async () => {
    TestBed.inject(AdminService)['pluginToStatus']([thumbnailPlugin]);
    await new Promise(resolve => setTimeout(resolve, 10));
    component.url = 'https://example.com';
    component.addPlugin('plugin/thumbnail', { url: '/@channelName' });
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 10));
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('details.plugin_thumbnail input.ng-invalid') as HTMLInputElement;
    input.scrollIntoView = vi.fn();
    input.setCustomValidity('Specific message.');

    component.submit();

    expect(input.validationMessage).toBe('Specific message.');
  });
});
