/**
 * Print only the given element by hiding everything that is not it or one of its ancestors.
 * The title is set as the document title so the browser can show it in the page header.
 * See print.scss for the matching print styles.
 */
export function printElement(el: HTMLElement, title?: string, done?: () => void) {
  const previousTitle = document.title;
  if (title) document.title = title;
  const ancestors: HTMLElement[] = [];
  for (let p = el.parentElement; p; p = p.parentElement) {
    ancestors.push(p);
  }
  el.classList.add('print-target');
  for (const a of ancestors) a.classList.add('print-ancestor');
  const cleanup = () => {
    window.removeEventListener('afterprint', cleanup);
    el.classList.remove('print-target');
    for (const a of ancestors) a.classList.remove('print-ancestor');
    document.title = previousTitle;
    done?.();
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
