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
 * Escape math so parsing the markdown keeps the LaTeX as written,
 * instead of dropping backslashes or turning _ and * into emphasis.
 * @param dollars set to whether each $ outside code was escaped as \$ in text, which parsing drops
 */
export function protectMath(markdown: string, dollars: boolean[] = []): string {
  const count = (text: string) => {
    for (const c of text) if (c === '$') dollars.push(false);
  };
  return mapMarkdownText(markdown, text => protectText(text, dollars, count), (lines, i) => {
    if (!isMathDelimiter(lines[i])) return undefined;
    const end = lines.indexOf(lines[i], i + 2);
    if (end < 0) return undefined;
    for (let j = i; j <= end; j++) count(lines[j]);
    for (let j = i + 1; j < end; j++) lines[j] = escape(lines[j]);
    return end;
  });
}

function protectText(text: string, dollars: boolean[], count: (text: string) => void) {
  const literal = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\\') {
        if (text[++i] === '$') dollars.push(true);
      } else if (text[i] === '$') {
        dollars.push(false);
      }
    }
  };
  let result = '';
  let pos = 0;
  for (const m of findInlineMath(text, true)) {
    const delim = m.display ? '$$' : '$';
    literal(text.substring(pos, m.from));
    count(text.substring(m.from, m.to));
    result += text.substring(pos, m.from) + delim + escape(m.tex) + delim;
    pos = m.to;
  }
  literal(text.substring(pos));
  return result + text.substring(pos);
}
