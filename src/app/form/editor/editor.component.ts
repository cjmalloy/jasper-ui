import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { DomPortal, TemplatePortal } from '@angular/cdk/portal';
import { HttpEventType } from '@angular/common/http';
import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  forwardRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  TemplateRef,
  untracked,
  viewChild,
  ViewContainerRef
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, UntypedFormArray, UntypedFormControl } from '@angular/forms';
import { NavigationEnd, Router } from '@angular/router';
import type Editor from '@toast-ui/editor';
import Europa from 'europa';
import { debounce, defer, delay, isEqual, sortedLastIndex, uniq, without } from 'lodash-es';
import { MonacoEditorModule } from 'ngx-monaco-editor';
import { catchError, filter, finalize, fromEvent, last, map, merge, Observable, of, Subscription, switchMap, tap } from 'rxjs';
import { v4 as uuid } from 'uuid';
import { LoadingComponent } from '../../component/loading/loading.component';
import { MdComponent } from '../../component/md/md.component';
import { ViewerComponent } from '../../component/viewer/viewer.component';
import { AutofocusDirective } from '../../directive/autofocus.directive';
import { ResizeHandleDirective } from '../../directive/resize-handle.directive';
import { Ref } from '../../model/ref';
import { EditorButton, sortOrder } from '../../model/tag';
import { mimeToCode, monacoLanguage } from '../../mods/media/code';
import { AccountService } from '../../service/account.service';
import { AdminService } from '../../service/admin.service';
import { ProxyService } from '../../service/api/proxy.service';
import { RefService } from '../../service/api/ref.service';
import { TaggingService } from '../../service/api/tagging.service';
import { AuthzService } from '../../service/authz.service';
import { ConfigService } from '../../service/config.service';
import { Store } from '../../store/store';
import { readFileAsDataURL, readFileAsString } from '../../util/async';
import { controlState, controlValue } from '../../util/form';
import { trackViews } from '../../util/markdown';
import { expandedTagsInclude, hasTag, test } from '../../util/tag';
import { BusService } from '../../service/bus.service';
import { EditorService } from '../../service/editor.service';
import { EmbedService } from '../../service/embed.service';
import { WysiwygComponent } from '../wysiwyg/wysiwyg.component';

/** History state marking the entry pushed for the fullscreen editor. */
const FULLSCREEN_STATE = 'editorFullscreen';

export interface EditorUpload {
  id: string;
  name: string;
  progress: number;
  completed?: boolean;
  error?: string;
  ref?: Ref | null;
}

@Component({
  selector: 'app-editor',
  templateUrl: './editor.component.html',
  styleUrls: ['./editor.component.scss'],
  host: {
    'class': 'editor',
    '[class.stacked]': 'stacked()',
    '[class.fullscreen]': 'fullscreen()',
    '[class.help]': 'help()',
    '[class.md-preview]': 'mdPreview()',
    '[class.add-button]': 'addButtonClass()',
    '[class.editing]': 'editing()',
    '[style.padding.px]': 'padding()',
    '(window:scroll)': 'preventScroll()',
  },
  imports: [
    forwardRef(() => MdComponent),
    forwardRef(() => ViewerComponent),
    LoadingComponent,
    ReactiveFormsModule,
    AutofocusDirective,
    MonacoEditorModule,
    ResizeHandleDirective,
    WysiwygComponent,
  ],
})
export class EditorComponent {
  admin = inject(AdminService);
  private accounts = inject(AccountService);
  private auth = inject(AuthzService);
  private proxy = inject(ProxyService);
  private embeds = inject(EmbedService);
  private editorService = inject(EditorService);
  private refs = inject(RefService);
  private ts = inject(TaggingService);
  store = inject(Store);
  bus = inject(BusService);
  config = inject(ConfigService);
  private overlay = inject(Overlay);
  private router = inject(Router);
  private el = inject(ElementRef);
  private vc = inject(ViewContainerRef);
  private fb = inject(FormBuilder);

  private readonly controlState0 = controlValue(() => this.control());
  private readonly controlDisabled = controlState(() => this.control(), c => c.disabled);


  readonly id = input('editor-' + uuid());

  readonly stacked = signal(true);
  readonly fullscreen = signal(false);
  readonly help = signal(false);
  readonly preview = signal(this.store.local.showPreview);

  readonly helpButton = viewChild<ElementRef<HTMLButtonElement>>('helpButton');
  readonly editor = viewChild<ElementRef<HTMLTextAreaElement>>('editor');
  readonly md = viewChild<MdComponent>('md');
  readonly hiddenMeasure = viewChild<ElementRef<HTMLTextAreaElement>>('hiddenMeasure');
  /** monaco.editor.IStandaloneCodeEditor when the plugin/monaco toggle is on. */
  readonly monacoEditor = signal<any>(undefined);
  readonly wysiwygRef = viewChild<string, ElementRef<HTMLElement>>('wysiwyg', { read: ElementRef });
  private readonly wysiwygComponent = viewChild(WysiwygComponent);

  readonly helpTemplate = viewChild.required<TemplateRef<any>>('help');
  readonly refTemplate = viewChild.required<TemplateRef<any>>('ref');
  readonly fileUpload = viewChild.required<ElementRef<HTMLInputElement>>('fileUpload');

  readonly hasTags = input(true);
  /** Editor tags to always use, such as plugin/latex or plugin/monaco/javascript. */
  readonly forceEditors = input<string[]>([]);
  readonly selectResponseType = input(false);
  readonly tags = input<UntypedFormArray>();
  /** Plugin form group, previewed by plugin UIs. */
  readonly plugins = input<AbstractControl>();
  readonly createdTagsInput = input<string[]>([], { alias: 'createdTags' });
  // Parents recompute tags on unrelated updates, which would reset the editor toggles
  private readonly createdTagsValue = computed(() => this.createdTagsInput(), { equal: isEqual });
  readonly createdTags = linkedSignal(() => this.createdTagsValue());
  readonly control = input.required<UntypedFormControl>();
  readonly autoFocus = input(false);
  readonly addButton = input(false);
  readonly url = input('');
  readonly addCommentTitle = input($localize `Add comment`);
  readonly addCommentLabel = input($localize `+ Add comment`);
  readonly syncEditor = output<string>();
  readonly syncTags = output<string[]>();
  readonly addSource = output<string>();
  readonly scrape = output<void>();
  readonly uploadCompleted = output<Ref>();

  readonly dropping = signal(false);
  overlayRef?: OverlayRef;
  helpRef?: OverlayRef;
  readonly toggleIndex = linkedSignal(() => {
    const buttons = this.responseButtons();
    if (!this.selectResponseType() || !buttons.length) return 0;
    const tags = this.tags() ? this.tagsValue() || [] : this.createdTags();
    return buttons.reduce((index, button, current) => hasTag(button.tag, tags) ? current : index, 0);
  });
  readonly initialFullscreen = signal(false);
  readonly focused = signal<boolean | undefined>(false);
  readonly progress = signal(0);
  readonly uploads = signal<EditorUpload[]>([]);
  readonly uploadErrors = signal<EditorUpload[]>([]);
  private readonly uploadSubscriptions = new Map<string, Subscription>();
  readonly files = computed(() => !!this.admin.getPlugin('plugin/file'));
  readonly loadingEvents = linkedSignal<boolean, Record<string, boolean>>({
    source: () => this.scraping(),
    computation: (scraping, previous) => ({ ...previous?.value, 'scrape-done': scraping }),
  });

  private readonly tagsValue = controlValue<string[]>(() => this.tags());
  readonly pluginsValue = controlValue<Record<string, any>>(() => this.plugins());
  private readonly _text = signal('');
  readonly editing = signal(false);
  private readonly basePadding = 8;

  private europa?: Europa;
  private scrollTop = 0;
  private scrollTopFullscreen = 0;
  private selectionStart = 0;
  /** Monaco was shown, so a new textarea should keep the selection instead of autofocusing. */
  readonly editorSwitched = signal(false);
  private selectionEnd = 0;
  /** The caret was not placed in the textarea, or Toast's markdown may differ in length, so uploads are appended. */
  private appendUploads = false;
  /** A pointer is dragging a selection in the editor. */
  private selecting = false;
  private blurTimeout = 0;
  private wysiwygListeners?: AbortController;

  private scrollMap = new Map<number, HTMLElement>();
  private sourceMap: number[] = [];

  constructor() {
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe(() => this.toggleFullscreen(false));
    // Back closes fullscreen instead of navigating
    fromEvent(window, 'popstate').pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.fullscreen() && !history.state?.[FULLSCREEN_STATE]) this.toggleFullscreen(false);
    });
    // Listen to all configured buttons so pending operations complete even if their button is hidden
    toObservable(this.admin.editorButtons).pipe(
      switchMap(configs => merge(...[...new Set(configs.flatMap(c => c.config!.editorButtons!.flatMap(b => b.eventDone || [])))].map(e => this.bus.on(e)))),
      takeUntilDestroyed(),
    ).subscribe(event => {
      this.loadingEvents.update(events => ({ ...events, [event.event]: false }));
    });
    // Locks Monaco while the control is disabled or uploads are in progress
    effect(() => this.monacoEditor()?.updateOptions({ readOnly: !!this.uploads().length || !!this.controlDisabled() }));
    effect(() => {
      if (!this.wysiwygEditor()) this.wysiwygListeners?.abort();
    });
    effect(() => {
      const height = this.store.viewportHeight() - 4;
      if (this.overlayRef) {
        this.overlayRef.updateSize({ height });
        document.body.style.height = height + 'px';
        this.el.nativeElement.style.setProperty('--viewport-height', height + 'px');
      }
    });
  }

  private readonly initializeView = afterNextRender(() => {
    if (!this.tags()) {
      this.updateTags(this.editing() ? this.initTags() : this.allTags());
    }
  });

  private readonly destroyCleanup = inject(DestroyRef).onDestroy(() => {
    this.uploadSubscriptions.forEach(subscription => subscription.unsubscribe());
    this.uploadSubscriptions.clear();
    this.wysiwygListeners?.abort();
    document.body.style.height = '';
    document.body.classList.remove('fullscreen');
    this.el.nativeElement.style.setProperty('--viewport-height', this.store.viewportHeight() + 'px');
  });

  readonly scraping = input(false);

  readonly monaco = computed(() => !!this.admin.getPlugin('plugin/monaco') && hasTag('plugin/monaco', this.allTags()));

  /** Monaco language from a sub-tag such as plugin/monaco/javascript, defaulting to markdown. */
  readonly monacoLanguage = computed(() => {
    const tag = this.allTags().find(t => t.startsWith('plugin/monaco/'));
    return tag ? monacoLanguage(tag.substring('plugin/monaco/'.length)) : 'markdown';
  });

  readonly monacoOptions = computed(() => ({
    language: this.monacoLanguage(),
    theme: this.store.darkTheme() ? 'vs-dark' : 'vs',
    automaticLayout: true,
    wordWrap: 'on',
    minimap: { enabled: false },
  }), { equal: isEqual });

  monacoInit(editor: any) {
    this.monacoEditor.set(editor);
    editor.onDidDispose(() => {
      if (this.monacoEditor() === editor) this.monacoEditor.set(undefined);
    });
    editor.onDidFocusEditorText(() => {
      this.setEditing(true);
      this.focusText();
    });
    editor.onDidBlurEditorText(() => this.blurText(editor.getValue()));
    editor.onDidChangeModelContent(() => this.setText(editor.getValue()));
    editor.onDidChangeCursorSelection((event: any) => {
      // Writing the form value resets the caret, so put back the saved selection
      if (event.reason === 1 /* CursorChangeReason.ContentFlush */) {
        this.restoreSelection();
        return;
      }
      const model = editor.getModel();
      const selection = editor.getSelection();
      if (!model || !selection) return;
      this.appendUploads = false;
      this.selectionStart = model.getOffsetAt(selection.getStartPosition());
      this.selectionEnd = model.getOffsetAt(selection.getEndPosition());
      if (!this.selecting && this.selectionEnd > this.selectionStart) this.onSelectEditor();
    });
    editor.onMouseDown((event: any) => this.selectStart(event.event.browserEvent));
    // Capture file pastes before Monaco inserts them as text
    const dom: HTMLElement = editor.getDomNode();
    dom.addEventListener('paste', (event: ClipboardEvent) => this.drop(event, event.clipboardData?.items), true);
    // Monaco's input is not labelable, so external labels focus it and name it
    const label = document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(this.id())}"]`);
    if (label) {
      const name = label.textContent?.trim().replace(/:$/, '');
      if (name) editor.updateOptions({ ariaLabel: name });
      const focus = () => editor.focus();
      label.addEventListener('click', focus);
      editor.onDidDispose(() => label.removeEventListener('click', focus));
    }
    this.editorSwitched.set(true);
    this.restoreSelection();
    if (this.autoFocus() || this.editing() || this.fullscreen()) editor.focus();
  }

  readonly wysiwyg = computed(() => !this.monaco() && !!this.admin.getPlugin('plugin/wysiwyg') && hasTag('plugin/wysiwyg', this.allTags()));

  /** Toast UI editor when the plugin/wysiwyg toggle is on. */
  readonly wysiwygEditor = linkedSignal<boolean, Editor | undefined>({
    source: this.wysiwyg,
    computation: () => undefined,
  });

  readonly wiki = computed(() => !!this.admin.getTemplate('config/wiki'));
  /**
   * Render special embeds, tag lenses, refs and embed plugin URLs like the viewer.
   * Plain loadable images are left to the WYSIWYG editor.
   */
  readonly wysiwygEmbed = (el: HTMLElement, alt: string, url: string) => {
    const special = ['=', '+', '-'].includes(alt) || this.editorService.getUrlType(url) === 'tag';
    // Images are embedded like the viewer, so they are sized and resized the same,
    // except local previews the viewer can't load and URLs no embed plugin handles
    if (!special && (/^(data|blob):/.test(url) || !url.startsWith('cache:') && this.wysiwygImage(url) && !this.admin.getEmbedPluginsForUrl(url).length)) return undefined;
    const markdown = `![${alt.replace(/[\\\[\]]/g, '\\$&')}](<${url.replace(/[<>\s]/g, encodeURIComponent)}>)`;
    // Destroy the cards and lenses when the image node is removed, not just the hydrator subscriptions
    const views = trackViews(this.vc);
    const cleanup = this.embeds.render(el, markdown, { vc: views.vc, origin: this.store.account.origin(), mermaid: false, clipboard: false });
    return () => {
      cleanup();
      views.destroy();
    };
  };

  readonly wysiwygImage = (url: string) => {
    if (/^(data|blob):/.test(url)) return url;
    // Same rule as the viewer: cache: always, external images only when plugin/image proxies them
    const proxied = url.startsWith('cache:') || /^https?:/.test(url) && !!this.admin.getPlugin('plugin/image')?.config?.proxy;
    if (proxied) return this.proxy.getFetch(url, this.store.account.origin());
    if (/^https?:/.test(url) && this.admin.getPlugin('plugin/image')) return url;
    return '';
  };

  private wysiwygChanged = false;

  wysiwygEdited(markdown: string) {
    this.wysiwygChanged = true;
    this.wysiwygCaretToEnd();
    this.setText(markdown);
  }

  // Markdown offsets can't be mapped into the WYSIWYG document, so the textarea caret goes to the end
  // Uploads are inserted at the WYSIWYG caret once the user places it, otherwise appended to the markdown
  // The textarea keeps the form value, which may differ from Toast's normalized markdown until edited
  private wysiwygCaretToEnd() {
    this.appendUploads = true;
    this.selectionStart = this.selectionEnd = (this.control()?.value || '').length;
  }

  wysiwygInit(editor: Editor) {
    this.wysiwygEditor.set(editor);
    this.wysiwygListeners?.abort();
    const { signal } = this.wysiwygListeners = new AbortController();
    this.wysiwygCaretToEnd();
    editor.on('focus', () => {
      this.setEditing(true);
      this.focusText();
    });
    this.wysiwygChanged = false;
    // Keep the form value as written until edited, Toast UI would normalize it
    editor.on('blur', () => this.blurText(this.wysiwygChanged ? editor.getMarkdown() : undefined));
    // Toolbar images go through the upload pipeline instead of being inlined as base64
    editor.addHook('addImageBlobHook', (blob, callback) => {
      if (this.admin.getPlugin('plugin/code') || this.admin.getPlugin('plugin/file')) {
        this.upload([blob as File]);
        // The upload inserts the image itself, so the callback that would close the popup is never called
        editor.eventEmitter.emit('closePopup');
      } else {
        readFileAsDataURL(blob as File).subscribe(url => callback(url, (blob as File).name || ''));
      }
    });
    const dom = this.wysiwygRef()?.nativeElement;
    if (dom) {
      // Capture files before the WYSIWYG editor inlines them as base64 images
      // Popup inputs, such as the link URL, handle their own files
      const inPopup = (event: Event) => !!(event.target as Element | null)?.closest?.('.toastui-editor-popup');
      dom.addEventListener('paste', (event: ClipboardEvent) => inPopup(event) || this.drop(event, event.clipboardData?.items), { capture: true, signal });
      dom.addEventListener('drop', (event: DragEvent) => {
        if (inPopup(event)) return;
        if (this.dropFiles(event, event.dataTransfer?.items)) this.wysiwygComponent()?.selectAt(event.clientX, event.clientY);
      }, { capture: true, signal });
      // The contenteditable is not labelable, so external labels focus it and name it
      const label = document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(this.id())}"]`);
      if (label) {
        const name = label.textContent?.trim().replace(/:$/, '');
        if (name) dom.querySelectorAll('[contenteditable]').forEach(el => el.setAttribute('aria-label', name));
        label.addEventListener('click', () => editor.focus(), { signal });
      }
    }
    this.editorSwitched.set(true);
    if (this.autoFocus() || this.editing() || this.fullscreen()) editor.focus();
  }

  // Syncs the saved selection and focus into the textarea when switching back from monaco or wysiwyg
  private readonly restoreTextarea = afterRenderEffect(() => {
    const textarea = this.editor()?.nativeElement;
    if (!textarea || !untracked(() => this.editorSwitched())) return;
    textarea.setSelectionRange(this.selectionStart, this.selectionEnd);
    if (untracked(() => this.editing())) textarea.focus();
  });

  focusEditor() {
    const monaco = this.monacoEditor();
    const wysiwyg = this.wysiwygEditor();
    if (monaco) {
      monaco.focus();
    } else if (wysiwyg) {
      wysiwyg.focus();
    } else {
      this.editor()?.nativeElement.focus();
    }
  }

  private editorElement(): HTMLElement | undefined {
    return this.monacoEditor()?.getDomNode() || this.wysiwygRef()?.nativeElement || this.editor()?.nativeElement;
  }

  private editorValue(): string {
    return this.monacoEditor()?.getValue() ?? this.wysiwygEditor()?.getMarkdown() ?? this.editor()?.nativeElement.value ?? '';
  }

  private getEditorScrollTop(): number {
    const monaco = this.monacoEditor();
    if (monaco) return monaco.getScrollTop();
    const wysiwyg = this.wysiwygEditor();
    if (wysiwyg) return wysiwyg.getScrollTop();
    return this.editor()?.nativeElement.scrollTop || 0;
  }

  private setEditorScrollTop(top: number) {
    const monaco = this.monacoEditor();
    const wysiwyg = this.wysiwygEditor();
    const editor = this.editor();
    if (monaco) {
      monaco.setScrollTop(top);
    } else if (wysiwyg) {
      wysiwyg.setScrollTop(top);
    } else if (editor) {
      editor.nativeElement.scrollTop = top;
    }
  }

  private restoreSelection() {
    if (this.wysiwygEditor()) return;
    const monaco = this.monacoEditor();
    if (monaco) {
      const model = monaco.getModel();
      if (!model) return;
      const start = model.getPositionAt(this.selectionStart);
      const end = model.getPositionAt(this.selectionEnd);
      monaco.setSelection({
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column,
      });
    } else {
      this.editor()?.nativeElement.setSelectionRange(this.selectionStart, this.selectionEnd);
    }
  }

  preventScroll() {
    if (this.overlayRef) {
      window.scrollTo(0, 0);
    }
  }

  onSelect() {
    if (this.selecting) return;
    defer(() => this.syncSelection());
  }

  /** Waits until a dragged selection is released before scrolling the preview. */
  selectStart(event: MouseEvent) {
    if (event.button || this.selecting) return;
    this.selecting = true;
    const done = new AbortController();
    const end = () => {
      done.abort();
      this.selecting = false;
      defer(() => this.syncSelection());
    };
    window.addEventListener('pointerup', end, { capture: true, signal: done.signal });
    window.addEventListener('pointercancel', end, { capture: true, signal: done.signal });
  }

  private syncSelection() {
    this.appendUploads = false;
    const monaco = this.monacoEditor();
    if (monaco) {
      const model = monaco.getModel();
      const selection = monaco.getSelection();
      if (!model || !selection) return;
      this.selectionStart = model.getOffsetAt(selection.getStartPosition());
      this.selectionEnd = model.getOffsetAt(selection.getEndPosition());
    } else {
      const editor = this.editor()?.nativeElement;
      if (!editor) return;
      this.selectionStart = editor.selectionStart || 0;
      this.selectionEnd = editor.selectionEnd || 0;
    }
    if (this.selectionEnd > this.selectionStart) this.onSelectEditor();
  }

  postProcessMarkdown() {
    this.sourceMap.length = 0;
    this.scrollMap.clear();
    const md: HTMLElement | undefined = this.md()?.el.nativeElement || this.el.nativeElement.querySelector('app-md');
    md?.querySelectorAll<HTMLElement>('[aria-posinset]').forEach(el => {
      if (el.closest('app-md') !== md) return;
      const start = +el.getAttribute('aria-posinset')!;
      if (this.scrollMap.has(start)) return;
      this.scrollMap.set(start, el);
      this.sourceMap.push(start);
    });
    this.sourceMap.sort((a, b) => a - b);
  }

  onSelectEditor() {
    const md = this.md();
    if (!this.preview() || !this.fullscreen() || !md) return;
    const start = this.sourceMap[Math.max(sortedLastIndex(this.sourceMap, this.selectionStart) - 1, 0)];
    const el = this.scrollMap.get(start);
    if (!el?.isConnected) return;
    const container = md.el.nativeElement as HTMLElement;
    const top = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    container.scrollTop = top - container.clientHeight / 2;
  }

  onSelectPreview() {
    if (!this.preview() || !this.fullscreen()) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    if (!this.md()?.el.nativeElement?.contains(sel.anchorNode)) return;
    const anchorEl = (sel.anchorNode as Node).nodeType === Node.ELEMENT_NODE
      ? sel.anchorNode as HTMLElement
      : (sel.anchorNode as Node).parentElement;
    const sourceMap = anchorEl!.closest('[aria-posinset]');
    if (!sourceMap) return;
    const start = +sourceMap.getAttribute('aria-posinset')!;
    const monaco = this.monacoEditor();
    if (monaco) {
      const model = monaco.getModel();
      if (model) monaco.revealLineInCenter(model.getPositionAt(start).lineNumber);
      return;
    }
    if (this.wysiwygEditor()) return;
    const editor = this.editor();
    const hiddenMeasure = this.hiddenMeasure();
    if (!hiddenMeasure || !editor) return;
    const measure = hiddenMeasure.nativeElement;
    const style = getComputedStyle(editor.nativeElement);
    const border = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth) || 0;
    measure.style.setProperty('width', editor.nativeElement.clientWidth + border + 'px', 'important');
    measure.value = this.currentText().slice(0, start);
    editor.nativeElement.scrollTop = measure.scrollHeight - editor.nativeElement.clientHeight / 2;
  }

  readonly addButtonClass = computed(() => this.addButton() && !this.editing() && !this.currentText());

  readonly padding = computed(() => this.fullscreen() ? 0 : this.basePadding + 8);

  setEditing(value: boolean) {
    if (!this.editing() && value) {
      this.editing.set(true);
      this.updateTags(this.initTags());
    }
  }

  readonly allTags = computed(() => {
    const tags = this.tags() ? this.tagsValue() || [] : this.createdTags();
    return uniq([
      ...without(tags, ...this.allResponseTags()),
      ...this.responseTags(),
      ...this.forceEditors(),
    ]);
  });

  readonly initTags = computed(() => [
    ...without(this.admin.defaultEditors(this.editorButtons().filter(b => this.visible(b)).map(b => b.toggle!)), ...this.allTags()),
    ...this.allTags(),
  ]);

  readonly editors = computed(() => this.editorButtons().map(p => p?.toggle as string).filter(p => !!p));

  readonly editorButtons = computed((): EditorButton[] => sortOrder(this.admin.getEditorButtons(this.allTags(), this.scheme())).reverse());

  readonly responseButtons = computed(() => this.admin.responseButton());

  readonly editorRibbons = computed(() => sortOrder(this.editorButtons().filter(b => b.ribbon && this.visible(b)).map(b => this.setButtonOn(b))));

  readonly editorPushButtons = computed(() => sortOrder(this.editorButtons().filter(b => !b.ribbon && this.visible(b)).map(b => this.setButtonOn(b))));

  readonly responseTags = computed(() => {
    if (!this.selectResponseType() || !this.responseButtons().length) return [];
    const p = this.responseButtons()[this.toggleIndex()];
    return p.config?.reply || [p.tag];
  });

  readonly allResponseTags = computed(() => {
    if (!this.selectResponseType()) return [];
    return this.responseButtons().flatMap(p => p.config?.reply || [p.tag]);
  });

  readonly scheme = computed(() => {
    const url = this.url();
    if (!url) return '';
    if (!url.includes(':')) return '';
    return url.substring(0, url.indexOf(':') + 1);
  });

  readonly helpLinks = computed(() => {
    const helpConfig = this.admin.getTemplate('config/help');
    return helpConfig?.config?.editorHelpLinks || [];
  });

  readonly currentText = computed(() => {
    this.controlState0();
    return this._text() || this.control()?.value || '';
  });

  readonly uiPreview = computed(() => this.admin.hasPluginUi(this.allTags()));
  // The WYSIWYG editor is already a Markdown preview, but not a plugin UI preview
  readonly previewable = computed(() => !this.wysiwyg() || this.uiPreview());
  readonly mdPreview = computed(() => this.preview() && this.previewable());
  readonly showPreview = computed(() => this.mdPreview() && (this.fullscreen() || !!this.currentText() || this.uiPreview()));

  updateTags(tags: string[]) {
    if (!this.tags()) {
      // Forced editors come from the input, so they are not stored and can change or be removed
      this.createdTags.set(without(tags, ...this.forceEditors()));
      }
    this.syncTags.emit(tags);
  }

  toggleTag(button: EditorButton) {
    if (button.event) this.fireEvent(button);
    const toggle = button.toggle!;
    if (hasTag(toggle, this.allTags())) {
      this.updateTags(this.allTags().filter(t => !expandedTagsInclude(t, toggle)));
      if (button.remember && this.admin.getTemplate('user')) {
        this.accounts.removeConfigArray$('editors', toggle).subscribe();
      }
    } else if (toggle !== 'locked' || confirm($localize`Locking is permanent once saved. Are you sure you want to lock?`)) {
      this.updateTags([...this.allTags(), toggle]);
      if (button.remember && this.admin.getTemplate('user')) {
        this.accounts.addConfigArray$('editors', toggle).subscribe();
      }
    }
    if ('vibrate' in navigator) navigator.vibrate([2, 8, 8]);
    if (this.focused() !== false) this.focusEditor();
  }

  setResponse(tag: string) {
    const tags = this.tags()?.value || this.createdTags();
    if (!hasTag(tag, tags)) {
      const responses = this.responseButtons().map(p => p.tag);
      this.toggleIndex.set(responses.indexOf(tag));
      this.updateTags([...without(tags, ...responses), tag]);
    }
    if ('vibrate' in navigator) navigator.vibrate([2, 8, 8]);
    if (this.focused() !== false) this.focusEditor();
  }

  focusText() {
    this.focused.set(true);
    if (this.blurTimeout) {
      clearTimeout(this.blurTimeout);
      this.blurTimeout = 0;
    }
  }

  blurText(value?: string) {
    if (this.focused()) {
      this.focused.set(undefined);
      this.blurTimeout = delay(() => {
        if (this.focused() === undefined) this.focused.set(false);
        this.blurTimeout = 0;
      }, 400);
    }
    if (value !== undefined) this.setText(value);
  }

  setText = debounce((value: string) => {
    if (this._text() === value) return;
    this._text.set(value);
  }, 400, { leading: true, trailing: true, maxWait: 3000 });

  syncText(value: string) {
    if (!value) {
      // Do not throttle
      this._text.set(value);
      this.syncEditor.emit(this._text());
    }
    // Clear previous throttled values
    this.syncTextThrottled(value);
    this.control().setValue(value);
    this.control().markAsDirty();
  }

  syncTextThrottled = debounce((value: string) => {
    if (!value) return;
    this._text.set(value);
    this.syncEditor.emit(this._text());
  }, 400);

  togglePreview() {
    if (this.fullscreen()) {
      this.preview.set(!this.preview());
      this.store.local.showFullscreenPreview = this.preview();
    } else {
      this.preview.set(!this.preview());
      this.store.local.showPreview = this.preview();
    }
    if (this.focused() !== false) this.focusEditor();
  }

  toggleStacked() {
    if (this.stacked()) {
      if (this.preview()) {
        this.preview.set(false);
        this.store.local.showFullscreenPreview = this.preview();
      } else {
        this.preview.set(true);
        this.store.local.showFullscreenPreview = this.preview();
        this.stacked.set(false);
        this.store.local.editorStacked = this.stacked();
      }
    } else {
      this.stacked.set(true);
      this.store.local.editorStacked = this.stacked();
    }
    if (this.focused() !== false) this.focusEditor();
  }

  toggleFullscreen(override?: boolean) {
    const editor = this.editorElement();
    if (!editor) return;
    if (override === this.fullscreen()) return;
    this.initialFullscreen.set(true);
    this.fullscreen.set(override !== undefined ? override : !this.fullscreen());
    if (!this.focused()) this.focused.set(this.focused() === undefined || this.fullscreen());
    if (this.fullscreen()) {
      document.documentElement.style.overflowY = 'auto';
      this._text.set(this.currentText());
      this.stacked.set(this.store.local.editorStacked);
      this.preview.set(this.store.local.showFullscreenPreview);
      this.scrollTop = this.getEditorScrollTop();
      let height = 'calc(100vh - 4px)';
      if (window.visualViewport?.height) {
        height = (window.visualViewport.height - 4) + 'px';
        document.body.style.height = height;
        this.el.nativeElement.style.setProperty('--viewport-height', height);
      }
      document.body.classList.add('fullscreen');
      history.pushState({ ...history.state, [FULLSCREEN_STATE]: true }, '');
      this.overlayRef = this.overlay.create({
        height,
        width: '100vw',
        positionStrategy: this.overlay.position()
          .global()
          .centerHorizontally()
          .top('0'),
        hasBackdrop: true,
        scrollStrategy: this.overlay.scrollStrategies.block(),
      });
      this.overlayRef.attach(new DomPortal(this.el));
      if (this.preview()) this.md()?.reloadIframes();
      this.overlayRef.backdropClick().subscribe(() => this.toggleFullscreen(false));
      this.overlayRef.keydownEvents().subscribe(event => event.key === 'Escape' && this.toggleFullscreen(false));
      editor.scrollIntoView({ block: 'end' });
      this.focusEditor();
      this.restoreSelection();
      this.setEditorScrollTop(this.scrollTopFullscreen);
    } else {
      document.documentElement.style.overflowY = 'scroll';
      this.stacked.set(true);
      this.preview.set(this.store.local.showPreview);
      this.scrollTopFullscreen = this.getEditorScrollTop();
      this.overlayRef?.detach();
      this.overlayRef?.dispose();
      delete this.overlayRef;
      if (this.preview()) this.md()?.reloadIframes();
      document.body.style.height = '';
      this.el.nativeElement.style.setProperty('--viewport-height', this.store.viewportHeight() + 'px');
      document.body.classList.remove('fullscreen');
      // Drop the history entry pushed for fullscreen, unless back already did
      if (history.state?.[FULLSCREEN_STATE]) history.back();
      editor.scrollIntoView({ block: 'center', inline: 'center' });
      if (this.focused()) {
        this.focusEditor();
        this.restoreSelection();
        this.setEditorScrollTop(this.scrollTop);
      }
    }
  }

  toggleHelp(override?: boolean) {
    this.help.set(override !== undefined ? override : !this.help());
    if (this.help()) {
      const positionStrategy = this.overlay.position()
        .flexibleConnectedTo(this.helpButton()!)
        .withPositions([{
          originX: 'start',
          originY: 'bottom',
          overlayX: 'start',
          overlayY: 'top',
        }]);
      this.helpRef = this.overlay.create({
        hasBackdrop: true,
        backdropClass: 'hide',
        positionStrategy,
        scrollStrategy: this.overlay.scrollStrategies.close()
      });
      this.helpRef.attach(new TemplatePortal(this.helpTemplate(), this.vc));
      this.helpRef.backdropClick().subscribe(() => this.toggleHelp(false));
    } else {
      this.helpRef?.detach();
      this.helpRef?.dispose();
    }
  }

  private visible(button: EditorButton) {
    if (button.scheme && button.scheme !== this.scheme()) return false;
    if (button.toggle && !this.auth.canAddTag(button.toggle)) return false;
    if (button.global) return true;
    return test(button.query || button._parent!.tag, this.allTags());
  }

  fireEvent(button: EditorButton) {
    const event = button.event!;
    // The scraping input drives the scrape loading state, as the parent may finish synchronously
    if (button.eventDone && event !== 'scrape') this.loadingEvents.update(events => ({ ...events, [button.eventDone!]: true }));
    if (event === 'html-to-markdown') {
      this.europa ||= new Europa({
        absolute: !!this.url(),
        baseUri: this.url(),
        inline: true,
      });
      const md = this.europa.convert(this.editorValue());
      this.syncText(md);
    } else if (event === 'scrape') {
      this.scrape.emit();
    } else if (event === 'attach') {
      this.fileUpload().nativeElement.click();
    } else {
      this.bus.fire(event);
    }
    if (this.focused() !== false) this.focusEditor();
  }

  addComment() {
    this.setEditing(true);
    defer(() => this.focusEditor());
  }

  private setButtonOn(b: EditorButton) {
    b._on = !!b.toggle && hasTag(b.toggle, this.allTags());
    return b;
  }

  dragOver(event: DragEvent) {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  }

  drop(event: Event, items?: DataTransferItemList) {
    // Returning false from a template handler would prevent the default
    this.dropFiles(event, items);
  }

  /** @return true if files are being uploaded */
  private dropFiles(event: Event, items?: DataTransferItemList) {
    this.dropping.set(false);
    if (this.control().disabled) return false;
    if (!this.admin.getPlugin('plugin/code') && !this.admin.getPlugin('plugin/file')) return false;
    if (!items) return false;
    const files = [] as any;
    for (let i = 0; i < items.length; i++) {
      const d = items[i];
      if (d?.kind == 'file') {
        files.push(d.getAsFile());
      }
    }
    if (!files.length) return false;
    event.preventDefault();
    event.stopPropagation();
    this.upload(files);
    return true;
  }

  upload(files?: FileList | File[] | null) {
    if (!files) return;
    this.uploadErrors.set([]);
    const hasActiveUploads = this.uploads().some(upload => !upload.completed && !upload.error);
    if (!hasActiveUploads) {
      // Only clear uploads if no active uploads exist
      this.uploads.set([]);
    }
    this.control().disable();
    const fileArray = Array.from(files);
    const fileUploads: EditorUpload[] = fileArray.map(file => ({
      id: uuid(),
      name: file.name,
      progress: 0
    }));
    this.uploads.update(uploads => [...uploads, ...fileUploads]);
    fileArray.forEach((file, index) => {
      const upload = fileUploads[index];
      const subscription = this.upload$(file, upload).pipe(
        finalize(() => this.uploadSubscriptions.delete(upload.id)),
      ).subscribe(ref => {
        if (ref && !ref.url.startsWith('data:')) {
          this.updateUpload(upload.id, { completed: true, progress: 100, ref });
          // Emit upload completion so parent can tag it
          this.uploadCompleted.emit(ref);
        }
        this.checkAllUploadsComplete();
      });
      if (!subscription.closed) this.uploadSubscriptions.set(upload.id, subscription);
    });
  }

  private updateUpload(id: string, patch: Partial<EditorUpload>) {
    this.uploads.update(uploads => uploads.map(upload => upload.id === id ? { ...upload, ...patch } : upload));
  }

  upload$(file: File, upload: EditorUpload): Observable<Ref | null> {
    const codeType = this.admin.getPlugin('plugin/code') ? mimeToCode(file.type, file.name) : [];
    if (codeType.length) {
      const ref = {
        origin: this.store.account.origin(),
        url: 'internal:' + uuid(),
        title: file.name,
        // Upload as private - only localTag and internal, no visibility tags
        tags: uniq([
          this.store.account.localTag(),
          'internal',
          ...file.type === 'text/markdown' ? [] : codeType
        ])
      };
      this.updateUpload(upload.id, { progress: 50 });
      return readFileAsString(file).pipe(
        switchMap(contents => this.refs.create({
          ...ref,
          comment: contents,
        })),
        map(cursor => ref),
        tap(() => {
          this.updateUpload(upload.id, { progress: 100 });
        }),
        catchError(err => {
          this.updateUpload(upload.id, { error: err.message || 'Upload failed', progress: 0 });
          return readFileAsDataURL(file).pipe(map(url => ({ ...ref, url }))); // base64
        }),
      );
    } else if (this.admin.getPlugin('plugin/file')) {
      // Upload binary files as private - only plugin/file and type-specific tags
      const tags: string[] = ['plugin/file'];
      if (file.type.startsWith('audio/') && this.admin.getPlugin('plugin/audio')) {
        tags.push('plugin/audio');
      } else if (file.type.startsWith('video/') && this.admin.getPlugin('plugin/video')) {
        tags.push('plugin/video', 'plugin/thumbnail');
      } else if (file.type.startsWith('image/') && this.admin.getPlugin('plugin/image')) {
        tags.push('plugin/image', 'plugin/thumbnail');
      } else if (file.type.startsWith('application/pdf') && this.admin.getPlugin('plugin/pdf')) {
        tags.push('plugin/pdf');
      }
      return this.proxy.save(file, this.store.account.origin()).pipe(
        map(event => {
          switch (event.type) {
            case HttpEventType.Response:
              return event.body;
            case HttpEventType.UploadProgress:
              const percentDone = event.total ? Math.round(100 * event.loaded / event.total) : 0;
              this.progress.set(percentDone);
              this.updateUpload(upload.id, { progress: percentDone });
              return null;
          }
          return null;
        }),
        last(),
        switchMap(ref => !ref ? of(ref) : this.ts.patch(tags, ref.url, ref.origin).pipe(
          map(cursor => ({ ...ref, tags: uniq([...ref?.tags || [], ...tags]) })),
        )),
        catchError(err => {
          this.updateUpload(upload.id, { error: err.message || 'Upload failed', progress: 0 });
          return readFileAsDataURL(file).pipe(map(url => ({url, tags}))); // base64
        }),
      );
    } else {
      this.updateUpload(upload.id, { error: $localize`File uploads not enabled`, progress: 0 });
      return of(null);
    }
  }

  attachUrls(...refs: (Ref | null)[]) {
    refs = refs.filter(u => !!u);
    if (!refs.length) return;
    for (const ref of refs) this.addSource.emit(ref!.url);
    let text = this.currentText();
    const embed = (ref: Ref) => hasTag('plugin/audio', ref) || hasTag('plugin/video', ref) || hasTag('plugin/image', ref) || hasTag('plugin/pdf', ref);
    const wysiwyg = this.wysiwygEditor() && this.wysiwygComponent();
    if (wysiwyg?.insertUploads(refs.map(ref => ({ url: ref!.url, alt: embed(ref!) ? '' : '=' })))) {
      if (this.focused() !== false) this.focusEditor();
      return;
    }
    if (this.appendUploads) {
      // Toast's normalized markdown may differ in length from the current text
      if (wysiwyg && text && !text.endsWith('\n')) text += '\n';
      this.selectionStart = this.selectionEnd = text.length;
    }
    if (refs.length === 1) {
      if (!refs[0]) return;
      const encodedUrl = (this.selectionStart !== this.selectionEnd ? '[' + text.substring(this.selectionStart, this.selectionEnd) + ']'
          : embed(refs[0]) ? '![]' : '![=]'
      ) + '(' + refs[0].url.replace(')', '\\)') + ')\n';
      if (this.selectionStart || this.selectionStart !== this.selectionEnd) {
        this.syncText(text.substring(0, this.selectionStart) + encodedUrl + text.substring(this.selectionEnd));
      } else {
        this.syncText(text + encodedUrl + '\n');
      }
    } else {
      const encodedUrls = refs.map(ref => (embed(ref!) ? '![]' : '![=]') + '(' + ref!.url.replace(')', '\\)') + ')\n').join('');
      this.syncText(text.substring(0, this.selectionStart) + encodedUrls + text.substring(this.selectionStart));
      if (!text) this.preview.set(true);
    }
    if (!text) this.preview.set(true);
    if (this.focused() !== false) this.focusEditor();
  }

  checkAllUploadsComplete() {
    const allComplete = this.uploads().every(upload => upload.completed || upload.error);
    if (allComplete && this.uploads().length > 0) {
      this.control().enable();
      const completedRefs = this.uploads()
        .filter(upload => upload.completed && upload.ref)
        .map(upload => upload.ref!);
      if (completedRefs.length > 0) {
        this.attachUrls(...completedRefs);
      }
      this.uploadErrors.set(this.uploads().filter(upload => upload.error));
      this.uploads.set([]);
    }
  }

  cancelUpload(upload: EditorUpload) {
    this.uploadSubscriptions.get(upload.id)?.unsubscribe();
    this.uploadSubscriptions.delete(upload.id);
    this.uploads.update(uploads => uploads.filter(u => u.id !== upload.id));
    if (this.uploads().length === 0) {
      this.control().enable();
    } else {
      this.checkAllUploadsComplete();
    }
  }

  cancelAllUploads() {
    this.uploadSubscriptions.forEach(subscription => subscription.unsubscribe());
    this.uploadSubscriptions.clear();
    this.uploads.set([]);
    this.control().enable();
  }

  dragLeave(parent: HTMLElement, target: HTMLElement) {
    if (this.dropping() && parent === target || !parent.contains(target)) {
      this.dropping.set(false);
    }
  }

  readonly hasActiveUploads = computed(() => this.uploads().some(upload => !upload.completed && !upload.error));

}
