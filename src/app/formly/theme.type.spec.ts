/// <reference types="vitest/globals" />
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { FormlyFieldConfig, FormlyForm } from '@ngx-formly/core';
import { AdminService } from '../service/admin.service';
import { provideJasperFormly } from './formly.config';

@Component({
  template: `<formly-form [form]="form" [fields]="fields" [model]="model" />`,
  imports: [FormlyForm],
})
class FormlyHost {
  form = new FormGroup<any>({});
  model: any = {};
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
});
