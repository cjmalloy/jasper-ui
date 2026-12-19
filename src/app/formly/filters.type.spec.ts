/// <reference types="vitest/globals" />
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { FormlyFieldConfig, FormlyForm } from '@ngx-formly/core';
import { FilterConfig } from '../model/tag';
import { AdminService } from '../service/admin.service';
import { Store } from '../store/store';
import { provideJasperFormly } from './formly.config';

@Component({
  template: `<formly-form [form]="form" [fields]="fields" [model]="model" />`,
  imports: [FormlyForm],
})
class FormlyHost {
  form = new FormGroup<any>({});
  model: any = {};
  fields: FormlyFieldConfig[] = [{ key: 'defaultFilter', type: 'filters' }];
}

describe('filters type', () => {
  async function setup(model: any = {}, filters: FilterConfig[] = []) {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        { provide: AdminService, useValue: { filters: signal(filters) } },
      ],
    });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = model;
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, form: fixture.componentInstance.form, not: TestBed.inject(Store).account.querySymbol('!') };
  }

  function select(el: HTMLSelectElement, value: string) {
    el.value = value;
    el.dispatchEvent(new Event('input'));
  }

  it('includes date filters in the available filters', async () => {
    const { el } = await setup();
    const options = [...el.querySelectorAll<HTMLOptionElement>('.default-filter-create option')].map(o => o.value);
    expect(options).toEqual(expect.arrayContaining([
      expect.stringMatching(/^modified\/before\//),
      expect.stringMatching(/^response\/after\//),
      expect.stringMatching(/^published\/before\//),
      expect.stringMatching(/^created\/after\//),
    ]));
  });

  it('adds, toggles, and removes multiple filters', async () => {
    const { fixture, el, form } = await setup({}, [{ query: 'public' }]);
    const create = el.querySelector<HTMLSelectElement>('.default-filter-create')!;
    select(create, 'query/public');
    select(create, [...create.options].find(o => o.value.startsWith('published/before/'))!.value);
    await fixture.whenStable();
    expect(form.dirty).toBe(true);
    expect(el.querySelectorAll('.default-filter-row')).toHaveLength(2);

    el.querySelector<HTMLButtonElement>('.default-filter-negate')!.click();
    expect(form.value.defaultFilter[0]).toBe('query/!(public)');
    expect(form.value.defaultFilter[1]).toMatch(/^published\/before\//);

    el.querySelector<HTMLButtonElement>('.default-filter-row .controls button:last-child')!.click();
    await fixture.whenStable();
    expect(form.value.defaultFilter).toHaveLength(1);
  });

  it('sets date presets from the range', async () => {
    const { fixture, el, form } = await setup({ defaultFilter: ['published/before/PT15M'] });
    expect(el.querySelector('.default-filter-date-range output')!.textContent).toBe('15 minutes ago');
    const range = el.querySelector<HTMLInputElement>('.default-filter-date-range input[type="range"]')!;
    range.value = '3';
    range.dispatchEvent(new Event('input'));
    range.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(form.value.defaultFilter).toEqual(['published/before/PT1H']);
    expect(form.dirty).toBe(true);
  });

  it('shows a negated filter on its base option', async () => {
    const { fixture, el, form, not } = await setup({ defaultFilter: ['query/public'] }, [
      { query: 'private', label: 'private' },
      { query: 'public', label: 'public' },
    ]);
    const row = el.querySelector('.default-filter-row')!;
    const dropdown = row.querySelector('select')!;
    const negate = row.querySelector<HTMLButtonElement>('.default-filter-negate')!;
    expect(dropdown.selectedOptions[0].textContent).toBe('public');

    negate.click();
    await fixture.whenStable();
    expect(form.value.defaultFilter[0]).toBe('query/!(public)');
    expect(dropdown.value).toBe('query/!(public)');
    expect(dropdown.selectedOptions[0].textContent).toBe(not + 'public');

    select(dropdown, 'query/private');
    await fixture.whenStable();
    expect(form.value.defaultFilter[0]).toBe('query/private');
    expect(dropdown.selectedOptions[0].textContent).toBe('private');
  });

  it('shows an unmatched filter when it is toggled', async () => {
    const { fixture, el, form } = await setup({ defaultFilter: ['query/missing'] }, [{ query: 'public' }]);
    const row = el.querySelector('.default-filter-row')!;
    const dropdown = row.querySelector('select')!;
    expect(dropdown.value).toBe('query/missing');

    row.querySelector<HTMLButtonElement>('.default-filter-negate')!.click();
    await fixture.whenStable();
    expect(form.value.defaultFilter[0]).toBe('query/!(missing)');
    expect(dropdown.value).toBe('query/!(missing)');
    expect(dropdown.selectedOptions[0].textContent).toBe('query/!(missing)');
  });

  it('ignores the date editor while disabled', async () => {
    const { fixture, el, form } = await setup({ defaultFilter: ['published/before/PT15M'] });
    form.get('defaultFilter')!.disable();
    await fixture.whenStable();
    const range = el.querySelector<HTMLInputElement>('.default-filter-date-range input[type="range"]')!;
    expect(range.matches(':disabled')).toBe(true);
    range.value = '3';
    range.dispatchEvent(new Event('input'));
    range.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(form.get('defaultFilter')!.value).toEqual(['published/before/PT15M']);
  });
});
