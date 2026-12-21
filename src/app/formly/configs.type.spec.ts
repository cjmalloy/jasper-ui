/// <reference types="vitest/globals" />
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { provideRouter } from '@angular/router';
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
    { key: 'filters', type: 'filter-configs' },
    { key: 'actions', type: 'action-configs' },
  ];
}

describe('configs type', () => {
  async function setup(model: any = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        { provide: AdminService, useValue: {
          serverFilters: signal([
            { query: 'science', label: 'Science', _parent: { tag: 'plugin/test' } },
            { scheme: 'https:', label: 'Web', options: [{ value: 'x' }] },
          ]),
          serverActions: signal({ 'plugin/test': [{ event: 'copy', label: 'copy' }], '': [{ tag: 'public', labelOn: 'unpublish' }] }),
        } },
      ],
    });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = model;
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const filters = el.querySelector('formly-field-configs')!;
    const actions = el.querySelectorAll('formly-field-configs')[1];
    return { fixture, el, filters, actions, form: fixture.componentInstance.form };
  }

  it('starts empty and adds all the server items', async () => {
    const { fixture, filters, form } = await setup();
    expect(form.value.filters).toBeUndefined();
    expect(filters.querySelector('.configs-empty')).toBeTruthy();
    const addAll = filters.querySelector<HTMLButtonElement>('.configs-add-all')!;
    expect(addAll.disabled).toBe(false);

    addAll.click();
    await fixture.whenStable();
    expect(form.value.filters).toEqual([
      { query: 'science', label: 'Science' },
      { scheme: 'https:', label: 'Web', options: [{ value: 'x' }] },
    ]);
    expect(form.dirty).toBe(true);
    expect(filters.querySelectorAll('.configs-row').length).toBe(2);
    expect(addAll.disabled).toBe(true);
  });

  it('only adds the missing server items, ignoring relabelled items', async () => {
    const { fixture, filters, form } = await setup({ filters: [{ query: 'funny' }, { query: 'science', label: 'Sci' }] });
    filters.querySelector<HTMLButtonElement>('.configs-add-all')!.click();
    await fixture.whenStable();
    expect(form.value.filters).toEqual([
      { query: 'funny' },
      { query: 'science', label: 'Sci' },
      { scheme: 'https:', label: 'Web', options: [{ value: 'x' }] },
    ]);
  });

  it('edits rows keeping other properties and unsets when emptied', async () => {
    const { fixture, filters, form } = await setup({ filters: [{ scheme: 'https:', label: 'Web', options: [{ value: 'x' }] }] });
    const kind = filters.querySelector<HTMLSelectElement>('.configs-kind')!;
    expect(kind.value).toBe('scheme');
    kind.value = 'query';
    kind.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(form.value.filters).toEqual([{ query: 'https:', label: 'Web', options: [{ value: 'x' }] }]);

    const value = filters.querySelector<HTMLInputElement>('.configs-value')!;
    value.value = '';
    value.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(form.valid).toBe(false);

    filters.querySelector<HTMLButtonElement>('.configs-remove')!.click();
    await fixture.whenStable();
    expect(form.value.filters).toBeUndefined();
    expect(form.valid).toBe(true);
  });

  it('groups actions by mod', async () => {
    const { fixture, actions, form } = await setup({ actions: { 'plugin/test': [{ event: 'mine', label: 'mine' }] } });
    expect(actions.querySelector<HTMLInputElement>('.configs-mod')!.value).toBe('plugin/test');
    actions.querySelector<HTMLButtonElement>('.configs-add-all')!.click();
    await fixture.whenStable();
    expect(form.value.actions).toEqual({
      'plugin/test': [{ event: 'mine', label: 'mine' }, { event: 'copy', label: 'copy' }],
      '': [{ tag: 'public', labelOn: 'unpublish' }],
    });

    actions.querySelector<HTMLButtonElement>('.configs-add')!.click();
    await fixture.whenStable();
    const mods = actions.querySelectorAll<HTMLInputElement>('.configs-mod');
    mods[3].value = 'plugin/new';
    mods[3].dispatchEvent(new Event('change'));
    const values = actions.querySelectorAll<HTMLInputElement>('.configs-value');
    values[3].value = 'hello';
    values[3].dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(form.value.actions['plugin/new']).toEqual([{ event: 'hello' }]);
  });

  it('picks built-in links and flag kinds without a mod or typed value', async () => {
    const { fixture, actions, filters, form } = await setup({
      actions: { 'plugin/test': [{ event: 'mine', label: 'mine' }] },
      filters: [{ query: 'funny' }],
    });
    const kind = actions.querySelector<HTMLSelectElement>('.configs-kind')!;
    kind.value = 'builtin';
    kind.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(actions.querySelector('.configs-mod')).toBeNull();
    expect(actions.querySelector('.configs-advanced')).toBeNull();
    const value = actions.querySelector<HTMLSelectElement>('select.configs-value')!;
    value.value = 'reply';
    value.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(form.value.actions).toEqual({ '': [{ builtin: 'reply' }] });

    const filterKind = filters.querySelector<HTMLSelectElement>('.configs-kind')!;
    filterKind.value = 'obsolete';
    filterKind.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(filters.querySelector('.configs-value')).toBeNull();
    expect(form.value.filters).toEqual([{ obsolete: true }]);
    expect(form.valid).toBe(true);
  });
});
