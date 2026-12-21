import { Component, computed, inject } from '@angular/core';
import { FieldType, FieldTypeConfig, FormlyFieldProps } from '@ngx-formly/core';
import { DateTime } from 'luxon';
import { RelativeDateComponent } from '../component/relative-date/relative-date.component';
import { ValueFilterComponent } from '../component/value-filter/value-filter.component';
import { AdminService } from '../service/admin.service';
import { Store } from '../store/store';
import { controlValue } from '../util/form';
import { builtinFilter, convertFilter, FilterItem, negatable, parseValueFilter, switchFilter, toggle, UrlFilter } from '../util/query';

/**
 * Date filters, with the current time as the starting date.
 */
export function dateFilters(): FilterItem[] {
  const now = DateTime.now().toISO();
  return [
    { filter: `modified/before/${now}`, label: $localize`🕓️ modified before` },
    { filter: `modified/after/${now}`, label: $localize`🕓️ modified after` },
    { filter: `response/before/${now}`, label: $localize`🧵️ response before` },
    { filter: `response/after/${now}`, label: $localize`🧵️ response after` },
    { filter: `published/before/${now}`, label: $localize`📅️ published before` },
    { filter: `published/after/${now}`, label: $localize`📅️ published after` },
    { filter: `created/before/${now}`, label: $localize`✨️ created before` },
    { filter: `created/after/${now}`, label: $localize`✨️ created after` },
  ];
}

export function filterIsDate(filter: UrlFilter) {
  return /^(modified|response|published|created)\/(before|after)\//.test(filter);
}

export function filterDateValue(filter: UrlFilter) {
  return filter.substring(filter.lastIndexOf('/') + 1);
}

/**
 * Editor for a list of Ref filters, such as the default filter of a tag page.
 * Value filters find their range in the tag of the Ext being edited.
 */
@Component({
  selector: 'formly-field-filters',
  host: { 'class': 'field filters-field' },
  template: `
    <div class="default-filter bubble">
      <select class="default-filter-create"
              [id]="field.id"
              [disabled]="formControl.disabled"
              (input)="addFilter($any($event.target))">
        <option i18n>+ Add filter</option>
        @for (opt of allFilters(); track opt) {
          <option [value]="opt.filter">{{ opt.label || opt.filter }}</option>
        }
      </select>
      @for (filter of value(); track $index; let i = $index) {
        <div class="default-filter-row">
          <span class="controls">
            <select [id]="field.id + '-' + i"
                    [disabled]="formControl.disabled"
                    (input)="setFilter(i, switchFilter(filter, $any($event.target).value))">
              @if (!hasFilterOption(filter)) {
                <option [value]="filter" selected>{{ filterOptionLabel(filter) }}</option>
              }
              @for (opt of allFilters(); track opt) {
                <option [value]="opt.filter" [selected]="opt.filter === filterOption(filter)">{{ opt.label || opt.filter }}</option>
              }
            </select>
            @if (negatable(filter)) {
              <button class="default-filter-negate" type="button" [disabled]="formControl.disabled" (click)="toggleFilter(i)">{{ store.account.querySymbol('!') }}</button>
            }
            <button type="button" [disabled]="formControl.disabled" (click)="removeFilter(i)" i18n>&ndash;</button>
          </span>
          <fieldset [disabled]="formControl.disabled">
            @if (filterIsDate(filter)) {
              <app-relative-date class="default-filter-date-range"
                                 [value]="filterDateValue(filter)"
                                 (changed)="setFilterDatePreset(i, filter, $event)" />
            } @else if (parseValueFilter(filter)) {
              <app-value-filter [filter]="filter" [query]="tag() || ''" (changed)="setFilterValue(i, filter, $event)" />
            }
          </fieldset>
        </div>
      }
    </div>
  `,
  styles: `
    .default-filter {
      display: flex;
      flex-direction: column;
      gap: 8px;

      > select,
      .controls {
        width: 100%;
      }

      .controls select {
        flex: 1;
      }
    }

    .default-filter-row {
      display: flex;
      flex-direction: column;
      gap: 8px;

      > fieldset {
        display: contents;
      }
    }
  `,
  imports: [
    RelativeDateComponent,
    ValueFilterComponent,
  ],
})
export class FormlyFieldFilters extends FieldType<FieldTypeConfig<FormlyFieldProps>> {
  private admin = inject(AdminService);
  store = inject(Store);

  private readonly dateFilters = dateFilters();
  readonly allFilters = computed<FilterItem[]>(() => [
    ...this.dateFilters,
    ...this.admin.filters().filter(f => !builtinFilter(f)).map(convertFilter),
  ]);
  readonly value = controlValue<UrlFilter[] | undefined>(() => this.formControl);
  /**
   * Tag of the Ext being edited, if the form is part of an Ext form.
   */
  readonly tag = controlValue<string>(() => this.form?.parent?.get('tag'));

  readonly negatable = negatable;
  readonly parseValueFilter = parseValueFilter;
  readonly switchFilter = switchFilter;
  readonly filterIsDate = filterIsDate;
  readonly filterDateValue = filterDateValue;

  private get filters(): UrlFilter[] {
    return [...this.formControl.value || []];
  }

  private edit(value: UrlFilter[]) {
    if (this.formControl.disabled) return;
    this.formControl.setValue(value);
    this.formControl.markAsDirty();
  }

  addFilter(select: HTMLSelectElement) {
    const value = select.value as UrlFilter;
    select.selectedIndex = 0;
    if (!value || select.options[0]?.value === value) return;
    this.edit([...this.filters, value]);
  }

  setFilter(index: number, value: UrlFilter) {
    const filters = this.filters;
    filters[index] = value;
    this.edit(filters);
  }

  removeFilter(index: number) {
    const filters = this.filters;
    filters.splice(index, 1);
    this.edit(filters);
  }

  toggleFilter(index: number) {
    const filters = this.filters;
    filters[index] = toggle(filters[index])!;
    this.edit(filters);
  }

  filterOption(filter: UrlFilter) {
    const v = parseValueFilter(filter);
    if (!v && !filterIsDate(filter)) return filter;
    const prefix = v ? `${v.column}/${v.dir}/` : filter.substring(0, filter.lastIndexOf('/') + 1);
    return this.allFilters().find(option => option.filter.startsWith(prefix))?.filter || filter;
  }

  filterOptionLabel(filter: UrlFilter) {
    const option = negatable(filter) && this.allFilters().find(item => item.filter === toggle(filter));
    return option ? this.store.account.querySymbol('!') + (option.label || option.filter) : filter;
  }

  hasFilterOption(filter: UrlFilter) {
    const selected = this.filterOption(filter);
    return this.allFilters().some(option => option.filter === selected);
  }

  setFilterValue(index: number, filter: UrlFilter, value: string) {
    const v = parseValueFilter(filter);
    if (v) this.setFilter(index, `${v.column}/${v.dir}/${value}` as UrlFilter);
  }

  setFilterDatePreset(index: number, filter: UrlFilter, preset: string) {
    this.setFilter(index, (filter.substring(0, filter.lastIndexOf('/') + 1) + preset) as UrlFilter);
  }
}
