import { LocationStrategy } from '@angular/common';
import { Component, computed, DestroyRef, effect, inject, linkedSignal, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup } from '@angular/forms';
import { Router } from '@angular/router';
import { FieldType, FieldTypeConfig, FormlyAttributes, FormlyFieldProps } from '@ngx-formly/core';
import flatten from 'css-flatten';
import { uniq } from 'lodash-es';
import { switchMap } from 'rxjs';
import { themesForm, ThemesFormComponent } from '../form/themes/themes.component';
import { AdminService } from '../service/admin.service';
import { getTheme, THEME_PREVIEW_CLASS } from '../service/mod.service';
import { controlValue } from '../util/form';
import { Store } from '../store/store';
import { TAG_REGEX, tagLink } from '../util/format';
import { hasPrefix } from '../util/tag';

interface ThemeProps extends FormlyFieldProps {
  /**
   * Key of the sibling field with custom themes to choose from.
   */
  themes?: string;
}

/**
 * Query params copied to the preview so it logs in the same way in development.
 */
const PREVIEW_PARAMS = ['debug', 'tag', 'anon'];

/**
 * Pick a theme from the installed themes and the custom themes of the sibling themes field.
 */
@Component({
  selector: 'formly-field-theme',
  host: { 'class': 'field theme-field' },
  template: `
    <div class="form-array">
      <select class="grow" [formControl]="formControl" [formlyAttributes]="field">
        <option [ngValue]="undefined" i18n>default</option>
        @for (t of themeValues(); track t) {
          <option [ngValue]="t">{{ t }}</option>
        }
      </select>
      @if (pipSupported) {
        <button type="button"
                class="theme-preview"
                [class.toggled]="previewing()"
                (click)="preview()"
                i18n-title
                title="Preview theme"
                i18n>🖼️</button>
      }
    </div>
  `,
  imports: [ReactiveFormsModule, FormlyAttributes],
})
export class FormlyFieldTheme extends FieldType<FieldTypeConfig<ThemeProps>> {
  private admin = inject(AdminService);
  private store = inject(Store);
  private router = inject(Router);
  private locationStrategy = inject(LocationStrategy);

  readonly pipSupported = 'documentPictureInPicture' in window;
  private readonly pipWindow = signal<Window | undefined>(undefined);
  readonly previewing = computed(() => !!this.pipWindow());

  private readonly theme = controlValue<string>(() => this.formControl);
  private readonly custom = controlValue<Record<string, string>>(() => this.form?.get(this.props.themes || 'themes'));

  readonly themeValues = computed(() => uniq([
    ...Object.keys(this.custom() || this.model?.[this.props.themes || 'themes'] || {}),
    ...this.admin.themes().flatMap(p => Object.keys(p.config?.themes || {})),
  ]));

  /**
   * CSS of the selected theme, including unsaved edits to the custom themes.
   */
  readonly css = computed(() => {
    const nesting = CSS && CSS.supports('selector(& > *)');
    return getTheme(this.theme(), [
      this.custom() || this.model?.[this.props.themes || 'themes'],
      ...this.admin.themes().map(p => p.config?.themes),
    ]).map(css => nesting ? css : flatten(css)).join('\n\n');
  });

  constructor() {
    super();
    // Sync the selected theme CSS into the preview window
    effect(() => {
      const css = this.css();
      const pip = this.pipWindow();
      if (pip) setPreviewCss(pip, css);
    });
    inject(DestroyRef).onDestroy(() => this.pipWindow()?.close());
  }

  /**
   * URL of the tag page for the Ext being edited, or all tags.
   */
  get previewUrl() {
    const tag = this.form?.parent?.get('tag')?.value;
    const origin: string | undefined = this.options?.formState?.origin;
    const params = new URLSearchParams(location.search);
    const queryParams: Record<string, string> = {};
    for (const p of PREVIEW_PARAMS) {
      if (params.has(p)) queryParams[p] = params.get(p)!;
    }
    const url = this.router.serializeUrl(this.router.createUrlTree(['/tag', TAG_REGEX.test(tag || '') ? this.tagLink(tag, origin) : '@*'], { queryParams }));
    return new URL(this.locationStrategy.prepareExternalUrl(url), location.href).href;
  }

  private tagLink(tag: string, origin?: string) {
    if (this.admin.local().find(t => hasPrefix(tag, t.tag))) return tag + (origin || '@');
    return tagLink(tag, origin, this.store.account.origin());
  }

  async preview() {
    if (this.pipWindow()) {
      this.pipWindow()!.close();
      return;
    }
    // @ts-ignore
    const pip: Window = await documentPictureInPicture.requestWindow({
      width: Math.round(window.innerWidth / 2),
      height: Math.round(window.innerHeight / 2),
    });
    pip.document.head.innerHTML = `
      <style>
        html, body {
          margin: 0;
          padding: 0;
          width: 100%;
          height: 100%;
          overflow: hidden;
        }
        iframe {
          border: none;
          width: 100%;
          height: 100%;
        }
      </style>`;
    const frame = pip.document.createElement('iframe');
    frame.classList.add(THEME_PREVIEW_CLASS);
    frame.title = $localize`Theme preview`;
    frame.addEventListener('load', () => {
      setPreviewCss(pip, this.css());
      // Keep the preview CSS last when the app adds styles after loading
      const head = frame.contentDocument?.head;
      if (!head) return;
      new MutationObserver(() => {
        const style = head.ownerDocument.getElementById(PREVIEW_CSS_ID);
        if (style && head.lastElementChild !== style) head.append(style);
      }).observe(head, { childList: true });
    });
    frame.src = this.previewUrl;
    pip.document.body.append(frame);
    pip.addEventListener('pagehide', () => {
      if (this.pipWindow() === pip) this.pipWindow.set(undefined);
    }, { once: true });
    this.pipWindow.set(pip);
  }
}

const PREVIEW_CSS_ID = 'theme-preview-css';

function setPreviewCss(pip: Window, css: string) {
  const doc = pip.document.querySelector('iframe')?.contentDocument;
  if (!doc?.head) return;
  let style = doc.getElementById(PREVIEW_CSS_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = PREVIEW_CSS_ID;
  }
  style.textContent = css;
  // Keep last so it overrides like the custom-css theme
  doc.head.append(style);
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
