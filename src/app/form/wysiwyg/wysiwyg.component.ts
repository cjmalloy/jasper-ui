import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  forwardRef,
  inject,
  input,
  viewChild,
  output,
  signal,
  ViewEncapsulation
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import Editor, { type ImageNode, type NodeView, type PluginContext } from '@toast-ui/editor';
import type Katex from 'katex';
import type { EditorView } from 'prosemirror-view';
import type { EditorState } from 'prosemirror-state';
import { unescapeWikiLinks } from '../../mods/org/wiki';
import { liveRender, markLiteralDollars, rawMathRenderer, refreshLiveRender, withRawMath } from './live-render';
import { protectMath } from './math';
import { LinkInsert, WysiwygLinkComponent } from './wysiwyg-link/wysiwyg-link.component';

/** Image alt text for special embeds, which are not images. */
const SPECIAL_EMBEDS = ['=', '+', '-'];
/** Image alt text for embed toggles, collapsed or expanded. */
const TOGGLE_EMBEDS = ['+', '-'];

/**
 * Markdown WYSIWYG editor form control, used by the plugin/wysiwyg editor toggle.
 * Emits the Toast UI editor instance on init, similar to ngx-monaco-editor.
 */
@Component({
  selector: 'app-wysiwyg',
  template: `
    <div #container class="wysiwyg-container"></div>
    <!-- Moved into the Toast UI link popup -->
    <div hidden>
      <app-wysiwyg-link [wiki]="wiki()" (insert)="insertLink($event)" (cancel)="closePopup()" />
    </div>
  `,
  imports: [WysiwygLinkComponent],
  styleUrl: './wysiwyg.component.scss',
  encapsulation: ViewEncapsulation.None,
  host: {
    'class': 'wysiwyg',
    '[attr.inert]': 'readOnly() || disabled() ? "" : null',
  },
  providers: [{
    provide: NG_VALUE_ACCESSOR,
    useExisting: forwardRef(() => WysiwygComponent),
    multi: true,
  }],
})
export class WysiwygComponent implements ControlValueAccessor {
  private el = inject<ElementRef<HTMLElement>>(ElementRef);
  private destroyRef = inject(DestroyRef);
  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly link = viewChild.required(WysiwygLinkComponent);
  private readonly linkEl = viewChild.required(WysiwygLinkComponent, { read: ElementRef });

  readonly dark = input(false);
  readonly readOnly = input(false);
  /** Show wiki link types, if the wiki mod is installed. */
  readonly wiki = input(false);
  /** Render LaTeX and keep it as written, if the post has plugin/latex. */
  readonly katex = input(false);
  /**
   * Maps a markdown image URL to a loadable src. Returning an empty string
   * shows the URL as text, for refs the browser can't load (internal:, ...).
   */
  readonly resolveImage = input<(url: string) => string>(url => url);
  /**
   * Renders an image node like the viewer would (ref cards, lenses, embeds).
   * Returns a cleanup function, or undefined to fall back to a plain image.
   */
  readonly renderEmbed = input<(el: HTMLElement, alt: string, url: string) => (() => void) | undefined>();
  readonly init = output<Editor>();
  /** User edits only, not markdown written by the form or normalized by Toast UI. */
  readonly edited = output<string>();

  readonly disabled = signal(false);
  private readonly editor = signal<Editor | undefined>(undefined);
  private view?: EditorView;
  private pmState?: PluginContext['pmState'];
  /** The user placed the caret, so uploads go there instead of the end. */
  private caretPlaced = false;
  private katexLib?: typeof Katex;
  private value = '';
  private writing = false;
  private onChange = (value: string) => {};
  private onTouched = () => {};

  constructor() {
    afterNextRender(() => {
      const editor = new Editor({
        // Toast UI sets the height on its element, so mount it inside the resizable host
        el: this.container().nativeElement,
        height: '100%',
        // Let the resize handle shrink the host below Toast UI's 200px default
        minHeight: '0px',
        initialEditType: 'wysiwyg',
        initialValue: this.parseable(this.value),
        hideModeSwitch: true,
        autofocus: false,
        theme: this.dark() ? 'dark' : 'light',
        usageStatistics: false,
        toolbarItems: [
          ['heading', 'bold', 'italic', 'strike'],
          ['hr', 'quote'],
          ['ul', 'ol', 'task', 'indent', 'outdent'],
          ['table', 'image', {
            // Same name and class as the default, so the linked image badge still opens the edit link popup
            name: 'link',
            tooltip: $localize`Insert link`,
            className: 'toastui-editor-toolbar-icons link',
            popup: {
              body: this.linkEl().nativeElement,
              className: 'toastui-editor-popup-add-link wysiwyg-link-popup',
              style: { width: 'auto' },
            },
          }],
          ['code', 'codeblock'],
        ],
        // Only changes how images are displayed, the markdown keeps the original URL
        plugins: [context => {
          this.pmState = context.pmState;
          // The markdown preview is never shown, but would still load every image and raw HTML source
          context.eventEmitter.listen('beforePreviewRender', () => '');
          return {
            wysiwygNodeViews: { image: (node, view, getPos) => this.imageView(node, getPos) },
            wysiwygPlugins: [liveRender(context, {
              katex: () => this.katex() ? this.katexLib : undefined,
              view: view => this.view = view,
            }), () => this.caretTracker(context)],
            toMarkdownRenderers: {
              text: rawMathRenderer,
              // Toast UI writes * bullets, but todo lists and most markdown here use -
              bulletList: (node, context) => ({ ...context.origin?.(), delim: '-' }),
            },
          };
        }],
      });
      const getMarkdown = () => this.katex() && this.view
        ? withRawMath(this.view.state, () => Editor.prototype.getMarkdown.call(editor))
        : Editor.prototype.getMarkdown.call(editor);
      editor.getMarkdown = () => this.wiki() ? unescapeWikiLinks(getMarkdown()) : getMarkdown();
      editor.on('change', () => {
        if (this.writing) return;
        this.value = editor.getMarkdown();
        this.onChange(this.value);
        this.edited.emit(this.value);
      });
      editor.on('blur', () => this.onTouched());
      this.fixLanguageEditorPosition();
      this.resetLinkOnOpen(editor);
      this.markLiteralDollars();
      this.editor.set(editor);
      this.init.emit(editor);
    });
    effect(() => {
      if (!this.katex() || this.katexLib) return;
      import('../../util/katex').then(({ katex }) => {
        if (this.destroyRef.destroyed) return;
        this.katexLib = katex;
        if (this.view) refreshLiveRender(this.view);
      });
    });
    let katex = false;
    effect(() => {
      if (katex === this.katex()) return;
      katex = this.katex();
      // LaTeX is parsed differently, so reload the markdown
      if (this.editor()) this.setMarkdown(this.value);
    });
    effect(() => {
      const dark = this.dark();
      if (!this.editor()) return;
      this.el.nativeElement.querySelector('.toastui-editor-defaultUI')?.classList.toggle('toastui-editor-dark', dark);
    });
    this.destroyRef.onDestroy(() => this.editor()?.destroy());
  }

  /**
   * Toast UI places the code block language input with position: fixed and viewport coordinates,
   * which are off when an ancestor (such as a backdrop-filter) becomes its containing block.
   */
  private fixLanguageEditorPosition() {
    const root = this.container().nativeElement.querySelector('.toastui-editor-ww-container .ProseMirror')?.parentElement;
    if (!root) return;
    const observer = new MutationObserver(records => {
      for (const { addedNodes } of records) {
        for (const el of addedNodes) {
          if (!(el instanceof HTMLElement) || !el.classList.contains('toastui-editor-ww-code-block-language')) continue;
          const top = parseFloat(el.style.top), left = parseFloat(el.style.left);
          if (isNaN(top) || isNaN(left)) continue;
          const rect = el.getBoundingClientRect();
          el.style.top = 2 * top - rect.top + 'px';
          el.style.left = 2 * left - rect.left + 'px';
        }
      }
    });
    observer.observe(root, { childList: true });
    this.destroyRef.onDestroy(() => observer.disconnect());
  }

  /** Toast UI keeps the custom popup body between opens, so start fresh each time. */
  private resetLinkOnOpen(editor: Editor) {
    const toolbar = this.container().nativeElement.querySelector('.toastui-editor-toolbar');
    toolbar?.addEventListener('click', ev => {
      if (!(ev.target as Element).closest?.('button.link')) return;
      this.link().reset(editor.getSelectedText());
    });
  }

  insertLink(link: LinkInsert) {
    const editor = this.editor();
    if (!editor) return;
    if (link.wiki) {
      editor.insertText((link.embed !== undefined ? '!' : '') + '[[' + link.href + ']]');
    } else if (link.embed !== undefined) {
      editor.exec('addImage', { imageUrl: link.href, altText: link.embed });
    } else {
      editor.exec('addLink', { linkUrl: link.href, linkText: link.text || link.href.replace(/^\/tag\//, '') });
    }
    this.closePopup();
  }

  /**
   * Insert uploaded files at the caret, or at the end if the user hasn't placed it.
   * Links the selected text to a single file, otherwise each file is an image on its own line.
   * @param uploads alt text is '=' for refs that are not images
   */
  /** @return false if the user has not placed the caret, so the uploads should be appended to the markdown instead */
  insertUploads(uploads: { url: string, alt: string }[]) {
    const view = this.view;
    const editor = this.editor();
    if (!view || !editor || !this.caretPlaced) return false;
    if (!uploads.length) return true;
    const tr = view.state.tr;
    if (uploads.length === 1 && !tr.selection.empty) {
      editor.exec('addLink', { linkUrl: uploads[0].url });
      return true;
    }
    const { image } = view.state.schema.nodes;
    uploads.forEach(({ url, alt }, i) => {
      if (i) tr.split(tr.selection.from);
      tr.replaceSelectionWith(image.createAndFill({ imageUrl: url, ...(alt && { altText: alt }) })!);
    });
    view.dispatch(tr.scrollIntoView());
    return true;
  }

  /** Put the caret where files were dropped. */
  selectAt(x: number, y: number) {
    const view = this.view;
    if (!view || !this.pmState) return;
    const pos = view.posAtCoords({ left: x, top: y });
    if (!pos) return;
    view.dispatch(view.state.tr.setSelection(this.pmState.TextSelection.near(view.state.doc.resolve(pos.pos))));
    this.caretPlaced = true;
  }

  closePopup() {
    this.editor()?.eventEmitter.emit('closePopup');
    this.editor()?.focus();
  }

  /**
   * Same as Toast UI's image view, except for resolving the image source:
   * linked images are wrapped so the link badge opens the link popup.
   */
  private imageView(node: ImageNode, getPos: () => number | undefined): NodeView {
    const { dom: image, destroy: destroyImage } = this.renderImage(node);
    let current = node;
    const destroyToggle = this.persistToggle(image, () => current, getPos);
    const destroy = () => {
      destroyToggle();
      destroyImage?.();
    };
    // Opening or closing a toggle only changes the alt text, so keep the rendered embed
    // unless it no longer shows the toggle state (e.g. after undo or redo)
    const update = (next: ImageNode) => {
      if (!sameImage(current, next)) return false;
      const alt = next.attrs.altText || '';
      if (alt !== (current.attrs.altText || '') && toggleState(image) !== alt) return false;
      current = next;
      return true;
    };
    const link = node.marks.find(m => m.type.name === 'link');
    // Hydrated embeds change their own DOM, which ProseMirror must not try to parse
    if (!link) return { dom: image, stopEvent: () => true, ignoreMutation: () => true, update, destroy };
    const dom = document.createElement('span');
    dom.className = 'image-link';
    dom.appendChild(image);
    const mousedown = (ev: MouseEvent) => {
      ev.preventDefault();
      if (ev.target !== dom) return;
      const badge = getComputedStyle(dom, ':before');
      const left = parseInt(badge.left, 10);
      const top = parseInt(badge.top, 10);
      const width = parseInt(badge.width, 10) + parseInt(badge.paddingLeft, 10) + parseInt(badge.paddingRight, 10);
      const height = parseInt(badge.height, 10) + parseInt(badge.paddingTop, 10) + parseInt(badge.paddingBottom, 10);
      if (ev.offsetX < left || ev.offsetX > left + width || ev.offsetY < top || ev.offsetY > top + height) return;
      ev.stopPropagation();
      const editor = this.editor();
      const pos = getPos();
      if (!editor || pos === undefined) return;
      editor.setSelection(pos, pos + 1);
      editor.eventEmitter.emit('openPopup', 'link', link.attrs);
    };
    dom.addEventListener('mousedown', mousedown);
    return {
      dom,
      stopEvent: () => true,
      ignoreMutation: () => true,
      update,
      destroy: () => {
        dom.removeEventListener('mousedown', mousedown);
        destroy();
      },
    };
  }

  /**
   * Write ![-] when an embed toggle is opened and ![+] when it is closed,
   * so the post shows the embed the same way it was left in the editor.
   * @return cleanup function
   */
  private persistToggle(image: HTMLElement, node: () => ImageNode, getPos: () => number | undefined) {
    const onClick = (ev: MouseEvent) => {
      const alt = node().attrs.altText || '';
      if (!TOGGLE_EMBEDS.includes(alt)) return;
      const toggle = image.querySelector<HTMLElement>('.toggle.toggle-embed');
      if (!toggle?.contains(ev.target as Node)) return;
      const next = toggleState(image);
      const pos = getPos();
      if (next === alt || pos === undefined || !this.view) return;
      this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...node().attrs, altText: next }));
    };
    image.addEventListener('click', onClick);
    return () => image.removeEventListener('click', onClick);
  }

  private renderImage({ attrs }: ImageNode): { dom: HTMLElement, destroy?: () => void } {
    const renderEmbed = this.renderEmbed();
    if (renderEmbed) {
      const embed = document.createElement('span');
      embed.className = 'wysiwyg-embed';
      // Toggles are inline until opened, other embeds are blocks
      if (TOGGLE_EMBEDS.includes(attrs.altText || '')) embed.classList.add('wysiwyg-toggle');
      embed.contentEditable = 'false';
      embed.title = attrs.imageUrl;
      const destroy = renderEmbed(embed, attrs.altText || '', attrs.imageUrl);
      if (destroy) return { dom: embed, destroy };
    }
    const special = SPECIAL_EMBEDS.includes(attrs.altText || '') || attrs.imageUrl.startsWith('/tag/');
    const src = !special && this.resolveImage()(attrs.imageUrl);
    if (!src) {
      const placeholder = document.createElement('span');
      placeholder.className = 'wysiwyg-image';
      placeholder.title = attrs.imageUrl;
      placeholder.textContent = special
        ? (attrs.altText ? attrs.altText + ' ' : '') + attrs.imageUrl
        : attrs.altText || attrs.imageUrl;
      return { dom: placeholder };
    }
    const image = document.createElement('img');
    image.src = src;
    if (attrs.altText) image.alt = attrs.altText;
    return { dom: image };
  }

  writeValue(value?: string | null) {
    this.value = value || '';
    const editor = this.editor();
    if (!editor || editor.getMarkdown() === this.value) return;
    this.setMarkdown(this.value);
  }

  /** Only selections the user makes count, not scrolling, clicks on embeds or programmatic changes. */
  private caretTracker(context: PluginContext) {
    const placed = () => {
      this.caretPlaced = true;
      return false;
    };
    return new context.pmState.Plugin({
      // Clicks and keys that leave the selection where it was, such as at the start of the document
      // Embeds stop their events, and scrolling is not a click
      props: { handleClick: placed, handleKeyDown: placed },
      view: () => ({
        update: (view: EditorView, prev: EditorState) => {
          if (this.writing || !view.hasFocus() || prev.selection.eq(view.state.selection)) return;
          this.caretPlaced = true;
        },
      }),
    });
  }

  /** Normalizing the markdown should not mark the form as changed. */
  private setMarkdown(value: string) {
    this.writing = true;
    this.caretPlaced = false;
    try {
      this.editor()?.setMarkdown(this.parseable(value), false);
      this.markLiteralDollars();
    } finally {
      this.writing = false;
    }
  }

  private parseable(markdown: string) {
    return this.katex() ? protectMath(markdown) : markdown;
  }

  /** Only normalizes the parsed markdown, so it should not mark the form as changed. */
  private markLiteralDollars() {
    if (!this.view) return;
    const writing = this.writing;
    this.writing = true;
    try {
      markLiteralDollars(this.view);
    } finally {
      this.writing = writing;
    }
  }

  registerOnChange(fn: (value: string) => void) {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void) {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean) {
    this.disabled.set(disabled);
  }
}

/** Alt text matching the displayed embed toggle: '-' if open, '+' if closed. */
function toggleState(image: HTMLElement) {
  const toggle = image.querySelector<HTMLElement>('.toggle.toggle-embed');
  if (!toggle) return undefined;
  return toggle.querySelector<HTMLElement>('.toggle-x')?.style.display === 'block' ? '-' : '+';
}

/** Same image, except for opening or closing an embed toggle. */
function sameImage(a: ImageNode, b: ImageNode) {
  const alt = (n: ImageNode) => n.attrs.altText || '';
  if (alt(a) !== alt(b) && !(TOGGLE_EMBEDS.includes(alt(a)) && TOGGLE_EMBEDS.includes(alt(b)))) return false;
  return JSON.stringify({ ...a.attrs, altText: null }) === JSON.stringify({ ...b.attrs, altText: null })
    && JSON.stringify(a.marks.map(m => [m.type.name, m.attrs])) === JSON.stringify(b.marks.map(m => [m.type.name, m.attrs]));
}
