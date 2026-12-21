/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import Europa from 'europa';
import { Marked } from 'marked';
import { firstValueFrom, Subject } from 'rxjs';
import { AdminService } from './admin.service';
import { ExtService } from './api/ext.service';
import { ConfigService } from './config.service';

import { EditorService } from './editor.service';

describe('EditorService', () => {
  let service: EditorService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(EditorService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should preview inbox recipients using the Template signature', async () => {
    (TestBed.inject(AdminService) as any).updateStatus((status: any) => {
      status.plugins['plugin/inbox'] = { tag: 'plugin/inbox', name: 'Inbox' };
      status.templates['support'] = { tag: 'support', name: 'Support', config: { signature: '+support' } };
    });
    const exts = TestBed.inject(ExtService);
    vi.spyOn(exts['stomp'], 'watchExt').mockReturnValue(new Subject<any>());
    for (const tag of ['plugin/inbox/support', 'plugin/inbox/other', 'plugin/inbox/user/bob', '+support', 'other', '+user/bob']) {
      exts.prefillCache(exts.defaultExt(tag));
    }
    const name = async (tag: string) => (await firstValueFrom(service.getTagPreview(tag)))?.name;
    expect(await name('plugin/inbox/support')).toBe('Inbox / Support');
    expect(await name('plugin/inbox/other')).toBe('Inbox / other');
    expect(await name('plugin/inbox/user/bob')).toBe('Inbox / bob');
  });

  it('should preview a protected tag with the name of its public Template', async () => {
    (TestBed.inject(AdminService) as any).updateStatus((status: any) => {
      status.templates['support'] = { tag: 'support', name: 'Support', config: { signature: '+support' } };
    });
    const exts = TestBed.inject(ExtService);
    vi.spyOn(exts['stomp'], 'watchExt').mockReturnValue(new Subject<any>());
    exts.prefillCache(exts.defaultExt('+support'));
    expect((await firstValueFrom(service.getTagPreview('+support')))?.name).toBe('Support');
    exts.prefillCache({ tag: '+support', origin: '', name: 'Mods' });
    expect((await firstValueFrom(service.getTagPreview('+support')))?.name).toBe('Mods');
  });

  it('should keep the access prefix of a child tag with no Ext under a protected plugin', async () => {
    (TestBed.inject(AdminService) as any).updateStatus((status: any) => {
      status.plugins['+plugin/secret'] = { tag: '+plugin/secret', name: 'Secret' };
      status.plugins['_plugin/secret'] = { tag: '_plugin/secret', name: 'Secret' };
    });
    const exts = TestBed.inject(ExtService);
    vi.spyOn(exts['stomp'], 'watchExt').mockReturnValue(new Subject<any>());
    for (const tag of ['+plugin/secret/key', '_plugin/secret/key', '+key', '_key']) {
      exts.prefillCache(exts.defaultExt(tag));
    }
    const name = async (tag: string) => (await firstValueFrom(service.getTagPreview(tag)))?.name;
    expect(await name('+plugin/secret/key')).toBe('Secret / +key');
    expect(await name('_plugin/secret/key')).toBe('Secret / _key');
  });

  it('should treat tag:/ and /tag/ URLs as tag queries', () => {
    vi.spyOn(TestBed.inject(ConfigService), 'base', 'get').mockReturnValue('http://localhost/');
    expect(service.getUrlType('/tag/science')).toBe('tag');
    expect(service.getUrlType('tag:/science')).toBe('tag');
    expect(service.getUrlType('tag:/science?view=kanban')).toBe('tag');
    expect(service.getUrlType('/ref/x')).toBe('ref');
    expect(service.getQuery('tag:/science?view=kanban')).toBe('science');
    expect(service.getQuery('/tag/science?view=kanban')).toBe('science');
    expect(service.getQuery('tag:/science%7Cmath')).toBe('science|math');
    expect(service.getQuery('/tag/science,math?view=carousel')).toBe('science|math');
    expect(service.getQuery('http://localhost/tag/(science,math):!funny?view=carousel')).toBe('(science|math):!funny');
    expect(service.getQuery('tag:/science%2Cmath')).toBe('science|math');
  });

  describe('HTML to Markdown', () => {
    let europa: Europa;

    beforeEach(() => {
      europa = new Europa({ inline: true });
    });

    it('should convert multiline pre/code blocks to fenced text', () => {
      const html = `<pre><code>static float clamp(float value)
{
    if (value &lt; 1e-4f &amp;&amp; value &gt; 0)
    {
        return value * 2;
    }

    return 0;
}
</code></pre>`;

      expect(europa.convert(html)).toBe(`\`\`\`
static float clamp(float value)
{
    if (value < 1e-4f && value > 0)
    {
        return value * 2;
    }

    return 0;
}
\`\`\``);
    });

    it.each([
      ['<pre>  first\n\n\tsecond  \n</pre>', '```\n  first\n\n\tsecond  \n```'],
      ['<pre><code class="language-c"><span>int</span> *p = &amp;value;</code></pre>', '```\nint *p = &value;\n```'],
      ['<pre><code>&lt;div&gt;&amp;lt;&#60;/div&#62;</code></pre>', '```\n<div>&lt;</div>\n```'],
      ['<pre><code>first</code></pre><pre><code>second</code></pre>', '```\nfirst\n```\n\n```\nsecond\n```'],
      ['<p>Before <code>value</code></p><pre><code>  value</code></pre><p>After</p>', 'Before `value`\n\n```\n  value\n```\n\nAfter'],
      ['<blockquote><pre><code>first\n  second</code></pre></blockquote>', '> ```\n> first\n>   second\n> ```\n> \n>'],
      ['<pre><code></code></pre>', '```\n```'],
      ['<pre><code>```\n````\n</code></pre>', '`````\n```\n````\n`````'],
    ])('should preserve code content and Markdown structure for %s', (html, markdown) => {
      expect(europa.convert(html)).toBe(markdown);
    });

    it.each([
      ['<p>This is <em>italic</em> text</p>', 'This is _italic_ text'],
      ['<p>This is <em> italic </em> text</p>', 'This is _italic_ text'],
      ['<p>This is<em> italic</em> text</p>', 'This is _italic_ text'],
      ['<p>This is <em>italic </em>text</p>', 'This is _italic_ text'],
      ['<p>This is <i>italic</i>, ok</p>', 'This is _italic_, ok'],
      ['<p>This is <strong>bold </strong>text</p>', 'This is **bold** text'],
      ['<p>This is<b> bold</b> text</p>', 'This is **bold** text'],
      ['<p>foo<em>bar</em>baz</p>', 'foo*bar*baz'],
      ['<p>foo<strong>bar</strong>baz</p>', 'foo**bar**baz'],
      ['<p>a<em> </em>b</p>', 'a b'],
      ['<p>a<em></em>b</p>', 'ab'],
      ['<p>x <em><strong>bi</strong></em> y</p>', 'x _**bi**_ y'],
      ['<p>x <em> <strong> bi </strong> </em> y</p>', 'x _**bi**_ y'],
      ['<p>x <em>a <a href="http://x">l</a> b</em> y</p>', 'x _a [l](http://x) b_ y'],
      ['<p><em>\n  multi\n  line\n</em></p>', '_multi\nline_'],
      ['<blockquote><p>a <em>b\n</em>c</p></blockquote>', '> a _b_\n> c\n> \n>'],
      ['<p><em>hello!</em><strong>world</strong></p>', '_hello!_**world**'],
      ['<p><em>foo</em><code>x</code></p>', '_foo_`x`'],
      ['<p><span><em>foo</em></span>bar</p>', '*foo*bar'],
      ['<p><em>foo</em><span></span>bar</p>', '*foo*bar'],
      ['<p><em>foo</em><span><b></b>bar</span></p>', '*foo*bar'],
      ['<p><em>foo</em></p><p>bar</p>', '_foo_\n\nbar'],
      ['<div><em>foo</em><figure>bar</figure></div>', '*foo*bar'],
      ['<table><tr><td><em>foo</em></td><td>bar</td></tr></table>', '*foo*bar'],
      ['<p><em>foo</em><a href="">bar</a></p>', '*foo*bar'],
      ['<p><em>foo</em><img>bar</p>', '*foo*bar'],
      ['<p><em>foo</em><audio>x</audio>bar</p>', '*foo*bar'],
      ['<p><em>foo</em><video></video>bar</p>', '*foo*bar'],
      ['<p><em>foo</em><img src="i.png">bar</p>', '_foo_![](i.png)bar'],
      ['<a href="http://x"><em>foo</em><div>bar</div></a>', '[*foo*bar](http://x)'],
    ])('should handle whitespace around emphasis for %s', (html, markdown) => {
      expect(europa.convert(html)).toBe(markdown);
    });

    it.each([
      ['<span>Here is</span><a href="https://example.com"> link text</a>', 'Here is [link text](https://example.com)'],
      ['<p>Here is<a href="https://example.com"> link text</a></p>', 'Here is [link text](https://example.com)'],
      ['<p>Here is <a href="https://example.com"> link text</a></p>', 'Here is [link text](https://example.com)'],
      ['<p><a href="https://example.com">link text </a>after</p>', '[link text](https://example.com) after'],
      ['<p>a<a href="https://example.com"> link </a>b</p>', 'a [link](https://example.com) b'],
      ['<p>a<a href="https://example.com">link</a>b</p>', 'a[link](https://example.com)b'],
      ['<p>a <a href="https://example.com"><em> link </em></a> b</p>', 'a [_link_](https://example.com) b'],
      ['<p>a<a href="https://example.com"><img src="i.png"> caption</a>b</p>', 'a[![](i.png) caption](https://example.com)b'],
      ['<p>a<a href="https://example.com"><span style="display:none"> x</span>link</a>b</p>', 'a[link](https://example.com)b'],
      ['<p>a<a href="https://example.com"><audio></audio> caption</a>b</p>', 'a [caption](https://example.com)b'],
      ['<p>a<a href="https://example.com"><img> caption</a>b</p>', 'a [caption](https://example.com)b'],
      ['<p><a href="https://example.com">link<br></a>after</p>', '[link](https://example.com)  \nafter'],
      ['<p><em>foo<br></em>after</p>', '*foo*  \nafter'],
    ])('should handle whitespace around links for %s', (html, markdown) => {
      expect(europa.convert(html)).toBe(markdown);
    });

    it.each([
      ['<p>This is <em>italic </em>text</p>', 'This is <em>italic</em> text'],
      ['<p>foo<em>bar</em>baz</p>', 'foo<em>bar</em>baz'],
      ['<p><span><em>foo</em></span>bar</p>', '<em>foo</em>bar'],
      ['<p><em>hello!</em><strong>world</strong></p>', '<em>hello!</em><strong>world</strong>'],
      ['<p>x <em><strong>bi</strong></em> y</p>', 'x <em><strong>bi</strong></em> y'],
      ['<p>ab<em>ab<strong>c</strong> <strong>cc!c</strong></em></p>', 'ab<em>ab<strong>c</strong> <strong>cc!c</strong></em>'],
      ['<p><a href="https://example.com">link<br></a>after</p>', '<a href="https://example.com">link</a><br>after'],
      ['<p><em>foo<br></em>after</p>', '<em>foo</em><br>after'],
    ])('should render emphasis converted from %s', (html, rendered) => {
      expect(new Marked().parseInline(europa.convert(html))).toBe(rendered);
    });
  });
});
