import { Component, computed, inject, input } from '@angular/core';
import { ReactiveFormsModule, UntypedFormControl, UntypedFormGroup } from '@angular/forms';
import { isEqual } from 'lodash-es';
import { MonacoEditorModule } from 'ngx-monaco-editor';
import { ResizeHandleDirective } from '../../directive/resize-handle.directive';
import { ConfigService } from '../../service/config.service';
import { Store } from '../../store/store';
import { controlValue } from '../../util/form';

@Component({
  selector: 'app-code',
  templateUrl: './code.component.html',
  styleUrls: ['./code.component.scss'],
  imports: [ReactiveFormsModule, MonacoEditorModule, ResizeHandleDirective]
})
export class CodeComponent {
  config = inject(ConfigService);
  private store = inject(Store);

  private readonly rootControlState = controlValue(() => this.group());


  readonly group = input.required<UntypedFormGroup>();
  readonly fieldName = input('source');

  /**
   * Bound with [formControl] so switching fields keeps the same editor, and its size.
   */
  readonly control = computed(() => this.group().get([this.fieldName()]) as UntypedFormControl | null);

  readonly options = computed(() => ({
    language: this.language(),
    automaticLayout: true,
    theme: this.store.darkTheme() ? 'vs-dark' : 'vs',
    readOnly: this.readOnly(),
  }), { equal: isEqual });

  readonly language = input('css');
  readonly readOnly = input(false);

}
