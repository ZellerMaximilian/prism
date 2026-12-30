import { EditorSelection, EditorState, Prec, Range, StateField, Text, Transaction } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import { codeFolding, foldEffect, foldedRanges, foldService, syntaxTree, unfoldEffect } from "@codemirror/language";
import { completionStatus } from "@codemirror/autocomplete";
import { tx } from "../lib/i18n";

/**
 * Notion-style blocks on top of plain markdown indentation:
 * a block is a line plus everything indented below it (or, for headings, its section).
 * Tab/⇧Tab indent with children, ⌥↑/↓ move blocks, toggles fold children,
 * the ⋮⋮ handle drags blocks, and indentation is drawn as even steps with guide lines.
 */

const UNIT = "    ";
const STEP = 26; // px per level

const indentWidth = (s: string) => {
  let w = 0;
  for (const ch of s) {
    if (ch === " ") w++;
    else if (ch === "\t") w += 4;
    else break;
  }
  return w;
};
const wsLen = (s: string) => s.length - s.trimStart().length;
const isBlank = (s: string) => !s.trim();
const headingLevel = (s: string) => s.match(/^(#{1,6})\s/)?.[1].length ?? 0;
/** Characters before the text of a line: indentation, list marker, task box. */
const contentStart = (s: string) => s.match(/^\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/)![0].length;

/** Lines where indentation means something else (code, math, tables, front matter). */
function rawLines(state: EditorState): Set<number> {
  const out = new Set<number>();
  const doc = state.doc;
  syntaxTree(state).iterate({
    enter(n) {
      if (n.name === "FencedCode" || n.name === "BlockMath" || n.name === "Table" || n.name === "CommentBlock" || n.name === "HTMLBlock") {
        const a = doc.lineAt(n.from).number;
        const b = doc.lineAt(n.to).number;
        for (let i = a; i <= b; i++) out.add(i);
        return false;
      }
    },
  });
  if (doc.lines > 1 && doc.line(1).text === "---") {
    for (let i = 2; i <= doc.lines; i++) {
      out.add(i - 1);
      if (doc.line(i).text === "---") {
        out.add(i);
        break;
      }
    }
  }
  return out;
}

/** Last line of the block that starts at line n (1-based). */
function blockEnd(doc: Text, n: number): number {
  const text = doc.line(n).text;
  const h = headingLevel(text);
  let end = n;
  if (h) {
    for (let i = n + 1; i <= doc.lines; i++) {
      const hl = headingLevel(doc.line(i).text);
      if (hl && hl <= h) break;
      end = i;
    }
  } else {
    const w = indentWidth(text);
    for (let i = n + 1; i <= doc.lines; i++) {
      const t = doc.line(i).text;
      if (isBlank(t)) continue;
      if (indentWidth(t) <= w || headingLevel(t)) break;
      end = i;
    }
  }
  while (end > n && isBlank(doc.line(end).text)) end--;
  return end;
}

const hasChildren = (doc: Text, n: number) => blockEnd(doc, n) > n;

// ---------------------------------------------------------------- folding

const outlineFold = foldService.of((state, from) => {
  const line = state.doc.lineAt(from);
  if (isBlank(line.text)) return null;
  const end = blockEnd(state.doc, line.number);
  if (end <= line.number) return null;
  return { from: line.to, to: state.doc.line(end).to };
});

const FOLD_KEY = (path: string) => `prism.folds:${path}`;
export function saveFolds(path: string, state: EditorState) {
  const lines: number[] = [];
  foldedRanges(state).between(0, state.doc.length, (from) => void lines.push(state.doc.lineAt(from).number));
  try {
    if (lines.length) localStorage.setItem(FOLD_KEY(path), JSON.stringify(lines));
    else localStorage.removeItem(FOLD_KEY(path));
  } catch {}
}
export function restoreFolds(path: string, view: EditorView) {
  let lines: number[] = [];
  try {
    lines = JSON.parse(localStorage.getItem(FOLD_KEY(path)) || "[]");
  } catch {}
  const doc = view.state.doc;
  const effects = lines
    .filter((n) => n >= 1 && n <= doc.lines && hasChildren(doc, n))
    .map((n) => foldEffect.of({ from: doc.line(n).to, to: doc.line(blockEnd(doc, n)).to }));
  if (effects.length) view.dispatch({ effects });
}

function toggleFold(view: EditorView, lineNo: number) {
  const doc = view.state.doc;
  const line = doc.line(lineNo);
  let folded: { from: number; to: number } | null = null;
  foldedRanges(view.state).between(line.to, line.to, (from, to) => {
    if (from === line.to) folded = { from, to };
  });
  if (folded) view.dispatch({ effects: unfoldEffect.of(folded) });
  else if (hasChildren(doc, lineNo)) view.dispatch({ effects: foldEffect.of({ from: line.to, to: doc.line(blockEnd(doc, lineNo)).to }) });
}

// ---------------------------------------------------------------- editing commands

const lineRangeOfSelection = (state: EditorState) => {
  const r = state.selection.main;
  return [state.doc.lineAt(r.from).number, state.doc.lineAt(r.to).number] as const;
};

/** Lines touched by the selection, extended to whole blocks. */
function selectedBlocks(state: EditorState): [number, number] {
  const [a, b] = lineRangeOfSelection(state);
  let end = b;
  for (let i = a; i <= end; i++) if (!isBlank(state.doc.line(i).text) && !headingLevel(state.doc.line(i).text)) end = Math.max(end, blockEnd(state.doc, i));
  return [a, end];
}

function changeIndent(view: EditorView, dir: 1 | -1): boolean {
  const { state } = view;
  const [a, b] = lineRangeOfSelection(state);
  const raw = rawLines(state);
  if (raw.has(a)) return false; // code, tables, … keep their normal Tab behaviour
  const first = state.doc.line(a).text;
  if (headingLevel(first)) return true;
  if (dir === 1) {
    // Like Notion: a block can only become the child of the block above it.
    let prev = a - 1;
    while (prev >= 1 && isBlank(state.doc.line(prev).text)) prev--;
    if (prev < 1 || indentWidth(state.doc.line(prev).text) < indentWidth(first) || headingLevel(state.doc.line(prev).text)) return true;
  } else if (indentWidth(first) === 0) return true;
  const [, end] = selectedBlocks(state);
  const changes = [];
  for (let i = a; i <= Math.max(b, end); i++) {
    const l = state.doc.line(i);
    if (isBlank(l.text) || raw.has(i)) continue;
    if (dir === 1) changes.push({ from: l.from, insert: UNIT });
    else {
      const ws = l.text.match(/^(\t| {1,4})/)?.[0];
      if (ws) changes.push({ from: l.from, to: l.from + ws.length });
    }
  }
  view.dispatch(state.update({ changes, scrollIntoView: true, userEvent: dir === 1 ? "indent" : "delete.dedent" }));
  return true;
}

/** Swap the current block with its previous/next sibling (children move along). */
function moveBlock(view: EditorView, dir: -1 | 1): boolean {
  const { state } = view;
  const doc = state.doc;
  const [a] = lineRangeOfSelection(state);
  if (isBlank(doc.line(a).text)) return false;
  const end = blockEnd(doc, a);
  const w = indentWidth(doc.line(a).text);
  const h = headingLevel(doc.line(a).text);
  let s1: number, e1: number, s2: number, e2: number;
  if (dir === -1) {
    let p = a - 1;
    while (p >= 1 && (isBlank(doc.line(p).text) || (!h && indentWidth(doc.line(p).text) > w) || (h && (!headingLevel(doc.line(p).text) || headingLevel(doc.line(p).text) > h)))) p--;
    if (p < 1) return true;
    const pt = doc.line(p).text;
    if (h ? headingLevel(pt) !== h : indentWidth(pt) !== w || headingLevel(pt)) return true; // reached the parent: stay inside it
    [s1, e1, s2, e2] = [p, a - 1, a, end];
  } else {
    let n = end + 1;
    while (n <= doc.lines && isBlank(doc.line(n).text)) n++;
    if (n > doc.lines) return true;
    const nt = doc.line(n).text;
    if (h ? headingLevel(nt) !== h : indentWidth(nt) !== w || headingLevel(nt)) return true;
    [s1, e1, s2, e2] = [a, n - 1, n, blockEnd(doc, n)];
  }
  // Keep blank lines between the two blocks where they were.
  while (e1 > s1 && isBlank(doc.line(e1).text)) e1--;
  const gap = doc.sliceString(doc.line(e1).to, doc.line(s2).from);
  const A = doc.sliceString(doc.line(s1).from, doc.line(e1).to);
  const B = doc.sliceString(doc.line(s2).from, doc.line(e2).to);
  const from = doc.line(s1).from;
  const insert = B + gap + A;
  const head = state.selection.main.head;
  const offset = dir === -1 ? head - doc.line(s2).from : head - doc.line(s1).from;
  const anchor = dir === -1 ? from + offset : from + B.length + gap.length + offset;
  view.dispatch({
    changes: { from, to: doc.line(e2).to, insert },
    selection: EditorSelection.cursor(Math.min(anchor, from + insert.length)),
    scrollIntoView: true,
    userEvent: "move.line",
  });
  return true;
}

/** Backspace at the start of an indented block's text → outdent (Notion behaviour). */
function backspaceOutdent(view: EditorView): boolean {
  const r = view.state.selection.main;
  if (!r.empty) return false;
  const line = view.state.doc.lineAt(r.head);
  if (indentWidth(line.text) === 0 || rawLines(view.state).has(line.number)) return false;
  if (r.head - line.from !== contentStart(line.text)) return false;
  return changeIndent(view, -1);
}

/** Enter on an empty nested list item → outdent instead of ending the list. */
function enterOutdent(view: EditorView): boolean {
  const r = view.state.selection.main;
  if (!r.empty) return false;
  const line = view.state.doc.lineAt(r.head);
  if (indentWidth(line.text) === 0 || !/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?$/.test(line.text)) return false;
  if (rawLines(view.state).has(line.number)) return false;
  return changeIndent(view, -1);
}

const outlineKeymap = Prec.high(
  keymap.of([
    { key: "Tab", run: (v) => (completionStatus(v.state) === "active" ? false : changeIndent(v, 1)) },
    { key: "Shift-Tab", run: (v) => changeIndent(v, -1) },
    { key: "Alt-ArrowUp", run: (v) => moveBlock(v, -1) },
    { key: "Alt-ArrowDown", run: (v) => moveBlock(v, 1) },
    { key: "Backspace", run: backspaceOutdent },
    { key: "Enter", run: enterOutdent },
    {
      key: "Mod-Enter",
      run: (v) => {
        toggleFold(v, v.state.doc.lineAt(v.state.selection.main.head).number);
        return true;
      },
    },
  ]),
);

// ---------------------------------------------------------------- drag a block

function dragBlock(view: EditorView, lineNo: number, e: PointerEvent) {
  const doc = view.state.doc;
  const end = blockEnd(doc, lineNo);
  const x0 = e.clientX;
  const y0 = e.clientY;
  let moving = false;
  let target: { line: number; before: boolean; nest: boolean } | null = null;
  const ind = document.createElement("div");
  ind.className = "cm-drop-line";

  const move = (ev: PointerEvent) => {
    if (!moving) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      moving = true;
      document.body.classList.add("dragging");
      view.dom.appendChild(ind);
      view.dom.classList.add("cm-block-dragging");
    }
    const pos = view.posAtCoords({ x: view.contentDOM.getBoundingClientRect().left + 40, y: ev.clientY }, false);
    const l = view.state.doc.lineAt(pos);
    const block = view.lineBlockAt(pos);
    const rect = view.contentDOM.getBoundingClientRect();
    const before = ev.clientY < rect.top + block.top + block.height / 2 + view.documentTop - rect.top;
    let n = l.number;
    // Never drop into the dragged block itself.
    if (n >= lineNo && n <= end) {
      target = null;
      ind.style.display = "none";
      return;
    }
    const nest = ev.clientX - x0 > 40;
    target = { line: n, before, nest };
    const y = (before ? block.top : block.bottom) + view.documentTop - view.dom.getBoundingClientRect().top;
    ind.style.display = "block";
    ind.style.top = `${y - 1}px`;
    const lvlPad = Number(view.domAtPos(l.from).node.parentElement?.closest<HTMLElement>(".cm-line")?.style.paddingLeft.replace("px", "") || 0);
    ind.style.left = `${lvlPad + (nest ? STEP : 0)}px`;
  };
  const up = () => {
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    ind.remove();
    view.dom.classList.remove("cm-block-dragging");
    document.body.classList.remove("dragging");
    if (!moving) {
      // A click selects the block, like Notion.
      view.dispatch({ selection: EditorSelection.range(doc.line(lineNo).from, doc.line(end).to) });
      view.focus();
      return;
    }
    if (!target) return;
    const d = view.state.doc;
    // Insert before line P (1-based; P = lines+1 means at the end).
    const P = target.before ? target.line : target.nest ? target.line + 1 : blockEnd(d, target.line) + 1;
    const above = P - 1 >= 1 ? d.line(P - 1).text : "";
    const baseWidth = target.nest ? indentWidth(above) + 4 : indentWidth(d.line(target.line).text);
    const w0 = indentWidth(d.line(lineNo).text);
    const block: string[] = [];
    for (let i = lineNo; i <= end; i++) {
      const t = d.line(i).text;
      block.push(isBlank(t) ? "" : " ".repeat(Math.max(0, baseWidth + indentWidth(t) - w0)) + t.slice(wsLen(t)));
    }
    const lo = Math.min(lineNo, P);
    const hi = Math.min(d.lines, Math.max(end, P - 1));
    const region: string[] = [];
    for (let i = lo; i <= hi; i++) region.push(d.line(i).text);
    region.splice(lineNo - lo, end - lineNo + 1);
    const at = P > end ? P - lo - (end - lineNo + 1) : P - lo;
    region.splice(at, 0, ...block);
    const from = d.line(lo).from;
    const insert = region.join("\n");
    const caret = from + region.slice(0, at).reduce((n, l) => n + l.length + 1, 0);
    view.dispatch({
      changes: { from, to: d.line(hi).to, insert },
      selection: EditorSelection.cursor(Math.min(caret, from + insert.length)),
      userEvent: "move.drop",
      scrollIntoView: true,
    });
    view.focus();
  };
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
}

// ---------------------------------------------------------------- decorations

class HandleWidget extends WidgetType {
  constructor(
    readonly foldable: boolean,
    readonly folded: boolean,
  ) {
    super();
  }
  eq(o: HandleWidget) {
    return o.foldable === this.foldable && o.folded === this.folded;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("span");
    el.className = "cm-block-ctl";
    const lineOf = () => view.state.doc.lineAt(view.posAtDOM(el)).number;
    const handle = document.createElement("span");
    handle.className = "cm-block-handle";
    handle.title = tx("Ziehen zum Verschieben · Klick markiert den Block");
    handle.textContent = "⋮⋮";
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      dragBlock(view, lineOf(), e);
    });
    handle.addEventListener("mousedown", (e) => e.preventDefault());
    el.appendChild(handle);
    if (this.foldable) {
      const tog = document.createElement("span");
      tog.className = `cm-fold-toggle ${this.folded ? "folded" : ""}`;
      tog.title = this.folded ? tx("Aufklappen (⌘↵)") : tx("Einklappen (⌘↵)");
      tog.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleFold(view, lineOf());
      });
      el.appendChild(tog);
    }
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

function build(state: EditorState): DecorationSet {
  const doc = state.doc;
  const raw = rawLines(state);
  const out: Range<Decoration>[] = [];
  const folded = foldedRanges(state);
  const hidden = (pos: number) => {
    let h = false;
    folded.between(pos, pos, (from, to) => {
      if (pos > from && pos <= to) h = true;
    });
    return h;
  };
  const foldedAt = (pos: number) => {
    let f = false;
    folded.between(pos, pos, (from) => {
      if (from === pos) f = true;
    });
    return f;
  };

  // Level of each line from its indentation relative to the lines above.
  const levels = new Array<number>(doc.lines + 1).fill(-1);
  const stack: number[] = [];
  for (let i = 1; i <= doc.lines; i++) {
    const t = doc.line(i).text;
    if (raw.has(i) || isBlank(t)) continue;
    if (headingLevel(t)) {
      stack.length = 0;
      levels[i] = 0;
      continue;
    }
    const w = indentWidth(t);
    while (stack.length && stack[stack.length - 1] >= w) stack.pop();
    levels[i] = stack.length;
    stack.push(w);
  }

  for (let i = 1; i <= doc.lines; i++) {
    const l = doc.line(i);
    if (raw.has(i) || hidden(l.from)) continue;
    let lvl = levels[i];
    if (lvl < 0) {
      // Blank line: continue the guides if it sits between indented lines.
      let p = i - 1;
      while (p >= 1 && levels[p] < 0 && !raw.has(p)) p--;
      let n = i + 1;
      while (n <= doc.lines && levels[n] < 0 && !raw.has(n)) n++;
      lvl = Math.min(p >= 1 ? levels[p] : 0, n <= doc.lines ? levels[n] : 0);
      if (lvl > 0) out.push(Decoration.line({ class: "cm-lvl", attributes: { style: `--lvl:${lvl};padding-left:${lvl * STEP}px` } }).range(l.from));
      continue;
    }
    const ws = wsLen(l.text);
    if (lvl > 0 || ws) {
      out.push(
        Decoration.line({
          class: `cm-lvl cm-lvl-${Math.min(lvl, 3)}`,
          attributes: { style: `--lvl:${lvl};padding-left:${lvl * STEP + 2}px` },
        }).range(l.from),
      );
      if (ws) out.push(Decoration.replace({}).range(l.from, l.from + ws));
    }
    const foldable = hasChildren(doc, i);
    out.push(Decoration.widget({ widget: new HandleWidget(foldable, foldable && foldedAt(l.to)), side: -1 }).range(l.from + ws));
  }
  return Decoration.set(out, true);
}

const outlineField = StateField.define<DecorationSet>({
  create: build,
  update(deco, tr: Transaction) {
    if (tr.docChanged || tr.effects.some((e) => e.is(foldEffect) || e.is(unfoldEffect)) || syntaxTree(tr.state) !== syntaxTree(tr.startState))
      return build(tr.state);
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Leading whitespace is hidden, so the cursor never ends up inside it. */
const atomicIndent = EditorView.atomicRanges.of((view) => {
  const set = view.state.field(outlineField);
  const b: Range<Decoration>[] = [];
  set.between(0, view.state.doc.length, (from, to, d) => {
    if (to > from && !d.spec.widget) b.push(Decoration.mark({}).range(from, to));
  });
  return Decoration.set(b);
});

export const outline = [
  outlineFold,
  codeFolding({
    placeholderDOM(_view, onclick) {
      const el = document.createElement("span");
      el.className = "cm-fold-more";
      el.textContent = "⋯";
      el.title = tx("Eingeklappt – klicken zum Aufklappen");
      el.onclick = onclick;
      return el;
    },
  }),
  outlineField,
  atomicIndent,
  outlineKeymap,
];
