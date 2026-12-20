/**
 * LaTeX helpers for the WYSIWYG editor, matching marked-katex-extension with nonStandard.
 */

const INLINE_MATH = /^(\${1,2})(?!\$)((?:\\.|[^\\\n])*?(?:\\.|[^\\\n$]))\1/;
const BLOCK_DELIMITER = /^\${1,2}$/;
const PUNCTUATION = /[!-/:-@[-`{-~]/g;

export interface MathMatch {
  from: number;
  to: number;
  tex: string;
  display: boolean;
}

/**
 * Find inline math in text, such as $x$ or $$x$$.
 */
export function findInlineMath(text: string, escapes = false): MathMatch[] {
  const result: MathMatch[] = [];
  for (let i = 0; i < text.length; i++) {
    if (escapes && text[i] === '\\') {
      i++;
      continue;
    }
    if (text[i] !== '$') continue;
    const m = INLINE_MATH.exec(text.substring(i));
    if (!m) continue;
    result.push({ from: i, to: i + m[0].length, tex: m[2], display: m[1].length === 2 });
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
 */
export function protectMath(markdown: string): string {
  const lines = markdown.split('\n');
  let fence = '';
  let paragraph = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (line.trim().startsWith(fence) && !line.trim().substring(fence.length).trim()) fence = '';
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = open[1];
      paragraph = false;
      continue;
    }
    if (!line.trim()) {
      paragraph = false;
      continue;
    }
    if (!paragraph && /^( {4}|\t)/.test(line)) continue;
    if (!paragraph && isMathDelimiter(line)) {
      const end = lines.indexOf(line, i + 2);
      if (end > 0) {
        for (let j = i + 1; j < end; j++) lines[j] = escape(lines[j]);
        i = end;
        continue;
      }
    }
    paragraph = true;
    lines[i] = protectInline(line);
  }
  return lines.join('\n');
}

function protectInline(line: string) {
  let result = '';
  let pos = 0;
  for (const code of codeSpans(line)) {
    result += protectText(line.substring(pos, code[0])) + line.substring(code[0], code[1]);
    pos = code[1];
  }
  return result + protectText(line.substring(pos));
}

function protectText(text: string) {
  let result = '';
  let pos = 0;
  for (const m of findInlineMath(text, true)) {
    const delim = m.display ? '$$' : '$';
    result += text.substring(pos, m.from) + delim + escape(m.tex) + delim;
    pos = m.to;
  }
  return result + text.substring(pos);
}

/** [from, to) of each `code span` in a line. */
function codeSpans(line: string): [number, number][] {
  const result: [number, number][] = [];
  const ticks = /\\.|`+/g;
  let m: RegExpExecArray | null;
  while ((m = ticks.exec(line))) {
    if (m[0][0] === '\\') continue;
    const close = new RegExp('(?<!`)' + m[0] + '(?!`)', 'g');
    close.lastIndex = m.index + m[0].length;
    const end = close.exec(line);
    if (!end) continue;
    result.push([m.index, end.index + end[0].length]);
    ticks.lastIndex = end.index + end[0].length;
  }
  return result;
}
