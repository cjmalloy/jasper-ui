import { Component, computed, inject, linkedSignal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup } from '@angular/forms';
import { FieldType, FieldTypeConfig, FormlyAttributes, FormlyFieldProps } from '@ngx-formly/core';
import { uniq } from 'lodash-es';
import { switchMap } from 'rxjs';
import { themesForm, ThemesFormComponent } from '../form/themes/themes.component';
import { AdminService } from '../service/admin.service';
import { controlValue } from '../util/form';

interface ThemeProps extends FormlyFieldProps {
  /**
   * Key of the sibling field with custom themes to choose from.
   */
  themes?: string;
}

/**
 * Pick a theme from the installed themes and the custom themes of the sibling themes field.
 */
@Component({
  selector: 'formly-field-theme',
  host: { 'class': 'field theme-field' },
  template: `
    <select [formControl]="formControl" [formlyAttributes]="field">
      <option [ngValue]="undefined" i18n>default</option>
      @for (t of themeValues(); track t) {
        <option [ngValue]="t">{{ t }}</option>
      }
    </select>
  `,
  imports: [ReactiveFormsModule, FormlyAttributes],
})
export class FormlyFieldTheme extends FieldType<FieldTypeConfig<ThemeProps>> {
  private admin = inject(AdminService);

  private readonly custom = controlValue<Record<string, string>>(() => this.form?.get(this.props.themes || 'themes'));

  readonly themeValues = computed(() => uniq([
    ...Object.keys(this.custom() || this.model?.[this.props.themes || 'themes'] || {}),
    ...this.admin.themes().flatMap(p => Object.keys(p.config?.themes || {})),
  ]));
}

/**
 * Editor for custom CSS themes, stored as a map of theme names to CSS.
 */
@Component({
  selector: 'formly-field-themes',
  host: { 'class': 'field themes-field' },
  template: `
    <details class="advanced mini" [id]="field.id">
      <summary i18n-title title="Custom Themes"><span><span class="summary-open" i18n>Custom Themes</span></span></summary>
      <app-themes [group]="group()" fieldName="themes" [disabled]="formControl.disabled" />
    </details>
  `,
  imports: [ThemesFormComponent],
})
export class FormlyFieldThemes extends FieldType<FieldTypeConfig<FormlyFieldProps>> {
  private fb = inject(UntypedFormBuilder);

  private readonly value = controlValue<Record<string, string>>(() => this.formControl);
  private written?: Record<string, string>;

  /**
   * Form group for the themes editor, rebuilt when the value is set from outside the editor.
   */
  readonly group = linkedSignal<Record<string, string> | undefined, UntypedFormGroup>({
    source: this.value,
    computation: (value, previous) => {
      if (previous && this.written && value === this.written) return previous.value;
      this.written = undefined;
      return this.fb.group({ themes: themesForm(this.fb, value || {}) });
    },
  });

  constructor() {
    super();
    toObservable(this.group).pipe(
      switchMap(group => group.valueChanges),
      takeUntilDestroyed(),
    ).subscribe(value => {
      if (this.formControl.disabled) return;
      this.written = { ...value.themes };
      this.formControl.setValue(this.written);
      this.formControl.markAsDirty();
    });
  }
}
