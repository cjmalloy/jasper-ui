/// <reference types="vitest/globals" />
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { FormlyFieldBbox } from './bbox.type';

describe('FormlyFieldBbox', () => {
  function createComponent(value?: number[]) {
    const component = TestBed.runInInjectionContext(() => new FormlyFieldBbox());
    const formControl = new FormControl<any>(value);
    component.field = { formControl } as any;
    return { component, formControl };
  }

  it('shows only a valid box on the map', () => {
    expect(createComponent([-65, 44, -62, 45]).component.box()).toEqual([-65, 44, -62, 45]);
    expect(createComponent([-65, 44, 0, -62, 45, 100]).component.box()).toEqual([-65, 44, -62, 45]);
    expect(createComponent([-62, 44, -65, 45]).component.box()).toBeUndefined();
    expect(createComponent().component.box()).toBeUndefined();
    expect(createComponent([-65, 44, -62, 95]).component.box()).toBeUndefined();
    expect(createComponent([-65, 44, 190, 45]).component.box()).toBeUndefined();
  });

  it('ignores the map while disabled', () => {
    const { component, formControl } = createComponent([-65, 44, -62, 45]);
    formControl.disable();
    component.setBox([-66, 43, -61, 46]);
    expect(formControl.value).toEqual([-65, 44, -62, 45]);
    expect(formControl.dirty).toBe(false);
  });

  it('keeps altitudes when the box is picked on the map', () => {
    const { component, formControl } = createComponent([-65, 44, 0, -62, 45, 100]);
    component.setBox([-66, 43, -61, 46]);
    expect(formControl.value).toEqual([-66, 43, 0, -61, 46, 100]);
    expect(formControl.dirty).toBe(true);
  });

  it('clears the bbox when all four sides are emptied', () => {
    const { component, formControl } = createComponent([-65, 44, -62, 45]);
    component.set(0, '');
    expect(formControl.value).toEqual([0, 44, -62, 45]);
    expect(component.value(0)).toBe('');
    component.set(1, '');
    component.set(2, '');
    expect(component.value(1)).toBe('');
    component.set(3, '');
    expect(formControl.value).toBeUndefined();
  });

  it('clears a 3D bbox when all four geographic sides are emptied', () => {
    const { component, formControl } = createComponent([-65, 44, 0, -62, 45, 100]);
    for (let i = 0; i < 4; i++) component.set(i, '');
    expect(formControl.value).toBeUndefined();
  });

  it('keeps unset sides blank while entering a new bbox', () => {
    const { component, formControl } = createComponent();
    component.set(0, '-65');
    expect(formControl.value).toEqual([-65, 0, 0, 0]);
    expect(component.value(1)).toBe('');
    component.set(0, '');
    expect(formControl.value).toBeUndefined();
  });

  it('resets blank state when the value changes externally', () => {
    const { component, formControl } = createComponent([-65, 44, -62, 45]);
    component.set(0, '');
    formControl.setValue([1, 2, 3, 4]);
    expect(component.value(0)).toBe(1);
  });
});
