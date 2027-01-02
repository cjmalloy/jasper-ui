import { CDK_DROP_LIST_GROUP, CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, computed, inject } from '@angular/core';
import { FieldType, FieldTypeConfig, FormlyFieldProps } from '@ngx-formly/core';
import { AdminService } from '../service/admin.service';
import { controlState, controlValue } from '../util/form';
import { convertSort, defaultDesc } from '../util/query';

export function sortCol(sort: string) {
  if (!sort.includes(',')) return sort;
  return sort.split(',')[0];
}

export function sortDir(sort: string) {
  if (!sort.includes(',')) return defaultDesc(sort) ? 'DESC' : 'ASC';
  return sort.split(',')[1].toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
}

/**
 * Editor for a list of Ref sorts, such as the default sort of a tag page.
 */
@Component({
  selector: 'formly-field-sorts',
  host: { 'class': 'field sorts-field' },
  viewProviders: [{ provide: CDK_DROP_LIST_GROUP, useValue: null }],
  imports: [CdkDropList, CdkDrag, CdkDragHandle],
  template: `
    <div class="default-sort bubble">
      <select class="default-sort-create"
              [id]="field.id"
              [disabled]="disabled()"
              (input)="addSort($any($event.target))">
        <option i18n>+ Add sort</option>
        @for (opt of allSorts(); track opt) {
          <option [value]="opt.value">{{ opt.label || opt.value }}</option>
        }
      </select>
      <div class="default-sort-items" cdkDropList (cdkDropListDropped)="dropSort($event)">
        @for (sort of value(); track $index; let i = $index) {
          <span class="controls default-sort-row" cdkDrag cdkDragLockAxis="y" [cdkDragDisabled]="disabled() || !reorderable()">
            @if (!disabled() && reorderable()) {
              <span class="sort-drag-handle" cdkDragHandle i18n-title title="Drag to reorder sorts">⠿</span>
            }
            <select [id]="field.id + '-' + i"
                    [disabled]="disabled()"
                    (input)="setSortCol(i, $any($event.target).value)">
              @for (opt of allSorts(); track opt) {
                <option [value]="opt.value" [selected]="opt.value === sortCol(sort)">{{ opt.label || opt.value }}</option>
              }
            </select>
            @if (sortDir(sort) === "DESC") {
              <button type="button" [disabled]="disabled()" (click)="setSortDir(i, 'ASC')" i18n-title title="Descending" i18n>🔽️</button>
            } @else {
              <button type="button" [disabled]="disabled()" (click)="setSortDir(i, 'DESC')" i18n-title title="Ascending" i18n>🔼️</button>
            }
            <button type="button" [disabled]="disabled()" (click)="removeSort(i)" i18n>&ndash;</button>
          </span>
        }
      </div>
    </div>
  `,
  styles: `
    .default-sort,
    .default-sort-items {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .default-sort {
      > select,
      .controls {
        width: 100%;
      }

      .default-sort-items:empty {
        display: none;
      }

      .controls select {
        flex: 1;
      }
    }
  `,
})
export class FormlyFieldSorts extends FieldType<FieldTypeConfig<FormlyFieldProps>> {
  private admin = inject(AdminService);

  readonly allSorts = computed(() => this.admin.refSorts().map(convertSort));
  readonly value = controlValue<string[] | undefined>(() => this.formControl);
  readonly disabled = controlState(() => this.formControl, control => control.disabled);
  readonly reorderable = computed(() => (this.value()?.length ?? 0) > 1);

  readonly sortCol = sortCol;
  readonly sortDir = sortDir;

  private get sorts(): string[] {
    return [...this.formControl.value || []];
  }

  private edit(value: string[]) {
    this.formControl.setValue(value);
    this.formControl.markAsDirty();
  }

  addSort(select: HTMLSelectElement) {
    const value = select.value;
    select.selectedIndex = 0;
    if (!value || select.options[0]?.value === value) return;
    this.edit([...this.sorts, value + ',' + (defaultDesc(value) ? 'DESC' : 'ASC')]);
  }

  setSortCol(index: number, value: string) {
    const sorts = this.sorts;
    sorts[index] = value + ',' + sortDir(value);
    this.edit(sorts);
  }

  setSortDir(index: number, value: string) {
    const sorts = this.sorts;
    sorts[index] = sortCol(sorts[index]) + ',' + value;
    this.edit(sorts);
  }

  removeSort(index: number) {
    const sorts = this.sorts;
    sorts.splice(index, 1);
    this.edit(sorts);
  }

  dropSort({ previousIndex, currentIndex, isPointerOverContainer }: CdkDragDrop<unknown>) {
    if (!isPointerOverContainer || previousIndex === currentIndex || this.formControl.disabled) return;
    const sorts = this.sorts;
    moveItemInArray(sorts, previousIndex, currentIndex);
    this.edit(sorts);
  }
}
