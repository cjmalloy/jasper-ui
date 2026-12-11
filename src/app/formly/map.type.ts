import { Component, inject, linkedSignal } from '@angular/core';
import { FieldType, FieldTypeConfig, FormlyConfig, FormlyFieldProps } from '@ngx-formly/core';
import { controlValue } from '../util/form';
import { getErrorMessage } from './errors';

export interface MapProps extends FormlyFieldProps {
  addText?: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}

export interface MapRow {
  key: string;
  value: number | null;
}

export function mapRows(value: Record<string, number> | null | undefined): MapRow[] {
  return Object.entries(value || {}).map(([key, value]) => ({ key, value }));
}

/**
 * Rows without a value are still being edited and are left out.
 * If a key is repeated the last row wins.
 */
export function rowsMap(rows: MapRow[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const row of rows) {
    if (row.value === null || isNaN(row.value)) continue;
    result[row.key] = row.value;
  }
  return result;
}

/**
 * Editor for an object of integers, such as a map of selectors to limits.
 */
@Component({
  selector: 'formly-field-map',
  host: { 'class': 'field map-field' },
  template: `
    <div class="form-group map">
      <button type="button" class="map-add" (click)="add()">{{ props.addText }}</button>
      @for (row of rows(); track $index; let i = $index) {
        <div class="map-row">
          <input class="map-key grow"
                 type="text"
                 autocorrect="off"
                 autocapitalize="none"
                 [id]="i ? field.id + '-key-' + i : field.id"
                 aria-label="Key"
                 i18n-aria-label
                 [value]="row.key"
                 [placeholder]="props.keyPlaceholder || ''"
                 (input)="setKey(i, $any($event.target).value)"
                 (blur)="validate($any($event.target))">
          <input class="map-value"
                 type="number"
                 step="1"
                 [id]="field.id + '-value-' + i"
                 aria-label="Value"
                 i18n-aria-label
                 [value]="row.value ?? ''"
                 [placeholder]="props.valuePlaceholder || ''"
                 (input)="setValue(i, $any($event.target).value)"
                 (blur)="validate($any($event.target))">
          <button type="button"
                  class="map-remove"
                  title="Remove entry"
                  i18n-title
                  aria-label="Remove entry"
                  i18n-aria-label
                  (click)="remove(i)"
                  i18n>&ndash;</button>
        </div>
      }
    </div>
  `,
  styles: `
    .map-row {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .map-key {
      min-width: 0;
    }
    .map-value {
      width: 80px;
      min-width: 80px;
    }
    .map-remove {
      width: 32px;
      min-width: 32px;
      min-height: 24px !important;
    }
  `,
})
export class FormlyFieldMap extends FieldType<FieldTypeConfig<MapProps>> {
  private config = inject(FormlyConfig);

  private readonly value = controlValue<Record<string, number>>(() => this.formControl);
  private written?: Record<string, number>;

  readonly rows = linkedSignal<Record<string, number> | undefined, MapRow[]>({
    source: this.value,
    computation: (value, previous) => {
      if (previous && value === this.written) return previous.value;
      return mapRows(value);
    },
  });

  add() {
    this.rows.update(rows => [...rows, { key: '', value: null }]);
  }

  remove(index: number) {
    this.rows.update(rows => rows.filter((_, i) => i !== index));
    this.write();
  }

  setKey(index: number, key: string) {
    this.rows.update(rows => rows.map((r, i) => i === index ? { ...r, key: key.trim() } : r));
    this.write();
  }

  setValue(index: number, value: string) {
    const parsed = value.trim() === '' ? null : Number(value);
    this.rows.update(rows => rows.map((r, i) => i === index ? { ...r, value: parsed } : r));
    this.write();
  }

  validate(input: HTMLInputElement) {
    input.setCustomValidity(this.formControl.invalid ? getErrorMessage(this.field, this.config) : '');
    input.reportValidity();
  }

  private write() {
    this.written = rowsMap(this.rows());
    this.formControl.setValue(this.written);
    this.formControl.markAsDirty();
  }
}
