import { afterNextRender, Component, DestroyRef, inject, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FieldType, FieldTypeConfig, FormlyAttributes, FormlyConfig } from '@ngx-formly/core';
import { debounce, defer, uniqBy } from 'lodash-es';
import { forkJoin, map, Observable, of, Subscription, switchMap } from 'rxjs';
import { v4 as uuid } from 'uuid';
import { Config } from '../model/tag';
import { AdminService } from '../service/admin.service';
import { ExtService } from '../service/api/ext.service';
import { ConfigService } from '../service/config.service';
import { EditorService } from '../service/editor.service';
import { Store } from '../store/store';
import { getErrorMessage } from './errors';
import { prefix } from '../util/tag';

@Component({
  selector: 'formly-field-tag-input',
  host: { 'class': 'field tag-field' },
  template: `
    <div class="form-array skip-margin">
      <input class="preview grow"
             type="text"
             [value]="preview()"
             [title]="previewTitle()"
             [style.display]="preview() ? 'block' : 'none'"
             (focus)="clickPreview(input)">
      <datalist [id]="listId">
        @for (o of autocomplete(); track o.value) {
          <option [value]="o.value">{{ o.label }}</option>
        }
      </datalist>
      <input #input
             class="grow"
             type="text"
             [value]="noPrefix"
             [disabled]="formControl.disabled"
             inputmode="email"
             enterkeyhint="enter"
             autocorrect="off"
             autocapitalize="none"
             [attr.list]="listId"
             [class.hidden-without-removing]="preview()"
             (input)="onInput(input.value)"
             (blur)="blur(input)"
             (focusin)="edit(input)"
             (focus)="edit(input)"
             (focusout)="getPreview(input.value)"
             [formlyAttributes]="field"
             [class.is-invalid]="showError">
    </div>
  `,
  imports: [
    ReactiveFormsModule,
    FormlyAttributes,
  ],
})
export class FormlyFieldTagInput extends FieldType<FieldTypeConfig> {
  private configs = inject(ConfigService);
  private config = inject(FormlyConfig);
  private admin = inject(AdminService);
  private editor = inject(EditorService);
  private exts = inject(ExtService);
  store = inject(Store);


  listId = 'list-' + uuid();
  readonly preview = signal('');
  readonly previewTitle = signal('');
  readonly editing = signal(false);
  readonly autocomplete = signal<{ value: string, label: string }[]>([]);

  private showedError = false;
  private previewing?: Subscription;
  private searching?: Subscription;
  private formChanges?: Subscription;

  private readonly initializeView = afterNextRender(() => {
    if (this.model) this.getPreview(this.model[this.key as any]);
    this.formChanges?.unsubscribe();
    this.formChanges = this.formControl.valueChanges.subscribe(value => {
      if (!this.editing() && value) {
        this.getPreview(value);
      } else {
        this.preview.set('');
      }
    });
  });

  private readonly destroyCleanup = inject(DestroyRef).onDestroy(() => {
    this.previewing?.unsubscribe();
    this.searching?.unsubscribe();
    this.formChanges?.unsubscribe();
  });

  get noPrefix() {
    return this.formControl.value?.substring(this.props.prefix?.length || 0) || '';
  }

  validate(input: HTMLInputElement) {
    if (this.showError) {
      input.setCustomValidity(getErrorMessage(this.field, this.config));
      input.reportValidity();
    }
  }

  onInput(value: string) {
    const full = prefix(this.props.prefix, value);
    this.formControl.setValue(full);
    this.search(full);
  }

  blur(input: HTMLInputElement) {
    const full = prefix(this.props.prefix, input.value);
    this.formControl.setValue(full);
    this.editing.set(false);
    if (this.showError && !this.showedError) {
      this.showedError = true;
      defer(() => this.validate(input));
    } else {
      this.showedError = false;
      this.getPreview(full);
    }
  }

  getPreview(value: string) {
    if (!value) return;
    if (this.showError) return;
    this.previewing?.unsubscribe();
    this.previewing = this.preview$(value).subscribe((x?: { name?: string, tag: string }) => {
      let preview = x?.name || x?.tag || '';
      if ((this.field.type === 'selector' || this.field.type === 'tagOriginSelector') && value.includes('@')) {
        const originIndex = value.indexOf('@');
        preview = ((preview || value.substring(0, originIndex)) + ' ' + value.substring(originIndex)).trim();
      }
      this.preview.set(preview);
      this.previewTitle.set(value);
    });
  }

  preview$(value: string): Observable<{ name?: string, tag: string } | undefined> {
    return this.editor.getTagPreview(
      value,
      this.field.props.origin || this.store.account.origin(),
      false,
      this.field.type !== 'plugin',
      this.field.type !== 'template');
  }

  edit(input: HTMLInputElement) {
    this.editing.set(true);
    this.preview.set('');
    input.focus();
  }

  clickPreview(input: HTMLInputElement) {
    if (this.store.hotkey()) {
      this.configs.tag(prefix(this.props.prefix, input.value));
    } else {
      this.edit(input);
    }
  }

  search = debounce((value: string) => {
    const parent = this.formControl.parent?.value;
    const siblings = (Array.isArray(parent) ? parent as string[] : []).filter(t => t && t !== this.formControl.value);
    const derank = (xs: { value: string, label: string }[]) =>
      [...xs.filter(x => !siblings.includes(x.value)), ...xs.filter(x => siblings.includes(x.value))];
    const toEntry = (p: Config) => ({ value: p.tag, label: p.name || p.tag });
    const getPlugins = (text: string, size = 5) => this.admin.searchPlugins(text).slice(0, size).map(toEntry);
    const getTemplates = (text: string, size = 5) => this.admin.searchTemplates(text).slice(0, size).map(toEntry);
    if (this.field.type === 'plugin') {
      this.autocomplete.set(derank(getPlugins(value)));
    } else if (this.field.type === 'template') {
      this.autocomplete.set(derank(getTemplates(value)));
    } else {
      this.searching?.unsubscribe();
      this.searching = this.exts.page({
        query: this.props.prefix || '',
        search: value,
        sort: ['origin:len', 'tag:len'],
        size: 5,
      }).pipe(
        switchMap(page => page.page.totalElements ? forkJoin(page.content.map(x => this.preview$(x.tag + x.origin))) : of([])),
        map(xs => xs.filter(x => !!x) as { name?: string, tag: string }[]),
      ).subscribe(xs => {
        const autocomplete = xs.map(x => ({ value: x.tag, label: x.name || x.tag }));
        if (autocomplete.length < 5) autocomplete.push(...getPlugins(value, 5 - autocomplete.length));
        if (autocomplete.length < 5) autocomplete.push(...getTemplates(value, 5 - autocomplete.length));
        this.autocomplete.set(derank(uniqBy(autocomplete, 'value')));
      });
    }
  }, 400);
}
