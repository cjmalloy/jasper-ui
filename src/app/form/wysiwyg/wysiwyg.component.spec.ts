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

  it('keeps escaped dollars as text', async () => {
    const md = 'Price \\$5 and \\$6, $x_1$ and `\\$` \\$';
    expect(await markdown(md, true)).toBe(md);
    expect(await markdown(md, true, editor => {
      editor.setSelection(1, 1);
      editor.insertText('New ');
    })).toBe('New ' + md);
  });

  it('keeps escaped dollars with dollars in links', async () => {
    const md = 'Price \\$5 and \\$6 [link](https://example.com/$id) ![a$](b\\$c)';
    expect(await markdown(md, true)).toBe(md);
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
});
