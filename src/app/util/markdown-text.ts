/**
 * Replace the text of markdown line by line, skipping fenced code, indented code and code spans.
 * @param text replaces the text between code spans
 * @param block called on the first line of a paragraph, returns the last line it replaced to skip to
 */
export function mapMarkdownText(markdown: string, text: (text: string) => string, block?: (lines: string[], i: number) => number | undefined): string {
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
    if (!paragraph && block) {
      const end = block(lines, i);
      if (end !== undefined) {
        i = end;
        continue;
      }
    }
    paragraph = true;
    lines[i] = mapLine(line, text);
  }
  return lines.join('\n');
}

function mapLine(line: string, text: (text: string) => string) {
  let result = '';
  let pos = 0;
  for (const code of codeSpans(line)) {
    result += text(line.substring(pos, code[0])) + line.substring(code[0], code[1]);
    pos = code[1];
  }
  return result + text(line.substring(pos));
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
