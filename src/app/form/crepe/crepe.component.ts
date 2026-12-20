import { afterNextRender, Component, DestroyRef, effect, ElementRef, inject, input, output, signal, viewChild, ViewEncapsulation } from '@angular/core';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx } from '@milkdown/kit/core';
import { listenerConfigCtx } from '@milkdown/kit/plugin/listener';
import { FetchUrl, UploadFile, WysiwygEditor } from '../editor/wysiwyg';

@Component({
  selector: 'app-crepe',
  template: '<div #root class="crepe-root"></div>',
  styleUrl: './crepe.component.scss',
  encapsulation: ViewEncapsulation.None,
  host: {
    'class': 'wysiwyg crepe-editor',
    '[class.disabled]': 'disabled()',
  },
})
export class CrepeComponent {
  private el = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Markdown to show. Changes that did not come from this editor replace the content. */
  readonly text = input('');
  readonly disabled = input(false);
  readonly fetch = input<FetchUrl>(url => url);
  readonly upload = input<UploadFile>();
  readonly textChange = output<string>();
  readonly focused = output<void>();
  readonly blurred = output<void>();
  readonly init = output<WysiwygEditor>();

  readonly root = viewChild.required<ElementRef<HTMLElement>>('root');
  readonly crepe = signal<Crepe | undefined>(undefined);

  /** Last markdown written by or into the editor. */
  private markdown = '';
  /** Ignore updates while writing text into the editor. */
  private writing = false;
  private readonly destroyed = new AbortController();

  constructor() {
    // Syncs text that did not come from the editor, such as uploads or clearing after submit, into crepe
    effect(() => {
      const crepe = this.crepe();
      const text = this.text() || '';
      if (!crepe || text === this.markdown) return;
      this.markdown = text;
      this.writing = true;
      try {
        crepe.setMarkdown(text);
      } finally {
        this.writing = false;
      }
    });
    // Locks crepe while disabled
    effect(() => this.crepe()?.setReadonly(this.disabled()));
    inject(DestroyRef).onDestroy(() => {
      this.destroyed.abort();
      this.crepe()?.destroy();
    });
  }

  private readonly create = afterNextRender(() => {
    const fetch = this.fetch();
    const upload = this.upload();
    this.markdown = this.text() || '';
    const crepe = new Crepe({
      root: this.root().nativeElement,
      defaultValue: this.markdown,
      // Keep markdown Crepe does not understand, such as Jasper embeds, when the block is not edited
      preserveSource: true,
      featureConfigs: {
        [Crepe.Feature.ImageBlock]: {
          proxyDomURL: url => fetch(url),
          ...upload ? { onUpload: upload } : {},
        },
        [Crepe.Feature.Placeholder]: {
          text: $localize`Type / for commands`,
        },
      },
    });
    // Report every change so the form is never behind the editor, such as when submitting right after typing
    crepe.editor.config(ctx => ctx.set(listenerConfigCtx, { debounce: 0 }));
    crepe.on(api => api
      .markdownUpdated((ctx, markdown) => {
        if (this.writing || this.destroyed.signal.aborted) return;
        this.markdown = markdown.replace(/\n+$/, '');
        this.textChange.emit(this.markdown);
      })
      .focus(() => this.focused.emit())
      .blur(() => this.blurred.emit()));
    crepe.create().then(() => {
      if (this.destroyed.signal.aborted) {
        crepe.destroy();
        return;
      }
      crepe.setReadonly(this.disabled());
      this.crepe.set(crepe);
      const view = crepe.editor.ctx.get(editorViewCtx);
      this.init.emit({
        el: this.el.nativeElement,
        input: view.dom,
        focus: () => view.focus(),
        signal: this.destroyed.signal,
      });
    });
  });
}
