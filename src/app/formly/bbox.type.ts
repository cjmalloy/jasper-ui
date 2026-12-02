import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FieldType, FieldTypeConfig } from '@ngx-formly/core';
import { controlValue } from '../util/form';
import { isLonLat } from '../util/geo';
import { BboxMapComponent } from './bbox-map.component';

/**
 * GeoJSON bounding box: [west, south, east, north]
 * or [west, south, minZ, east, north, maxZ] (altitudes are preserved)
 */
@Component({
  selector: 'formly-field-bbox',
  host: { 'class': 'field bbox-field' },
  template: `
    <div class="bbox-input">
      @if (showMap()) {
        @defer (on immediate) {
          <app-bbox-map [value]="box()" (changed)="setBox($event)" />
        } @placeholder {
          <div class="map-placeholder"></div>
        }
      }
      <div class="form-array">
        @for (side of sides; track side.index) {
          <input type="number"
                 class="grow bbox-{{ side.name }}"
                 step="any"
                 [min]="side.min"
                 [max]="side.max"
                 [placeholder]="side.label"
                 [attr.aria-label]="side.label"
                 [id]="side.index ? field.id + '-' + side.name : field.id"
                 [value]="value(side.index)"
                 [disabled]="formControl.disabled"
                 (input)="set(side.index, $any($event.target).value)">
        }
        <button type="button"
                class="bbox-map-toggle"
                title="Pick bounds on map"
                i18n-title
                aria-label="Pick bounds on map"
                i18n-aria-label
                [class.toggled]="showMap()"
                [attr.aria-pressed]="showMap()"
                [disabled]="formControl.disabled"
                (click)="showMap.set(!showMap())"
                i18n>🗺️</button>
      </div>
    </div>
  `,
  styles: `
    .bbox-input {
      display: flex;
      flex-direction: column;
      flex-grow: 1;
      min-width: 0;
    }
    .form-array {
      min-width: 0;
    }
    // Reserve the map height and bottom margin while the map loads
    .map-placeholder {
      height: 300px;
      margin-bottom: 4px;
      @media (max-width: 740px) {
        margin-bottom: 28px;
      }
    }
    input {
      min-width: 0;
      width: 80px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, BboxMapComponent],
})
export class FormlyFieldBbox extends FieldType<FieldTypeConfig> {

  sides = [
    { index: 0, name: 'west', label: $localize`West`, min: -180, max: 180 },
    { index: 1, name: 'south', label: $localize`South`, min: -90, max: 90 },
    { index: 2, name: 'east', label: $localize`East`, min: -180, max: 180 },
    { index: 3, name: 'north', label: $localize`North`, min: -90, max: 90 },
  ];

  readonly showMap = signal(false);
  private readonly controlValue = controlValue<(number | null)[]>(() => this.formControl);

  get is3d() {
    return this.formControl.value?.length === 6;
  }

  pos(index: number) {
    return this.is3d && index >= 2 ? index + 1 : index;
  }

  private blank = new Set<number>();
  private saved?: (number | null)[];

  private blanks() {
    if (this.formControl.value !== this.saved) {
      this.blank.clear();
      this.saved = this.formControl.value;
    }
    return this.blank;
  }

  value(index: number) {
    if (this.blanks().has(index)) return '';
    return this.formControl.value?.[this.pos(index)] ?? '';
  }

  /**
   * The 2D box shown on the map, if valid.
   */
  readonly box = computed(() => {
    const v = this.controlValue();
    if (!Array.isArray(v) || v.length !== 4 && v.length !== 6) return undefined;
    const box = this.sides.map(side => v[v.length === 6 && side.index >= 2 ? side.index + 1 : side.index]);
    if (!isLonLat(box.slice(0, 2)) || !isLonLat(box.slice(2))) return undefined;
    const [w, s, e, n] = box as number[];
    if (w >= e || s >= n) return undefined;
    return box as number[];
  });

  setBox(box: number[]) {
    if (this.formControl.disabled) return;
    const v = this.formControl.value;
    this.blank.clear();
    this.saved = this.is3d ? [box[0], box[1], v[2], box[2], box[3], v[5]] : box;
    this.formControl.setValue(this.saved);
    this.formControl.markAsDirty();
  }

  set(index: number, value: string) {
    const blank = this.blanks();
    const length = this.is3d ? 6 : 4;
    const bbox: (number | null)[] = Array.from({ length }, (_, i) => this.formControl.value?.[i] ?? null);
    for (const side of this.sides) {
      if (bbox[this.pos(side.index)] === null) blank.add(side.index);
    }
    const n = parseFloat(value);
    bbox[this.pos(index)] = isNaN(n) ? null : n;
    if (isNaN(n)) {
      blank.add(index);
    } else {
      blank.delete(index);
    }
    this.saved = blank.size === this.sides.length ? undefined : bbox.map(b => b ?? 0);
    this.formControl.setValue(this.saved);
    this.formControl.markAsDirty();
  }
}
