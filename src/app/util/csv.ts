/**
 * Parse RFC 4180 CSV into rows of cells.
 * Supports quoted cells with embedded commas, quotes ("") and newlines.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += c;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render CSV as an HTML table. Cell text is escaped.
 */
export function csvToHtml(text: string): string {
  const rows = parseCsv(text);
  const cols = Math.max(0, ...rows.map(r => r.length));
  const body = rows.map(r => {
    const cells = [];
    for (let i = 0; i < cols; i++) cells.push(`<td>${escapeHtml(r[i] ?? '')}</td>`);
    return `<tr>${cells.join('')}</tr>`;
  }).join('');
  return `<table><tbody>${body}</tbody></table>`;
}
