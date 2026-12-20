/// <reference types="vitest/globals" />
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { FormlyFieldConfig, FormlyForm } from '@ngx-formly/core';
import * as Handlebars from 'handlebars/dist/cjs/handlebars';
import { provideJasperFormly } from './formly.config';

@Component({
  template: `<formly-form [form]="form" [model]="model" [fields]="fields" />`,
  imports: [FormlyForm],
})
class FormlyHost {
  form = new FormGroup({});
  model: any = {};
  fields: FormlyFieldConfig[] = [];
}

describe('FormlyFieldHandlebars', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
  });

  it('renders the ui template with the value and updates it from the actions', async () => {
    let actions: any;
    Handlebars.registerHelper('handlebarsFieldSpec', (a: any) => { actions = a; });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { count: 1 };
    fixture.componentInstance.fields = [{
      key: 'count',
      type: 'handlebars',
      props: { ui: `<span class="count">{{value}}</span>{{handlebarsFieldSpec actions}}` },
    }];
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.handlebars-field .count')?.textContent).toBe('1');

    actions.setValue(actions.getValue() + 1);
    await fixture.whenStable();
    expect(fixture.componentInstance.model.count).toBe(2);
    expect(fixture.componentInstance.form.dirty).toBe(true);
    expect(fixture.nativeElement.querySelector('.handlebars-field .count')?.textContent).toBe('2');
  });

  it('does not set the value when disabled', async () => {
    let actions: any;
    Handlebars.registerHelper('handlebarsFieldSpec', (a: any) => { actions = a; });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { count: 1 };
    fixture.componentInstance.fields = [{
      key: 'count',
      type: 'handlebars',
      props: { disabled: true, ui: `{{#if disabled}}<i class="off"></i>{{/if}}{{handlebarsFieldSpec actions}}` },
    }];
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.handlebars-field .off')).toBeTruthy();

    actions.setValue(5);
    expect(fixture.componentInstance.model.count).toBe(1);
  });

  it('runs cleanups before re-hydrating and on destroy', async () => {
    let actions: any;
    let cleaned = 0;
    Handlebars.registerHelper('handlebarsFieldSpec', (a: any) => {
      actions = a;
      a.onCleanup(() => cleaned++);
    });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { count: 1 };
    fixture.componentInstance.fields = [{
      key: 'count',
      type: 'handlebars',
      props: { ui: `<button>+</button>{{handlebarsFieldSpec actions}}` },
    }];
    await fixture.whenStable();
    expect(cleaned).toBe(0);

    actions.setValue(2);
    await fixture.whenStable();
    expect(cleaned).toBe(1);

    fixture.destroy();
    expect(cleaned).toBe(2);
  });
});
