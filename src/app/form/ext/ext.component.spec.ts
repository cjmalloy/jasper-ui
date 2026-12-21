/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ChangeDetectorRef, forwardRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule, UntypedFormControl, UntypedFormGroup } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { provideJasperFormly } from '../../formly/formly.config';

import { ExtFormComponent } from './ext.component';

describe('ExtFormComponent', () => {
  let component: ExtFormComponent;
  let fixture: ComponentFixture<ExtFormComponent>;

  function detectInputChanges() {
    fixture.debugElement.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        ReactiveFormsModule,
        forwardRef(() => ExtFormComponent),
      ],
      providers: [
        provideJasperFormly(),
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(ExtFormComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('group', new UntypedFormGroup({
      tag: new UntypedFormControl(),
      name: new UntypedFormControl(),
      config: new UntypedFormGroup({}),
    }));
    detectInputChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders the generated sidebar editor and keeps it bound through form updates', () => {
    component.form.set([{
      key: 'sidebar',
      type: 'editor',
      className: 'sidebar-editor',
    }]);
    detectInputChanges();
    const textarea = fixture.nativeElement.querySelector('.sidebar-editor .editor-field textarea') as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();
    const sidebar = component.config().get('sidebar');
    expect(sidebar).toBeTruthy();

    sidebar!.setValue('Sidebar content');
    detectInputChanges();
    expect(fixture.nativeElement.querySelector('.sidebar-editor .editor-field textarea')).toBe(textarea);
    expect(textarea.value).toBe('Sidebar content');
  });

  it('builds the formly model from the ext input in one step', () => {
    const config = { sidebar: 'Sidebar content' };
    fixture.componentRef.setInput('ext', { tag: 'science', config });
    detectInputChanges();

    expect(component.model()).toEqual(config);
    expect(component.model()).not.toBe(config);
    expect(component.options.formState.config).toBe(config);
  });

  it('rebuilds the formly model for a new form group', () => {
    fixture.componentRef.setInput('ext', { tag: 'science', config: { sidebar: 'Sidebar content' } });
    detectInputChanges();
    component.model().sidebar = 'Draft';

    fixture.componentRef.setInput('group', new UntypedFormGroup({
      tag: new UntypedFormControl(),
      name: new UntypedFormControl(),
      config: new UntypedFormGroup({}),
    }));
    detectInputChanges();

    expect(component.model()).toEqual({ sidebar: 'Sidebar content' });
  });

  it('keeps draft values from the form group when the form is recreated', () => {
    const group = new UntypedFormGroup({
      tag: new UntypedFormControl(),
      name: new UntypedFormControl(),
      config: new UntypedFormGroup({}),
    });
    const ext = { tag: 'science', config: { sidebar: 'Sidebar content' } };
    fixture.componentRef.setInput('group', group);
    fixture.componentRef.setInput('ext', ext);
    component.form.set([{ key: 'sidebar', type: 'editor', className: 'sidebar-editor' }]);
    detectInputChanges();
    expect(group.get('config.sidebar')!.value).toBe('Sidebar content');
    group.get('config.sidebar')!.setValue('Draft');
    fixture.destroy();

    const recreated = TestBed.createComponent(ExtFormComponent);
    recreated.componentRef.setInput('group', group);
    recreated.componentRef.setInput('ext', ext);
    recreated.componentInstance.form.set([{ key: 'sidebar', type: 'editor', className: 'sidebar-editor' }]);
    recreated.detectChanges();

    expect(recreated.componentInstance.model().sidebar).toBe('Draft');
    expect(group.get('config.sidebar')!.value).toBe('Draft');
  });
});
