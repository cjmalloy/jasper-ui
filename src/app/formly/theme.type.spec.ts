/// <reference types="vitest/globals" />
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FormlyFieldConfig, FormlyForm } from '@ngx-formly/core';
import { ThemesFormComponent } from '../form/themes/themes.component';
import { AdminService } from '../service/admin.service';
import { provideJasperFormly } from './formly.config';
import { FormlyFieldTheme } from './theme.type';

@Component({
  template: `<formly-form [form]="form" [fields]="fields" [model]="model" [options]="options" />`,
  imports: [FormlyForm],
})
class FormlyHost {
  form = new FormGroup<any>({});
  model: any = {};
  options: any = {};
  fields: FormlyFieldConfig[] = [
    { key: 'theme', type: 'theme' },
    { key: 'themes', type: 'themes' },
  ];
}

describe('theme type', () => {
  it('picks installed and custom themes', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        { provide: AdminService, useValue: { themes: signal([{ config: { themes: { installed: '' } } }]) } },
      ],
    });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { theme: 'custom', themes: { custom: 'body {}' } };
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const select = el.querySelector<HTMLSelectElement>('.theme-field select')!;
    expect([...select.options].map(o => o.textContent)).toEqual(['default', 'custom', 'installed']);
    expect(select.selectedOptions[0].textContent).toBe('custom');

    const themes = fixture.componentInstance.form.get('themes')!;
    themes.setValue({ custom: 'body {}', other: '' });
    await fixture.whenStable();
    expect([...select.options].map(o => o.textContent)).toEqual(['default', 'custom', 'other', 'installed']);
  });

  it('ignores theme edits while disabled', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        { provide: AdminService, useValue: { themes: signal([]) } },
      ],
    });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { themes: { custom: 'body {}' } };
    await fixture.whenStable();
    const themes = fixture.componentInstance.form.get('themes')!;
    themes.disable();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector<HTMLFieldSetElement>('.themes-field fieldset')!.disabled).toBe(true);
    [...el.querySelectorAll<HTMLButtonElement>('.themes-field app-list-editor button')].pop()!.click();
    await fixture.whenStable();
    expect(themes.value).toEqual({ custom: 'body {}' });
  });

  it('writes theme edits back to the form', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        { provide: AdminService, useValue: { themes: signal([]) } },
      ],
    });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { themes: { custom: 'body {}' } };
    await fixture.whenStable();
    const host = fixture.componentInstance;
    const editor = fixture.debugElement.query(By.directive(ThemesFormComponent)).componentInstance as ThemesFormComponent;

    editor.addTheme('other', '');
    await fixture.whenStable();
    expect(Object.keys(host.model.themes)).toEqual(['custom', 'other']);
    expect(host.form.dirty).toBe(true);

    editor.themes()!.get('custom')!.setValue('a {}');
    await fixture.whenStable();
    expect(host.model.themes.custom).toBe('a {}');

    editor.removeTheme('other');
    await fixture.whenStable();
    expect(host.model.themes).toEqual({ custom: 'a {}' });

    editor.themes()!.get('custom')!.setValue('b {}');
    await fixture.whenStable();
    expect(host.model.themes).toEqual({ custom: 'b {}' });
  });

  it('clears the editor when the themes are cleared before any edit', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        { provide: AdminService, useValue: { themes: signal([]) } },
      ],
    });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { themes: { custom: 'body {}' } };
    await fixture.whenStable();
    const host = fixture.componentInstance;
    const themes = host.form.get('themes')!;
    themes.setValue(undefined);
    await fixture.whenStable();
    const editor = fixture.debugElement.query(By.directive(ThemesFormComponent)).componentInstance as ThemesFormComponent;
    expect(editor.keys()).toEqual([]);

    editor.addTheme('other', '');
    await fixture.whenStable();
    expect(themes.value).toEqual({ other: '' });
  });

  it('previews the selected theme with unsaved edits on the Ext tag page', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        { provide: AdminService, useValue: { themes: signal([{ config: { themes: { installed: 'a {}' } } }]), local: signal([]) } },
      ],
    });
    const fixture = TestBed.createComponent(FormlyHost);
    const host = fixture.componentInstance;
    const ext = new FormGroup<any>({ tag: new FormControl('science'), config: host.form });
    host.model = { theme: 'custom', themes: { custom: 'body {}' } };
    await fixture.whenStable();
    const theme = fixture.debugElement.query(By.directive(FormlyFieldTheme)).componentInstance as FormlyFieldTheme;
    expect(theme.css()).toBe('body {}');
    expect(new URL(theme.previewUrl).pathname).toBe('/tag/science');

    host.form.get('themes')!.setValue({ custom: 'b {}' });
    await fixture.whenStable();
    expect(theme.css()).toBe('b {}');

    host.form.get('theme')!.setValue('installed');
    await fixture.whenStable();
    expect(theme.css()).toBe('a {}');

    ext.get('tag')!.setValue('');
    expect(new URL(theme.previewUrl).pathname).toBe('/tag/@*');
  });

  it('previews the tag page on the origin of the Ext', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        { provide: AdminService, useValue: { themes: signal([]), local: signal([]) } },
      ],
    });
    const fixture = TestBed.createComponent(FormlyHost);
    const host = fixture.componentInstance;
    new FormGroup<any>({ tag: new FormControl('science'), config: host.form });
    host.options = { formState: { origin: '@home.remote' } };
    await fixture.whenStable();
    const theme = fixture.debugElement.query(By.directive(FormlyFieldTheme)).componentInstance as FormlyFieldTheme;
    expect(new URL(theme.previewUrl).pathname).toBe('/tag/science@home.remote');
  });
});
