import type { PluginContext } from '@toast-ui/editor';
import type Katex from 'katex';
import type { Fragment, Node as PmNode } from 'prosemirror-model';
import type { EditorState, Plugin, Transaction } from 'prosemirror-state';
import type { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import type { Mounted } from 'pele/lazy';
import { mermaidMath, pele } from '../../util/mermaid';
import { findInlineMath, isMathDelimiter, LITERAL_MARKER } from './math';

export interface LiveRenderOptions {
  /** KaTeX, if LaTeX is enabled and loaded. */
  katex: () => typeof Katex | undefined;
  /** Called with the ProseMirror view on init. */
  view?: (view: EditorView) => void;
}

interface MathVisitor {
  /** Inline math in a text node starting at pos. */
  inline?(node: PmNode, pos: number, from: number, to: number, tex: string, display: boolean): void;
  /** Block math paragraphs, including the delimiters. */
  block?(paragraphs: { node: PmNode, pos: number }[], tex: string): void;
}

/**
 * Find math the same way as marked-katex-extension. Block math is a $$ paragraph,
 * the LaTeX paragraphs and a closing $$ paragraph, since Toast UI splits lines into paragraphs.
 */
export function visitMath(doc: PmNode, visitor: MathVisitor, literal: Set<number> = new Set()) {
  const hasLiteral = (node: PmNode, pos: number) => {
    let found = false;
    node.descendants((child, offset) => {
      if (!child.isText) return;
      for (let i = child.text!.indexOf('$'); i >= 0 && !found; i = child.text!.indexOf('$', i + 1)) {
        found = literal.has(pos + 1 + offset + i);
      }
    });
    return found;
  };
  const visit = (parent: PmNode, start: number) => {
    const children: { node: PmNode, pos: number }[] = [];
    parent.forEach((node, offset) => children.push({ node, pos: start + offset }));
    for (let i = 0; i < children.length; i++) {
      const { node, pos } = children[i];
      const previous = children[i - 1]?.node;
      if (node.type.name === 'paragraph' && isMathDelimiter(node.textContent) && !hasLiteral(node, pos)
        && (!previous || previous.type.name !== 'paragraph' || !previous.childCount)) {
        let end = i + 1;
        while (end < children.length && children[end].node.type.name === 'paragraph'
          && children[end].node.textContent !== node.textContent) end++;
        if (end > i + 1 && end < children.length && children[end].node.type.name === 'paragraph') {
          const paragraphs = children.slice(i, end + 1);
          visitor.block?.(paragraphs, paragraphs.slice(1, -1).map(p => p.node.textContent).join('\n'));
          i = end;
          continue;
        }
      }
      if (node.isTextblock) {
        if (node.type.spec.code) continue;
        node.forEach((child, offset) => {
          if (!child.isText || child.marks.some(m => m.type.name === 'code' || m.type.name === 'link')) return;
          const start = pos + 1 + offset;
          for (const m of findInlineMath(child.text!, false, i => literal.has(start + i))) {
            visitor.inline?.(child, start, m.from, m.to, m.tex, m.display);
          }
        });
      } else if (!node.isLeaf) {
        visit(node, pos + 1);
      }
    }
  };
  visit(doc, 0);
}

/** [from, to) of text in a text node to write as is, or replaced. */
type RawRange = [number, number] | [number, number, string];

/** Text nodes to write as is while converting to markdown. */
let rawText: Map<PmNode, RawRange[]> | undefined;

/**
 * Convert to markdown without escaping LaTeX, and escaping literal dollars.
 */
export function withRawMath<T>(state: EditorState, fn: () => T): T {
  const raw = new Map<PmNode, RawRange[]>();
  const ranges = (node: PmNode) => {
    if (!raw.has(node)) raw.set(node, []);
    return raw.get(node)!;
  };
  const literal = literalDollars(state);
  visitMath(state.doc, {
    inline: (node, pos, from, to) => ranges(node).push([from, to]),
    block: paragraphs => paragraphs.forEach(p => p.node.forEach(child => {
      if (child.isText) ranges(child).push([0, child.text!.length]);
    })),
  }, literal);
  if (literal.size) {
    state.doc.descendants((node, pos) => {
      if (!node.isText) return;
      for (let i = node.text!.indexOf('$'); i >= 0; i = node.text!.indexOf('$', i + 1)) {
        if (!literal.has(pos + i)) continue;
        const list = ranges(node);
        const escaped: RawRange = [i, i + 1, '\\$'];
        // Split math containing the dollar so ranges don't overlap
        const j = list.findIndex(r => r[0] <= i && i < r[1]);
        if (j < 0) {
          list.push(escaped);
        } else {
          const [from, to] = list[j];
          list.splice(j, 1, ...([[from, i], escaped, [i + 1, to]] as RawRange[]).filter(r => r[1] > r[0]));
        }
      }
    });
    raw.forEach(list => list.sort((a, b) => a[0] - b[0]));
  }
  rawText = raw;
  try {
    return fn();
  } finally {
    rawText = undefined;
  }
}

/**
 * Toast UI keeps markdown renderers in a global table, so this reads the editor's math from {@link withRawMath}.
 */
export function rawMathRenderer({ node }: { node: PmNode }) {
  return { rawRanges: rawText?.get(node) };
}

function liveRenderPlugin(state: EditorState) {
  return state.plugins.find(p => (p as any).key?.startsWith('jasperLiveRender'));
}

function literalDollars(state: EditorState): Set<number> {
  return new Set((liveRenderPlugin(state)?.getState(state) as LiveRenderState | undefined)?.literal);
}

/** {@link LITERAL_MARKER}, also percent encoded as in link URLs. */
const MARKERS = new RegExp(LITERAL_MARKER + '|' + encodeURIComponent(LITERAL_MARKER), 'gi');

/** Copy of attrs without {@link LITERAL_MARKER}, or undefined if unchanged. */
function stripMarkers(attrs: Record<string, any>) {
  let result: Record<string, any> | undefined;
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v !== 'string') continue;
    const stripped = v.replace(MARKERS, '');
    if (stripped !== v) (result ??= { ...attrs })[k] = stripped;
  }
  return result;
}

/**
 * Remove the {@link LITERAL_MARKER}s added by protectMath, and keep the dollars before them as literal text.
 */
export function markLiteralDollars(view: EditorView) {
  const plugin = liveRenderPlugin(view.state);
  const { doc, tr } = view.state;
  const literal: number[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText) {
      const attrs = stripMarkers(node.attrs);
      if (attrs) tr.setNodeMarkup(tr.mapping.map(pos), undefined, attrs, node.marks);
    }
    for (const mark of node.marks) {
      const attrs = stripMarkers(mark.attrs);
      if (!attrs) continue;
      const from = tr.mapping.map(pos);
      const to = tr.mapping.map(pos + node.nodeSize);
      tr.removeMark(from, to, mark).addMark(from, to, mark.type.create(attrs));
    }
    if (!node.isText) return;
    for (let i = node.text!.indexOf(LITERAL_MARKER); i >= 0; i = node.text!.indexOf(LITERAL_MARKER, i + 1)) {
      const at = tr.mapping.map(pos + i);
      tr.delete(at, at + 1);
      if (node.text![i - 1] === '$') literal.push(pos + i - 1);
    }
  });
  if (!tr.docChanged) return;
  if (plugin) tr.setMeta(plugin, { literal: literal.map(p => tr.mapping.map(p)), removed: [] });
  view.dispatch(tr.setMeta('addToHistory', false));
}

interface LiveRenderState {
  focused: boolean;
  decorations: DecorationSet;
  /** Positions of literal $, which are not math. */
  literal: number[];
  /** Recently deleted content with literal $, to restore them when undone or pasted back. */
  removed: Removed[];
}

interface Removed {
  content: Fragment;
  /** Literal $ positions relative to the start of the content. */
  offsets: number[];
}

const MAX_REMOVED = 50;

/**
 * Map literal $ positions through a transaction. Undo only restores the text, so
 * deleted literals are remembered and restored when the same content is inserted again.
 */
function mapLiteral(tr: Transaction, literal: number[], removed: Removed[]) {
  tr.steps.forEach((step, i) => {
    const before = tr.docs[i];
    const after = tr.docs[i + 1] ?? tr.doc;
    const map = step.getMap();
    const restored: number[] = [];
    map.forEach((oldStart, oldEnd, newStart, newEnd) => {
      const lost = literal.filter(p => p >= oldStart && p < oldEnd);
      if (lost.length) {
        removed = [...removed.slice(1 - MAX_REMOVED), {
          content: before.slice(oldStart, oldEnd).content,
          offsets: lost.map(p => p - oldStart),
        }];
      }
      if (newEnd <= newStart || !removed.length) return;
      const content = after.slice(newStart, newEnd).content;
      const match = [...removed].reverse().find(r => r.content.eq(content));
      if (match) restored.push(...match.offsets.map(o => newStart + o));
    });
    literal = [
      ...literal.map(pos => map.mapResult(pos, 1)).filter(r => !r.deleted).map(r => r.pos),
      ...restored,
    ];
  });
  return { literal: [...new Set(literal)], removed };
}

const mounted = new WeakMap<HTMLElement, Mounted>();

/**
 * Render a diagram in the background and swap it in when done, so typing does not flicker.
 * Invalid diagrams keep showing the last good render.
 */
function renderDiagram(container: HTMLElement, text: string) {
  container.dataset['text'] = text;
  const next = container.ownerDocument.createElement('div');
  next.className = 'mermaid';
  if (container.firstChild) next.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;width:100%';
  container.appendChild(next);
  pele.mountAsync(next, text, { math: mermaidMath(container.ownerDocument) })
    .then(m => {
      // A newer render of the same text may have already replaced this one
      if (container.dataset['text'] !== text || !container.isConnected || next.parentNode !== container) {
        m.destroy();
        next.remove();
        return;
      }
      mounted.get(container)?.destroy();
      mounted.set(container, m);
      while (container.firstChild !== next) container.firstChild!.remove();
      next.style.cssText = '';
    })
    .catch(() => {
      next.remove();
      if (!container.firstChild) container.textContent = text;
    });
}

function destroyDiagram(container: HTMLElement) {
  delete container.dataset['text'];
  mounted.get(container)?.destroy();
  mounted.delete(container);
}

/**
 * Show LaTeX and mermaid diagrams rendered in the WYSIWYG editor.
 * The source is shown for editing, with a live preview, while the cursor is in it.
 * Only decorations are used, so the markdown never changes.
 */
export function liveRender({ pmState, pmView }: PluginContext, options: LiveRenderOptions): () => Plugin {
  const { Plugin, PluginKey, TextSelection } = pmState;
  const { Decoration, DecorationSet } = pmView;
  const key = new PluginKey<LiveRenderState>('jasperLiveRender');
  let diagramTimer: any;

  const select = (view: EditorView, pos?: number) => {
    if (pos === undefined) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
    view.focus();
  };

  /** Rendered output, which opens the source when clicked. */
  const rendered = (className: string, block: boolean, offset: number, render: (el: HTMLElement) => void) =>
    (view: EditorView, getPos: () => number | undefined) => {
      const el = view.dom.ownerDocument.createElement(block ? 'div' : 'span');
      el.className = className;
      el.contentEditable = 'false';
      render(el);
      el.addEventListener('mousedown', ev => {
        ev.preventDefault();
        const pos = getPos();
        select(view, pos === undefined ? undefined : pos + offset);
      });
      return el;
    };

  const katexHtml = (katex: typeof Katex, tex: string, display: boolean) =>
    (el: HTMLElement) => el.innerHTML = katex.renderToString(tex, { displayMode: display, throwOnError: false });

  const build = (state: EditorState, focused: boolean, literal: number[]) => {
    const { selection, doc } = state;
    const editing = (from: number, to: number) => focused && selection.from <= to && selection.to >= from;
    const decorations: Decoration[] = [];
    const katex = options.katex();
    if (katex) {
      visitMath(doc, {
        inline(node, pos, from, to, tex, display) {
          from += pos;
          to += pos;
          const html = katexHtml(katex, tex, display);
          if (editing(from, to)) {
            decorations.push(Decoration.inline(from, to, { class: 'wysiwyg-math-editing' }));
            decorations.push(Decoration.widget(to, rendered('wysiwyg-math-preview', false, 0, html), { side: 1, key: 'math-preview' + display + tex, ignoreSelection: true }));
          } else {
            decorations.push(Decoration.inline(from, to, { class: 'wysiwyg-hidden' }));
            decorations.push(Decoration.widget(from, rendered('wysiwyg-math', false, display ? 2 : 1, html), { side: -1, key: 'math' + display + tex, ignoreSelection: true }));
          }
        },
        block(paragraphs, tex) {
          const from = paragraphs[0].pos;
          const last = paragraphs[paragraphs.length - 1];
          const to = last.pos + last.node.nodeSize;
          const html = katexHtml(katex, tex, true);
          const edit = editing(from, to);
          for (const p of paragraphs) {
            decorations.push(Decoration.node(p.pos, p.pos + p.node.nodeSize, { class: edit ? 'wysiwyg-math-editing' : 'wysiwyg-hidden' }));
          }
          if (edit) {
            decorations.push(Decoration.widget(to, rendered('wysiwyg-math-preview wysiwyg-math-block', true, 0, html), { side: 1, key: 'math-block-preview' + tex, ignoreSelection: true }));
          } else {
            decorations.push(Decoration.widget(from, rendered('wysiwyg-math wysiwyg-math-block', true, paragraphs[1].pos - from + 1, html), { side: -1, key: 'math-block' + tex, ignoreSelection: true }));
          }
        },
      }, new Set(literal));
    }
    doc.descendants((node, pos) => {
      if (node.type.name !== 'codeBlock') return !node.isTextblock;
      if (node.attrs['language']?.toLowerCase() !== 'mermaid' || !node.textContent.trim()) return false;
      const to = pos + node.nodeSize;
      const text = node.textContent;
      if (editing(pos, to)) {
        // One block is edited at a time, so keep the preview and update it in the background
        decorations.push(Decoration.widget(to, view => {
          const el = view.dom.ownerDocument.createElement('div');
          el.className = 'wysiwyg-mermaid-preview';
          el.contentEditable = 'false';
          renderDiagram(el, text);
          return el;
        }, { side: 1, key: 'mermaid-preview', ignoreSelection: true, destroy: el => destroyDiagram(el as HTMLElement) }));
      } else {
        decorations.push(Decoration.node(pos, to, { class: 'wysiwyg-hidden' }));
        decorations.push(Decoration.widget(pos, rendered('wysiwyg-mermaid', true, 1, el => renderDiagram(el, text)), {
          side: -1, key: 'mermaid' + text, ignoreSelection: true, destroy: el => destroyDiagram(el as HTMLElement),
        }));
      }
      return false;
    });
    return DecorationSet.create(doc, decorations);
  };

  const updateDiagram = (view: EditorView) => {
    clearTimeout(diagramTimer);
    const el = view.dom.parentElement?.querySelector<HTMLElement>('.wysiwyg-mermaid-preview');
    if (!el) return;
    const { $from } = view.state.selection;
    for (let d = $from.depth; d >= 0; d--) {
      const node = $from.node(d);
      if (node.type.name !== 'codeBlock') continue;
      if (el.dataset['text'] !== node.textContent) {
        diagramTimer = setTimeout(() => renderDiagram(el, node.textContent), 300);
      }
      return;
    }
  };

  return () => new Plugin<LiveRenderState>({
    key,
    state: {
      init: (_, state): LiveRenderState => ({ focused: false, decorations: build(state, false, []), literal: [], removed: [] }),
      apply(tr, value, _, state) {
        const meta = tr.getMeta(key) as { focused?: boolean, literal?: number[], removed?: Removed[] } | undefined;
        const focused = meta?.focused ?? value.focused;
        let literal = meta?.literal ?? value.literal;
        let removed = meta?.removed ?? value.removed;
        if (!meta?.literal && tr.docChanged && (literal.length || removed.length)) {
          ({ literal, removed } = mapLiteral(tr, literal, removed));
          literal = literal.filter(pos => state.doc.textBetween(pos, Math.min(pos + 1, state.doc.content.size)) === '$');
        }
        if (!meta && !tr.docChanged && !tr.selectionSet) return value;
        return { focused, decorations: build(state, focused, literal), literal, removed };
      },
    },
    props: {
      decorations: state => key.getState(state)?.decorations,
      handleDOMEvents: {
        focus: view => {
          view.dispatch(view.state.tr.setMeta(key, { focused: true }));
          return false;
        },
        blur: view => {
          view.dispatch(view.state.tr.setMeta(key, { focused: false }));
          return false;
        },
      },
    },
    view: view => (options.view?.(view), {
      update: view => updateDiagram(view),
      destroy: () => clearTimeout(diagramTimer),
    }),
  });
}

/**
 * Rebuild the decorations, such as after KaTeX loads.
 */
export function refreshLiveRender(view: EditorView) {
  const plugin = liveRenderPlugin(view.state);
  if (plugin) view.dispatch(view.state.tr.setMeta(plugin, {}));
}
