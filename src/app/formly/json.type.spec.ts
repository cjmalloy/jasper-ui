/// <reference types="vitest/globals" />
import { Component, signal } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { FormlyFieldConfig, FormlyForm } from '@ngx-formly/core';
import { AdminService } from '../service/admin.service';
import { provideJasperFormly } from './formly.config';
import { FormlyFieldJson } from './json.type';

@Component({
  template: `<formly-form [form]="form" [fields]="fields" [model]="model" />`,
  imports: [FormlyForm],
})
class FormlyHost {
  form = new FormGroup<any>({});
  model: any = {};
  fields: FormlyFieldConfig[] = [{ key: 'filters', type: 'json', props: { defaults: 'filters' } }];
}

describe('json type', () => {
  async function setup(model: any = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        { provide: AdminService, useValue: { serverFilters: signal([{ query: 'science', _parent: { tag: 'plugin/test' } }]) } },
      ],
      deferBlockBehavior: DeferBlockBehavior.Manual,
    });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = model;
    await fixture.whenStable();
    const json = fixture.debugElement.query(By.directive(FormlyFieldJson)).componentInstance as FormlyFieldJson;
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.json-defaults')!;
    return { fixture, json, button, form: fixture.componentInstance.form };
  }

  it('starts blank and loads the server defaults', async () => {
    const { fixture, json, button, form } = await setup();
    expect(json.text()).toBe('');
    expect(form.value.filters).toBeUndefined();
    expect(button.disabled).toBe(false);

    button.click();
    await fixture.whenStable();
    expect(form.value.filters).toEqual([{ query: 'science' }]);
    expect(json.text()).toContain('"science"');
    expect(form.dirty).toBe(true);
    expect(button.disabled).toBe(true);
  });

  it('shows the override from the model', async () => {
    const { json, button } = await setup({ filters: [{ query: 'funny' }] });
    expect(JSON.parse(json.text())).toEqual([{ query: 'funny' }]);
    expect(button.disabled).toBe(true);
  });

  it('is invalid until the text is valid JSON and unsets the value when blank', async () => {
    const { json, form } = await setup({ filters: [{ query: 'funny' }] });
    json.edit('[{ "query": ');
    expect(form.valid).toBe(false);
    expect(form.value.filters).toEqual([{ query: 'funny' }]);
    expect(json.text()).toBe('[{ "query": ');

    json.edit('[{ "query": "math" }]');
    expect(form.valid).toBe(true);
    expect(form.value.filters).toEqual([{ query: 'math' }]);
    expect(json.text()).toBe('[{ "query": "math" }]');

    json.edit('  ');
    expect(form.value.filters).toBeUndefined();
  });
});
