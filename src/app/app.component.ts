import { Component, computed, DestroyRef, inject, ViewContainerRef } from '@angular/core';
import { NavigationCancel, NavigationCancellationCode, NavigationEnd, NavigationError, NavigationSkipped, NavigationStart, Router, RouterOutlet } from '@angular/router';
import { filter, take } from 'rxjs';
import { environment } from '../environments/environment';
import { LoginPopupComponent } from './component/login-popup/login-popup.component';
import { SubscriptionBarComponent } from './component/subscription-bar/subscription-bar.component';
import { UserClipboardComponent } from './component/user-clipboard/user-clipboard.component';
import { userClipboardPlugin } from './mods/clipboard';
import { pdfPlugin, pdfUrl } from './mods/media/pdf';
import { pipPlugin } from './mods/system/pip';
import { archivePlugin, archiveUrl } from './mods/tools/archive';
import { AdminService } from './service/admin.service';
import { OriginService } from './service/api/origin.service';
import { ProxyService } from './service/api/proxy.service';
import { ConfigService } from './service/config.service';
import { Store } from './store/store';
import { createPip } from './util/embed';
import { isApple } from './util/keyboard';
import { trackTextareaResize } from './util/resize';
import { trackAndroidKeyboard } from './util/virtual-keyboard';
import { isInvalidModelsJson, isModelsJson, notModelsError } from './util/zip';
import { BusService } from './service/bus.service';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss'],
  host: {
    '[class.electron]': 'electron',
    '(window:blur)': 'removeHotkey()',
    '(window:offline)': 'offline()',
    '(window:online)': 'online()',
    '(window:paste)': 'paste($event)',
  },
  imports: [
    LoginPopupComponent,
    SubscriptionBarComponent,
    UserClipboardComponent,
    RouterOutlet,
  ],
})
export class AppComponent {
  config = inject(ConfigService);
  store = inject(Store);
  bus = inject(BusService);
  private admin = inject(AdminService);
  private proxy = inject(ProxyService);
  private origins = inject(OriginService);
  private router = inject(Router);
  private vc = inject(ViewContainerRef);


  electron = this.config.electron;

  readonly debug = computed(() => !environment.dev && this.store.account.debug());
  readonly website = computed(() => {
    const base = 'https://github.com/cjmalloy/jasper-ui';
    return !this.store.account.debug() && this.config.version
      ? base + '/releases/tag/' + this.config.version
      : base;
  });

  readonly pdfPlugin = computed(() => this.admin.getPlugin('plugin/pdf') as typeof pdfPlugin | undefined);
  readonly archivePlugin = computed(() => this.admin.getPlugin('plugin/archive') as typeof archivePlugin | undefined);
  readonly pipPlugin = computed(() => this.admin.getPlugin('plugin/pip') as typeof pipPlugin | undefined);
  readonly userClipboardPlugin = computed(() => this.admin.getPlugin('plugin/user/clipboard') as typeof userClipboardPlugin | undefined);

  constructor() {
    document.body.style.height = '';
    inject(DestroyRef).onDestroy(trackTextareaResize());
    inject(DestroyRef).onDestroy(trackAndroidKeyboard());
    window.addEventListener('keyup', event => {
      const hotkey = !this.hotkeyActive(event) || this.hotkey(event.key);
      if (this.store.hotkey() && hotkey) {
        this.store.hotkey.set(false);
        document.body.classList.remove('hotkey');
      }
    }, { capture: true });
    window.addEventListener('keydown', event => {
      const hotkey = this.hotkeyActive(event) || this.hotkey(event.key);
      if (this.store.hotkey() !== hotkey) {
        this.store.hotkey.set(hotkey);
        document.body.classList.toggle('hotkey', hotkey);
      }
    }, { capture: true });
    // Key events inside an iframe or outside the window never reach us, so resync when
    // the pointer crosses those boundaries or is pressed. Other boundary events are ignored:
    // Chrome fires them without modifier keys when a drag reflows elements under the pointer.
    const syncHotkey = (event: PointerEvent) => {
      const hotkey = this.hotkeyActive(event);
      if (this.store.hotkey() !== hotkey) {
        this.store.hotkey.set(hotkey);
        document.body.classList.toggle('hotkey', hotkey);
      }
    };
    const syncBoundary = (event: PointerEvent) => {
      const related = event.relatedTarget as Element | null;
      if (!related || related.tagName === 'IFRAME') syncHotkey(event);
    };
    window.addEventListener('pointerover', syncBoundary, { capture: true });
    window.addEventListener('pointerout', syncBoundary, { capture: true });
    window.addEventListener('pointerdown', syncHotkey, { capture: true });
    this.bus.on('pdf').subscribe(({ ref, repost }) => {
      const pdfPlugin = this.pdfPlugin();
      if (!pdfPlugin) return;
      let pdf = pdfUrl(pdfPlugin, ref, repost);
      if (!pdf) return;
      if (pdf.url.startsWith('cache:') || pdfPlugin.config?.proxy) pdf.url = this.proxy.getFetch(pdf.url, pdf.origin, (pdf.title || '') + (pdf.title?.toLowerCase().endsWith('.pdf') ? '' : '.pdf'));
      open(pdf.url, '_blank');
    });
    this.bus.on('archive').subscribe(({ ref, repost }) => {
      const archivePlugin = this.archivePlugin();
      if (!archivePlugin) return;
      let url = archiveUrl(archivePlugin, ref, repost);
      if (!url) return;
      open(url, '_blank');
    });
    this.bus.on('pip').subscribe(({ ref }) => {
      const pipPlugin = this.pipPlugin();
      if (!pipPlugin || !ref) return;
      createPip(this.vc, ref, pipPlugin.config?.windowConfig);
    });
    this.bus.on('browse').subscribe(({ ref }) => {
      if (!ref?.url) return;
      const path = this.router.serializeUrl(this.router.createUrlTree(['/browse', ref.url], {
        queryParams: { origin: ref.origin !== this.store.account.origin() ? ref.origin : undefined },
      }));
      open(new URL(path.replace(/^\//, ''), document.baseURI).href, '_blank', 'toolbar=no,menubar=no,noopener');
    });
    window.visualViewport?.addEventListener('resize', event => {
      const vv = event?.target as VisualViewport;
      this.store.viewportHeight.set(vv.height);
    });
    // Keep the splash up until the first page (a lazy chunk) has rendered
    this.router.events.pipe(
      filter(e => e instanceof NavigationEnd || e instanceof NavigationError || e instanceof NavigationSkipped
        // Redirects and superseded navigations continue in a new navigation
        || e instanceof NavigationCancel && e.code !== NavigationCancellationCode.Redirect && e.code !== NavigationCancellationCode.SupersededByNewNavigation),
      take(1),
    ).subscribe(() => document.body.classList.remove('init-theme'));
    let currentNavigationId = 0;
    this.router.events.pipe(
      filter(event => event instanceof NavigationStart)
    ).subscribe((event: NavigationStart) => {
      const isLinkClick = event.navigationTrigger === 'imperative';
      const isForwardButton = event.navigationTrigger === 'popstate' &&
        event.restoredState &&
        event.restoredState.navigationId > currentNavigationId;
      this.store.view.back.set(!isLinkClick && !isForwardButton);
      currentNavigationId = event.restoredState?.navigationId ?? event.id;
    });
  }

  readonly macos = isApple();

  hotkey(key: string) {
    return this.macos ? key === 'Meta' : key === 'Control';
  }

  hotkeyActive(event: KeyboardEvent | PointerEvent) {
    return this.macos ? event.metaKey : event.ctrlKey;
  }

  removeHotkey() {
    if (this.store.hotkey()) {
      this.store.hotkey.set(false);
      document.body.classList.remove('hotkey');
    }
  }

  offline() {
    if (!this.store.offline()) {
      this.store.offline.set(true);
    }
  }

  online() {
    if (this.store.offline()) {
      this.store.offline.set(false);
    }
  }

  paste(event: ClipboardEvent) {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const d = items[i];
      if (d?.kind === 'file') {
        this.upload(event, items);
        this.removeHotkey();
        return;
      }
    }
    this.upload(event, items);
  }

  dragOver(event: DragEvent) {
    event.preventDefault();
  }

  upload(event: Event, items?: DataTransferItemList) {
    if (!items) return;
    if ((event.target as HTMLElement)?.tagName === 'INPUT') return;
    if ((event.target as HTMLElement)?.tagName === 'TEXTAREA') return;
    if ((event.target as HTMLElement)?.isContentEditable) return;
    event.preventDefault();
    const files = [] as any;
    let text: DataTransferItem | undefined;
    for (let i = 0; i < items.length; i++) {
      const d = items[i];
      if (d?.kind === 'file') {
        files.push(d.getAsFile());
      } else if (d?.kind === 'string' && (d.type === 'application/json' || d.type === 'text/plain')) {
        if (!text || d.type === 'application/json') text = d;
      }
    }
    if (files.length) {
      this.uploadFiles(files);
    } else if (text) {
      text.getAsString(value => {
        if (!isModelsJson(value)) {
          if (isInvalidModelsJson(value)) alert(notModelsError());
          return;
        }
        this.uploadFiles([new File([value], 'upload.json', { type: 'application/json' })]);
      });
    }
  }

  private uploadFiles(files: File[]) {
    this.store.submit.addFiles(files);
    if (!this.store.submit.upload()) {
      this.router.navigate(['/submit/upload'], { queryParams: { tag: this.store.view.queryTags() }});
    }
  }

}
