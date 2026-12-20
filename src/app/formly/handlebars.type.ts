import { Component, computed, DestroyRef, ElementRef, inject } from '@angular/core';
import { FieldType, FieldTypeConfig, FormlyFieldProps } from '@ngx-formly/core';
import { cloneDeep } from 'lodash-es';
import { MdComponent } from '../component/md/md.component';
import { hydrate } from '../model/tag';
import { controlState, controlValue } from '../util/form';

export interface HandlebarsProps extends FormlyFieldProps {
  /**
   * Handlebars template to use as the UI for this field.
   */
  ui?: string;
}

/**
 * Actions available to the {@link HandlebarsProps.ui} template.
 */
export interface HandlebarsFieldApi {
  /**
   * Current value of the field.
   */
  getValue: () => any;
  /**
   * Set the value of the field and mark it as dirty and touched.
   */
  setValue: (value: any) => void;
  /**
   * Register a cleanup function to run before the next hydration or when the
   * field is destroyed. Use this to remove event listeners added by deferred
   * initializers, since unchanged HTML keeps its existing nodes.
   */
  onCleanup: (fn: () => void) => void;
}

/**
 * Field with a custom UI from the handlebars template in `props.ui`.
 * The template is hydrated with `el`, `value`, `model`, `props`, `disabled`
 * and `actions` ({@link HandlebarsFieldApi}), and re-hydrated when the value
 * or the disabled state changes. Functions registered with `actions.onCleanup`
 * run before each re-hydration.
 */
@Component({
  selector: 'formly-field-handlebars',
  host: { 'class': 'field handlebars-field' },
  template: `
    <app-md class="handlebars-ui"
            [disableSanitizer]="true"
            [text]="text()" />
  `,
  imports: [MdComponent],
})
export class FormlyFieldHandlebars extends FieldType<FieldTypeConfig<HandlebarsProps>> {
  private el = inject(ElementRef);
  private cleanups: (() => void)[] = [];

  constructor() {
    super();
    inject(DestroyRef).onDestroy(() => this.cleanup());
  }

  private readonly value = controlValue(() => this.formControl);
  private readonly disabled = controlState(() => this.formControl, c => c.disabled);

  /** Holds the compiled template cache, so it is not stored on the field props. */
  private readonly template = computed(() => ({ ui: this.props.ui }));

  readonly actions: HandlebarsFieldApi = {
    getValue: () => this.formControl.value,
    setValue: value => {
      if (this.formControl.disabled) return;
      this.formControl.setValue(value);
      this.formControl.markAsDirty();
      this.formControl.markAsTouched();
    },
    onCleanup: fn => this.cleanups.push(fn),
  };

  readonly text = computed(() => {
    const value = cloneDeep(this.value());
    const disabled = !!this.disabled();
    this.cleanup();
    return hydrate(this.template(), 'ui', {
      el: this.el.nativeElement,
      value,
      model: cloneDeep(this.model),
      props: this.props,
      disabled,
      actions: this.actions,
    });
  });

  private cleanup() {
    const cleanups = this.cleanups;
    this.cleanups = [];
    for (const fn of cleanups) {
      try {
        fn();
      } catch (e) {
        console.error('handlebars field cleanup error', e);
      }
    }
  }
}
