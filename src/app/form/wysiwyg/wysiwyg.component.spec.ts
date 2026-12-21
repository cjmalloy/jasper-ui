/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideJasperFormly } from '../../formly/formly.config';
import { WysiwygComponent } from './wysiwyg.component';

// ProseMirror measures the selection, which jsdom does not lay out
(Element.prototype as any).getClientRects ??= () => [];
(Range.prototype as any).getClientRects ??= () => [];
(Range.prototype as any).getBoundingClientRect ??= () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });

describe('WysiwygComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withXhr(), withInterceptorsFromDi()),
      provideHttpClientTesting(),
      provideRouter([]),
      provideJasperFormly(),
    ],
  }));

  async function markdown(value: string, katex: boolean, edit?: (editor: any) => void) {
    const fixture = TestBed.createComponent(WysiwygComponent);
    fixture.componentRef.setInput('katex', katex);
    let result = '';
    fixture.componentInstance.registerOnChange(() => {});
    fixture.componentInstance.writeValue(value);
    fixture.componentInstance.init.subscribe(editor => {
      edit?.(editor);
      result = editor.getMarkdown();
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.destroy();
    return result;
  }

  const latex = 'Inline $x_1 * y_2$ and $\\{a\\}$.\n\n$$\n\\begin{aligned}\na_1 &= b \\\\\nc &= d\n\\end{aligned}\n$$\n\n**a $b_c$** done';

  it('keeps LaTeX as written', async () => {
    expect(await markdown(latex, true)).toBe(latex);
  });

  it('escapes text outside LaTeX', async () => {
    expect(await markdown('a_b $x_1$ c*d', true)).toBe('a\\_b $x_1$ c\\*d');
  });

  it('writes - bullets for todo lists', async () => {
    expect(await markdown('- [ ] buy milk\n- [x] eggs\n- plain', false)).toBe('- [ ] buy milk\n- [x] eggs\n- plain');
  });

  it('keeps escaped dollars as text', async () => {
    const md = 'Price \\$5 and \\$6, $x_1$ and `\\$` \\$';
    expect(await markdown(md, true)).toBe(md);
    expect(await markdown(md, true, editor => {
      editor.setSelection(1, 1);
      editor.insertText('New ');
    })).toBe('New ' + md);
  });

  it('keeps escaped dollars with dollars in links', async () => {
    const md = 'Price \\$5 and \\$6 [link](https://example.com/$id) ![a$](b\\$c) $x_1$';
    // Toast UI writes image destinations unescaped, which is the same URL
    expect(await markdown(md, true)).toBe(md.replace('b\\$c', 'b$c'));
  });

  it('escapes dollars inside math typed around them', async () => {
    expect(await markdown('\\$5', true, editor => {
      editor.setSelection(1, 1);
      editor.insertText('$x + ');
      editor.setSelection(8, 8);
      editor.insertText('$');
    })).toBe('$x + \\$5$');
  });

  it('escapes dollars as text without LaTeX', async () => {
    expect(await markdown('$x_1$', false)).toBe('$x\\_1$');
  });

  it('does not change the form when loading escaped dollars', async () => {
    const fixture = TestBed.createComponent(WysiwygComponent);
    fixture.componentRef.setInput('katex', true);
    const onChange = vi.fn();
    fixture.componentInstance.registerOnChange(onChange);
    fixture.componentInstance.writeValue('Title\n=====\n\nPrice \\$5');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(onChange).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('writes ![-] when an embed toggle is opened and ![+] when closed', async () => {
    const fixture = TestBed.createComponent(WysiwygComponent);
    const rendered = vi.fn();
    fixture.componentRef.setInput('renderEmbed', (el: HTMLElement, alt: string) => {
      rendered();
      el.innerHTML = `<span class="toggle toggle-embed"><span class="toggle-x" style="display: ${alt === '-' ? 'block' : 'none'}">✕</span></span>`;
      const x = el.querySelector<HTMLElement>('.toggle-x')!;
      el.querySelector('.toggle')!.addEventListener('click', () => x.style.display = x.style.display === 'block' ? 'none' : 'block');
      return () => {};
    });
    const onChange = vi.fn();
    fixture.componentInstance.registerOnChange(onChange);
    fixture.componentInstance.writeValue('![+](https://example.com)');
    fixture.detectChanges();
    await fixture.whenStable();
    const toggle = () => fixture.nativeElement.querySelector('.toggle') as HTMLElement;
    const first = toggle();
    first.click();
    expect(onChange).toHaveBeenLastCalledWith('![-](https://example.com)');
    expect(toggle()).toBe(first);
    first.click();
    expect(onChange).toHaveBeenLastCalledWith('![+](https://example.com)');
    expect(rendered).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('shows the embed toggle state after undo and redo', async () => {
    const fixture = TestBed.createComponent(WysiwygComponent);
    fixture.componentRef.setInput('renderEmbed', (el: HTMLElement, alt: string) => {
      el.innerHTML = `<span class="toggle toggle-embed"><span class="toggle-x" style="display: ${alt === '-' ? 'block' : 'none'}">✕</span></span>`;
      const x = el.querySelector<HTMLElement>('.toggle-x')!;
      el.querySelector('.toggle')!.addEventListener('click', () => x.style.display = x.style.display === 'block' ? 'none' : 'block');
      return () => {};
    });
    const onChange = vi.fn();
    fixture.componentInstance.registerOnChange(onChange);
    fixture.componentInstance.writeValue('![+](https://example.com)');
    fixture.detectChanges();
    await fixture.whenStable();
    const open = () => (fixture.nativeElement.querySelector('.toggle-x') as HTMLElement).style.display === 'block';
    // A separate history event from loading the markdown
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    (fixture.nativeElement.querySelector('.toggle') as HTMLElement).click();
    expect(open()).toBe(true);
    fixture.componentInstance['editor']()!.exec('undo');
    expect(onChange).toHaveBeenLastCalledWith('![+](https://example.com)');
    expect(open()).toBe(false);
    fixture.componentInstance['editor']()!.exec('redo');
    expect(onChange).toHaveBeenLastCalledWith('![-](https://example.com)');
    expect(open()).toBe(true);
    fixture.destroy();
  });

  it('keeps escaped dollars after undoing a delete', async () => {
    const md = 'Price \\$5 and \\$6';
    expect(await markdown(md, true, editor => {
      // A separate history event from loading the markdown
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
      editor.setSelection(1, 18);
      editor.deleteSelection();
      editor.exec('undo');
    })).toBe(md);
  });
});
