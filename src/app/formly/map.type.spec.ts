/// <reference types="vitest/globals" />
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { FormlyFieldConfig, FormlyForm } from '@ngx-formly/core';
import { provideJasperFormly } from './formly.config';
import { mapRows, rowsMap } from './map.type';

@Component({
  template: `<formly-form [form]="form" [fields]="fields" [model]="model" />`,
  imports: [FormlyForm],
})
class FormlyHost {
  form = new FormGroup<any>({});
  model: any = {};
  fields: FormlyFieldConfig[] = [{ key: 'limits', type: 'tagOriginSelectorMap' }];
}

describe('map type', () => {
  it('converts between objects and rows', () => {
    expect(mapRows({ '@a': 1, 'b@c': 2 })).toEqual([{ key: '@a', value: 1 }, { key: 'b@c', value: 2 }]);
    expect(mapRows(undefined)).toEqual([]);
  });

  it('skips rows without a value and keeps the last repeated key', () => {
    expect(rowsMap([
      { key: '@a', value: 1 },
      { key: '@b', value: null },
      { key: '@a', value: 3 },
      { key: '', value: 0 },
    ])).toEqual({ '@a': 3, '': 0 });
  });

  it('edits the model as an object', async () => {
    TestBed.configureTestingModule({ providers: [provideJasperFormly()] });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { limits: { '@a': 1 } };
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.map-row').length).toBe(1);
    expect(el.querySelector<HTMLInputElement>('.map-key')!.value).toBe('@a');

    el.querySelector<HTMLButtonElement>('.map-add')!.click();
    await fixture.whenStable();
    const key = el.querySelectorAll<HTMLInputElement>('.map-key')[1];
    const value = el.querySelectorAll<HTMLInputElement>('.map-value')[1];
    key.value = '+plugin/delta@a';
    key.dispatchEvent(new Event('input'));
    expect(fixture.componentInstance.form.value).toEqual({ limits: { '@a': 1 } });
    value.value = '5';
    value.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(fixture.componentInstance.form.value).toEqual({ limits: { '@a': 1, '+plugin/delta@a': 5 } });
    expect(el.querySelectorAll('.map-row').length).toBe(2);

    el.querySelector<HTMLButtonElement>('.map-remove')!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.form.value).toEqual({ limits: { '+plugin/delta@a': 5 } });
    expect(el.querySelectorAll('.map-row').length).toBe(1);
  });

  it('parses exponents and rejects fractions', async () => {
    TestBed.configureTestingModule({ providers: [provideJasperFormly()] });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { limits: { '@a': 1 } };
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const value = el.querySelector<HTMLInputElement>('.map-value')!;
    value.value = '1e2';
    value.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(fixture.componentInstance.form.value).toEqual({ limits: { '@a': 100 } });
    expect(fixture.componentInstance.form.valid).toBe(true);
    value.value = '1.5';
    value.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(fixture.componentInstance.form.value).toEqual({ limits: { '@a': 1.5 } });
    expect(fixture.componentInstance.form.valid).toBe(false);
  });

  it('labels each input', async () => {
    TestBed.configureTestingModule({ providers: [provideJasperFormly()] });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { limits: { '@a': 1, '@b': 2 } };
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const inputs = [...el.querySelectorAll<HTMLInputElement>('.map-row input')];
    expect(inputs.map(i => i.getAttribute('aria-label'))).toEqual(['Key', 'Value', 'Key', 'Value']);
    expect(new Set(inputs.map(i => i.id)).size).toBe(4);
  });

  it('keeps __proto__ keys', () => {
    expect(JSON.stringify(rowsMap([{ key: '__proto__', value: 7 }]))).toBe('{"__proto__":7}');
  });

  it('reports key errors on the key and integer errors on the value, once', async () => {
    TestBed.configureTestingModule({ providers: [provideJasperFormly()] });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = { limits: { 'bad key': 1.5 } };
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const value = el.querySelector<HTMLInputElement>('.map-value')!;
    const key = el.querySelector<HTMLInputElement>('.map-key')!;
    const report = vi.spyOn(HTMLInputElement.prototype, 'reportValidity');
    key.dispatchEvent(new Event('blur'));
    expect(key.validationMessage).toContain('Keys must be tags or origins');
    value.dispatchEvent(new Event('blur'));
    expect(value.validationMessage).toBe('Values must be whole numbers.');
    expect(report).toHaveBeenCalledTimes(2);
    value.dispatchEvent(new Event('blur'));
    expect(report).toHaveBeenCalledTimes(2);
    value.value = '2';
    value.dispatchEvent(new Event('input'));
    value.dispatchEvent(new Event('blur'));
    expect(value.validationMessage).toBe('');
    report.mockRestore();
  });

  it('disables editing', async () => {
    TestBed.configureTestingModule({ providers: [provideJasperFormly()] });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.fields = [{ key: 'limits', type: 'tagOriginSelectorMap', props: { disabled: true } }];
    fixture.componentInstance.model = { limits: { '@a': 1 } };
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const controls = [...el.querySelectorAll<HTMLInputElement | HTMLButtonElement>('.map input, .map button')];
    expect(controls.length).toBe(4);
    expect(controls.every(c => c.disabled)).toBe(true);
  });
});
