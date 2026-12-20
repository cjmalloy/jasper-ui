/**
 * Replace the text of markdown paragraphs, skipping fenced code, indented code and code spans.
 * @param text replaces the text between code spans, which may contain newlines
 * @param block called on the first line of a paragraph, returns the last line it replaced to skip to
 */
export function mapMarkdownText(markdown: string, text: (text: string) => string, block?: (lines: string[], i: number) => number | undefined): string {
  const lines = markdown.split('\n');
  let fence: { char: string, length: number } | undefined;
  // Code spans may continue on the next line, so paragraphs are replaced together
  let paragraph: number[] = [];
  const flush = () => {
    if (!paragraph.length) return;
    const replaced = mapText(paragraph.map(i => lines[i]).join('\n'), text).split('\n');
    paragraph.forEach((i, j) => lines[i] = replaced[j]);
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    // Fences may be inside block quotes
    const line = lines[i].replace(QUOTE_PREFIX, '');
    if (fence) {
      const close = /^ {0,3}(`+|~+)\s*$/.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) fence = undefined;
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      flush();
      fence = { char: open[1][0], length: open[1].length };
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (!paragraph.length && /^( {4}|\t)/.test(line)) continue;
    if (!paragraph.length && block) {
      const end = block(lines, i);
      if (end !== undefined) {
        i = end;
        continue;
      }
    }
    paragraph.push(i);
  }
  flush();
  return lines.join('\n');
}

/** Block quote markers before the content of a line. */
const QUOTE_PREFIX = /^(?: {0,3}> ?)+/;

function mapText(value: string, text: (text: string) => string) {
  let result = '';
  let pos = 0;
  for (const code of codeSpans(value)) {
    result += text(value.substring(pos, code[0])) + value.substring(code[0], code[1]);
    pos = code[1];
  }
  return result + text(value.substring(pos));
}

/** [from, to) of each `code span`, which may span lines. */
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
