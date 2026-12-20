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
import Editor, { type ImageNode, type NodeView } from '@toast-ui/editor';

interface LinkType {
  value: string;
  label: string;
  /** Embeds are inserted as images, with this alt text. */
  embed?: string;
  /** Queries are prefixed with /tag/. */
  query?: boolean;
}

/** See docs/MARKDOWN.md */
const LINK_TYPES: LinkType[] = [
  { value: 'link', label: $localize`Link` },
  { value: 'embed', label: $localize`Embed`, embed: '' },
  { value: 'ref', label: $localize`Ref embed`, embed: '=' },
  { value: 'toggle', label: $localize`Toggle embed`, embed: '+' },
  { value: 'query', label: $localize`Bookmark query`, query: true },
  { value: 'query-embed', label: $localize`Embed bookmark query`, embed: '', query: true },
];

/** Image alt text for special embeds, which are not images. */
const SPECIAL_EMBEDS = ['=', '+'];

/**
 * Markdown WYSIWYG editor form control, used by the plugin/wysiwyg editor toggle.
 * Emits the Toast UI editor instance on init, similar to ngx-monaco-editor.
 */
@Component({
  selector: 'app-wysiwyg',
  template: '<div #container class="wysiwyg-container"></div>',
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

  readonly dark = input(false);
  readonly readOnly = input(false);
  /**
   * Maps a markdown image URL to a loadable src. Returning an empty string
   * shows the URL as text, for refs the browser can't load (internal:, ...).
   */
  readonly resolveImage = input<(url: string) => string>(url => url);
  readonly init = output<Editor>();

  readonly disabled = signal(false);
  private readonly editor = signal<Editor | undefined>(undefined);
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
        initialValue: this.value,
        hideModeSwitch: true,
        autofocus: false,
        theme: this.dark() ? 'dark' : 'light',
        usageStatistics: false,
        // Only changes how images are displayed, the markdown keeps the original URL
        plugins: [({ eventEmitter }) => {
          // The markdown preview is never shown, but would still load every image and raw HTML source
          eventEmitter.listen('beforePreviewRender', () => '');
          return { wysiwygNodeViews: { image: (node, view, getPos) => this.imageView(node, getPos) } };
        }],
      });
      editor.on('change', () => {
        if (this.writing) return;
        this.value = editor.getMarkdown();
        this.onChange(this.value);
      });
      editor.on('blur', () => this.onTouched());
      this.fixLanguageEditorPosition();
      this.addLinkTypes(editor);
      this.editor.set(editor);
      this.init.emit(editor);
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

  /**
   * Adds Jasper's special link types to Toast UI's link popup.
   * The popup body is a static template, so the extra select does not disturb its rendering.
   */
  private addLinkTypes(editor: Editor) {
    const popup = this.container().nativeElement.querySelector<HTMLElement>('.toastui-editor-toolbar .toastui-editor-popup');
    if (!popup) return;
    let shown = false;
    const update = () => {
      const body = popup.classList.contains('toastui-editor-popup-add-link') && popup.style.display !== 'none'
        ? popup.querySelector<HTMLElement>('.toastui-editor-popup-body > div')
        : null;
      if (!body) {
        shown = false;
        return;
      }
      let select = body.querySelector<HTMLSelectElement>('select.wysiwyg-link-type');
      if (!select) {
        select = document.createElement('select');
        select.className = 'wysiwyg-link-type';
        select.setAttribute('aria-label', $localize`Link type`);
        for (const type of LINK_TYPES) select.add(new Option(type.label, type.value));
        select.addEventListener('change', () => this.updateLinkType(body));
        body.prepend(select);
        body.addEventListener('click', ev => {
          const type = LINK_TYPES.find(t => t.value === select!.value)!;
          if (type.value === 'link' || !(ev.target as HTMLElement).closest('.toastui-editor-ok-button')) return;
          ev.stopPropagation();
          this.insertLinkType(editor, body, type);
        }, { capture: true });
        shown = false;
      }
      if (!shown) {
        shown = true;
        // Editing an existing link keeps it a link
        select.value = 'link';
        select.disabled = body.querySelector<HTMLInputElement>('#toastuiLinkTextInput')!.disabled;
        this.updateLinkType(body);
      }
    };
    const observer = new MutationObserver(update);
    observer.observe(popup, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
    this.destroyRef.onDestroy(() => observer.disconnect());
  }

  private updateLinkType(body: HTMLElement) {
    const type = LINK_TYPES.find(t => t.value === body.querySelector<HTMLSelectElement>('select.wysiwyg-link-type')!.value)!;
    const textLabel = body.querySelectorAll<HTMLLabelElement>(':scope > label')[1];
    const url = body.querySelector<HTMLInputElement>('#toastuiLinkUrlInput')!;
    const text = body.querySelector<HTMLInputElement>('#toastuiLinkTextInput')!;
    // Do not replace text nodes owned by Toast UI's virtual DOM
    url.placeholder = type.query ? $localize`Query, e.g. science|news` : '';
    textLabel.style.display = text.style.display = type.embed !== undefined ? 'none' : '';
  }

  private insertLinkType(editor: Editor, body: HTMLElement, type: LinkType) {
    const url = body.querySelector<HTMLInputElement>('#toastuiLinkUrlInput')!;
    const text = body.querySelector<HTMLInputElement>('#toastuiLinkTextInput')!;
    const value = url.value.trim().replace(/^(tag:\/|\/tag\/)/, '');
    url.classList.toggle('wrong', !value);
    if (!value) return;
    const href = type.query ? '/tag/' + value : value;
    if (type.embed !== undefined) {
      editor.exec('addImage', { imageUrl: href, altText: type.embed });
    } else {
      editor.exec('addLink', { linkUrl: href, linkText: text.value || value });
    }
    editor.eventEmitter.emit('closePopup');
    editor.focus();
  }

  /**
   * Same as Toast UI's image view, except for resolving the image source:
   * linked images are wrapped so the link badge opens the link popup.
   */
  private imageView(node: ImageNode, getPos: () => number | undefined): NodeView {
    const image = this.renderImage(node);
    const link = node.marks.find(m => m.type.name === 'link');
    if (!link) return { dom: image, stopEvent: () => true };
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
    return { dom, stopEvent: () => true, destroy: () => dom.removeEventListener('mousedown', mousedown) };
  }

  private renderImage({ attrs }: ImageNode) {
    const special = SPECIAL_EMBEDS.includes(attrs.altText || '') || attrs.imageUrl.startsWith('/tag/');
    const src = !special && this.resolveImage()(attrs.imageUrl);
    if (!src) {
      const placeholder = document.createElement('span');
      placeholder.className = 'wysiwyg-image';
      placeholder.title = attrs.imageUrl;
      placeholder.textContent = special
        ? (attrs.altText ? attrs.altText + ' ' : '') + attrs.imageUrl
        : attrs.altText || attrs.imageUrl;
      return placeholder;
    }
    const image = document.createElement('img');
    image.src = src;
    if (attrs.altText) image.alt = attrs.altText;
    return image;
  }

  writeValue(value?: string | null) {
    this.value = value || '';
    const editor = this.editor();
    if (!editor || editor.getMarkdown() === this.value) return;
    // Normalizing the markdown should not mark the form as changed
    this.writing = true;
    try {
      editor.setMarkdown(this.value, false);
    } finally {
      this.writing = false;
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

