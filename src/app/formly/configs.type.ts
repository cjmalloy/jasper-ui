import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { FieldType, FieldTypeConfig, FormlyFieldProps } from '@ngx-formly/core';
import { isEqual, omit } from 'lodash-es';
import { BUILTIN_ACTIONS } from '../model/tag';
import { AdminService } from '../service/admin.service';
import { controlState, controlValue } from '../util/form';

export type ConfigsKind = 'sorts' | 'filters' | 'actions';

interface ConfigsProps extends FormlyFieldProps {
  /**
   * Which mod config list is edited.
   */
  configs?: ConfigsKind;
}

interface Option {
  value: string;
  label: string;
}

interface KindOption extends Option {
  /**
   * Values to pick from, instead of typing.
   */
  values?: Option[];
  /**
   * The kind has no value, it is set to true.
   */
  flag?: boolean;
  /**
   * Grouped items of this kind do not belong to a mod.
   */
  noMod?: boolean;
}

interface ConfigField {
  key: string;
  label: string;
  type?: 'text' | 'select' | 'checkbox';
  options?: Option[];
  /**
   * Only show for these kinds.
   */
  kinds?: string[];
  required?: boolean;
  /**
   * id: identifies the item, shown next to the kind.
   * options: changes what the item does.
   * display: how the item is shown. Defaults to display.
   */
  section?: 'id' | 'options' | 'display';
  placeholder?: string;
  title?: string;
}

/**
 * A list item. Grouped lists (actions) also have the tag of the mod.
 */
export interface ConfigRow {
  mod?: string;
  item: any;
}

interface ConfigsSpec {
  /**
   * Keys of which exactly one is set, such as the query of a filter.
   */
  kinds?: KindOption[];
  fields: ConfigField[];
  /**
   * Items are grouped by mod tag: { [tag]: item[] }.
   */
  grouped?: boolean;
  /**
   * Keys that do not change which item it is, so are ignored when checking
   * for missing server items.
   */
  cosmetic: string[];
  server: (admin: AdminService) => any;
  addText: string;
}

const DATE_OPTIONS = (): Option[] => [
  { value: 'modified', label: $localize`Modified` },
  { value: 'response', label: $localize`Response` },
  { value: 'published', label: $localize`Published` },
  { value: 'created', label: $localize`Created` },
];

const BUILTIN_OPTIONS = (): Option[] => BUILTIN_ACTIONS.map(value => ({ value, label: value }));

const NOT_BUILTIN = ['event', 'tag', 'response', 'emit', 'download'];

const TYPE_OPTIONS = (): Option[] => [
  { value: '', label: $localize`Ref` },
  { value: 'ext', label: $localize`Ext` },
  { value: 'user', label: $localize`User` },
  { value: 'plugin', label: $localize`Plugin` },
  { value: 'template', label: $localize`Template` },
];

export function configsSpec(kind?: ConfigsKind): ConfigsSpec | undefined {
  switch (kind) {
    case 'sorts': return {
      fields: [
        { key: 'sort', label: $localize`Sort`, required: true, section: 'id', placeholder: 'tags->plugin/duration:dur' },
        { key: 'label', label: $localize`Label` },
        { key: 'title', label: $localize`Title` },
      ],
      cosmetic: ['label', 'title'],
      server: admin => admin.serverRefSorts(),
      addText: $localize`+ Add sort`,
    };
    case 'filters': return {
      kinds: [
        { value: 'query', label: $localize`Query` },
        { value: 'scheme', label: $localize`Scheme` },
        { value: 'response', label: $localize`Response` },
        { value: 'user', label: $localize`User Response` },
        { value: 'sources', label: $localize`Sources` },
        { value: 'responses', label: $localize`Responses` },
        { value: 'sort', label: $localize`Sort Column` },
        { value: 'field', label: $localize`Field` },
        { value: 'geo', label: $localize`Geo` },
        { value: 'date', label: $localize`Date`, values: DATE_OPTIONS() },
        { value: 'obsolete', label: $localize`Obsolete`, flag: true },
        { value: 'origins', label: $localize`Origins`, flag: true },
      ],
      fields: [
        { section: 'options', key: 'before', label: $localize`Before`, kinds: ['sort'] },
        { section: 'options', key: 'after', label: $localize`After`, kinds: ['sort'] },
        { section: 'options', key: 'before', label: $localize`Before`, kinds: ['date'], placeholder: $localize`now` },
        { section: 'options', key: 'after', label: $localize`After`, kinds: ['date'], placeholder: $localize`now` },
        { section: 'options', key: 'equals', label: $localize`Equals`, kinds: ['field'] },
        { section: 'options', key: 'bbox', label: $localize`Bounding Box`, kinds: ['geo'] },
        { section: 'options', key: 'near', label: $localize`Near`, kinds: ['geo'] },
        { key: 'label', label: $localize`Label`, kinds: ['query', 'scheme', 'response', 'user', 'sources', 'responses', 'sort', 'field', 'geo', 'date', 'obsolete'] },
        { key: 'group', label: $localize`Group` },
        { key: 'title', label: $localize`Title`, kinds: ['query', 'scheme', 'response', 'user', 'sources', 'responses', 'sort', 'field', 'geo', 'date', 'obsolete'] },
      ],
      cosmetic: ['label', 'title', 'group'],
      server: admin => admin.serverFilters(),
      addText: $localize`+ Add filter`,
    };
    case 'actions': return {
      grouped: true,
      kinds: [
        { value: 'event', label: $localize`Event` },
        { value: 'tag', label: $localize`Tag` },
        { value: 'response', label: $localize`Response` },
        { value: 'emit', label: $localize`Emit` },
        { value: 'download', label: $localize`Download` },
        { value: 'builtin', label: $localize`Built-in`, values: BUILTIN_OPTIONS(), noMod: true },
      ],
      fields: [
        { section: 'options', key: 'type', label: $localize`Show On`, type: 'select', options: TYPE_OPTIONS(), kinds: ['event', 'response', 'emit', 'download'] },
        { key: 'label', label: $localize`Label`, kinds: ['event', 'emit', 'download'] },
        { key: 'labelOn', label: $localize`Label On`, kinds: ['tag', 'response'] },
        { key: 'labelOff', label: $localize`Label Off`, kinds: ['tag', 'response'] },
        { key: 'title', label: $localize`Title`, kinds: NOT_BUILTIN },
        { section: 'options', key: 'confirm', label: $localize`Confirm Message`, kinds: NOT_BUILTIN },
        { section: 'options', key: 'global', label: $localize`Global`, title: $localize`Show on every Ref, not just Refs with the tag of the mod`, type: 'checkbox', kinds: NOT_BUILTIN },
        { section: 'options', key: 'advanced', label: $localize`Advanced`, title: $localize`Show in the advanced actions menu`, type: 'checkbox', kinds: NOT_BUILTIN },
      ],
      cosmetic: ['label', 'labelOn', 'labelOff', 'title', 'confirm'],
      server: admin => admin.serverActions(),
      addText: $localize`+ Add action`,
    };
  }
  return undefined;
}

/**
 * Remove cached keys, such as _parent.
 */
function clean(value: any) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value, (k, v) => k.startsWith('_') ? undefined : v));
}

export function configRows(spec: ConfigsSpec, value: any): ConfigRow[] {
  value = clean(value);
  if (!value) return [];
  if (spec.grouped) {
    return Object.entries(value as Record<string, any[]>)
      .flatMap(([mod, items]) => (items || []).map(item => ({ mod, item })));
  }
  return (value as any[]).map(item => ({ item }));
}

/**
 * Convert rows back to the value. Grouped rows are grouped by mod in the order
 * each mod first appears. Empty lists are unset.
 */
export function configValue(spec: ConfigsSpec, rows: ConfigRow[]): any {
  if (!rows.length) return undefined;
  if (!spec.grouped) return rows.map(r => r.item);
  const result: Record<string, any[]> = {};
  for (const r of rows) (result[r.mod || ''] ||= []).push(r.item);
  return result;
}

export function itemKind(spec: ConfigsSpec, item: any): string | undefined {
  if (!spec.kinds) return undefined;
  return spec.kinds.find(k => k.value in (item || {}))?.value || spec.kinds[0].value;
}

function identity(spec: ConfigsSpec, row: ConfigRow) {
  return [row.mod || '', omit(row.item, spec.cosmetic)];
}

/**
 * Server rows missing from the rows.
 */
export function missingRows(spec: ConfigsSpec, rows: ConfigRow[], server: any): ConfigRow[] {
  const ids = rows.map(r => identity(spec, r));
  return configRows(spec, server).filter(s => !ids.some(id => isEqual(id, identity(spec, s))));
}

/**
 * Every item has the required values set.
 */
export function validConfigs(kind: ConfigsKind | undefined, value: any) {
  const spec = configsSpec(kind);
  if (!spec) return true;
  return configRows(spec, value).every(({ item }) => {
    if (!item || typeof item !== 'object') return false;
    const k = itemKind(spec, item);
    if (k && !item[k]) return false;
    return spec.fields.every(f => !f.required || !!item[f.key]);
  });
}

/**
 * Edit a list of mod configs, such as filters, sorts or actions.
 * An empty list leaves the value unset. Properties without inputs are kept.
 */
@Component({
  selector: 'formly-field-configs',
  host: { 'class': 'field configs-field' },
  template: `
    <div class="configs bubble">
      <span class="controls configs-buttons">
        <button type="button"
                class="configs-add"
                [disabled]="disabled()"
                (click)="add()">{{ spec()?.addText }}</button>
        <button type="button"
                class="configs-add-all"
                [disabled]="disabled() || !missing().length"
                [title]="addAllTitle()"
                (click)="addAll()"
                i18n>+ Add all</button>
      </span>
      @if (!rows().length) {
        <span class="configs-empty" i18n>Using the server defaults.</span>
      }
      <div class="configs-list"
           cdkDropList
           [cdkDropListEnterPredicate]="sameList"
           (cdkDropListDropped)="drop($event)">
        @for (row of rows(); track $index; let i = $index) {
          <fieldset class="configs-row" cdkDrag [disabled]="disabled()">
            <div cdkDragHandle class="drag-handle" i18n-title title="Drag to reorder"></div>
            <div class="configs-head">
              @if (spec()?.kinds; as kinds) {
                <label class="configs-field configs-kind-field">
                  <span class="configs-caption" i18n>Kind</span>
                  <select class="configs-kind"
                          (change)="setKind(i, $any($event.target).value)">
                    @for (k of kinds; track k.value) {
                      <option [value]="k.value" [selected]="k.value === kind(row)">{{ k.label }}</option>
                    }
                  </select>
                </label>
                @let k = kindOption(row);
                @if (k?.values; as values) {
                  <label class="configs-field configs-wide">
                    <span class="configs-caption">{{ k!.label }}</span>
                    <select class="configs-value"
                            required
                            (change)="set(i, kind(row)!, $any($event.target).value)">
                      @if (!row.item?.[kind(row)!]) {
                        <option value="" selected></option>
                      }
                      @for (o of values; track o.value) {
                        <option [value]="o.value" [selected]="o.value === row.item?.[kind(row)!]">{{ o.label }}</option>
                      }
                    </select>
                  </label>
                } @else if (!k?.flag) {
                  <label class="configs-field configs-wide">
                    <span class="configs-caption">{{ k?.label }}</span>
                    <input class="configs-value"
                           required
                           [value]="row.item?.[kind(row)!] || ''"
                           (input)="set(i, kind(row)!, $any($event.target).value)">
                  </label>
                }
              }
              @for (f of fields(row, 'id'); track f.key) {
                <ng-container *ngTemplateOutlet="input; context: { $implicit: f, row, i }" />
              }
            </div>
            <button type="button" class="configs-remove" i18n-title title="Remove" (click)="remove(i)" i18n>&ndash;</button>
            @if (grouped(row) || fields(row, 'options').length) {
              <div class="configs-body configs-options">
                @if (grouped(row)) {
                  <label class="configs-field">
                    <span class="configs-caption" i18n>Mod</span>
                    <input class="configs-mod"
                           [value]="row.mod || ''"
                           [attr.list]="field.id + '-mods'"
                           i18n-placeholder placeholder="(none)"
                           i18n-title title="Tag of the mod this action belongs to"
                           (change)="setMod(i, $any($event.target).value)">
                  </label>
                }
                @for (f of fields(row, 'options'); track f.key) {
                  <ng-container *ngTemplateOutlet="input; context: { $implicit: f, row, i }" />
                }
              </div>
            }
            @if (fields(row, 'display').length) {
              <div class="configs-body configs-display">
                @for (f of fields(row, 'display'); track f.key) {
                  <ng-container *ngTemplateOutlet="input; context: { $implicit: f, row, i }" />
                }
              </div>
            }
          </fieldset>
        }
      </div>
      <ng-template #input let-f let-row="row" let-i="i">
        @switch (f.type) {
          @case ('checkbox') {
            <label class="configs-field configs-checkbox" [class]="'configs-' + f.key" [title]="f.title || ''">
              <input type="checkbox"
                     [checked]="!!row.item?.[f.key]"
                     (change)="set(i, f.key, $any($event.target).checked)">
              <span>{{ f.label }}</span>
            </label>
          }
          @case ('select') {
            <label class="configs-field">
              <span class="configs-caption">{{ f.label }}</span>
              <select [class]="'configs-' + f.key"
                      (change)="set(i, f.key, $any($event.target).value)">
                @for (o of f.options; track o.value) {
                  <option [value]="o.value" [selected]="o.value === (row.item?.[f.key] || '')">{{ o.label }}</option>
                }
              </select>
            </label>
          }
          @default {
            <label class="configs-field" [class.configs-wide]="f.section === 'id'">
              <span class="configs-caption">{{ f.label }}</span>
              <input [class]="'configs-' + f.key"
                     [required]="!!f.required"
                     [value]="row.item?.[f.key] ?? ''"
                     [placeholder]="f.placeholder || ''"
                     [attr.list]="f.key === 'sort' && !spec()?.kinds ? field.id + '-sorts' : null"
                     (input)="set(i, f.key, $any($event.target).value)">
            </label>
          }
        }
      </ng-template>
      <datalist [id]="field.id + '-mods'">
        @for (m of serverMods(); track m) {
          <option [value]="m"></option>
        }
      </datalist>
      <datalist [id]="field.id + '-sorts'">
        @for (s of serverSorts(); track s) {
          <option [value]="s"></option>
        }
      </datalist>
    </div>
  `,
  styles: `
    .configs {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }
    .configs-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
      box-sizing: border-box;
      // Long lists scroll so the advanced section stays under its max height
      max-height: min(360px, 60vh);
      overflow-y: auto;
      overscroll-behavior: contain;
      &:empty {
        display: none;
      }
    }
    .configs-row {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      column-gap: 12px;
      row-gap: 6px;
      align-items: end;
      margin: 0;
      padding: 8px;
      border: 1px solid var(--border);
      border-radius: 4px;
      > .drag-handle {
        grid-row: 1 / span 3;
        align-self: center;
      }
      > .configs-body {
        grid-column: 2 / 4;
      }
    }
    // Like the tag lists, only the handle follows the pointer
    .configs-row.cdk-drag-preview {
      border-color: transparent;
      background: none;
      box-shadow: none;
      cursor: grabbing;
      > :not(.drag-handle) {
        visibility: hidden;
      }
    }
    .configs-row.cdk-drag-placeholder {
      opacity: 0.5;
      > .drag-handle {
        visibility: hidden;
      }
    }
    .configs-list.cdk-drop-list-dragging .configs-row:not(.cdk-drag-placeholder) {
      transition: transform 250ms cubic-bezier(0, 0, 0.2, 1);
    }
    .configs-head {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 8px;
      align-items: flex-end;
      > .configs-field {
        flex: 1 1 8em;
      }
      > .configs-kind-field {
        flex: 0 0 auto;
      }
      > .configs-wide {
        flex: 3 1 12em;
      }
    }
    .configs-body {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(7em, 1fr));
      gap: 6px 8px;
      align-items: end;
    }
    .configs-display {
      padding-top: 6px;
      border-top: 1px dashed var(--border);
    }
    .configs-field {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      input:not([type=checkbox]),
      select {
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
        margin: 0;
      }
    }
    .configs-caption {
      font-size: 0.75em;
      opacity: 0.75;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .configs-checkbox {
      flex-direction: row;
      align-items: center;
      gap: 4px;
      min-height: 2em;
    }
    .configs-empty {
      opacity: 0.7;
    }
  `,
  imports: [
    NgTemplateOutlet,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
  ],
})
export class FormlyFieldConfigs extends FieldType<FieldTypeConfig<ConfigsProps>> {
  private admin = inject(AdminService);

  private readonly value = controlValue(() => this.formControl);
  readonly disabled = controlState(() => this.formControl, c => c.disabled);

  readonly spec = computed(() => configsSpec(this.props.configs));
  readonly rows = computed(() => {
    const spec = this.spec();
    return spec ? configRows(spec, this.value()) : [];
  });
  readonly server = computed(() => this.spec()?.server(this.admin));
  readonly missing = computed(() => {
    const spec = this.spec();
    return spec ? missingRows(spec, this.rows(), this.server()) : [];
  });
  readonly addAllTitle = computed(() => $localize`Add the ${this.missing().length} items from the server that are missing`);
  readonly serverMods = computed(() => this.spec()?.grouped ? Object.keys(this.server() || {}) : []);
  readonly serverSorts = computed(() => this.props.configs === 'sorts' ? (this.server() || []).map((s: any) => s.sort) : []);

  sameList = (drag: CdkDrag, drop: CdkDropList) => drag.dropContainer === drop;

  kind(row: ConfigRow) {
    return itemKind(this.spec()!, row.item);
  }

  kindOption(row: ConfigRow) {
    const k = this.kind(row);
    return this.spec()?.kinds?.find(o => o.value === k);
  }

  grouped(row: ConfigRow) {
    return !!this.spec()?.grouped && !this.kindOption(row)?.noMod;
  }

  fields(row: ConfigRow, section: ConfigField['section']) {
    const k = this.kind(row);
    return this.spec()?.fields.filter(f => (f.section || 'display') === section && (!f.kinds || k && f.kinds.includes(k))) || [];
  }

  private edit(rows: ConfigRow[]) {
    this.formControl.setValue(configValue(this.spec()!, rows));
    this.formControl.markAsDirty();
  }

  private update(i: number, fn: (row: ConfigRow) => void) {
    const rows = this.rows().map(r => ({ ...r, item: { ...r.item } }));
    fn(rows[i]);
    this.edit(rows);
  }

  add() {
    const spec = this.spec()!;
    const item = spec.kinds ? { [spec.kinds[0].value]: '' } : {};
    this.edit([...this.rows(), spec.grouped ? { mod: '', item } : { item }]);
  }

  addAll() {
    const spec = this.spec()!;
    const rows = [...this.rows()];
    for (const m of this.missing()) {
      // Insert grouped items after the last item of the same mod
      let index = rows.length;
      if (spec.grouped) {
        const last = rows.map(r => r.mod || '').lastIndexOf(m.mod || '');
        if (last >= 0) index = last + 1;
      }
      rows.splice(index, 0, m);
    }
    this.edit(rows);
  }

  remove(i: number) {
    const rows = [...this.rows()];
    rows.splice(i, 1);
    this.edit(rows);
  }

  drop(event: CdkDragDrop<any>) {
    const rows = [...this.rows()];
    moveItemInArray(rows, event.previousIndex, event.currentIndex);
    this.edit(rows);
  }

  set(i: number, key: string, value: any) {
    this.update(i, r => {
      if (value === '' || value === false || value === undefined) {
        // Keep the kind key so the kind is not lost while typing
        if (key === itemKind(this.spec()!, r.item)) {
          r.item[key] = '';
        } else {
          delete r.item[key];
        }
      } else {
        r.item[key] = value;
      }
    });
  }

  setMod(i: number, mod: string) {
    this.update(i, r => r.mod = mod);
  }

  setKind(i: number, kind: string) {
    this.update(i, r => {
      const spec = this.spec()!;
      const old = spec.kinds!.find(k => k.value === itemKind(spec, r.item))!;
      const next = spec.kinds!.find(k => k.value === kind)!;
      const value = r.item[old.value] ?? '';
      delete r.item[old.value];
      for (const f of spec.fields) {
        if (f.kinds && !f.kinds.includes(kind) && !spec.fields.some(o => o.key === f.key && o.kinds?.includes(kind))) delete r.item[f.key];
      }
      // Keep typed values when switching between kinds that are typed
      r.item[kind] = next.flag ? true : !old.flag && !old.values && !next.values ? value : '';
      if (next.noMod) r.mod = '';
    });
  }
}
