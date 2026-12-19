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
import Editor, { type HTMLConvertor, type ImageNode } from '@toast-ui/editor';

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
        plugins: [() => ({
          wysiwygNodeViews: { image: node => ({ dom: this.renderImage(node), stopEvent: () => true }) },
          // The hidden markdown preview renders images too, so it must not load the original URL either
          toHTMLRenderers: { image: this.renderPreviewImage },
        })],
      });
      editor.on('change', () => {
        if (this.writing) return;
        this.value = editor.getMarkdown();
        this.onChange(this.value);
      });
      editor.on('blur', () => this.onTouched());
      this.editor.set(editor);
      this.init.emit(editor);
    });
    effect(() => {
      const dark = this.dark();
      if (!this.editor()) return;
      this.el.nativeElement.querySelector('.toastui-editor-defaultUI')?.classList.toggle('toastui-editor-dark', dark);
    });
    inject(DestroyRef).onDestroy(() => this.editor()?.destroy());
  }

  private renderImage({ attrs }: ImageNode) {
    const src = this.resolveImage()(attrs.imageUrl);
    if (!src) {
      const placeholder = document.createElement('span');
      placeholder.className = 'wysiwyg-image';
      placeholder.title = attrs.imageUrl;
      placeholder.textContent = attrs.altText || attrs.imageUrl;
      return placeholder;
    }
    const image = document.createElement('img');
    image.src = src;
    if (attrs.altText) image.alt = attrs.altText;
    return image;
  }

  private readonly renderPreviewImage: HTMLConvertor = (node, { getChildrenText, skipChildren }) => {
    const { destination, title } = node;
    const url = destination || '';
    const alt = getChildrenText(node);
    skipChildren();
    const src = this.resolveImage()(url);
    if (!src) return [
      { type: 'openTag', tagName: 'span', classNames: ['wysiwyg-image'], attributes: { title: escapeAttr(url) } },
      { type: 'text', content: alt || url },
      { type: 'closeTag', tagName: 'span' },
    ];
    return {
      type: 'openTag',
      tagName: 'img',
      selfClose: true,
      attributes: { src: escapeAttr(src), alt: escapeAttr(alt), ...(title && { title: escapeAttr(title) }) },
    };
  };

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

// Toast UI writes HTML attribute values without escaping them
function escapeAttr(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
