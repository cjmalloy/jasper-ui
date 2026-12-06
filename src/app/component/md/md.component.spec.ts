/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { outputToObservable } from '@angular/core/rxjs-interop';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfigService } from '../../service/config.service';
import { EmbedService } from '../../service/embed.service';
import { pele } from '../../util/mermaid';

import { MdComponent } from './md.component';

describe('MdComponent', () => {
  let component: MdComponent;
  let fixture: ComponentFixture<MdComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ]
    }).compileComponents();

    vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
    fixture = TestBed.createComponent(MdComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('mermaid', false);
    fixture.componentRef.setInput('clipboard', false);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should render a table when the table plugin is added after the text', async () => {
    fixture.componentRef.setInput('text', 'a,b\n1,2');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('table')).toBeNull();

    fixture.componentRef.setInput('plugins', ['plugin/table']);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('table')).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('a,b');

    fixture.componentRef.setInput('plugins', []);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('a,b');
  });

  it('should render KaTeX when the LaTeX plugin is enabled', async () => {
    fixture.componentRef.setInput('plugins', ['plugin/latex']);
    fixture.componentRef.setInput('text', '$x^2$');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('$x^2$');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.katex')).toBeTruthy();
  });

  it('should not render KaTeX without the LaTeX plugin', () => {
    fixture.componentRef.setInput('text', '$x^2$');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.katex')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('$x^2$');
  });

  it('should emit postProcessMarkdown after rendering', async () => {
    const ready = firstValueFrom(outputToObservable(component.postProcessMarkdown));
    fixture.componentRef.setInput('text', 'Hello');
    fixture.detectChanges();
    await ready;

    expect(fixture.nativeElement.textContent).toContain('Hello');
  });

  it('should only re-render when text, plugins or origin change', () => {
    const embeds = TestBed.inject(EmbedService);
    const render = vi.spyOn(embeds, 'render');
    fixture.componentRef.setInput('text', 'Hello');
    fixture.componentRef.setInput('plugins', ['plugin/latex']);
    fixture.detectChanges();
    fixture.detectChanges();
    fixture.componentRef.setInput('plugins', ['plugin/latex']);
    fixture.detectChanges();
    expect(render).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('origin', '@other');
    fixture.detectChanges();
    expect(render).toHaveBeenCalledTimes(2);
  });

  it('should not re-render when tags that do not affect rendering change', () => {
    const embeds = TestBed.inject(EmbedService);
    const render = vi.spyOn(embeds, 'render');
    fixture.componentRef.setInput('text', 'Hello');
    fixture.componentRef.setInput('plugins', ['plugin/thread', '+plugin/error']);
    fixture.detectChanges();
    const p = fixture.nativeElement.querySelector('p');

    fixture.componentRef.setInput('plugins', ['plugin/thread']);
    fixture.detectChanges();
    expect(render).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('p')).toBe(p);
  });

  it('should never attach images to the live DOM before hydration', () => {
    const embeds = TestBed.inject(EmbedService);
    const imageSpy = vi.spyOn(window, 'Image');
    const srcSpy = vi.spyOn(HTMLImageElement.prototype, 'src', 'set');
    let imagesAtAttach = -1;
    let placeholdersAtAttach = -1;
    vi.spyOn(embeds, 'hydrate').mockImplementation(host => {
      imagesAtAttach = host.querySelectorAll('img, picture, source').length;
      placeholdersAtAttach = host.querySelectorAll('.md-embed').length;
      return () => {};
    });
    fixture.componentRef.setInput('disableSanitizer', true);
    fixture.componentRef.setInput('text', '![a](https://example.com/a.png)\n\n<img src="https://example.com/b.png" onerror="alert(1)">\n\n<picture><source srcset="https://example.com/c.png"><img></picture>');
    fixture.detectChanges();

    expect(imagesAtAttach).toBe(0);
    expect(placeholdersAtAttach).toBe(2);
    expect(imageSpy).not.toHaveBeenCalled();
    expect(srcSpy).not.toHaveBeenCalled();
  });

  it('should preserve the source map', () => {
    fixture.componentRef.setInput('text', '# Title\n\nParagraph');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('h1').getAttribute('aria-posinset')).toBe('0');
    expect(fixture.nativeElement.querySelector('p').getAttribute('aria-posinset')).toBe('9');
  });

  it('should not trim leading indentation', () => {
    const text = '    code\n\ntext';
    fixture.componentRef.setInput('text', text);
    fixture.detectChanges();

    const code = fixture.nativeElement.querySelector('pre > code');
    expect(code).toBeTruthy();
    expect(code.textContent).toContain('code');
    const p = fixture.nativeElement.querySelector('p');
    expect(p.textContent).toBe('text');
    expect(p.getAttribute('aria-posinset')).toBe('' + text.indexOf('text'));
  });

  it('should wrap tables in a scrollable container', () => {
    fixture.componentRef.setInput('text', 'One\n\n| a |\n|---|\n| b |');
    fixture.detectChanges();

    const table = fixture.nativeElement.querySelector('.md-table > table');
    expect(table).toBeTruthy();
    expect(table.getAttribute('aria-posinset')).toBe('5');
    expect(table.parentElement.hasAttribute('aria-posinset')).toBe(false);
  });

  it('should render mermaid diagrams', () => {
    const mount = vi.spyOn(pele, 'mountAsync').mockReturnValue(new Promise(() => {}));
    fixture.componentRef.setInput('mermaid', true);
    fixture.componentRef.setInput('text', '```mermaid\ngraph TB\n  A --> B\n```');
    fixture.detectChanges();

    const diagram = fixture.nativeElement.querySelector('.mermaid');
    expect(diagram).toBeTruthy();
    expect(fixture.nativeElement.querySelector('pre')).toBeNull();
    expect(mount).toHaveBeenCalledWith(diagram, 'graph TB\n  A --> B\n', { math: expect.any(Function) });
  });

  it('should show a render button for mermaid when disabled', () => {
    const mount = vi.spyOn(pele, 'mountAsync').mockReturnValue(new Promise(() => {}));
    fixture.componentRef.setInput('text', '```mermaid\ngraph TB\n  A --> B\n```');
    fixture.detectChanges();

    expect(mount).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.mermaid')).toBeNull();
    const button = fixture.nativeElement.querySelector('.mermaid-render') as HTMLButtonElement;
    expect(button).toBeTruthy();
    button.click();

    const diagram = fixture.nativeElement.querySelector('.mermaid');
    expect(diagram).toBeTruthy();
    expect(fixture.nativeElement.querySelector('pre')).toBeNull();
    expect(mount).toHaveBeenCalledWith(diagram, 'graph TB\n  A --> B\n', { math: expect.any(Function) });
  });

  it('should add clipboard buttons to code blocks', () => {
    fixture.componentRef.setInput('clipboard', true);
    fixture.componentRef.setInput('text', '```\ncode\n```');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.md-pre > pre')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.markdown-clipboard-button')).toBeTruthy();
  });

  it('should add clipboard buttons to code blocks in existing md-pre wrappers', () => {
    fixture.componentRef.setInput('clipboard', true);
    fixture.componentRef.setInput('disableSanitizer', true);
    fixture.componentRef.setInput('text', '<div class="md-pre"><pre>x</pre></div>\n\n```\ncode\n```');
    fixture.detectChanges();

    const pres = fixture.nativeElement.querySelectorAll('.md-pre');
    expect(pres.length).toBe(2);
    pres.forEach((p: HTMLElement) => expect(p.querySelector(':scope > .markdown-clipboard-toolbar > .markdown-clipboard-button')).toBeTruthy());
  });

  it('should keep links with Jasper URI schemes', () => {
    fixture.componentRef.setInput('text', '[x](tag:/science) [c](comment:1) [w](wiki:Page) [b](isbn:123)');
    fixture.detectChanges();

    const links = Array.from(fixture.nativeElement.querySelectorAll('a[href]')).map((a: any) => a.getAttribute('href'));
    expect(links).toEqual(['/tag/science', 'comment:1', 'wiki:Page', 'isbn:123']);
  });

  it('should re-render when mermaid, clipboard or sanitizer inputs change', () => {
    fixture.componentRef.setInput('text', '```\ncode\n```');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.markdown-clipboard-button')).toBeNull();

    fixture.componentRef.setInput('clipboard', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.markdown-clipboard-button')).toBeTruthy();

    fixture.componentRef.setInput('text', '<span onclick="x">a</span>');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('span').hasAttribute('onclick')).toBe(false);
    fixture.componentRef.setInput('disableSanitizer', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('span').hasAttribute('onclick')).toBe(true);
  });

  it('should keep a stable source mapped container for mermaid diagrams', () => {
    const mount = vi.spyOn(pele, 'mountAsync').mockReturnValue(new Promise(() => {}));
    fixture.componentRef.setInput('text', '# Title\n\n```mermaid\ngraph TB\n  A --> B\n```');
    fixture.detectChanges();

    const container = fixture.nativeElement.querySelector('.md-mermaid') as HTMLElement;
    expect(container.getAttribute('aria-posinset')).toBe('9');
    (fixture.nativeElement.querySelector('.mermaid-render') as HTMLButtonElement).click();
    expect(container.isConnected).toBe(true);
    expect(container.querySelector('.mermaid')).toBeTruthy();
    expect(mount).toHaveBeenCalled();

    fixture.componentRef.setInput('mermaid', true);
    fixture.detectChanges();
    const rendered = fixture.nativeElement.querySelector('.md-mermaid') as HTMLElement;
    expect(rendered.getAttribute('aria-posinset')).toBe('9');
    expect(rendered.querySelector('.mermaid')).toBeTruthy();
  });

  it('should ignore forged embed placeholders', () => {
    fixture.componentRef.setInput('text', '<span class="md-embed" data-url="javascript:alert(1)" data-plugin="plugin/embed">x</span>');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.md-embed')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-url]')).toBeNull();
  });

  it('should render wiki links, hashtags and user tags as links', () => {
    fixture.componentRef.setInput('text', '[[double bracket]] #science +user/alice');
    fixture.detectChanges();

    const links = Array.from(fixture.nativeElement.querySelectorAll('a')) as HTMLAnchorElement[];
    expect(links.map(a => a.textContent?.trim())).toEqual(['double bracket', '#science', '+user/alice']);
    expect(links[0].classList).toContain('wiki');
    expect(links[1].classList).toContain('tag');
    expect(links[2].classList).toContain('user');
  });

  it('should block object tags in markdown content', async () => {
    // Set markdown content with an object tag
    fixture.componentRef.setInput('text', '<object data="test.pdf" type="application/pdf"></object>');
    fixture.detectChanges();
    await fixture.whenStable();

    const element = fixture.nativeElement;
    const objectTags = element.querySelectorAll('object');
    
    // Verify that object tags are sanitized/removed by default
    expect(objectTags.length).toBe(0);
  });

  it('should block embed tags in markdown content', async () => {
    // Set markdown content with an embed tag
    fixture.componentRef.setInput('text', '<embed src="test.pdf" type="application/pdf">');
    fixture.detectChanges();
    await fixture.whenStable();

    const element = fixture.nativeElement;
    const embedTags = element.querySelectorAll('embed');
    
    // Verify that embed tags are sanitized/removed by default
    expect(embedTags.length).toBe(0);
  });

  it('should block object tags in mixed markdown content', async () => {
    // Set markdown content with text and an object tag
    const ready = firstValueFrom(outputToObservable(component.postProcessMarkdown));
    fixture.componentRef.setInput('text', 'This is some text\n\n<object data="malicious.swf" type="application/x-shockwave-flash"></object>\n\nMore text');
    fixture.detectChanges();
    await ready;

    const element = fixture.nativeElement;
    const objectTags = element.querySelectorAll('object');
    
    // Verify that object tags are sanitized/removed
    expect(objectTags.length).toBe(0);
    
    // Verify that safe text content is still rendered
    expect(element.textContent).toContain('This is some text');
    expect(element.textContent).toContain('More text');
  });

  it('should block embed tags in mixed markdown content', async () => {
    // Set markdown content with text and an embed tag
    const ready = firstValueFrom(outputToObservable(component.postProcessMarkdown));
    fixture.componentRef.setInput('text', '# Heading\n\n<embed src="dangerous.swf" type="application/x-shockwave-flash">\n\nSafe paragraph');
    fixture.detectChanges();
    await ready;

    const element = fixture.nativeElement;
    const embedTags = element.querySelectorAll('embed');
    
    // Verify that embed tags are sanitized/removed
    expect(embedTags.length).toBe(0);
    
    // Verify that safe markdown is still rendered
    expect(element.textContent).toContain('Heading');
    expect(element.textContent).toContain('Safe paragraph');
  });
  describe('progressive', () => {
    const host = () => fixture.nativeElement.querySelector('.md') as HTMLElement;
    const children = () => Array.from(host().children) as HTMLElement[];
    async function type(text: string) {
      const ready = firstValueFrom(outputToObservable(component.postProcessMarkdown));
      fixture.componentRef.setInput('text', text);
      fixture.detectChanges();
      await ready;
    }

    beforeEach(() => {
      fixture.componentRef.setInput('progressive', true);
    });

    it('should keep unchanged blocks when editing a paragraph', async () => {
      const mount = vi.spyOn(pele, 'mountAsync').mockReturnValue(new Promise(() => {}));
      const create = vi.spyOn(component.vc(), 'createComponent');
      fixture.componentRef.setInput('mermaid', true);
      const rest = '\n\n```mermaid\ngraph TB\n  A --> B\n```\n\n<img src="https://example.com/a.png">';
      await type('Para one' + rest);
      expect(mount).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledTimes(1);
      const [para, mermaid, image] = children();
      const diagram = host().querySelector('.mermaid');
      expect(para.textContent).toBe('Para one');
      expect(mermaid.classList).toContain('md-mermaid');

      await type('Para two' + rest);

      expect(mount).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledTimes(1);
      const after = children();
      expect(after[0]).not.toBe(para);
      expect(after[0].textContent).toBe('Para two');
      expect(after[1]).toBe(mermaid);
      expect(after[2]).toBe(image);
      expect(host().querySelector('.mermaid')).toBe(diagram);
    });

    it('should coalesce text changes until the next frame', async () => {
      await type('One\n\nTwo');
      const render = vi.spyOn(TestBed.inject(EmbedService), 'renderBlock');
      const ready = firstValueFrom(outputToObservable(component.postProcessMarkdown));
      fixture.componentRef.setInput('text', 'One\n\nTwo!');
      fixture.detectChanges();
      fixture.componentRef.setInput('text', 'One\n\nTwo!!');
      fixture.detectChanges();
      expect(render).not.toHaveBeenCalled();
      await ready;
      expect(render).toHaveBeenCalledTimes(1);
      expect(host().textContent).toContain('Two!!');
    });

    it('should shift the source map of kept blocks', async () => {
      const rest = 'One\n\n| a |\n|---|\n| b |\n\n```mermaid\ngraph TB\n```';
      await type(rest);
      const table = host().querySelector('table')!;
      const mermaid = host().querySelector('.md-mermaid')!;
      const positions = () => Array.from(host().querySelectorAll('[aria-posinset]'))
        .map(el => el.getAttribute('aria-posinset'));
      const before = positions();
      expect(table.getAttribute('aria-posinset')).toBe('5');
      expect(mermaid.getAttribute('aria-posinset')).toBe('24');

      await type('Zero\n\n' + rest);

      expect(host().querySelector('table')).toBe(table);
      expect(host().querySelector('.md-mermaid')).toBe(mermaid);
      expect(table.getAttribute('aria-posinset')).toBe('11');
      expect(mermaid.getAttribute('aria-posinset')).toBe('30');
      const shifted = before.map(p => isNaN(+p!) ? p : '' + (+p! + 6));
      expect(positions()).toEqual(['0', ...shifted]);
      fixture.componentRef.setInput('progressive', false);
      fixture.detectChanges();
      expect(positions()).toEqual(['0', ...shifted]);
    });

    it('should only re-render islands with iframes when reloading iframes', async () => {
      await type('One\n\n[two](https://a.com) and [x](https://b.com)\n\nThree');
      const [one, two, three] = children();
      const [a, b] = Array.from(two.querySelectorAll('app-nav'));
      a.appendChild(document.createElement('iframe'));
      const ready = firstValueFrom(outputToObservable(component.postProcessMarkdown));

      component.reloadIframes();
      await ready;

      const after = children();
      expect(after[0]).toBe(one);
      expect(after[1]).toBe(two);
      expect(after[2]).toBe(three);
      const navs = Array.from(two.querySelectorAll('app-nav'));
      expect(navs[0]).not.toBe(a);
      expect(navs[0].isConnected).toBe(true);
      expect(navs[1]).toBe(b);
      expect(host().querySelector('iframe')).toBeNull();
      expect(component.vc().length).toBe(2);
    });

    describe('in place updates', () => {
      const strip = (el: HTMLElement) => {
        const clone = el.cloneNode(true) as HTMLElement;
        const walker = document.createTreeWalker(clone, NodeFilter.SHOW_COMMENT);
        const comments: Node[] = [];
        while (walker.nextNode()) comments.push(walker.currentNode);
        comments.forEach(c => c.parentNode!.removeChild(c));
        return clone.innerHTML;
      };

      it('should keep an embed when typing on the line after it', async () => {
        const create = vi.spyOn(component.vc(), 'createComponent');
        await type('Text\n<img src="https://example.com/a.png">');
        expect(create).toHaveBeenCalledTimes(1);
        const embed = create.mock.results[0].value.location.nativeElement as HTMLElement;
        expect(embed.isConnected).toBe(true);

        await type('Text\n<img src="https://example.com/a.png">\nm');
        await type('Text\n<img src="https://example.com/a.png">\nmore');

        expect(create).toHaveBeenCalledTimes(1);
        expect(embed.isConnected).toBe(true);
        expect(host().contains(embed)).toBe(true);
        expect(host().textContent).toContain('more');
        expect(component.vc().length).toBe(1);
      });

      it('should recreate an embed when its URL changes', async () => {
        const create = vi.spyOn(component.vc(), 'createComponent');
        await type('Text\n<img src="https://example.com/a.png">\nmore');
        const embed = create.mock.results[0].value.location.nativeElement as HTMLElement;

        await type('Text\n<img src="https://example.com/b.png">\nmore');

        expect(create).toHaveBeenCalledTimes(2);
        expect(embed.isConnected).toBe(false);
        expect(host().contains(create.mock.results[1].value.location.nativeElement)).toBe(true);
        expect(component.vc().length).toBe(1);
      });

      it('should match a full render', async () => {
        const edits = [
          'Intro [link](https://a.com) text <img src="https://example.com/i.png">\n![a](https://example.com/a.png)\nm\n\n```js\ncode\n```',
          'Intro [link](https://a.com) text <img src="https://example.com/i.png">\n![a](https://example.com/a.png)\nmore *em*\n\n```js\ncode\n```',
          'Intro! [link](https://a.com) text <img src="https://example.com/i.png">\n![a](https://example.com/a.png)\nmore *em* [b](https://b.com)\n\n```js\ncode\n```',
          'Intro! [link](https://a.com)\n- ![a](https://example.com/a.png)\n\n| a |\n|---|\n| b |\n\n```js\ncode\n```',
        ];
        const full = TestBed.createComponent(MdComponent);
        full.componentRef.setInput('mermaid', false);
        full.componentRef.setInput('clipboard', false);
        for (const text of edits) {
          await type(text);
          full.componentRef.setInput('text', text);
          full.detectChanges();
          fixture.detectChanges();
          // Code highlighting finishes asynchronously
          await vi.waitFor(() => expect(strip(host())).toBe(strip(full.componentInstance.md().nativeElement)));
        }
      });

      it('should never move existing iframes', async () => {
        await type('Text [x](https://a.com)\nmore');
        const nav = host().querySelector('app-nav')!;
        const iframe = document.createElement('iframe');
        nav.appendChild(iframe);
        const insert = vi.spyOn(Node.prototype, 'insertBefore');
        const append = vi.spyOn(Node.prototype, 'appendChild');

        await type('Text [x](https://a.com)\nmore text');
        await type('New [y](https://b.com)\n\nText [x](https://a.com)\nmore text');

        const moved = [...insert.mock.calls, ...append.mock.calls].some(([n]) => n === iframe || (n as Node).contains?.(iframe));
        expect(moved).toBe(false);
        expect(iframe.parentNode).toBe(nav);
        expect(host().contains(iframe)).toBe(true);
        expect(host().textContent).toContain('more text');
      });
    });

    it('should not re-render when reloading without iframes', async () => {
      await type('One\n\nTwo');
      const before = children();
      const render = vi.spyOn(TestBed.inject(EmbedService), 'renderBlock');

      component.reloadIframes();

      expect(render).not.toHaveBeenCalled();
      expect(children()).toEqual(before);
    });

    it('should destroy views and subscriptions of removed blocks', async () => {
      const http = TestBed.inject(HttpTestingController);
      await type('Keep\n\n[link](https://example.com)\n\n![=](https://example.com/ref)');
      expect(component.vc().length).toBe(1);
      const [req] = http.match(r => r.url.endsWith('/ref/page'));
      expect(req.request.params.get('url')).toBe('https://example.com/ref');
      const keep = children()[0];

      await type('Keep');

      expect(children()[0]).toBe(keep);
      expect(children().length).toBe(1);
      expect(component.vc().length).toBe(0);
      expect(req.cancelled).toBe(true);
    });

    it('should fully re-render when reference links change', async () => {
      await type('Keep\n\nMore\n\nAnd more\n\n[a][x]\n\n[x]: https://a.com');
      const keep = children()[0];

      await type('Keep\n\nMore\n\nAnd more\n\n[a][x]\n\n[x]: https://b.com');

      expect(children()[0]).not.toBe(keep);
      expect(children()[0].textContent).toBe('Keep');
    });

    it('should fully re-render when other inputs change', async () => {
      fixture.componentRef.setInput('text', 'Keep\n\n<span onclick="x">a</span>');
      fixture.detectChanges();
      let keep = children()[0];

      fixture.componentRef.setInput('plugins', ['plugin/latex']);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(children()[0]).not.toBe(keep);
      keep = children()[0];

      fixture.componentRef.setInput('origin', '@other');
      fixture.detectChanges();
      expect(children()[0]).not.toBe(keep);
      keep = children()[0];

      expect(host().querySelector('span')!.hasAttribute('onclick')).toBe(false);
      fixture.componentRef.setInput('disableSanitizer', true);
      fixture.detectChanges();
      expect(children()[0]).not.toBe(keep);
      expect(host().querySelector('span')!.hasAttribute('onclick')).toBe(true);
    });

    it('should keep raw HTML blocks together', async () => {
      await type('<details>\n\nhidden\n\n</details>\n\nafter');
      expect(host().querySelector('details p')?.textContent).toBe('hidden');
      expect(children().at(-1)!.textContent).toBe('after');
    });

    it('should ignore closing tags in HTML comments', async () => {
      await type('<details>\n<!-- </details> -->\n\nhidden\n\n</details>\n\nafter');
      expect(host().querySelector('details p')?.textContent).toBe('hidden');
      expect(children().at(-1)!.textContent).toBe('after');
    });

    it('should never attach images to the live DOM before hydration', () => {
      const embeds = TestBed.inject(EmbedService);
      const imageSpy = vi.spyOn(window, 'Image');
      const srcSpy = vi.spyOn(HTMLImageElement.prototype, 'src', 'set');
      let images = 0;
      let placeholders = 0;
      vi.spyOn(embeds, 'hydrate').mockImplementation(root => {
        expect(root.isConnected).toBe(false);
        images += root.querySelectorAll('img, picture, source').length;
        placeholders += root.querySelectorAll('.md-embed').length;
        return () => {};
      });
      fixture.componentRef.setInput('disableSanitizer', true);
      fixture.componentRef.setInput('text', '![a](https://example.com/a.png)\n\n<img src="https://example.com/b.png" onerror="alert(1)">\n\n<picture><source srcset="https://example.com/c.png"><img></picture>');
      fixture.detectChanges();

      expect(images).toBe(0);
      expect(placeholders).toBe(2);
      expect(host().querySelectorAll('img, picture, source').length).toBe(0);
      expect(imageSpy).not.toHaveBeenCalled();
      expect(srcSpy).not.toHaveBeenCalled();
    });
  });
});
