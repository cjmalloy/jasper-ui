import { Component, computed, inject, linkedSignal } from '@angular/core';
import { AbstractControl, FormsModule } from '@angular/forms';
import { FieldType, FieldTypeConfig, FormlyAttributes, FormlyFieldProps } from '@ngx-formly/core';
import { isEqual } from 'lodash-es';
import { MonacoEditorModule } from 'ngx-monaco-editor';
import { ResizeHandleDirective } from '../directive/resize-handle.directive';
import { AdminService } from '../service/admin.service';
import { ConfigService } from '../service/config.service';
import { Store } from '../store/store';
import { controlState, controlValue } from '../util/form';

export type JsonDefaults = 'filters' | 'sorts' | 'actions';

interface JsonProps extends FormlyFieldProps {
  /**
   * Server values to load into the blank editor.
   */
  defaults?: JsonDefaults;
}

/**
 * Controls with text that is not valid JSON.
 */
export const invalidJson = new WeakSet<AbstractControl>();

export function jsonText(value: any) {
  if (value === undefined || value === null) return '';
  return JSON.stringify(value, (k, v) => k.startsWith('_') ? undefined : v, 2);
}

/**
 * Edit any JSON value. A blank editor leaves the value unset.
 */
@Component({
  selector: 'formly-field-json',
  host: { 'class': 'field json-field' },
  template: `
    <div class="json-editor-group">
      @if (props.defaults) {
        <button type="button"
                class="json-defaults"
                [disabled]="disabled() || !!text().trim()"
                (click)="loadDefaults()"
                i18n-title title="Load the server defaults to edit"
                i18n>+ Load defaults</button>
      }
      @defer {
        <ngx-monaco-editor [ngModel]="text()"
                           (ngModelChange)="edit($event)"
                           [disabled]="!!disabled()"
                           [options]="editorOptions()"
                           [formlyAttributes]="field"
                           [style.width]="'min(900px, 50vw)'"
                           [style.height]="'min(300px, 90vh)'"
                           appResizeHandle
                           [hitArea]="config.mobile() ? 48 : 20" />
      }
    </div>
  `,
  styles: `
    .json-editor-group {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }
  `,
  imports: [
    FormsModule,
    FormlyAttributes,
    MonacoEditorModule,
    ResizeHandleDirective,
  ],
})
export class FormlyFieldJson extends FieldType<FieldTypeConfig<JsonProps>> {
  config = inject(ConfigService);
  private admin = inject(AdminService);
  private store = inject(Store);

  private readonly value = controlValue(() => this.formControl);
  readonly disabled = controlState(() => this.formControl, c => c.disabled);
  private written?: { value: any };

  /**
   * Editor text, rewritten when the value is set from outside the editor.
   */
  readonly text = linkedSignal<any, string>({
    source: this.value,
    computation: (value, previous) => {
      if (previous && this.written && isEqual(value, this.written.value)) return previous.value;
      this.written = undefined;
      return jsonText(value);
    },
  });

  readonly editorOptions = computed(() => ({
    language: 'json',
    theme: this.store.darkTheme() ? 'vs-dark' : 'vs',
    automaticLayout: true,
  }), { equal: isEqual });

  edit(text: string) {
    this.text.set(text);
    let value: any;
    try {
      value = text.trim() ? JSON.parse(text) : undefined;
    } catch {
      invalidJson.add(this.formControl);
      this.formControl.updateValueAndValidity();
      this.formControl.markAsDirty();
      return;
    }
    invalidJson.delete(this.formControl);
    this.written = { value };
    this.formControl.setValue(value);
    this.formControl.markAsDirty();
  }

  loadDefaults() {
    this.edit(jsonText(this.defaults()));
  }

  private defaults() {
    switch (this.props.defaults) {
      case 'filters': return this.admin.serverFilters();
      case 'sorts': return this.admin.serverRefSorts();
      case 'actions': return this.admin.serverActions();
    }
    return undefined;
  }
}
