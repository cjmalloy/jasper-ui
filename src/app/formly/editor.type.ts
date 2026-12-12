import { Component } from '@angular/core';
import { UntypedFormControl } from '@angular/forms';
import { FieldType, FieldTypeConfig, FormlyFieldProps } from '@ngx-formly/core';
import { EditorComponent } from '../form/editor/editor.component';

interface EditorProps extends FormlyFieldProps {
  addButton?: boolean;
  addCommentTitle?: string;
  addCommentLabel?: string;
  bubble?: boolean;
  /**
   * Editors to always use if their mods are installed, such as plugin/latex
   * or plugin/monaco/javascript for a Monaco language. These cannot be toggled.
   */
  editors?: string[];
}

@Component({
  selector: 'formly-field-editor',
  host: { 'class': 'field editor-field' },
  template: `
    <div class="fill-editor">
      <app-editor [id]="id"
                  [control]="editorControl"
                  [hasTags]="false"
                  [forceEditors]="props.editors ?? []"
                  [addButton]="!!props.addButton"
                  [addCommentTitle]="addCommentTitle"
                  [addCommentLabel]="addCommentLabel"
                  [class.bubble]="props.bubble" />
    </div>
  `,
  imports: [EditorComponent],
})
export class FormlyFieldEditor extends FieldType<FieldTypeConfig<EditorProps>> {
  get editorControl() {
    return this.formControl as UntypedFormControl;
  }

  get addCommentTitle() {
    return this.props.addCommentTitle ?? $localize`Add comment`;
  }

  get addCommentLabel() {
    return this.props.addCommentLabel ?? $localize`+ Add comment`;
  }
}
