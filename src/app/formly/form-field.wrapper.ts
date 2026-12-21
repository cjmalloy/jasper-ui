import { CdkDragHandle } from '@angular/cdk/drag-drop';
import { Component, inject } from '@angular/core';
import { FieldWrapper, FormlyConfig, FormlyFieldConfig } from '@ngx-formly/core';
import { CheckValidity, clearCustomValidityOnEdit, isFormInput } from '../util/form';
import { getErrorMessage } from './errors';

@Component({
  selector: 'formly-wrapper-form-field',
  template: `
    <label cdkDragHandle [attr.for]="id" class="form-label" [class.required]="props.required">
      {{ props.label || '' }}
    </label>
    <ng-template #fieldComponent />
    @if (props.hint) {
      <span><!-- Hint --></span>
      <div class="no-margin">
        <span class="hints">{{ props.hint }}</span>
      </div>
    }
  `,
  host: {
    '[title]': 'title',
    '(jasper-check-validity)': 'checkValidity($event)',
  },
  imports: [CdkDragHandle],
})
export class FormlyWrapperFormField extends FieldWrapper<FormlyFieldConfig> {
  private config = inject(FormlyConfig);

  get title() {
    return this.props.title || '';
  }

  checkValidity(event: Event) {
    if (!(event instanceof CustomEvent)) return;
    event.stopPropagation();
    const input = event.target;
    if (!isFormInput(input)) return;
    if (this.formControl?.valid) {
      (event as CheckValidity).detail.valid = true;
      return;
    }
    // Keep a more specific message already set by the field type
    if (input.validity.customError) return;
    const message = getErrorMessage(this.field, this.config);
    if (!message) return;
    input.setCustomValidity(message);
    clearCustomValidityOnEdit(input);
  }
}
