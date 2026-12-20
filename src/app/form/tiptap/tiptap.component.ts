import { afterNextRender, Component, DestroyRef, effect, ElementRef, inject, input, output, signal, viewChild, ViewEncapsulation } from '@angular/core';
import { ChainedCommands, Editor, mergeAttributes } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { isEqual } from 'lodash-es';
import { FetchUrl, WysiwygEditor } from '../editor/wysiwyg';

interface TiptapButton {
  name: string;
  label: string;
  title: string;
  run: (chain: ChainedCommands, editor: Editor) => ChainedCommands | undefined;
  active?: (editor: Editor) => boolean;
}

@Component({
  selector: 'app-tiptap',
  templateUrl: './tiptap.component.html',
  styleUrl: './tiptap.component.scss',
  encapsulation: ViewEncapsulation.None,
  host: {
    'class': 'wysiwyg tiptap-editor',
    '[class.disabled]': 'disabled()',
  },
})
export class TiptapComponent {
  private el = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Markdown to show. Changes that did not come from this editor replace the content. */
  readonly text = input('');
  readonly disabled = input(false);
  readonly fetch = input<FetchUrl>(url => url);
  readonly textChange = output<string>();
  readonly focused = output<void>();
  readonly blurred = output<void>();
  readonly init = output<WysiwygEditor>();

  readonly content = viewChild.required<ElementRef<HTMLElement>>('content');
  readonly editor = signal<Editor | undefined>(undefined);
  readonly active = signal<Record<string, boolean>>({}, { equal: isEqual });

  readonly buttons: TiptapButton[] = [
    { name: 'bold', label: 'B', title: $localize`Bold`, run: c => c.toggleBold(), active: e => e.isActive('bold') },
    { name: 'italic', label: 'I', title: $localize`Italic`, run: c => c.toggleItalic(), active: e => e.isActive('italic') },
    { name: 'strike', label: 'S', title: $localize`Strikethrough`, run: c => c.toggleStrike(), active: e => e.isActive('strike') },
    { name: 'code', label: '</>', title: $localize`Inline code`, run: c => c.toggleCode(), active: e => e.isActive('code') },
    { name: 'link', label: '🔗️', title: $localize`Link`, run: (c, e) => this.link(c, e), active: e => e.isActive('link') },
    { name: 'h1', label: 'H1', title: $localize`Heading 1`, run: c => c.toggleHeading({ level: 1 }), active: e => e.isActive('heading', { level: 1 }) },
    { name: 'h2', label: 'H2', title: $localize`Heading 2`, run: c => c.toggleHeading({ level: 2 }), active: e => e.isActive('heading', { level: 2 }) },
    { name: 'h3', label: 'H3', title: $localize`Heading 3`, run: c => c.toggleHeading({ level: 3 }), active: e => e.isActive('heading', { level: 3 }) },
    { name: 'bullet-list', label: '•', title: $localize`Bullet list`, run: c => c.toggleBulletList(), active: e => e.isActive('bulletList') },
    { name: 'ordered-list', label: '1.', title: $localize`Numbered list`, run: c => c.toggleOrderedList(), active: e => e.isActive('orderedList') },
    { name: 'blockquote', label: '❝', title: $localize`Quote`, run: c => c.toggleBlockquote(), active: e => e.isActive('blockquote') },
    { name: 'code-block', label: '{ }', title: $localize`Code block`, run: c => c.toggleCodeBlock(), active: e => e.isActive('codeBlock') },
    { name: 'rule', label: '―', title: $localize`Horizontal rule`, run: c => c.setHorizontalRule() },
    { name: 'undo', label: '↶', title: $localize`Undo`, run: c => c.undo() },
    { name: 'redo', label: '↷', title: $localize`Redo`, run: c => c.redo() },
  ];

  /** Last markdown written by or into the editor. */
  private markdown = '';
  private readonly destroyed = new AbortController();

  constructor() {
    // Syncs text that did not come from the editor, such as uploads or clearing after submit, into tiptap
    effect(() => {
      const editor = this.editor();
      const text = this.text() || '';
      if (!editor || text === this.markdown) return;
      this.markdown = text;
      editor.commands.setContent(text, { contentType: 'markdown', emitUpdate: false });
    });
    // Locks tiptap while disabled
    effect(() => this.editor()?.setEditable(!this.disabled(), false));
    inject(DestroyRef).onDestroy(() => {
      this.destroyed.abort();
      this.editor()?.destroy();
    });
  }

  private readonly create = afterNextRender(() => {
    const fetch = this.fetch();
    this.markdown = this.text() || '';
    const editor = new Editor({
      element: this.content().nativeElement,
      extensions: [
        StarterKit.configure({
          // Markdown has no underline
          underline: false,
          link: { openOnClick: false },
        }),
        Image.extend({
          renderHTML({ HTMLAttributes }) {
            return ['img', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { src: fetch(HTMLAttributes.src || '') })];
          },
        }),
        Markdown,
      ],
      content: this.markdown,
      contentType: 'markdown',
      editable: !this.disabled(),
      onUpdate: ({ editor }) => {
        // The trailing node keeps an empty paragraph after lists and code blocks
        this.markdown = editor.getMarkdown().replace(/\n+$/, '');
        this.textChange.emit(this.markdown);
      },
      onTransaction: ({ editor }) => this.updateActive(editor),
      onFocus: () => this.focused.emit(),
      onBlur: () => this.blurred.emit(),
    });
    this.editor.set(editor);
    this.updateActive(editor);
    this.init.emit({
      el: this.el.nativeElement,
      input: editor.view.dom,
      focus: () => editor.commands.focus(),
      signal: this.destroyed.signal,
    });
  });

  run(button: TiptapButton) {
    const editor = this.editor();
    if (!editor || this.disabled()) return;
    button.run(editor.chain().focus(), editor)?.run();
  }

  private link(chain: ChainedCommands, editor: Editor) {
    if (editor.isActive('link')) return chain.extendMarkRange('link').unsetLink();
    const href = prompt($localize`Link URL:`, editor.getAttributes('link').href || '');
    if (!href) return undefined;
    return chain.extendMarkRange('link').setLink({ href });
  }

  private updateActive(editor: Editor) {
    this.active.set(Object.fromEntries(this.buttons.filter(b => b.active).map(b => [b.name, b.active!(editor)])));
  }
}
