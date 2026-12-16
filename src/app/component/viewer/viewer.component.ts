import {
  afterNextRender,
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
  untracked,
  viewChild
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { isEqual, pickBy, some, uniq, without } from 'lodash-es';
import { BehaviorSubject, catchError, EMPTY, firstValueFrom, Observable, of, startWith, Subject, switchMap } from 'rxjs';
import { ImageDirective } from '../../directive/image.directive';
import { ResizeHandleDirective } from '../../directive/resize-handle.directive';
import { ResizeDirective } from '../../directive/resize.directive';
import { Oembed } from '../../model/oembed';
import { Page } from '../../model/page';
import { getPluginScope, PluginApi } from '../../model/plugin';
import { mapRef, Ref, RefUpdates } from '../../model/ref';
import { DownloadAction, EmitAction, hydrate } from '../../model/tag';
import { codeLanguage } from '../../mods/media/code';
import { pdfEmbedUrl } from '../../mods/media/pdf';
import { ActionService } from '../../service/action.service';
import { AdminService } from '../../service/admin.service';
import { FnOptions } from '../../service/api/fn.service';
import { ProxyService } from '../../service/api/proxy.service';
import { RefService } from '../../service/api/ref.service';
import { AuthzService } from '../../service/authz.service';
import { ConfigService } from '../../service/config.service';
import { EditorService } from '../../service/editor.service';
import { EmbedService, followHeight } from '../../service/embed.service';
import { WakeLockService } from '../../service/wake-lock.service';
import { OembedStore } from '../../store/oembed';
import { Store } from '../../store/store';
import { CLIPBOARD_COPY_EVENT, copyImage } from '../../util/clipboard';
import { embedUrl, setIframeSrc } from '../../util/embed';
import { hasComment, templates } from '../../util/format';
import { getExtension, writeObj } from '../../util/http';
import { handleMediaKeydown } from '../../util/keyboard';
import { copyText } from '../../util/markdown';
import { expandedTagsInclude, hasTag, pluginResponses } from '../../util/tag';
import { BackgammonComponent } from '../backgammon/backgammon.component';
import { ChessComponent } from '../chess/chess.component';
import { LensComponent } from '../lens/lens.component';
import { LoadingComponent } from '../loading/loading.component';
import { MapComponent } from '../map/map.component';
import { MdComponent } from '../md/md.component';
import { ModComponent } from '../mod/mod.component';
import { PlaylistComponent } from '../playlist/playlist.component';
import { QrComponent } from '../qr/qr.component';
import { RefComponent } from '../ref/ref.component';
import { TodoComponent } from '../todo/todo.component';

@Component({
  selector: 'app-viewer',
  templateUrl: './viewer.component.html',
  styleUrls: ['./viewer.component.scss'],
  host: {
    '[class]': "pluginClasses()",
    '[attr.tabindex]': 'tabIndex',
    '[class.fullscreen]': 'fullscreen()',
    '[attr.title]': "title()",
    '(keydown)': 'onKeydown($event)',
    '(window:resize)': 'measureLayout()',
    '(document:fullscreenchange)': 'onFullscreenChange()',

  },
  imports: [
    forwardRef(() => RefComponent),
    forwardRef(() => PlaylistComponent),
    forwardRef(() => LensComponent),
    forwardRef(() => ModComponent),
    forwardRef(() => MdComponent),
    ImageDirective,
    ResizeDirective,
    QrComponent,
    TodoComponent,
    BackgammonComponent,
    ChessComponent,
    MapComponent,
    ResizeHandleDirective,
    LoadingComponent,
  ],
})
export class ViewerComponent {
  config = inject(ConfigService);
  admin = inject(AdminService);
  private proxy = inject(ProxyService);
  private oembeds = inject(OembedStore);
  private actions = inject(ActionService);
  private embeds = inject(EmbedService);
  private editor = inject(EditorService);
  private refs = inject(RefService);
  readonly store = inject(Store);
  private auth = inject(AuthzService);
  private wakeLocks = inject(WakeLockService);
  el = inject(ElementRef);

  css = 'embed print-images';
  tabIndex = 0;
  private destroyRef = inject(DestroyRef);
  private videoKeydownHandler?: (event: KeyboardEvent) => void;
  private audioKeydownHandler?: (event: KeyboardEvent) => void;
  private fullscreenKeydownHandler?: (event: KeyboardEvent) => void;
  private fullscreenChangeHandler?: () => void;
  private currentVideo?: HTMLVideoElement;
  private currentAudio?: HTMLAudioElement;

  readonly iframe = viewChild<ElementRef>('iframe');
  readonly videoEl = viewChild<ElementRef<HTMLVideoElement>>('video');
  readonly audioEl = viewChild<ElementRef<HTMLAudioElement>>('audio');
  readonly pdfIframeEl = viewChild<ElementRef<HTMLIFrameElement>>('pdfIframe');
  readonly imageEl = viewChild<ElementRef<HTMLElement>>('imageEl');

  readonly refInput = input<Ref | undefined>(undefined, { alias: 'ref' });
  readonly ref = linkedSignal(() => this.refInput());
  readonly commentControl = input<FormControl<string>>();
  readonly tagsInput = input<string[] | undefined>(undefined, { alias: 'tags' });
  readonly tags = linkedSignal(() => this.tagsInput());
  readonly expand = input(true);
  readonly autoplay = input(false);
  readonly textInput = input<string | undefined>('', { alias: 'text' });
  readonly text = linkedSignal(() => this.textInput() || '');
  readonly origin = input<string | undefined>('');
  readonly disableResize = input(false);
  /** Rendered as the editor preview instead of viewing a saved Ref. */
  readonly preview = input(false);
  /** Plugin form values to preview. */
  readonly previewPluginsInput = input<Record<string, any> | undefined>(undefined, { alias: 'plugins' });
  readonly fullscreenInput = input(false, { alias: 'fullscreen' });
  readonly fullscreen = linkedSignal(() => this.fullscreenInput());
  readonly comment = output<string>();
  readonly tagsChange = output<string[]>();
  readonly copied = output<string>();
  readonly playing = output<string>();
  readonly pausing = output<string>();
  readonly ended = output<string>();

  readonly repost = toSignal(toObservable(computed(() =>
    hasTag('plugin/repost', this.ref()) ? this.ref()?.sources?.[0] : undefined,
  )).pipe(switchMap(url => url ? this.refs.getCurrent(url).pipe(
    catchError(() => of(undefined)),
    startWith(undefined),
  ) : of(undefined))), { initialValue: undefined });
  private readonly queryUrl = computed(() => hasTag('plugin/lens', this.ref())
    ? this.ref()?.plugins?.['plugin/lens']?.url || (hasTag('plugin/repost', this.ref()) ? this.ref()?.sources?.[0] : this.ref()?.url)
    : undefined);
  readonly lensResult = toSignal(toObservable(this.queryUrl).pipe(
    switchMap(url => url ? this.embeds.loadQuery$(url).pipe(
      catchError(() => of(undefined)),
      startWith(undefined),
    ) : of(undefined)),
  ), { initialValue: undefined });
  readonly lens = computed(() => !!this.queryUrl());
  readonly lensPage = computed(() => this.lensResult()?.page);
  readonly ext = computed(() => this.lensResult()?.ext);
  readonly lensQuery = computed(() => this.queryUrl() ? this.editor.getQuery(this.queryUrl()!) : '');
  readonly lensSize = computed(() => this.lensResult()?.params.size ?? 24);
  readonly lensCols = computed(() => this.lensResult()?.params.cols ?? 0);
  readonly lensSort = computed(() => this.lensResult()?.params.sort ?? []);
  readonly lensFilter = computed(() => this.lensResult()?.params.filter ?? []);
  readonly lensSearch = computed(() => this.lensResult()?.params.search ?? '');
  readonly image = computed(() => this.oembed()?.type === 'photo' && this.oembed()?.url
    ? embedUrl(this.oembed()!.url) : undefined);
  readonly playlist = computed(() => !!this.admin.getPlugin('plugin/playlist') && hasTag('plugin/playlist', this.currentTags()));
  readonly todo = computed(() => !!this.admin.getPlugin('plugin/todo') && hasTag('plugin/todo', this.currentTags()));
  readonly backgammon = computed(() => !!this.admin.getPlugin('plugin/backgammon') && hasTag('plugin/backgammon', this.currentTags()));
  readonly chess = computed(() => !!this.admin.getPlugin('plugin/chess') && hasTag('plugin/chess', this.currentTags()));
  readonly chessWhite = computed(() => this.preview() || !!this.ref()?.tags?.includes(this.store.account.localTag()));
  readonly uis = computed(() => this.admin.getPluginUi(this.currentTags()));
  private readonly wakeLock = computed(() => this.uis().some(ui => this.admin.getPlugin(ui.tag)?.config?.wakeLock));
  /** Collapsed embeds are detached without being destroyed, so only hold the wake lock while on screen. */
  private readonly onScreen = signal(!('IntersectionObserver' in window));
  readonly embedReady = signal(false);
  readonly map = computed(() => !!this.admin.getPlugin('plugin/geo') && !!this.ref() && hasTag('plugin/geo', this.currentTags()));
  readonly mapPage = computed(() => this.map() ? Page.of([this.ref()!]) : undefined);

  private readonly layout = signal({ parentWidth: 0, height: window.innerHeight, landscape: false });
  private readonly embedSize = signal<{ width: number, height: number } | undefined>(undefined, { equal: isEqual });
  private readonly oembedRequest = computed(() => {
    const url = this.ref()?.url;
    const size = this.embedSize();
    if (!url || !size || !hasTag('plugin/embed', this.tags() || this.ref()?.tags)) return undefined;
    return { url, theme: this.theme(), ...size };
  }, { equal: isEqual });
  /** undefined while loading, null if there is no oEmbed. */
  readonly oembed = toSignal(toObservable(this.oembedRequest).pipe(
    switchMap(request => request ? this.oembeds.get(request.url, request.theme, request.width, request.height).pipe(
      catchError(() => of(null)),
      startWith(undefined),
    ) : of(undefined)),
  ), { initialValue: undefined as Oembed | null | undefined });
  private prevRef?: Ref;
  private prevTags?: string[];
  private prevText?: string;
  private initialized = false;

  constructor() {
    // Syncs embedded media and oEmbed sizing to Ref changes
    effect(() => {
      const ref = this.refInput();
      const tags = this.tagsInput();
      const text = this.textInput();
      untracked(() => {
        const newRef = ref?.url !== this.prevRef?.url;
        const changesRef = !this.initialized || ref?.modifiedString !== this.prevRef?.modifiedString || newRef;
        const changesTags = !isEqual(tags, this.prevTags);
        const changesText = text !== this.prevText;
        this.initialized = true;
        this.prevRef = ref;
        this.prevTags = tags;
        this.prevText = text;
        if (!changesRef && !changesTags && !changesText) return;
        if (this.hasUi() && !newRef) return;
        this.init();
      });
    });
    // Syncs an IntersectionObserver tracking whether a plugin UI that needs the wake lock is on screen
    effect(onCleanup => {
      if (!this.wakeLock() || !('IntersectionObserver' in window)) return;
      // A picture-in-picture viewer is in another top-level document this observer cannot see, so it is always on screen
      const observer = new IntersectionObserver(entries => this.onScreen.set(
        entries[entries.length - 1].isIntersecting || this.el.nativeElement.ownerDocument !== document));
      observer.observe(this.el.nativeElement);
      onCleanup(() => observer.disconnect());
    });
    // Syncs the screen wake lock while a plugin UI that needs it is on screen
    effect(onCleanup => {
      if (!this.wakeLock() || !this.onScreen()) return;
      onCleanup(untracked(() => this.wakeLocks.acquire()));
    });
    effect(() => {
      this.config.mobile();
      untracked(() => this.resizeEmbed());
    });
    effect(() => {
      const value = this.videoEl();
      untracked(() => this.setVideo(value));
    });
    effect(() => {
      const value = this.audioEl();
      untracked(() => this.setAudio(value));
    });
    effect(() => {
      const value = this.pdfIframeEl();
      untracked(() => this.setPdfIframe(value));
    });
    effect(() => {
      const oembed = this.oembed();
      this.iframe();
      if (oembed === undefined || !this.embedIframe()) return;
      untracked(() => this.setOembed(oembed));
    });
  }

  init() {
    this.measureLayout();
    this.sizeEmbed();
    this.reload(this.currentAudio);
    this.reload(this.currentVideo);
    this.setPdfIframe(this.pdfIframeEl());
  }

  private sizeEmbed() {
    const ref = this.ref();
    const layout = this.layout();
    if (hasTag('plugin/fullscreen', ref)) {
      this.embedSize.set({ width: screen.width, height: screen.height });
    } else {
      this.embedSize.set({
        width: ref?.plugins?.['plugin/embed']?.width || ((hasTag('plugin/thread', this.tags() || ref?.tags) || !this.config.mobile()) ? Math.floor(layout.parentWidth * 0.6) : layout.parentWidth - 16),
        height: ref?.plugins?.['plugin/embed']?.height || (this.config.mobile() ? layout.height : Math.floor(layout.height * 0.8)),
      });
    }
  }

  /**
   * Fetch the oEmbed again sized for the new layout when switching between mobile and desktop.
   */
  private resizeEmbed() {
    const size = this.embedSize();
    if (!size) return;
    this.measureLayout();
    this.sizeEmbed();
    if (isEqual(size, this.embedSize())) return;
    const i = this.iframe()?.nativeElement;
    if (!i) return;
    i.style.width = '';
    i.style.height = '';
    i.style.transform = '';
    i.style.marginRight = '';
    i.style.marginBottom = '';
    // The resize handle moves percentage widths onto the container (see followChild)
    const container = i.parentElement;
    if (container) {
      container.style.width = '';
      container.style.height = '';
    }
  }

  private readonly initializeLayout = afterNextRender(() => this.measureLayout());

  measureLayout() {
    const parentWidth = this.el.nativeElement.parentElement?.offsetWidth || 0;
    const height = window.innerHeight;
    const landscape = window.matchMedia?.('(orientation: landscape)').matches || false;
    const layout = this.layout();
    if (layout.parentWidth !== parentWidth || layout.height !== height || layout.landscape !== landscape) {
      this.layout.set({ parentWidth, height, landscape });
    }
  }

  onKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    const image = this.imageEl()?.nativeElement;
    if (image && event.target === this.el.nativeElement && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.copyImage(image);
      return;
    }
    if (this.currentVideo) {
      handleMediaKeydown(event, this.currentVideo);
      return;
    }
    if (this.currentAudio) {
      handleMediaKeydown(event, this.currentAudio);
      return;
    }
    const video = this.el.nativeElement.querySelector('video') as HTMLVideoElement;
    if (video) {
      handleMediaKeydown(event, video);
      return;
    }
    const audio = this.el.nativeElement.querySelector('audio') as HTMLAudioElement;
    if (audio) handleMediaKeydown(event, audio);
  }

  private readonly destroyCleanup = inject(DestroyRef).onDestroy(() => {
    this.removeAudioListener();
    this.removeVideoListener();
  });

  readonly pluginClasses = computed(() => {
    return this.css + ' ' + templates(this.tags(), 'plugin')
      .map(t => t.replace(/\//g, '_').replace(/\./g, '-'))
      .join(' ');
  });

  readonly title = computed(() => {
    if (this.ref()?.tags?.includes('plugin/alt') || this.tags()?.includes('plugin/alt')) {
      return this.text() || this.ref()?.comment;
    }
    return undefined;
  });

  private setVideo(value: ElementRef<HTMLVideoElement> | undefined) {
    this.removeVideoListener();
    if (!value) return;
    const video = value.nativeElement;
    this.currentVideo = video;
    this.videoKeydownHandler = (e: KeyboardEvent) => handleMediaKeydown(e, video);
    video.addEventListener('keydown', this.videoKeydownHandler, { capture: true });
    this.fullscreenKeydownHandler = (e: KeyboardEvent) => {
      if (document.fullscreenElement === video && !e.defaultPrevented) {
        handleMediaKeydown(e, video);
      }
    };
    document.addEventListener('keydown', this.fullscreenKeydownHandler, { capture: true });
    this.fullscreenChangeHandler = () => {
      if (!document.fullscreenElement && this.currentVideo) {
        this.el.nativeElement.focus();
      }
    };
    document.addEventListener('fullscreenchange', this.fullscreenChangeHandler);
    if (video.canPlayType('application/vnd.apple.mpegurl')) return;
    if (!this.hls()) return;
    import('hls.js').then(({ default: Hls }) => {
      if (this.currentVideo !== video || !Hls.isSupported()) return;
      const hls = new Hls();
      hls.loadSource(this.videoUrl());
      hls.attachMedia(video);
    });
  }

  private wasFullscreen = false;
  /**
   * Zoomed oEmbeds (ex. Tweets) get a new width in fullscreen, so follow their height again
   * even if they stopped reporting it long ago.
   */
  onFullscreenChange() {
    // Nested viewers (ex. oEmbeds in fullscreen markdown) are inside the fullscreen element
    const fullscreen = !!document.fullscreenElement?.contains(this.el.nativeElement);
    if (fullscreen === this.wasFullscreen) return;
    this.wasFullscreen = fullscreen;
    const i = this.iframe()?.nativeElement;
    if (i && this.zoom()) followHeight(i);
  }

  setVideoRatio(video: HTMLVideoElement) {
    if (!video.videoWidth || !video.videoHeight) return;
    video.style.setProperty('--video-ratio', '' + video.videoWidth / video.videoHeight);
  }

  private setAudio(value: ElementRef<HTMLAudioElement> | undefined) {
    this.removeAudioListener();
    if (!value) return;
    const audio = value.nativeElement;
    this.currentAudio = audio;
    this.audioKeydownHandler = (e: KeyboardEvent) => handleMediaKeydown(e, audio);
    audio.addEventListener('keydown', this.audioKeydownHandler, { capture: true });
  }

  private setPdfIframe(value: ElementRef<HTMLIFrameElement> | undefined) {
    if (!value) return;
    const iframe = value.nativeElement;
    const url = this.pdf();
    if (!url) return;
    iframe.style.width ||= this.embedWidth();
    iframe.style.height ||= this.embedHeight();
    // Frame our own cache directly so the PDF viewer can stream it with range requests.
    // The server sandboxes cache responses (opaque origin).
    setIframeSrc(iframe, this.proxy.getFetch(url, this.currentOrigin(), this.getFilename()));
  }

  setOembed(oembed: Oembed | null) {
    const iframe = this.iframe();
    if (oembed?.type === 'photo') return;
    if (iframe) {
      const i = iframe.nativeElement;
      this.embedReady.set(false);
      if (oembed) {
        this.embeds.writeIframe(oembed, i, this.embedWidth(), true)
          .then(() => {
            if (this.oembed() !== oembed || this.iframe()?.nativeElement !== i) return;
            // Players fill their iframe, so CSS may shrink them while keeping their shape (ex. markdown in fullscreen)
            const ratio = oembed.html?.startsWith('<iframe') && oembed.width && oembed.height;
            i.style.aspectRatio = ratio ? `${oembed.width} / ${oembed.height}` : '';
            i.classList.toggle('keep-ratio', !!ratio);
            const width = this.embedSize()?.width || 0;
            if (oembed.width! > width) {
              const s = width / oembed.width!;
              const marginLeft = oembed.width! - width;
              const marginTop = marginLeft * oembed.height! / oembed.width!;
              i.style.transform = `scale(${s}, ${s})`;
              i.style.transformOrigin = 'top left';
              i.style.marginRight = -1 * marginLeft + 'px';
              i.style.marginBottom = -1 * marginTop + 'px';
            }
            this.embedReady.set(true);
              });
      } else {
        i.style.aspectRatio = '';
        i.classList.remove('keep-ratio');
        const url = this.embed()?.url || this.ref()?.url || '';
        if (url.startsWith('cache:')) {
          // The server sandboxes cache responses (opaque origin)
          setIframeSrc(i, this.proxy.getFetch(url, this.currentOrigin(), this.getFilename()));
        } else {
          setIframeSrc(i, embedUrl(url));
        }
        if (!i.style.width) i.style.width = this.embedWidth();
        if (!i.style.height) i.style.height = this.embedHeight();
        this.embedReady.set(true);
      }
    }
  }

  readonly mod = computed(() => {
    if (!this.admin.getPlugin('plugin/mod')) return false;
    if (!hasTag('plugin/mod', this.currentTags()))  return false;
    return this.ref()?.plugins?.['plugin/mod'];
  });

  readonly hls = computed(() => {
    return getExtension(this.ref()?.plugins?.['plugin/video']?.url || this.ref()?.url) === '.m3u8' || this.tags()?.includes('plugin/hls');
  });

  readonly twitter = computed(() => {
    return ['Twitter', 'X'].includes(this.oembed()?.provider_name!);
  });

  readonly zoom = computed(() => {
    const html = this.oembed()?.html;
    return html && !html.startsWith('<iframe');
  });

  readonly resizable = computed(() => {
    if (this.ref()?.plugins?.['plugin/embed']?.noResize) return false;
    const html = this.oembed()?.html;
    return !html || html.startsWith('<iframe');
  });

  readonly hasUi = computed(() => this.admin.hasPluginUi(this.currentTags()));

  readonly editingRef = computed<Ref | undefined>(() => {
    if (!hasTag('plugin/editing', this.currentTags())) return undefined;
    const data = this.ref()?.plugins?.['plugin/editing'];
    if (!data) return undefined;
    const result = mapRef({ ...data, url: this.ref()?.url, origin: this.ref()?.origin });
    if (!result.created) result.created = this.ref()?.created;
    return result;
  });

  readonly hideComment = computed(() => {
    if (this.ref()?.tags?.includes('plugin/alt') || this.tags()?.includes('plugin/alt')) return true;
    if (this.admin.getPlugin('plugin/table') && hasTag('plugin/table', this.currentTags())) return false;
    return this.hasUi() || (this.pdf() && !this.ref()?.plugins?.['plugin/pdf']?.showAbstract);
  });

  readonly currentOrigin = computed(() => {
    return this.origin() || this.ref()?.origin || this.store.account.origin();
  });

  readonly currentText = computed(() => {
    if (this.hideComment()) return '';
    const value = this.text() || this.ref()?.comment || '';
    if (!value) return '';
    if (this.ref()?.title || this.text() || hasTag('plugin/comment', this.ref()) || hasTag('plugin/thread', this.ref()) || this.store.view.current() === 'ref/thread' || hasComment(this.ref()?.comment)) {
      return value;
    }
    return '';
  });

  readonly currentCode = computed(() => {
    if (!this.code()) return '';
    const value = this.text() || this.ref()?.comment || '';
    return '```' + this.codeLang() + '\n' + value + '\n```';
  });

  readonly currentTags = computed(() => {
    const tags = this.tags() || this.ref()?.tags || [];
    return this.image() ? without(tags, 'plugin/embed') : tags;
  });

  readonly thread = computed(() => {
    if (!this.admin.getPlugin('plugin/thread')) return false;
    return hasTag('plugin/thread', this.currentTags()) || pluginResponses(this.ref(), 'plugin/thread');
  });

  readonly embed = computed(() => {
    if (!hasTag('plugin/embed', this.currentTags())) return undefined;
    return this.ref()?.plugins?.['plugin/embed'];
  });

  readonly embedWidth = computed(() => {
    if (this.embed()?.width) return Math.min(this.embed().width, this.layout().parentWidth - ((this.thread() || !this.config.mobile()) ? 32 : 12)) + 'px';
    if (this.config.mobile() && !this.thread()) return '100%';
    if (this.config.mobile() && this.layout().landscape) return 'calc(100vw - 32px)';
    return this.config.huge() ? '67%' : '80%';
  });

  readonly embedHeight = computed(() => {
    if (this.embed()?.height) return Math.min(this.embed().height, this.layout().height) + 'px';
    if (this.config.mobile() && this.layout().landscape) {
      return '100vh';
    }
    return '67vh';
  });

  readonly embedIframe = computed(() => {
    return hasTag('plugin/embed', this.currentTags());
  });

  readonly audioUrl = computed(() => {
    if (!hasTag('plugin/audio', this.currentTags())) return '';
    const url = this.refOrDefault().plugins?.['plugin/audio']?.url || this.refOrDefault().url;
    if (!url) return '';
    if (url.startsWith('cache:') || this.admin.getPlugin('plugin/audio')?.config?.proxy) {
      return this.proxy.getFetch(url, this.currentOrigin(), this.getFilename($localize`Untitled Audio`));
    }
    return url;
  });

  readonly videoUrl = computed(() => {
    if (!hasTag('plugin/video', this.currentTags())) return '';
    const url = this.refOrDefault().plugins?.['plugin/video']?.url || this.refOrDefault().url;
    if (!url) return '';
    if (url.startsWith('cache:') || this.admin.getPlugin('plugin/video')?.config?.proxy) {
      return this.proxy.getFetch(url, this.currentOrigin(), this.getFilename($localize`Untitled Video`));
    }
    return url;
  });

  private readonly imageSrc = computed<string>(() => {
    if (!this.admin.getPlugin('plugin/image')) return '';
    if (!this.image() && !hasTag('plugin/image', this.currentTags())) return '';
    return this.image() || this.ref()?.plugins?.['plugin/image']?.url || this.ref()?.url || '';
  });

  private readonly imageProxied = computed(() => {
    const url = this.imageSrc();
    if (!url || url.startsWith('data:')) return false;
    return url.startsWith('cache:') || !!this.admin.getPlugin('plugin/image')?.config?.proxy;
  });

  readonly imageUrl = computed(() => {
    const url = this.imageSrc();
    if (!url) return '';
    if (this.imageProxied()) {
      return this.proxy.getFetch(url, this.currentOrigin(), this.getFilename($localize`Untitled Image`));
    }
    return url;
  });

  copyImage(el: HTMLElement) {
    const url = this.imageUrl();
    if (!url) return;
    const ref = this.ref();
    if (ref?.url) {
      const clip = new CustomEvent(CLIPBOARD_COPY_EVENT, { bubbles: true, cancelable: true, detail: ref });
      if (!this.el.nativeElement.dispatchEvent(clip)) {
        this.imageCopied(el);
        return;
      }
    }
    const image = this.imageProxied()
      ? firstValueFrom(this.proxy.fetch(this.imageSrc(), this.currentOrigin(), this.getFilename($localize`Untitled Image`)))
        .then(res => new Blob([res.data!], { type: res.mimeType || '' }))
      : Promise.resolve(url);
    copyImage(image)
      .catch(err => {
        console.warn('Could not copy image, copying URL instead', err);
        return copyText(this.el.nativeElement.ownerDocument, url);
      })
      .then(() => this.imageCopied(el), err => console.warn(err));
  }

  /**
   * Haptic and a quick wiggle: counter-clockwise, clockwise, counter-clockwise, rest.
   * The angle is scaled so the corners swing about 4px between the two extremes.
   */
  private imageCopied(el: HTMLElement) {
    if ('vibrate' in navigator) navigator.vibrate([2, 8, 8]);
    if (!el.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const radius = Math.hypot(el.offsetWidth, el.offsetHeight) / 2;
    if (!radius) return;
    const angle = 2 / radius;
    // Each swing to the opposite side is twice as far, so it gets twice the time
    el.animate([
      { transform: 'rotate(0rad)', offset: 0 },
      { transform: `rotate(${-angle}rad)`, offset: 1 / 6 },
      { transform: `rotate(${angle}rad)`, offset: 1 / 2 },
      { transform: `rotate(${-angle}rad)`, offset: 5 / 6 },
      { transform: 'rotate(0rad)', offset: 1 },
    ], { duration: 400, easing: 'linear' });
  }

  getFilename(d = $localize`Untitled`) {
    const url = this.ref()?.url;
    const ext = url ? getExtension(url) || '' : '';
    const filename = this.ref()?.title || d;
    return filename + (ext && !filename.toLowerCase().endsWith(ext) ? ext : '');
  }

  readonly code = computed(() => {
    return this.admin.getPlugin('plugin/code') && hasTag('plugin/code', this.currentTags());
  });

  readonly codeLang = computed(() => {
    if (!this.code()) return '';
    return codeLanguage(this.currentTags());
  });

  readonly qrUrl = computed(() => {
    if (!hasTag('plugin/qr', this.currentTags())) return '';
    return this.ref()?.plugins?.['plugin/qr']?.url || this.ref()?.url;
  });

  private readonly theme = computed(() => {
    return this.store.darkTheme() ? 'dark' : undefined;
  });

  readonly pdf = computed<string | undefined>(() => {
    return pdfEmbedUrl(this.admin.getPlugin('plugin/pdf'), this.ref(), this.repost());
  });

  /** Local plugin data and responses for plugin UIs in the editor preview. */
  private readonly previewPlugins = linkedSignal(() => {
    const plugins = this.previewPluginsInput() || {};
    const result: Record<string, any> = {};
    for (const tag in plugins) result[tag] = writeObj(plugins[tag]) || {};
    return result;
  });
  private readonly previewResponses = signal<string[]>([]);

  /** Plugin UI API for the editor preview. Edits go to the editor and never to the server. */
  private readonly previewActions = computed<PluginApi>(() => {
    const run = <T>(template: string, options?: FnOptions): Observable<T> => (options?.method || 'GET') === 'GET' ? this.actions.wrap().fn.run<T>(template, options) : EMPTY;
    const setTags = (tags: string[]) => {
      this.tags.set(tags);
      this.tagsChange.emit(tags);
    };
    const setComment = (comment: string) => {
      this.text.set(comment);
      this.comment.emit(comment);
    };
    return {
      comment: setComment,
      event: () => {},
      emit: () => {},
      download: (a: DownloadAction) => this.actions.download(a, this.refOrDefault()),
      fn: Object.assign(run, { run }),
      tag: (tag: string) => {
        const tags = this.tags() || [];
        setTags(hasTag(tag, tags) ? tags.filter(t => !expandedTagsInclude(t, tag)) : [...tags, tag]);
      },
      respond: (response: string, clear?: string[]) => {
        this.previewResponses.update(rs => rs.includes(response)
          ? without(rs, response)
          : [...rs.filter(r => !some(clear, c => expandedTagsInclude(r, c))), response]);
      },
      patch: (patch: Partial<Ref>) => {
        if (patch.plugins) {
          this.previewPlugins.update(plugins => ({ ...plugins, ...patch.plugins }));
        }
        const tags = uniq([...(patch.tags || this.tags() || []), ...Object.keys(patch.plugins || {})]);
        if (!isEqual(tags, this.tags() || [])) setTags(tags);
        if (patch.comment !== undefined) setComment(patch.comment);
      },
      watch: () => {
        const subject$ = new BehaviorSubject<RefUpdates>({ comment: this.text() } as RefUpdates);
        return {
          ref$: subject$,
          comment$: (comment: string) => {
            setComment(comment);
            subject$.next({ comment } as RefUpdates);
            return of();
          },
        };
      },
      append: () => {
        const subject$ = new Subject<string>();
        return {
          updates$: subject$,
          append$: (value: string) => {
            setComment(this.text() + value);
            subject$.next(value);
            return of();
          },
        };
      },
    };
  });

  readonly uiActions = computed<PluginApi>(() => {
    if (this.preview()) return this.previewActions();
    const actions = this.actions.wrap(this.ref());
    const api: PluginApi = {
      comment: (comment: string) => {
        if (this.ref()) {
          this.ref.update(ref => ({ ...ref!, comment }));
        } else {
          this.text.set(comment);
        }
        if (this.ref()?.modified) actions.comment(comment);
        this.comment.emit(comment);
      },
      event: (event: string) => {
        actions.event(event);
      },
      emit: (a: EmitAction) => {
        actions.emit(a);
      },
      download: (a: DownloadAction) => {
        actions.download(a);
      },
      fn: actions.fn,
      tag: (tag: string) => {
        if (this.ref()?.modified) actions.tag(tag);
      },
      respond: (response: string, clear?: string[]) => {
        if (this.ref()?.modified) actions.respond(response, clear);
      },
      watch: () => {
        if (this.ref()?.modified) return actions.watch();
        const subject$ = new BehaviorSubject<RefUpdates>({ comment: this.text() } as RefUpdates);
        return {
          ref$: subject$,
          comment$: (comment: string) => {
            this.text.set(comment);
            subject$.next({ comment: this.text() } as RefUpdates)
                return of();
          },
        };
      },
      append: () => {
        if (this.ref()?.modified) return actions.append();
        const subject$ = new Subject<string>();
        return {
          updates$: subject$,
          append$: (value: string) => {
            this.text.update(text => text + value);
            subject$.next(value);
                return of();
          },
        };
      },
    };
    if (!this.ref()?.modified || this.auth.writeAccess(this.ref()!)) {
      api.patch = (patch: Partial<Ref>) => {
        if (this.ref()?.modified) {
          actions.patch!(patch);
        } else {
          const ref = this.ref();
          if (!ref) return;
          const updated: Ref = { ...ref, ...patch };
          if (patch.plugins) {
            updated.plugins = { ...ref.plugins, ...patch.plugins };
            for (const updateTag of Object.keys(patch.plugins)) {
              if (!hasTag(updateTag, updated)) {
                updated.tags = [...(updated.tags || []), updateTag];
              }
            }
          }
          this.ref.set(updated);
        }
      };
    }
    return api;
  });

  /** Hydrated plugin UIs. Hydrating runs the template's deferred scripts, so only redo it when the inputs change. */
  readonly uiMarkdowns = computed(() => {
    const ref = this.refOrDefault();
    const actions = this.uiActions();
    return this.uis().map(ui => {
      const plugin = this.admin.getPlugin(ui.tag)!;
      return {
        tag: ui.tag,
        text: hydrate(plugin.config, 'ui', getPluginScope(plugin, ref, this.el.nativeElement, actions, this.preview())),
      };
    });
  });

  uiCss(tag: string) {
    return 'ui ' + tag.replace(/\//g, '_').replace(/\./g, '-');
  }

  readonly refOrDefault = computed(() => {
    if (this.ref()) return this.ref()!;
    if (!this.preview()) return { url: '', comment: this.text(), tags: this.tags() };
    return {
      url: '',
      comment: this.text(),
      tags: this.tags(),
      plugins: pickBy(this.previewPlugins(), (_, tag) => hasTag(tag, this.tags())),
      metadata: { userUrls: this.previewResponses() },
    } as Ref;
  });

  private removeAudioListener() {
    if (this.currentAudio && this.audioKeydownHandler) {
      this.currentAudio.removeEventListener('keydown', this.audioKeydownHandler, { capture: true });
    }
    this.currentAudio = undefined;
    this.audioKeydownHandler = undefined;
  }

  private removeVideoListener() {
    if (this.currentVideo && this.videoKeydownHandler) {
      this.currentVideo.removeEventListener('keydown', this.videoKeydownHandler, { capture: true });
    }
    this.currentVideo = undefined;
    this.videoKeydownHandler = undefined;
    if (this.fullscreenKeydownHandler) {
      document.removeEventListener('keydown', this.fullscreenKeydownHandler, { capture: true });
    }
    this.fullscreenKeydownHandler = undefined;
    if (this.fullscreenChangeHandler) {
      document.removeEventListener('fullscreenchange', this.fullscreenChangeHandler);
    }
    this.fullscreenChangeHandler = undefined;
  }

  private reload(m?: HTMLMediaElement) {
    if (!m) return;
    const autoplay = !m.paused;
    m.load();
    if (autoplay) {
      m.play().catch((error) => {
        console.warn('Playback deferred by browser autoplay restrictions:', error);
      });
    }
  }
}
