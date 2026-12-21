import { Component, ElementRef, inject, input, output, signal } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { FormlyFieldConfig, FormlyForm } from '@ngx-formly/core';
import { v4 as uuid } from 'uuid';
import { wikiUriFormat } from '../../../mods/org/wiki';
import { AdminService } from '../../../service/admin.service';
import { clearCustomValidityOnEdit } from '../../../util/form';
import { QUERY_REGEX, URI_REGEX } from '../../../util/format';

/** Query links may be written as tag URLs. */
const QUERY_PREFIX = /^(tag:\/|\/tag\/)/;

export type LinkTab = 'url' | 'query' | 'wiki';

/** Image alt text for embeds: inline, ref card or toggle. See docs/MARKDOWN.md */
export type EmbedStyle = '' | '=' | '+';

export interface LinkInsert {
  /** URL, /tag/ query or wiki page title. */
  href: string;
  text?: string;
  /** Embeds are written as images with this alt text. */
  embed?: EmbedStyle;
  /** Wiki links are written as [[Page title]], or ![[Page title]] if embedded inline. */
  wiki?: boolean;
}

/**
 * Insert link popup for the WYSIWYG editor, mounted as a custom Toast UI popup body.
 * Uses the same ref and bookmark inputs as the rest of the app, with autocomplete.
 */
@Component({
  selector: 'app-wysiwyg-link',
  templateUrl: './wysiwyg-link.component.html',
  imports: [ReactiveFormsModule, FormlyForm],
  host: {
    'class': 'wysiwyg-link',
    'role': 'form',
    '[attr.aria-label]': 'label',
    '(keydown.enter)': 'enter($event)',
    '(keydown.escape)': 'escape($event)',
  },
})
export class WysiwygLinkComponent {
  private el = inject<ElementRef<HTMLElement>>(ElementRef);
  private admin = inject(AdminService);

  /** Show the wiki tab, if the wiki mod is installed. */
  readonly wiki = input(false);
  readonly insert = output<LinkInsert>();
  readonly cancel = output<void>();

  readonly label = $localize`Insert link`;
  readonly id = 'wysiwyg-link-' + uuid();
  readonly tab = signal<LinkTab>('url');
  readonly embed = signal(false);
  readonly embedStyle = signal<EmbedStyle>('');

  // Markdown links may also be relative, such as /tag/science
  readonly url = this.target('url', 'ref', value => URI_REGEX.test(value) || /^[/#?.]/.test(value),
    $localize`Must be a valid URI (see RFC 3986) or start with /`);
  readonly query = this.target('query', 'bookmark', value => {
    const query = value.trim().replace(QUERY_PREFIX, '').split('?')[0];
    return !query || QUERY_REGEX.test(query);
  });
  readonly title = new FormControl('', { nonNullable: true });
  readonly text = new FormControl('', { nonNullable: true });

  /** Called each time the popup opens. */
  reset(text = '') {
    this.url.form.reset();
    this.query.form.reset();
    this.title.reset();
    this.text.setValue(text);
    this.embed.set(false);
    this.embedStyle.set('');
    this.setTab('url');
  }

  setTab(tab: LinkTab) {
    this.tab.set(tab);
    // Wait for the tab to render
    setTimeout(() => this.el.nativeElement.querySelector<HTMLInputElement>('.wysiwyg-link-target input:not(.preview)')?.focus());
  }

  escape(event: Event) {
    // Don't also exit fullscreen
    event.preventDefault();
    event.stopPropagation();
    this.cancel.emit();
  }

  enter(event: Event) {
    const target = event.target as HTMLElement;
    if (target.tagName === 'BUTTON' || target.tagName === 'SELECT') return;
    event.preventDefault();
    this.submit();
  }

  submit() {
    const tab = this.tab();
    const target = tab === 'url' ? this.url : tab === 'query' ? this.query : undefined;
    target?.form.markAllAsTouched();
    if (target?.form.invalid) return;
    let href = '';
    if (tab === 'url') {
      href = target!.form.value.url?.trim() || '';
    } else if (tab === 'query') {
      const query = target!.form.value.query?.trim().replace(QUERY_PREFIX, '');
      if (query) href = '/tag/' + query;
    } else {
      href = this.title.value.replace(/[[\]\n]/g, '').trim();
    }
    if (!href) {
      if (tab === 'wiki') {
        this.title.markAsTouched();
      } else {
        this.required();
      }
      return;
    }
    const embed = this.embed() ? this.embedStyle() : undefined;
    if (tab === 'wiki' && embed) {
      // Wiki syntax has no cards or toggles, so link to the wiki page
      href = wikiUriFormat(href, this.admin.getWikiPrefix());
      this.insert.emit({ href, embed });
      return;
    }
    this.insert.emit({
      href,
      text: embed !== undefined || tab === 'wiki' ? undefined : this.text.value.trim() || undefined,
      embed,
      wiki: tab === 'wiki',
    });
  }

  /** Only report a missing target when submitting. */
  private required() {
    const input = this.el.nativeElement.querySelector<HTMLInputElement>('.wysiwyg-link-target input:not(.preview)');
    if (!input) return;
    input.focus();
    input.setCustomValidity($localize`This field is required`);
    input.reportValidity();
    clearCustomValidityOnEdit(input);
  }

  private target(key: string, type: string, valid: (value: string) => boolean, message?: string) {
    return {
      form: new FormGroup<any>({}),
      model: {} as Record<string, string>,
      fields: [{
        key,
        type,
        // Not marked required, since the field types report that on every blur
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || valid(c.value),
            ...(message ? { message } : {}),
          },
        },
      }] as FormlyFieldConfig[],
    };
  }
}
