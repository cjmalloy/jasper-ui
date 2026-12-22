/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { forwardRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import { SafePipe } from '../../pipe/safe.pipe';
import { AdminService } from '../../service/admin.service';

import { RefComponent } from './ref.component';

describe('RefComponent', () => {
  let component: RefComponent;
  let fixture: ComponentFixture<RefComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        forwardRef(() => RefComponent),
        ReactiveFormsModule,
        SafePipe,
      ],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RefComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('ref', { url: '' });
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('hides the long press overlay when touching outside the ref', () => {
    vi.spyOn((component as any).config, 'noHover').mockReturnValue(true);
    component.unlockViewer(new Event('contextmenu'));
    expect(component.mobileUnlock()).toBe(true);

    fixture.nativeElement.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(component.mobileUnlock()).toBe(true);

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(component.mobileUnlock()).toBe(false);
  });

  describe('long-press without Picture-in-Picture', () => {
    let markRead: any;
    beforeEach(() => {
      const admin = TestBed.inject(AdminService) as any;
      vi.spyOn(admin, 'pip').mockReturnValue(false);
      const getPlugin = admin.getPlugin.bind(admin);
      vi.spyOn(admin, 'getPlugin').mockImplementation((tag: any) => tag === 'plugin/fullscreen' ? {} : getPlugin(tag));
      Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
      (document.documentElement as any).requestFullscreen = vi.fn(() => Promise.resolve());
      markRead = vi.spyOn(component, 'markRead').mockImplementation(() => {});
    });
    afterEach(() => {
      delete (document as any).fullscreenEnabled;
      delete (document.documentElement as any).requestFullscreen;
      delete (navigator as any).userActivation;
    });

    it('skips fullscreen without the Fullscreen API (ex. iPhone)', () => {
      delete (document.documentElement as any).requestFullscreen;
      const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as any;
      component.pip(event);
      expect(component.fullscreen()).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('opens fullscreen', () => {
      const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as any;
      component.pip(event);
      expect(component.fullscreen()).toBe(true);
      expect(component.expanded()).toBe(true);
      expect(event.preventDefault).toHaveBeenCalled();
    });

    it('waits for the finger to lift before opening fullscreen', () => {
      Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false } });
      component.pip({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as any);
      expect(component.fullscreen()).toBe(false);
      window.dispatchEvent(new Event('pointerup'));
      expect(component.fullscreen()).toBe(true);
      expect(markRead).toHaveBeenCalledTimes(1);
    });

    it('does not open fullscreen if the row is destroyed before the finger lifts', () => {
      Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false } });
      const open = vi.spyOn(component as any, 'openFullscreen');
      component.pip({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as any);
      fixture.destroy();
      window.dispatchEvent(new Event('pointerup'));
      expect(open).not.toHaveBeenCalled();
    });

    it('does not open fullscreen while editing or viewing source', () => {
      const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as any;
      component.editing.set(true);
      component.pip(event);
      component.editing.set(false);
      component.viewSource.set(true);
      component.pip(event);
      expect(component.fullscreen()).toBe(false);
      expect(component.expanded()).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('does not open fullscreen if editing starts before the finger lifts', () => {
      Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false } });
      component.pip({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as any);
      component.editing.set(true);
      window.dispatchEvent(new Event('pointerup'));
      expect(component.fullscreen()).toBe(false);
    });

    it('does not open fullscreen if the long-press is cancelled', () => {
      Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false } });
      component.pip({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as any);
      window.dispatchEvent(new Event('pointercancel'));
      window.dispatchEvent(new Event('pointerup'));
      expect(component.fullscreen()).toBe(false);
    });
  });

  it('lists recipients sharing a Template signature once', () => {
    (TestBed.inject(AdminService) as any).updateStatus((status: any) => {
      status.templates['support'] = { tag: 'support', config: { signature: '+support' } };
      status.templates['help'] = { tag: 'help', config: { signature: '+support' } };
    });
    fixture.componentRef.setInput('ref', { url: 'comment:1', origin: '', tags: ['plugin/inbox/support', 'plugin/inbox/help'] });
    expect(component.recipients()).toEqual(['+support']);
  });

  it('links cached file titles to the Ref', () => {
    (TestBed.inject(AdminService) as any).updateStatus((status: any) => {
      status.plugins['plugin/file'] = { tag: 'plugin/file' };
    });
    fixture.componentRef.setInput('ref', { url: 'cache:1', origin: '@city', title: 'Image', tags: ['plugin/file'] });
    fixture.detectChanges();
    expect(component.clickableLink()).toBe(false);
    expect(component.redundantLink()).toBeFalsy();
    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('.link a');
    expect(decodeURIComponent(link.getAttribute('href')!)).toContain('/ref/cache:1');
  });

  it('derives titles from new refs and form edits', () => {
    fixture.componentRef.setInput('ref', { url: 'https://example.com', title: 'First' });
    fixture.detectChanges();
    expect(component.title()).toBe('First');
    fixture.componentRef.setInput('ref', { url: 'https://example.org', title: 'Second' });
    fixture.detectChanges();
    expect(component.title()).toBe('Second');
    component.setEditing(true);
    component.editForm.get('title')!.setValue('Edited');
    expect(component.title()).toBe('Edited');
  });

  it('cancels stale tag preview requests when the Ref changes', () => {
    const first = new Subject<any[]>();
    const second = new Subject<any[]>();
    vi.spyOn((component as any).editor, 'getTagsPreview')
      .mockReturnValueOnce(first.asObservable())
      .mockReturnValueOnce(second.asObservable());
    fixture.componentRef.setInput('ref', { url: 'https://example.com', tags: ['alpha'] });
    fixture.detectChanges();
    expect(first.observed).toBe(true);
    fixture.componentRef.setInput('ref', { url: 'https://example.org', tags: ['beta'] });
    fixture.detectChanges();
    expect(first.observed).toBe(false);
    second.next([{ tag: 'beta', name: 'Beta' }]);
    expect(component.tagExts()).toEqual([{ tag: 'beta', name: 'Beta' }]);
  });

  it('keeps the disabled Ref URL in thumbnail data while editing', () => {
    fixture.componentRef.setInput('ref', { url: 'cache:image-id', origin: '' });
    fixture.detectChanges();
    component.setEditing(true);

    expect(component.thumbnailRefs()[0]?.url).toBe('cache:image-id');
  });

  it('keeps editing when the same Ref is updated', () => {
    fixture.componentRef.setInput('ref', { url: 'https://example.com', origin: '', title: 'First' });
    fixture.detectChanges();
    component.setEditing(true);
    component.editForm.get('title')!.setValue('Edited');

    fixture.componentRef.setInput('ref', { url: 'https://example.com', origin: '', title: 'Updated', tags: ['plugin/cache'] });
    expect(component.editing()).toBe(true);
    expect(component.ref().title).toBe('First');
    expect(component.editForm.get('title')!.value).toBe('Edited');
    expect(component.remoteEdits()).toBe(true);

    fixture.componentRef.setInput('ref', { url: 'https://example.org', origin: '', title: 'Other' });
    expect(component.editing()).toBe(false);
    expect(component.ref().title).toBe('Other');
    expect(component.remoteEdits()).toBe(false);
  });

  it('keeps a hidden draft until it is discarded', () => {
    fixture.componentRef.setInput('ref', { url: 'https://example.com', origin: '', title: 'First' });
    fixture.detectChanges();
    component.setEditing(true);
    component.editForm.get('title')!.setValue('Edited');
    component.editForm.markAsDirty();
    component.setEditing(false);
    expect(component.draft()).toBe(true);

    fixture.componentRef.setInput('ref', { url: 'https://example.com', origin: '', title: 'Updated' });
    expect(component.ref().title).toBe('First');
    expect(component.remoteEdits()).toBe(true);

    component.setEditing(true);
    expect(component.editForm.get('title')!.value).toBe('Edited');

    component.discard();
    expect(component.editing()).toBe(false);
    expect(component.draft()).toBe(false);
    expect(component.remoteEdits()).toBe(false);
    expect(component.ref().title).toBe('Updated');

    component.setEditing(true);
    expect(component.editForm.get('title')!.value).toBe('Updated');
  });

  it('drops the draft for a different Ref', () => {
    fixture.componentRef.setInput('ref', { url: 'https://example.com', origin: '', title: 'First' });
    fixture.detectChanges();
    component.setEditing(true);
    component.editForm.get('title')!.setValue('Edited');
    component.editForm.markAsDirty();
    component.setEditing(false);

    fixture.componentRef.setInput('ref', { url: 'https://example.org', origin: '', title: 'Other' });
    expect(component.draft()).toBe(false);
    expect(component.remoteEdits()).toBe(false);
    component.setEditing(true);
    expect(component.editForm.get('title')!.value).toBe('Other');
  });

  it('fills the edit form from the Ref when editing starts', () => {
    vi.spyOn(component.admin, 'getPlugin').mockImplementation(tag =>
      tag === 'plugin/thumbnail' ? { tag, config: { form: [{ key: 'url' }] } } as any : undefined);
    fixture.componentRef.setInput('ref', {
      url: 'https://example.com/page',
      origin: '',
      title: 'Page',
      sources: ['https://example.com/source'],
      tags: ['public', 'plugin/thumbnail'],
      plugins: { 'plugin/thumbnail': { url: 'https://example.com/thumb.png' } },
    });
    fixture.detectChanges();
    component.setEditing(true);

    expect(component.editForm.getRawValue()).toMatchObject({
      url: 'https://example.com/page',
      title: 'Page',
      sources: ['https://example.com/source'],
      tags: ['public', 'plugin/thumbnail'],
    });
    expect(component.thumbnailRefs()[0]?.plugins?.['plugin/thumbnail']?.url).toBe('https://example.com/thumb.png');
  });

  it('keeps storyboard data from the Ref while editing', () => {
    const storyboard = { url: 'https://example.com/sb.jpg', width: 160, height: 90, rows: 2, cols: 2 };
    vi.spyOn(component.admin, 'getPlugin').mockReturnValue({ tag: 'plugin/thumbnail/storyboard' } as any);
    fixture.componentRef.setInput('ref', {
      url: 'https://example.com',
      origin: '',
      tags: ['plugin/thumbnail/storyboard'],
      plugins: { 'plugin/thumbnail/storyboard': storyboard },
    });
    fixture.detectChanges();
    component.setEditing(true);
    const tags = component.editForm.get('tags') as any;
    tags.push(new FormControl('plugin/thumbnail/storyboard'));
    component.storyboardLoaded.set(true);

    expect(component.storyboardData()).toEqual(storyboard);
    expect(component.storyboardUrl()).toBe('url("https://example.com/sb.jpg")');
    expect(component.storyboardReady()).toBe(true);
  });

  it('is not storyboard ready without a storyboard url', () => {
    component.storyboardLoaded.set(true);

    expect(component.storyboardReady()).toBe(false);
  });

  it('styles Refs from an account alias as sent', () => {
    const store = component.store;
    store.account.tag.set('+user/dad');
    store.account.origin.set('');
    store.origins.accountAliases.set([{ from: '', origin: '@city', local: '+user/dad', remote: '+user/chris' }]);

    fixture.componentRef.setInput('ref', { url: 'comment:1', origin: '@city', tags: ['+user/chris'] });
    expect(component.sent()).toBe(true);
    expect(component.isAuthor()).toBe(false);

    fixture.componentRef.setInput('ref', { url: 'comment:2', origin: '@city', tags: ['+user/bob'] });
    expect(component.sent()).toBe(false);

    fixture.componentRef.setInput('ref', { url: 'comment:3', origin: '', tags: ['+user/dad'] });
    expect(component.sent()).toBe(true);
  });

  it('saves edits to an existing Ref for later in your response', () => {
    const ts = (component as any).ts;
    const patch = vi.spyOn(ts, 'patchResponse').mockReturnValue(of(undefined));
    const update = vi.spyOn((component as any).refs, 'update');
    fixture.componentRef.setInput('ref', {
      url: 'https://example.com',
      origin: '',
      title: 'First',
      tags: ['public', '+user/chris'],
      modifiedString: 'cursor1',
    });
    fixture.detectChanges();
    component.setEditing(true);
    component.editForm.get('title')!.setValue('Edited');
    component.saveForLater();

    expect(update).not.toHaveBeenCalled();
    const [tags, url, ops] = patch.mock.calls[0] as any;
    expect(tags).toEqual(['plugin/editing']);
    expect(url).toBe('https://example.com');
    expect(ops[0].op).toBe('add');
    expect(ops[0].path).toBe('/plugin~1editing');
    expect(ops[0].value.title).toBe('Edited');
    expect(ops[0].value.tags).toEqual(['public', '+user/chris']);
    expect(ops[0].value.origin).toBeUndefined();
  });

  it('edits and then clears the edits saved in your response', () => {
    vi.spyOn(component.admin, 'editing').mockReturnValue({ tag: 'plugin/editing' } as any);
    const refs = (component as any).refs;
    vi.spyOn(refs, 'getSavedEdit').mockReturnValue(of({
      url: 'tag:/user/chris?url=https://example.com',
      tags: ['internal', '+user/chris', 'plugin/editing'],
      plugins: { 'plugin/editing': { url: 'https://example.com', title: 'Edited', tags: ['public', '+user/chris'] } },
    }));
    const update = vi.spyOn(refs, 'update').mockReturnValue(of('2026-01-01T00:00:00Z'));
    const clear = vi.spyOn((component as any).ts, 'deleteResponse').mockReturnValue(of(undefined));
    fixture.componentRef.setInput('ref', {
      url: 'https://example.com',
      origin: '',
      title: 'First',
      tags: ['public', '+user/chris'],
    });
    fixture.detectChanges();
    expect(component.editingLink()).toBeUndefined();
    component.setEditing(true);
    expect(component.editForm.get('title')!.value).toBe('Edited');
    expect(component.editForm.get('tags')!.value).toEqual(['public', '+user/chris']);

    component.save();
    expect((update.mock.calls[0][0] as any).title).toBe('Edited');
    expect(clear).toHaveBeenCalledWith('plugin/editing', 'https://example.com');
    expect(component.savedEdit()).toBeUndefined();
  });

  it('keeps fields omitted from partial saved edits and clears them on revert', () => {
    vi.spyOn(component.admin, 'editing').mockReturnValue({ tag: 'plugin/editing' } as any);
    vi.spyOn((component as any).refs, 'getSavedEdit').mockReturnValue(of({
      url: 'tag:/user/chris?url=https://example.com',
      tags: ['internal', '+user/chris', 'plugin/editing'],
      plugins: { 'plugin/editing': { comment: 'Draft comment', tags: ['public', null, 'plugin/editing'] } },
    }));
    vi.spyOn((component as any).ts, 'deleteResponse').mockReturnValue(of(undefined));
    fixture.componentRef.setInput('ref', {
      url: 'https://example.com',
      origin: '',
      title: 'First',
      tags: ['public', '+user/chris'],
      sources: ['https://source.com'],
    });
    fixture.detectChanges();
    component.setEditing(true);
    expect(component.editForm.get('title')!.value).toBe('First');
    expect(component.editForm.get('comment')!.value).toBe('Draft comment');
    expect(component.editForm.get('sources')!.value).toEqual(['https://source.com']);
    expect(component.editForm.get('tags')!.value).toEqual(['public']);

    component.revertSavedEdit();
    expect(component.savedEdit()).toBeUndefined();
    expect(component.editForm.get('comment')!.value).toBeFalsy();
    expect(component.editForm.get('tags')!.value).toEqual(['public', '+user/chris']);
  });

  it('saves edits for later with empty tag rows', () => {
    const patch = vi.spyOn((component as any).ts, 'patchResponse').mockReturnValue(of(undefined));
    fixture.componentRef.setInput('ref', { url: 'https://example.com', origin: '', title: 'First', tags: ['public'] });
    fixture.detectChanges();
    component.setEditing(true);
    (component.editForm.get('tags') as any).push(new FormControl(null));
    component.saveForLater();
    expect((patch.mock.calls[0] as any)[2][0].value.tags).toEqual(['public']);
  });

  it('links edits saved in a response to the edited Ref', () => {
    fixture.componentRef.setInput('ref', {
      url: 'tag:/user/chris?url=https://example.com',
      origin: '',
      tags: ['internal', '+user/chris', 'plugin/editing'],
      plugins: { 'plugin/editing': { url: 'https://example.com', title: 'Edited' } },
    });
    expect(component.tagLink()).toBe(false);
    expect(component.editingLink()?.routerLink).toEqual(['/ref', 'https://example.com']);
  });

  it('links drafts of new Refs to the submit page', () => {
    fixture.componentRef.setInput('ref', {
      url: 'comment:1',
      origin: '',
      tags: ['public', '+user/chris', 'plugin/editing'],
      plugins: { 'plugin/editing': { url: 'comment:1', title: 'Draft' } },
    });
    expect(component.editingLink()?.routerLink).toEqual(['/submit/text']);
  });

  it('updates ref when copied event is fired', () => {
    const remote = { url: 'https://example.com', origin: '@remote', title: 'Remote' };
    const local = { url: 'https://example.com', origin: '', title: 'Remote' };
    fixture.componentRef.setInput('ref', remote);
    fixture.detectChanges();

    component.bus.fire('copied', remote, local);

    expect(component.ref()).toEqual(local);
  });
});
