import { Component, computed, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { FieldType, FieldTypeConfig, FormlyAttributes } from '@ngx-formly/core';
import { getMailbox } from '../mods/mailbox';
import { Store } from '../store/store';
import { controlValue } from '../util/form';

/**
 * Checkbox to enable modmail, with a link to the inbox of the Ext being edited.
 */
@Component({
  selector: 'formly-field-modmail',
  host: { 'class': 'block-form modmail-field' },
  template: `
    <input type="checkbox" [formControl]="formControl" [formlyAttributes]="field">
    @if (inbox(); as inbox) {
      <a class="tag modmail-inbox" [routerLink]="['/tag', inbox]">{{ inbox }}</a>
    }
  `,
  styles: `
    :host {
      gap: 8px;
    }
  `,
  imports: [ReactiveFormsModule, FormlyAttributes, RouterLink],
})
export class FormlyFieldModmail extends FieldType<FieldTypeConfig> {
  private store = inject(Store);

  /**
   * Tag of the Ext being edited, if the form is part of an Ext form.
   */
  private readonly tag = controlValue<string>(() => this.form?.parent?.get('tag'));

  readonly inbox = computed(() => {
    const tag = this.tag();
    return tag ? getMailbox(tag, this.store.account.origin()) : undefined;
  });
}
