import { computed, Signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { Duration } from 'luxon';
import { map, of, startWith, switchMap } from 'rxjs';

export function intervalValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const interval = Duration.fromISO(control.value);
    return interval.isValid && interval.valueOf() ? null : { interval: { value: control.value } };
  };
}
const INVALID_INPUTS = [
  'input.ng-invalid',
  'textarea.ng-invalid',
  'select.ng-invalid',
  'input.is-invalid',
  'textarea.is-invalid',
  'select.is-invalid',
  '.ng-invalid input:invalid:not(.ng-valid)',
  '.ng-invalid textarea:invalid:not(.ng-valid)',
  '.ng-invalid select:invalid:not(.ng-valid)',
];

export function clearCustomValidityOnEdit(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
  const clear = () => {
    input.setCustomValidity('');
    input.removeEventListener('input', clear);
    input.removeEventListener('change', clear);
  };
  input.addEventListener('input', clear);
  input.addEventListener('change', clear);
}

export function scrollToFirstInvalid(root: ParentNode = document) {
  const prefix = root instanceof HTMLFormElement ? '' : 'form ';
  const control = root.querySelector<HTMLElement>(INVALID_INPUTS.map(s => prefix + s).join(', '))
    || root.querySelector<HTMLElement>(prefix + '.ng-invalid');
  if (!control) return;

  for (let parent = control.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement && !parent.open) {
      parent.open = true;
    }
  }

  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement || control instanceof HTMLSelectElement) {
    control.focus({ preventScroll: true });
    control.scrollIntoView?.({ block: 'center' });
    const event = new CustomEvent('jasper-report-validity', { bubbles: true, cancelable: true });
    control.dispatchEvent(event);
    if (!event.defaultPrevented) {
      if (control.validity.valid) {
        control.setCustomValidity($localize`Invalid value.`);
        clearCustomValidityOnEdit(control);
      }
      control.reportValidity();
    }
  } else {
    control.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }
}

/**
 * Signal tracking the value of a reactive forms control.
 * Must be called in an injection context.
 */
export function controlValue<T = any>(control: () => AbstractControl<T> | null | undefined): Signal<T | undefined> {
  const current = computed(control);
  const value = toSignal(toObservable(current).pipe(
    switchMap(control => control
      ? control.valueChanges.pipe(
        startWith(control.value),
        map(value => ({ control, value })),
      )
      : of(undefined)),
  ));
  return computed(() => {
    const control = current();
    const snapshot = value();
    // Control inputs can change before toObservable's effect switches subscriptions.
    return snapshot?.control === control ? snapshot?.value : control?.value;
  });
}

/**
 * Signal tracking state read from a reactive forms control, such as `valid` or `errors`.
 * Re-reads the state on every control event. Must be called in an injection context.
 */
export function controlState<R>(control: () => AbstractControl | null | undefined, read: (control: AbstractControl) => R): Signal<R | undefined> {
  const current = computed(control);
  const state = toSignal(toObservable(current).pipe(
    switchMap(control => control
      ? control.events.pipe(
        startWith(undefined),
        map(() => ({ control, value: read(control) })),
      )
      : of(undefined)),
  ));
  return computed(() => {
    const control = current();
    const snapshot = state();
    return snapshot?.control === control ? snapshot?.value : control ? read(control) : undefined;
  });
}
