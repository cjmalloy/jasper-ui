import { csvToHtml, parseCsv } from './csv';

describe('CSV', () => {
  it('should parse quoted cells with commas, quotes and newlines', () => {
    expect(parseCsv('a,"b,c","say ""hi""","multi\r\nline"\r\n1,2\n')).toEqual([
      ['a', 'b,c', 'say "hi"', 'multi\r\nline'],
      ['1', '2'],
    ]);
  });

  it('should keep empty trailing cells', () => {
    expect(parseCsv('a,\n,b')).toEqual([['a', ''], ['', 'b']]);
  });

  it('should pad rows and escape HTML', () => {
    expect(csvToHtml('a,b\n<script>'))
      .toBe('<table><tbody><tr><td>a</td><td>b</td></tr><tr><td>&lt;script&gt;</td><td></td></tr></tbody></table>');
  });

  it('should keep a final record with an empty quoted cell', () => {
    expect(parseCsv('a\n""')).toEqual([['a'], ['']]);
    expect(parseCsv('a\n""\n')).toEqual([['a'], ['']]);
  });

  it('should render embedded newlines as line breaks', () => {
    expect(csvToHtml('"x\n\ny"')).toBe('<table><tbody><tr><td>x<br><br>y</td></tr></tbody></table>');
  });

  it('should handle many rows', () => {
    expect(csvToHtml('a\n'.repeat(200000))).toContain('<td>a</td>');
  });
});
