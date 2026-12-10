import { CdkDragHandle } from '@angular/cdk/drag-drop';
import { Component, inject } from '@angular/core';
import { FieldWrapper, FormlyConfig, FormlyFieldConfig } from '@ngx-formly/core';
import { clearCustomValidityOnEdit } from '../util/form';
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
    '(jasper-report-validity)': 'reportValidity($event)',
  },
  imports: [CdkDragHandle],
})
export class FormlyWrapperFormField extends FieldWrapper<FormlyFieldConfig> {
  private config = inject(FormlyConfig);

  get title() {
    return this.props.title || '';
  }

  reportValidity(event: Event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement || input instanceof HTMLSelectElement)) return;
    const message = getErrorMessage(this.field, this.config);
    if (message) {
      input.setCustomValidity(message);
      clearCustomValidityOnEdit(input);
    } else if (input.validity.valid) {
      input.setCustomValidity($localize`Invalid value.`);
      clearCustomValidityOnEdit(input);
    }
    input.reportValidity();
    event.preventDefault();
  }
}
