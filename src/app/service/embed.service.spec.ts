/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, inject, ViewContainerRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { marked } from 'marked';
import { NEVER, of, throwError } from 'rxjs';

import { AdminService } from './admin.service';
import { ExtService } from './api/ext.service';
import { RefService } from './api/ref.service';
import { ConfigService } from './config.service';
import { EditorService } from './editor.service';
import { EmbedService, followHeight } from './embed.service';

@Component({ template: '' })
class HostComponent {
  vc = inject(ViewContainerRef);
}

describe('EmbedService', () => {
  let service: EmbedService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(EmbedService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('keeps the requested tag when inheriting a template view', () => {
    vi.spyOn(TestBed.inject(AdminService), 'view').mockReturnValue([{ tag: 'folder', origin: '', name: 'Folder', defaults: { cols: 2 } }] as any);

    expect(service['getExt']('folder/work', [])).toEqual(expect.objectContaining({ tag: 'folder/work', name: 'Folder', config: expect.objectContaining({ cols: 2 }) }));
  });

  describe('hashTag tokenizer', () => {
    function findHashTagToken(markdown: string): any {
      let found: any;
      marked.walkTokens(marked.lexer(markdown), t => {
        if (t.type === 'hashTag') found = t;
      });
      return found;
    }

    it('should link plain hashtag to /tag/notes', () => {
      const token = findHashTagToken('#notes');
      expect(token).toBeTruthy();
      expect(token.href).toBe('/tag/notes');
      expect(token.text).toBe('#notes');
    });

    it('should include query params in href for #notes?filter=...', () => {
      const token = findHashTagToken('#notes?filter=query/+user/chris');
      expect(token).toBeTruthy();
      expect(token.href).toBe('/tag/notes?filter=query/+user/chris');
      expect(token.text).toBe('#notes');
    });

    it('should include multiple query params', () => {
      const token = findHashTagToken('#notes?filter=query/+user/chris&sort=created');
      expect(token).toBeTruthy();
      expect(token.href).toBe('/tag/notes?filter=query/+user/chris&sort=created');
      expect(token.text).toBe('#notes');
    });

    it('should consume query params as part of the raw token', () => {
      const token = findHashTagToken('#notes?filter=query/+user/chris');
      expect(token.raw).toBe('#notes?filter=query/+user/chris');
    });
  });

  describe('math', () => {
    beforeEach(() => service.loadKatex());

    it('renders inline math inside parentheses with KaTeX', () => {
      const html = service.parse('Let ($X_1$) be a variable', true);
      expect(html).toContain('class="katex"');
      expect(html).not.toContain('$X_1$');
    });

    it('preserves inline math inside parentheses without KaTeX', () => {
      const html = service.parse('Let ($X_1$) be a variable', false);
      expect(html).not.toContain('class="katex"');
      expect(html).toContain('($X_1$)');
    });

    it('preserves math KaTeX does not render from markdown with KaTeX', () => {
      const html = service.parse('$x *y\nz* w$', true);
      expect(html).not.toContain('<em>');
      expect(html).toContain('$x *y\nz* w$');
    });
  });

  describe('render images', () => {
    function render(markdown: string) {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      const fixture = TestBed.createComponent(HostComponent);
      const el = fixture.nativeElement as HTMLElement;
      service.render(el, markdown, { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false });
      fixture.detectChanges();
      return el;
    }

    it('falls back to a link when the image mod is not installed', () => {
      vi.spyOn(TestBed.inject(AdminService), 'getPlugin').mockReturnValue(undefined);
      const el = render('<p><img src="https://example.com/a.png" alt="An image"></p>');
      expect(el.querySelector('img')).toBeNull();
      expect(el.querySelector('app-viewer')).toBeNull();
      const link = el.querySelector('a')!;
      expect(link.getAttribute('href')).toBe('https://example.com/a.png');
      expect(link.textContent).toContain('An image');
    });

    it('embeds an image viewer when the image mod is installed', () => {
      vi.spyOn(TestBed.inject(AdminService), 'getPlugin').mockImplementation((tag: string) => tag === 'plugin/image' ? { tag } as any : undefined);
      const el = render('<p><img src="https://example.com/a.png" alt="An image"></p>');
      expect(el.querySelector('app-viewer')).not.toBeNull();
    });
  });

  describe('renderDocument', () => {
    beforeEach(() => {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
    });

    it('replaces media with inert placeholders', () => {
      const doc = service.renderDocument([
        '![x](https://example.com/a.png)',
        '<img srcset="https://example.com/s.png 1x, https://example.com/l,big.png 2x">',
        '<picture style="width: 10px"><source srcset="https://example.com/p.png"><img alt="pic"></picture>',
        '<audio><source src="https://example.com/a.mp3"></audio>',
        '<video><source src="https://example.com/v.mp4"></video>',
      ].join('\n\n'));
      expect(doc.querySelectorAll('img, picture, source, audio, video, iframe').length).toBe(0);
      const embeds = Array.from(doc.querySelectorAll<HTMLElement>('.md-embed')).map(e => [e.dataset.plugin, e.dataset.url]);
      expect(doc.querySelector('.inline-embed')!.textContent).toBe('https://example.com/a.png');
      expect(embeds).toEqual([
        ['plugin/image', 'https://example.com/l,big.png'],
        ['plugin/image', 'https://example.com/p.png'],
        ['plugin/audio', 'https://example.com/a.mp3'],
        ['plugin/video', 'https://example.com/v.mp4'],
      ]);
      expect(doc.querySelector<HTMLElement>('[data-url="https://example.com/p.png"]')!.dataset.alt).toBe('pic');
      expect(doc.querySelector<HTMLElement>('[data-url="https://example.com/p.png"]')!.dataset.width).toBe('10px');
    });

    it('leaves iframes and svg images untouched when the sanitizer is disabled', () => {
      const html = '<iframe sandbox="" src="https://example.com/embed"></iframe><svg><image href="https://example.com/a.png"></image></svg>';
      const doc = service.renderDocument(html, '', false, true);
      expect(doc.querySelector('iframe')!.getAttribute('sandbox')).toBe('');
      expect(doc.querySelector('.md-embed')).toBeNull();
      expect(doc.querySelector('svg image')).toBeTruthy();
    });

    describe('escaping', () => {
      const parse = (markdown: string) => new DOMParser().parseFromString(service.parse(markdown), 'text/html');

      it('decodes entities once in image alt and title', () => {
        const img = parse('![A &amp; B][i]\n\n[i]: https://example.com/a.png "C &amp; D"').querySelector('img')!;
        expect(img.alt).toBe('A & B');
        expect(img.title).toBe('C & D');
      });

      it('decodes entities once in inline embed tooltips', () => {
        expect(parse('![A &amp; B][i]\n\n[i]: /ref/x').querySelector<HTMLElement>('.inline-embed')!.title).toBe('A & B');
        expect(parse('![x](https://example.com/a.png "A &amp; B")').querySelector<HTMLElement>('.inline-embed')!.title).toBe('A & B');
        expect(parse('![=](comment:x "A &amp; B")').querySelector<HTMLElement>('.inline-ref')!.title).toBe('A & B');
      });

      it('decodes entities once in link titles', () => {
        expect(parse('[x](https://example.com "A &amp; B")').querySelector('a')!.title).toBe('A & B');
      });

      it('leaves no title when an inline embed has none', () => {
        expect(parse('![](comment:x)').querySelector<HTMLElement>('.inline-embed')!.title).toBe('');
      });

      it('uses plain text from custom syntax in image alt text', () => {
        expect(parse('![#science +user/alice [[Page]] ^up][i]\n\n[i]: https://example.com/a.png').querySelector('img')!.alt).toBe('#science +user/alice Page up');
        expect(parse('![#science ^up][i]\n\n[i]: /ref/x').querySelector<HTMLElement>('.inline-embed')!.title).toBe('#science up');
      });

      it('keeps literal character references from code spans and escapes in image alt text', () => {
        expect(parse('![`&copy;` \\&copy; &copy;][i]\n\n[i]: https://example.com/a.png').querySelector('img')!.alt).toBe('&copy; &copy; ©');
        expect(parse('![`&copy;` \\&copy; &copy;][i]\n\n[i]: /ref/x').querySelector<HTMLElement>('.inline-embed')!.title).toBe('&copy; &copy; ©');
      });

      it('keeps hard breaks and drops formatting in image alt text', () => {
        expect(parse('![foo\\\nbar][i]\n\n[i]: https://example.com/a.png').querySelector('img')!.alt).toBe('foo\nbar');
        expect(parse('![**bold** `<code>`][i]\n\n[i]: https://example.com/a.png').querySelector('img')!.alt).toBe('bold <code>');
      });

      it.each([
        '![" onerror="alert(1)][i]\n\n[i]: https://example.com/a.png',
        '![" onerror="alert(1)][i]\n\n[i]: /ref/x',
        '![x][i]\n\n[i]: https://example.com/a.png "\\" onerror=\\"alert(1)"',
        '![x](https://example.com/a.png "\\" onerror=\\"alert(1)")',
        '[x](https://example.com "\\" onerror=\\"alert(1)")',
        '![=](comment:x "\\" onerror=\\"alert(1)")',
        '![](comment:x "\\" onerror=\\"alert(1)")',
        '![+](comment:x"onerror="alert(1))',
        '![](comment:x<img/src/onerror=alert(1)>)',
        '#science?x"onerror="alert(1)',
        '[[<img src=x onerror=alert(1)>]]',
        '![[<img src=x onerror=alert(1)>]]',
      ])('cannot inject attributes or elements: %s', markdown => {
        const doc = parse(markdown);
        expect(doc.querySelector('[onerror]')).toBeNull();
        expect(doc.querySelectorAll('img').length).toBeLessThanOrEqual(1);
        expect(doc.querySelector('img:not([src^="https://example.com/"])')).toBeNull();
      });
    });

    it('removes iframes when sanitizing', () => {
      expect(service.renderDocument('<iframe src="https://example.com/embed"></iframe>').querySelector('iframe, .md-embed')).toBeNull();
    });

    it('keeps Jasper URI schemes and blocks script URIs', () => {
      const doc = service.renderDocument('[x](tag:/science) [j](javascript:alert(1)) <a href="vbscript:x">v</a> <a href="data:text/html,x">d</a>');
      const links = Array.from(doc.querySelectorAll('a')).map(a => a.getAttribute('href'));
      expect(links).toEqual(['tag:/science', null, null, null]);
    });

    it('falls back to src when no srcset candidates are valid', () => {
      const doc = service.renderDocument('<img srcset="bad.png 999w 2x, worse.png 0x" src="https://example.com/ok.png">');
      expect(doc.querySelector<HTMLElement>('.md-embed')!.dataset.url).toBe('https://example.com/ok.png');
    });

    it('strips scripts and event handlers', () => {
      const doc = service.renderDocument('<p onclick="alert(1)">hi</p><script>alert(1)</script>');
      expect(doc.querySelector('script')).toBeNull();
      expect(doc.querySelector('[onclick]')).toBeNull();
      expect(doc.body.textContent).toContain('hi');
    });

    it('renders wiki links, hashtags and user tags', () => {
      const html = service.renderDocument('[[double bracket]] #science +user/alice').body.innerHTML;
      expect(html).toContain('class="wiki ref"');
      expect(html).toContain('<a class="tag" href="/tag/science" title="#science">#science</a>');
      expect(html).toContain('<a class="user tag" href="/tag/+user/alice" title="User +user/alice">+user/alice</a>');
    });

    it('appends the origin to user tags without an origin', () => {
      const doc = service.renderDocument('+user/alice', '@other');
      expect(doc.querySelector('.user.tag')!.getAttribute('href')).toBe('/tag/+user/alice@other');
    });

    it('preserves the source map', () => {
      const doc = service.renderDocument('# Title\n\nParagraph');
      expect(doc.querySelector('h1')!.getAttribute('aria-posinset')).toBe('0');
      expect(doc.querySelector('p')!.getAttribute('aria-posinset')).toBe('9');
    });
  });

  describe('toggles', () => {
    it('recovers when expanding fails', () => {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      vi.spyOn(TestBed.inject(AdminService), 'getEmbedPluginsForUrl').mockReturnValue([]);
      vi.spyOn(TestBed.inject(EditorService), 'getUrlType').mockReturnValue('tag');
      const loadQuery = vi.spyOn(service, 'loadQuery$').mockReturnValue(throwError(() => new Error('fail')));
      const fixture = TestBed.createComponent(HostComponent);
      const el = fixture.nativeElement as HTMLElement;
      service.render(el, '<span class="toggle toggle-embed" title="/tag/science">x</span>', { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false });
      const toggle = el.querySelector<HTMLElement>('.toggle')!;
      const plus = toggle.querySelector<HTMLElement>('.toggle-plus')!;
      const x = toggle.querySelector<HTMLElement>('.toggle-x')!;

      toggle.click();
      expect(plus.style.display).toBe('block');
      expect(x.style.display).toBe('none');
      toggle.click();
      expect(loadQuery).toHaveBeenCalledTimes(2);
    });

    it('expands ![-] toggles by default', () => {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      vi.spyOn(TestBed.inject(AdminService), 'getEmbedPluginsForUrl').mockReturnValue([]);
      vi.spyOn(TestBed.inject(EditorService), 'getUrlType').mockReturnValue('tag');
      const loadQuery = vi.spyOn(service, 'loadQuery$').mockReturnValue(NEVER);
      const fixture = TestBed.createComponent(HostComponent);
      const el = fixture.nativeElement as HTMLElement;
      service.render(el, '![-](/tag/science) ![+](/tag/math)', { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false });
      const toggles = el.querySelectorAll<HTMLElement>('.toggle.toggle-embed');
      expect(toggles.length).toBe(2);
      expect(loadQuery).toHaveBeenCalledTimes(1);
      expect(toggles[0].querySelector<HTMLElement>('.toggle-x')!.style.display).toBe('block');
      expect(toggles[1].querySelector<HTMLElement>('.toggle-plus')!.style.display).toBe('');
    });

    it('adds a toggle to links to Refs with embeds', () => {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      const ref = { url: 'https://example.com/paper', origin: '', tags: ['plugin/pdf'] };
      const getCurrent = vi.spyOn(TestBed.inject(RefService), 'getCurrent').mockReturnValue(of(ref));
      vi.spyOn(TestBed.inject(RefService), 'exists').mockReturnValue(of(true));
      vi.spyOn(TestBed.inject(AdminService), 'getEmbeds').mockImplementation(r => r ? ['plugin/pdf'] : []);
      const fixture = TestBed.createComponent(HostComponent);
      const el = fixture.nativeElement as HTMLElement;
      service.render(el, '[paper](https://example.com/paper) [tag](/tag/science)', { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false });
      expect(getCurrent).toHaveBeenCalledTimes(1);
      expect(getCurrent).toHaveBeenCalledWith('https://example.com/paper');
      const toggles = el.querySelectorAll<HTMLElement>('.toggle.toggle-embed');
      expect(toggles.length).toBe(2);
      expect(toggles[0].title).toBe('https://example.com/paper');
      expect(toggles[0].querySelector('.toggle-plus')).not.toBeNull();
    });

    it('does not add a toggle to links without a Ref', () => {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      vi.spyOn(TestBed.inject(RefService), 'getCurrent').mockReturnValue(throwError(() => ({ status: 404 })));
      vi.spyOn(TestBed.inject(RefService), 'exists').mockReturnValue(of(false));
      const fixture = TestBed.createComponent(HostComponent);
      const el = fixture.nativeElement as HTMLElement;
      service.render(el, '[page](https://example.com/page)', { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false });
      expect(el.querySelector('.toggle')).toBeNull();
    });

    function lookups(markdown: string, islands = false) {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      vi.spyOn(TestBed.inject(AdminService), 'getEmbedPluginsForUrl').mockImplementation(url => url.endsWith('.pdf') ? [{ tag: 'plugin/pdf' } as any] : []);
      vi.spyOn(TestBed.inject(RefService), 'exists').mockReturnValue(of(false));
      const getCurrent = vi.spyOn(TestBed.inject(RefService), 'getCurrent').mockReturnValue(throwError(() => ({ status: 404 })));
      const fixture = TestBed.createComponent(HostComponent);
      const ctx = { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false };
      if (islands) {
        const tokens = service.lex(markdown);
        const { root, islands } = service.renderBlock({ tokens } as any, tokens.links);
        fixture.nativeElement.appendChild(root);
        islands.forEach((island, start) => service.hydrateIsland(start, island, ctx));
      } else {
        service.render(fixture.nativeElement, markdown, ctx);
      }
      return getCurrent.mock.calls.map(c => c[0]);
    }

    it('does not look up links that already have a toggle', () => {
      expect(lookups('[paper](https://example.com/a.pdf)')).toEqual([]);
    });

    it('does not look up links followed by an explicit toggle for the same URL', () => {
      expect(lookups('[paper](https://example.com/paper)![+](https://example.com/paper)')).toEqual([]);
    });

    it('does not look up links that already have a toggle when hydrating islands', () => {
      expect(lookups('[paper](https://example.com/a.pdf) [page](https://example.com/page)', true)).toEqual(['https://example.com/page']);
    });

    it('looks up links followed by a toggle for another URL', () => {
      expect(lookups('[paper](https://example.com/paper) and ![+](https://example.com/other)')).toEqual(['https://example.com/paper']);
    });

    it('looks up links directly followed by a toggle for another URL', () => {
      expect(lookups('[paper](https://example.com/paper)![+](https://example.com/other)')).toEqual(['https://example.com/paper']);
    });
  });

  describe('inline refs', () => {
    it('shows a tag card for queries', () => {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      const getCachedExt = vi.spyOn(TestBed.inject(ExtService), 'getCachedExt').mockReturnValue(of({ tag: 'science', origin: '', name: 'Science' }));
      const getCurrent = vi.spyOn(TestBed.inject(RefService), 'getCurrent');
      const fixture = TestBed.createComponent(HostComponent);
      const el = fixture.nativeElement as HTMLElement;
      service.render(el, '![=](/tag/science)', { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false });
      expect(getCachedExt).toHaveBeenCalledWith('science');
      expect(getCurrent).not.toHaveBeenCalled();
      expect(el.querySelector('.inline-ref')).toBeNull();
      expect(el.querySelector('app-ext')).not.toBeNull();
    });

    it('keeps bookmark params on tag cards', async () => {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      const getCachedExt = vi.spyOn(TestBed.inject(ExtService), 'getCachedExt').mockReturnValue(of({ tag: 'science', origin: '', name: 'Science' }));
      const fixture = TestBed.createComponent(HostComponent);
      const el = fixture.nativeElement as HTMLElement;
      service.render(el, '![=](/tag/science?search=astronomy&filter=a&filter=b&constructor=x)', { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false });
      fixture.detectChanges();
      expect(getCachedExt).toHaveBeenCalledWith('science');
      await fixture.whenStable();
      expect(el.querySelector('app-ext .link a')!.getAttribute('href')).toBe('/tag/science?search=astronomy&filter=a&filter=b&constructor=x');
    });

    it('links tag cards to the query as written', async () => {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      vi.spyOn(TestBed.inject(ExtService), 'getCachedExt').mockReturnValue(of({ tag: 'science', origin: '@remote', name: 'Science' }));
      const fixture = TestBed.createComponent(HostComponent);
      const el = fixture.nativeElement as HTMLElement;
      service.render(el, '![=](/tag/science)', { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false });
      fixture.detectChanges();
      await fixture.whenStable();
      expect(el.querySelector('app-ext .link a')!.getAttribute('href')).toBe('/tag/science');
    });

    it('loads the Ref for tag URLs', () => {
      vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
      const getCachedExt = vi.spyOn(TestBed.inject(ExtService), 'getCachedExt');
      const getCurrent = vi.spyOn(TestBed.inject(RefService), 'getCurrent').mockReturnValue(of(null as any));
      const fixture = TestBed.createComponent(HostComponent);
      const el = fixture.nativeElement as HTMLElement;
      service.render(el, '![=](tag:/history)', { vc: fixture.componentInstance.vc, origin: '', mermaid: false, clipboard: false });
      expect(getCurrent).toHaveBeenCalledWith('tag:/history');
      expect(getCachedExt).not.toHaveBeenCalled();
    });
  });

  describe('followHeight', () => {
    function setup(zoom: boolean) {
      const container = document.createElement('div');
      if (zoom) container.classList.add('zoom');
      const iframe = document.createElement('iframe');
      container.appendChild(iframe);
      document.body.appendChild(container);
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => container });
      followHeight(iframe);
      window.dispatchEvent(new MessageEvent('message', { data: { jasperIframeHeight: 420 }, source: iframe.contentWindow }));
      container.remove();
      delete (document as any).fullscreenElement;
      return iframe;
    }

    it('follows the content height of zoomed oEmbeds in fullscreen', () => {
      expect(setup(true).style.height).toBe('420px');
    });

    it('ignores the content height of other iframes in fullscreen', () => {
      expect(setup(false).style.height).toBe('');
    });
  });
});
