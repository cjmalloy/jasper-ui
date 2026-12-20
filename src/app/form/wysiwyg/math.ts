import { mapMarkdownText } from '../../util/markdown-text';

/**
 * LaTeX helpers for the WYSIWYG editor, matching marked-katex-extension with nonStandard.
 */

const INLINE_MATH = /^(\${1,2})(?!\$)((?:\\.|[^\\\n])*?(?:\\.|[^\\\n$]))\1/;
const BLOCK_DELIMITER = /^\${1,2}$/;
/** Stands in for literal dollars while matching. */
const LITERAL = '\u0000';
const PUNCTUATION = /[!-/:-@[-`{-~]/g;

export interface MathMatch {
  from: number;
  to: number;
  tex: string;
  display: boolean;
}

/**
 * Find inline math in text, such as $x$ or $$x$$.
 * @param escapes skip backslash escaped characters, for markdown source
 * @param literal is the $ at this index literal text, so not a delimiter
 */
export function findInlineMath(text: string, escapes = false, literal?: (i: number) => boolean): MathMatch[] {
  if (literal) text = text.replace(/\$/g, (c, i) => literal(i) ? LITERAL : c);
  const result: MathMatch[] = [];
  for (let i = 0; i < text.length; i++) {
    if (escapes && text[i] === '\\') {
      i++;
      continue;
    }
    if (text[i] !== '$') continue;
    const m = INLINE_MATH.exec(text.substring(i));
    if (!m) continue;
    result.push({ from: i, to: i + m[0].length, tex: m[2].replaceAll(LITERAL, '\\$'), display: m[1].length === 2 });
    i += m[0].length - 1;
  }
  return result;
}

/**
 * Is this line a block math delimiter, $$ or $?
 */
export function isMathDelimiter(line: string) {
  return BLOCK_DELIMITER.test(line);
}

function escape(text: string) {
  return text.replace(PUNCTUATION, c => '\\' + c);
}

/**
 * Follows each escaped \\$ outside math, since parsing drops the backslash.
 * Invisible, so it survives parsing as text.
 */
export const LITERAL_MARKER = '\u2063';

/**
 * Escape math so parsing the markdown keeps the LaTeX as written,
 * instead of dropping backslashes or turning _ and * into emphasis.
 * Escaped dollars are marked with {@link LITERAL_MARKER}.
 */
export function protectMath(markdown: string): string {
  return mapMarkdownText(markdown, protectText, (lines, i) => {
    if (!isMathDelimiter(lines[i])) return undefined;
    const end = lines.indexOf(lines[i], i + 2);
    if (end < 0) return undefined;
    for (let j = i + 1; j < end; j++) lines[j] = escape(lines[j]);
    return end;
  });
}

function protectText(text: string) {
  const literal = (text: string) => text.replace(/\\[\s\S]/g, c => c === '\\$' ? c + LITERAL_MARKER : c);
  let result = '';
  let pos = 0;
  for (const m of findInlineMath(text, true)) {
    const delim = m.display ? '$$' : '$';
    result += literal(text.substring(pos, m.from)) + delim + escape(m.tex) + delim;
    pos = m.to;
  }
  return result + literal(text.substring(pos));
}
