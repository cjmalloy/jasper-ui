/**
 * Print only the given element by hiding everything that is not it or one of its ancestors.
 * The title is set as the document title so the browser can show it in the page header.
 * Uses the element's own document, which may be a Picture-in-Picture window.
 * See print.scss for the matching print styles.
 */
export function printElement(el: HTMLElement, title?: string, done?: () => void) {
  const doc = el.ownerDocument;
  const win = doc.defaultView || window;
  const previousTitle = doc.title;
  if (title) doc.title = title;
  const ancestors: HTMLElement[] = [];
  for (let p = el.parentElement; p; p = p.parentElement) {
    ancestors.push(p);
  }
  el.classList.add('print-target');
  for (const a of ancestors) a.classList.add('print-ancestor');
  const cleanup = () => {
    win.removeEventListener('afterprint', cleanup);
    el.classList.remove('print-target');
    for (const a of ancestors) a.classList.remove('print-ancestor');
    doc.title = previousTitle;
    done?.();
  };
  win.addEventListener('afterprint', cleanup);
  win.print();
}
