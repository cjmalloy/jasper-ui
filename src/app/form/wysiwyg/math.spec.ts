/// <reference types="vitest/globals" />
import { findInlineMath, LITERAL_MARKER, protectMath } from './math';

describe('math', () => {
  it('finds inline math like marked-katex-extension', () => {
    expect(findInlineMath('a $x_1$ b $$y$$ $5 and')).toEqual([
      { from: 2, to: 7, tex: 'x_1', display: false },
      { from: 10, to: 15, tex: 'y', display: true },
    ]);
    expect(findInlineMath('no $ math $')).toEqual([{ from: 3, to: 11, tex: ' math ', display: false }]);
    expect(findInlineMath('$$')).toEqual([]);
  });

  it('escapes inline and block math', () => {
    expect(protectMath('a $x_1 * y$ b_c')).toBe('a $x\\_1 \\* y$ b_c');
    expect(protectMath('$$\na \\\\ b_{1}\n$$')).toBe('$$\na \\\\\\\\ b\\_\\{1\\}\n$$');
  });

  it('marks escaped dollars outside math', () => {
    expect(protectMath('\\$5 $a \\$ b$ `\\$` \\\\$ [a](b\\$)'))
      .toBe(`\\$${LITERAL_MARKER}5 $a \\\\\\$ b$ \`\\$\` \\\\$ [a](b\\$${LITERAL_MARKER})`);
  });

  it('skips code and escaped dollars', () => {
    expect(protectMath('`$x_1$` \\$5 and $y_1$')).toBe(`\`$x_1$\` \\$${LITERAL_MARKER}5 and $y\\_1$`);
    expect(protectMath('```\n$x_1$\n```\n$x_1$')).toBe('```\n$x_1$\n```\n$x\\_1$');
    expect(protectMath('    $x_1$')).toBe('    $x_1$');
  });

  it('skips link destinations', () => {
    expect(protectMath('[link](https://example.com/$id) and $x_1$')).toBe('[link](https://example.com/$id) and $x\\_1$');
    expect(protectMath('![a](<b $c> "t$") $x_1$')).toBe('![a](<b $c> "t$") $x\\_1$');
    expect(protectMath('[$x_1$](u)')).toBe('[$x\\_1$](u)');
  });

  it('skips code spans across lines', () => {
    expect(protectMath('a `code\n$x_1$` b')).toBe('a `code\n$x_1$` b');
  });
});
