import { EditorState, Facet, Prec, Range, StateField, Transaction } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, keymap, ViewPlugin, WidgetType } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { listen } from "@tauri-apps/api/event";
import katex from "katex";
import { api } from "../lib/api";
import { CellLang, cellLang } from "./codeBlocks";
import { sqlHtml } from "./sqlResult";
import { getMacros } from "./mathMacros";
import { blockMd } from "../lib/miniMarkdown";
import { comma, tx, txErr } from "../lib/i18n";

/**
 * Runnable cells: ```python and ```sql blocks get a run bar and their output (text, plots,
 * formulas, tables, sliders) right below. Results live in the vault database, never in the markdown.
 * Python runs in one long-lived process (python.rs), SQL starts from scratch every time (sql.rs).
 */

export const notePath = Facet.define<string, string>({ combine: (v) => v[0] ?? "" });

// ---------------------------------------------------------------- model

export type Out =
  | { kind: "stream"; name: string; text: string }
  | { kind: "text" | "latex" | "html" | "markdown"; data: string; text?: string }
  | { kind: "image"; png: string }
  | { kind: "error"; ename: string; evalue: string; tb: string };

interface Widget {
  kind: "slider" | "dropdown" | "checkbox" | "number";
  name: string;
  value: unknown;
  min?: number;
  max?: number;
  step?: number;
  /** value from the code, restored by a double click */
  default?: number;
  /** only whole numbers (step given as a whole number) */
  whole?: boolean;
  options?: string[];
}

interface Cell {
  lang?: CellLang;
  outputs: Out[];
  widgets: Widget[];
  values: Record<string, unknown>;
  status: "idle" | "queued" | "running";
  ok?: boolean;
  ms?: number;
  code?: string;
  /** a slider moved while running: run again when done */
  again?: boolean;
  /** output of the current run; shown only when it is done, or live once the run takes long */
  next?: Out[];
  /** the run takes long: show its output, timer and stop button while it runs */
  live?: boolean;
  started?: number;
  view?: EditorView;
}

const cells = new Map<string, Cell>();
const els = new Map<string, HTMLElement>();
const runs = new Map<string, { cell: string; path: string }>();
let counter = 0;
let runSeq = 0;

const cellOf = (id: string) => {
  let c = cells.get(id);
  if (!c) cells.set(id, (c = { outputs: [], widgets: [], values: {}, status: "idle" }));
  return c;
};

// ---------------------------------------------------------------- blocks in the document

interface Block {
  id: string;
  lang: CellLang;
  from: number; // start of the opening fence
  codeFrom: number;
  codeTo: number;
  end: number; // end of the closing fence line
}

function scan(state: EditorState, prev: Block[] | null, tr: Transaction | null): Block[] {
  const out: Block[] = [];
  const doc = state.doc;
  const used = new Set<string>();
  syntaxTree(state).iterate({
    enter(n) {
      if (n.name !== "FencedCode") return;
      const info = n.node.getChild("CodeInfo");
      const lang = info && cellLang(doc.sliceString(info.from, info.to));
      if (!lang) return false;
      const first = doc.lineAt(n.from);
      const last = doc.lineAt(n.to);
      const closed = last.number > first.number && /^\s*(```|~~~)/.test(last.text);
      const codeFrom = Math.min(first.to + 1, doc.length);
      const codeTo = closed ? Math.max(codeFrom, last.from - 1) : last.to;
      // Keep the identity of a cell while the text around it changes.
      let id = "";
      if (prev && tr) {
        for (const b of prev) {
          const p = tr.changes.mapPos(b.from, 1);
          if (!used.has(b.id) && p >= first.from && p <= last.to) {
            id = b.id;
            break;
          }
        }
      } else if (prev) {
        id = prev.find((b) => b.from === first.from && !used.has(b.id))?.id ?? "";
      }
      if (!id) id = `c${++counter}`;
      used.add(id);
      out.push({ id, lang, from: first.from, codeFrom, codeTo, end: last.to });
      return false;
    },
  });
  return out;
}

class CellWidget extends WidgetType {
  constructor(
    readonly id: string,
    readonly path: string,
    readonly lang: CellLang,
  ) {
    super();
  }
  eq(o: CellWidget) {
    return o.id === this.id && o.lang === this.lang;
  }
  toDOM(view: EditorView) {
    const c = cellOf(this.id);
    c.view = view;
    if (c.lang !== this.lang) Object.assign(c, { lang: this.lang, outputs: [], widgets: [], values: {}, ms: undefined, code: undefined });
    let el = els.get(this.id);
    if (el) scheduleRender(this.id);
    else {
      el = document.createElement("div");
      el.className = "py-cell";
      els.set(this.id, el);
      render(this.id);
    }
    return el;
  }
  ignoreEvent() {
    return true;
  }
  destroy() {}
}

const field = StateField.define<{ blocks: Block[]; deco: DecorationSet }>({
  create(state) {
    const blocks = scan(state, null, null);
    return { blocks, deco: decorate(state, blocks) };
  },
  update(v, tr) {
    if (!tr.docChanged && syntaxTree(tr.state) === syntaxTree(tr.startState)) return v;
    const blocks = scan(tr.state, v.blocks, tr.docChanged ? tr : null);
    return { blocks, deco: decorate(tr.state, blocks) };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

function decorate(state: EditorState, blocks: Block[]): DecorationSet {
  const path = state.facet(notePath);
  const out: Range<Decoration>[] = [];
  for (const b of blocks) {
    out.push(Decoration.line({ class: "cm-py-first" }).range(b.from));
    const last = state.doc.lineAt(b.end);
    if (last.from > b.from) out.push(Decoration.line({ class: "cm-py-last" }).range(last.from));
    out.push(Decoration.widget({ widget: new CellWidget(b.id, path, b.lang), block: true, side: 1 }).range(b.end));
  }
  return Decoration.set(out, true);
}

/** Load saved outputs when a note opens and remember the cell order for saving. */
const loader = ViewPlugin.define((view) => {
  const path = view.state.facet(notePath);
  if (path) {
    void api.cellsLoad(path).then((raw) => {
      if (!raw) return;
      let saved: Partial<Cell>[];
      try {
        saved = JSON.parse(raw);
      } catch {
        return;
      }
      // Saved in order, per language (entries without one are Python).
      const next: Record<CellLang, number> = { python: 0, sql: 0 };
      view.state.field(field).blocks.forEach((b) => {
        const s = saved.filter((x) => (x.lang ?? "python") === b.lang)[next[b.lang]++];
        const c = cellOf(b.id);
        if (!s || c.outputs.length || c.status !== "idle") return;
        Object.assign(c, { lang: b.lang, outputs: s.outputs ?? [], widgets: s.widgets ?? [], values: s.values ?? {}, ok: s.ok, ms: s.ms, code: s.code });
        render(b.id);
      });
    });
  }
  return {};
});

function save(path: string) {
  const view = [...cells.values()].find((c) => c.view && c.view.state.facet(notePath) === path)?.view;
  if (!view) return;
  const data = view.state.field(field).blocks.map((b) => {
    const c = cellOf(b.id);
    return { lang: b.lang, outputs: c.outputs, widgets: c.widgets, values: c.values, ok: c.ok, ms: c.ms, code: c.code };
  });
  void api.cellsSave(path, JSON.stringify(data)).catch(() => {});
}

// ---------------------------------------------------------------- running

let listening = false;
function ensureListener() {
  if (listening) return;
  listening = true;
  void listen<string>("py", (e) => {
    let m: any;
    try {
      m = JSON.parse(e.payload);
    } catch {
      return;
    }
    if (m.type === "exit") {
      for (const [rid, r] of runs) {
        const c = cellOf(r.cell);
        c.outputs = [...(c.next ?? []), { kind: "error", ename: tx("Python wurde beendet"), evalue: tx("Der Prozess ist abgestürzt oder wurde neu gestartet."), tb: "" }];
        c.next = undefined;
        c.live = false;
        c.status = "idle";
        c.ok = false;
        runs.delete(rid);
        render(r.cell);
      }
      return;
    }
    if (m.type === "log") {
      const r = [...runs.values()].find((x) => cellOf(x.cell).status === "running");
      if (r) push(r.cell, { kind: "stream", name: "stderr", text: m.text + "\n" });
      else console.warn("[python]", m.text);
      return;
    }
    const r = m.id ? runs.get(m.id) : undefined;
    if (!r) return;
    const c = cellOf(r.cell);
    if (c.status === "queued") c.status = "running";
    if (m.type === "stream") push(r.cell, { kind: "stream", name: m.name, text: m.text });
    else if (m.type === "display") push(r.cell, m.kind === "image" ? { kind: "image", png: m.png } : { kind: m.kind, data: m.data, text: m.text });
    else if (m.type === "error") push(r.cell, { kind: "error", ename: m.ename, evalue: m.evalue, tb: m.tb });
    else if (m.type === "done") {
      c.outputs = c.next ?? c.outputs;
      c.next = undefined;
      c.live = false;
      c.status = "idle";
      c.ok = m.ok;
      c.ms = typeof m.ms === "number" ? m.ms : Math.round(performance.now() - (c.started ?? performance.now()));
      c.widgets = m.widgets ?? [];
      for (const w of c.widgets) if (!(w.name in c.values)) c.values[w.name] = w.value;
      runs.delete(m.id);
      render(r.cell);
      save(r.path);
      if (c.again) {
        c.again = false;
        runCell(r.cell);
      }
    }
  });
}

function push(id: string, o: Out) {
  const c = cellOf(id);
  const list = c.next ?? c.outputs;
  const last = list[list.length - 1];
  if (o.kind === "stream" && last?.kind === "stream" && last.name === o.name) list[list.length - 1] = { ...last, text: last.text + o.text };
  else list.push(o);
  if (c.live && c.next) c.outputs = c.next; // long run: show new output as it arrives, old output stays until then
  if (c.live || !c.next) scheduleRender(id);
}

const pendingRender = new Set<string>();
function scheduleRender(id: string) {
  if (pendingRender.has(id)) return;
  pendingRender.add(id);
  requestAnimationFrame(() => {
    pendingRender.delete(id);
    render(id);
  });
}

/** Run one cell by id, using the code currently in its editor. */
function runCell(id: string) {
  ensureListener();
  const c = cellOf(id);
  const view = c.view;
  if (!view) return;
  const b = view.state.field(field).blocks.find((x) => x.id === id);
  if (!b) return;
  if (c.status !== "idle") {
    c.again = true;
    return;
  }
  const path = view.state.facet(notePath);
  const code = view.state.sliceDoc(b.codeFrom, b.codeTo);
  c.status = "queued";
  c.code = code;
  c.next = [];
  c.live = false;
  c.started = performance.now();
  tick();
  if (b.lang === "sql") return void runSql(id, b, view, path);
  const rid = `r${++runSeq}`;
  runs.set(rid, { cell: id, path });
  api.pyRun(rid, path, code, c.values).catch((e) => {
    runs.delete(rid);
    c.status = "idle";
    c.ok = false;
    c.next = undefined;
    c.live = false;
    c.outputs = [{ kind: "error", ename: tx("Python nicht verfügbar"), evalue: txErr(e), tb: "" }];
    render(id);
  });
}

/** SQL cells have no memory: the cells above are part of every run. */
async function runSql(id: string, b: Block, view: EditorView, path: string) {
  const c = cellOf(id);
  const above = view.state
    .field(field)
    .blocks.filter((x) => x.lang === "sql" && x.from < b.from)
    .map((x) => view.state.sliceDoc(x.codeFrom, x.codeTo));
  try {
    c.outputs = [{ kind: "html", data: sqlHtml(await api.sqlRun(above, c.code ?? "")) }];
    c.ok = true;
  } catch (e) {
    c.outputs = [{ kind: "error", ename: "SQL", evalue: txErr(e), tb: "" }];
    c.ok = false;
  }
  Object.assign(c, { next: undefined, live: false, status: "idle", ms: Math.round(performance.now() - (c.started ?? 0)) });
  render(id);
  save(path);
  if (c.again) {
    c.again = false;
    runCell(id);
  }
}

function runAll(view: EditorView) {
  for (const b of view.state.field(field).blocks) {
    cellOf(b.id).view = view;
    runCell(b.id);
  }
}

function blockAtCursor(view: EditorView) {
  const pos = view.state.selection.main.head;
  return view.state.field(field).blocks.find((b) => pos >= b.from && pos <= b.end);
}

function restart(path: string) {
  void api.pyRestart().then(() => {
    for (const [id, c] of cells) {
      if (c.view?.state.facet(notePath) === path) render(id);
    }
  });
}

// ---------------------------------------------------------------- rendering

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

function button(label: string, title: string, onClick: () => void, cls = "") {
  const b = h("button", `py-btn ${cls}`, label);
  b.title = title;
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return b;
}

const fmtMs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
/** Runs shorter than this stay invisible: no stop button, no timer, the new output simply replaces the old one. */
const LONG = 500;

let ticker: number | null = null;
function tick() {
  if (ticker != null) return;
  ticker = window.setInterval(() => {
    let any = false;
    for (const [id, c] of cells) {
      if (c.status === "idle") continue;
      any = true;
      const elapsed = Math.round(performance.now() - (c.started ?? 0));
      if (!c.live) {
        if (elapsed < LONG) continue;
        c.live = true;
        if (c.next?.length) c.outputs = c.next;
        render(id);
      }
      const t = els.get(id)?.querySelector(".py-status");
      if (t) t.textContent = c.status === "queued" ? tx("wartet …") : tx`läuft … ${fmtMs(elapsed)}`;
    }
    if (!any && ticker != null) {
      clearInterval(ticker);
      ticker = null;
    }
  }, 200);
}

function render(id: string) {
  const el = els.get(id);
  if (!el) return;
  const c = cellOf(id);
  const view = c.view;
  const path = view?.state.facet(notePath) ?? "";

  // ---- bar
  let bar = el.querySelector<HTMLElement>(".py-bar");
  if (!bar) {
    bar = h("div", "py-bar");
    el.appendChild(bar);
  }
  bar.replaceChildren();
  // Short runs (e.g. while dragging a slider) keep the idle look, so nothing flickers.
  const busy = c.status !== "idle" && !!c.live;
  const sql = c.lang === "sql";
  bar.appendChild(
    busy && !sql
      ? button("■", tx("Abbrechen"), () => void api.pyInterrupt(), "py-stop")
      : button("▶", tx("Ausführen (⇧↵) · alle Zellen: ⌘⇧↵"), () => runCell(id), "py-run"),
  );
  const status = h("span", "py-status");
  if (busy) status.textContent = c.status === "queued" ? tx("wartet …") : tx`läuft … ${fmtMs(Math.round(performance.now() - (c.started ?? 0)))}`;
  else if (c.ms != null) {
    status.textContent = c.ok ? "✓" : tx("✗ Fehler");
    if (c.ms >= LONG) status.textContent += ` ${fmtMs(c.ms)}`;
    status.title = tx`Laufzeit ${fmtMs(c.ms)}`;
    status.classList.add(c.ok ? "ok" : "bad");
  } else status.textContent = sql ? "SQL" : "Python";
  if (!busy && c.code != null && view) {
    const b = view.state.field(field).blocks.find((x) => x.id === id);
    if (b && view.state.sliceDoc(b.codeFrom, b.codeTo) !== c.code && c.outputs.length) {
      status.textContent += tx(" · geändert");
      status.title = tx("Der Code wurde seit dem letzten Ausführen geändert");
    }
  }
  bar.appendChild(status);
  bar.appendChild(h("span", "py-spacer"));
  if (c.outputs.length && !busy)
    bar.appendChild(
      button(tx("Leeren"), tx("Ausgabe entfernen"), () => {
        Object.assign(c, { outputs: [], widgets: [], ms: undefined, code: undefined });
        render(id);
        save(path);
      }),
    );
  if (!sql) bar.appendChild(
    button(tx("Neu starten"), tx("Python neu starten – alle Variablen werden vergessen (z.B. nach Endlosschleife oder neuem Paket)"), () => restart(path)),
  );

  // ---- widgets: rebuilt only when their layout changes, so sliders keep focus while dragging
  const sig = JSON.stringify(c.widgets.map((w) => [w.kind, w.name, w.min, w.max, w.step, w.options, w.default, w.whole]));
  let wbox = el.querySelector<HTMLElement>(".py-widgets");
  if (!wbox) {
    wbox = h("div", "py-widgets");
    el.appendChild(wbox);
  }
  if (wbox.dataset.sig !== sig) {
    wbox.dataset.sig = sig;
    wbox.replaceChildren(...c.widgets.map((w) => widgetEl(id, w)));
  }
  wbox.hidden = !c.widgets.length;

  // ---- output
  let out = el.querySelector<HTMLElement>(".py-out");
  if (!out) {
    out = h("div", "py-out");
    el.appendChild(out);
  }
  patchOutputs(out, c.outputs);
  out.hidden = !c.outputs.length;
  el.classList.toggle("busy", busy);
  // Let CodeMirror re-measure the block height.
  view?.requestMeasure();
}

function widgetEl(id: string, w: Widget): HTMLElement {
  const c = cellOf(id);
  const row = h("label", `py-w py-w-${w.kind}`);
  row.appendChild(h("span", "py-w-name", w.name));
  const cur = c.values[w.name] ?? w.value;
  const changed = (v: unknown) => {
    c.values[w.name] = v;
    runCell(id);
  };
  if (w.kind === "slider") {
    const inp = h("input");
    inp.type = "range";
    inp.min = String(w.min);
    inp.max = String(w.max);
    inp.step = String(w.step);
    inp.value = String(cur);
    // The number is editable, for values between the steps.
    const val = numberInput("py-w-val", Number(cur), (n) => {
      const v = Math.min(w.max ?? n, Math.max(w.min ?? n, w.whole ? Math.round(n) : n));
      inp.value = String(v);
      changed(v);
      return v;
    });
    val.title = tx`${fmtNum(w.min ?? 0)} bis ${fmtNum(w.max ?? 0)} – Wert eintippen, ↑/↓ ändert um ${fmtNum(w.step ?? 1)}`;
    val.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const n = parseNum(val.value);
      if (n === null) return;
      val.value = fmtNum(n + (e.key === "ArrowUp" ? 1 : -1) * (w.step ?? 1));
      val.dispatchEvent(new Event("change"));
    });
    inp.addEventListener("input", () => {
      val.value = fmtNum(Number(inp.value));
      changed(Number(inp.value));
    });
    if (w.default !== undefined) {
      inp.title = tx`Doppelklick: zurück auf ${fmtNum(w.default)}`;
      inp.addEventListener("dblclick", () => {
        inp.value = String(w.default);
        val.value = fmtNum(w.default!);
        changed(w.default);
      });
    }
    row.append(inp, val);
  } else if (w.kind === "dropdown") {
    const sel = h("select");
    for (const o of w.options ?? []) {
      const opt = h("option", undefined, o);
      opt.value = o;
      sel.appendChild(opt);
    }
    sel.value = String(cur);
    sel.addEventListener("change", () => changed(sel.value));
    row.appendChild(sel);
  } else if (w.kind === "checkbox") {
    const inp = h("input");
    inp.type = "checkbox";
    inp.checked = cur === true || cur === "true";
    inp.addEventListener("change", () => changed(inp.checked));
    row.appendChild(inp);
  } else {
    row.appendChild(
      numberInput("py-w-num", Number(cur), (n) => {
        changed(n);
        return n;
      }),
    );
  }
  return row;
}

const fmtNum = (n: number) => comma(String(Number(n.toPrecision(10))));
/** "2,5", "2.5", "1e-3" → number */
const parseNum = (s: string): number | null => {
  const t = s.trim().replace(/\s/g, "").replace(",", ".");
  return t && Number.isFinite(Number(t)) ? Number(t) : null;
};

/** Text field for a number (comma or point). `accept` returns the value that really applies. */
function numberInput(cls: string, value: number, accept: (n: number) => number): HTMLInputElement {
  const inp = h("input", cls);
  inp.type = "text";
  inp.inputMode = "decimal";
  let last = value;
  inp.value = fmtNum(value);
  inp.addEventListener("focus", () => {
    last = parseNum(inp.value) ?? last;
    inp.select();
  });
  inp.addEventListener("change", () => {
    const n = parseNum(inp.value);
    if (n !== null) last = accept(n);
    inp.value = fmtNum(last);
  });
  inp.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") inp.dispatchEvent(new Event("change"));
  });
  return inp;
}

type OutEl = HTMLElement & { _out?: Out };

const sameOut = (a: Out, b: Out) => {
  if (a.kind !== b.kind) return false;
  if (a.kind === "image") return a.png === (b as typeof a).png;
  return JSON.stringify(a) === JSON.stringify(b);
};

/** Update the output area in place: unchanged parts stay, plots swap their picture without a re-layout. */
function patchOutputs(box: HTMLElement, outs: Out[]) {
  const prev = Array.from(box.children) as OutEl[];
  const next = outs.map((o, i) => {
    const p = prev[i];
    if (p?._out && sameOut(p._out, o)) return p;
    if (p?._out?.kind === "image" && o.kind === "image") {
      swapImage(p as HTMLImageElement, o.png);
      p._out = o;
      return p;
    }
    const e = outputEl(o) as OutEl;
    e._out = o;
    return e;
  });
  if (next.length !== prev.length || next.some((e, i) => e !== prev[i])) box.replaceChildren(...next);
}

/** Read width/height from the PNG header so the plot gets its final size before it has loaded. */
function pngSize(b64: string): [number, number] | null {
  try {
    const bin = atob(b64.slice(0, 44));
    const u32 = (o: number) => ((bin.charCodeAt(o) << 24) | (bin.charCodeAt(o + 1) << 16) | (bin.charCodeAt(o + 2) << 8) | bin.charCodeAt(o + 3)) >>> 0;
    return [u32(16), u32(20)];
  } catch {
    return null;
  }
}

function sizeImage(img: HTMLImageElement, png: string) {
  const s = pngSize(png);
  if (!s) return;
  // Plots are rendered at 2× for sharpness.
  img.width = Math.round(s[0] / 2);
  img.height = Math.round(s[1] / 2);
}

let swapSeq = 0;
function swapImage(img: HTMLImageElement, png: string) {
  const src = `data:image/png;base64,${png}`;
  const pre = new Image();
  pre.src = src;
  const ticket = String(++swapSeq);
  img.dataset.want = ticket;
  const apply = () => {
    if (img.dataset.want !== ticket) return; // a newer picture is already on its way
    sizeImage(img, png);
    img.src = src;
  };
  pre.decode().then(apply, apply);
}

export function outputEl(o: Out): HTMLElement {
  switch (o.kind) {
    case "stream": {
      const pre = h("pre", `py-stream ${o.name === "stderr" ? "err" : ""}`, o.text.replace(/\n$/, ""));
      return pre;
    }
    case "text":
      return h("pre", "py-result", o.data);
    case "latex": {
      const d = h("div", "py-latex");
      try {
        d.innerHTML = katex.renderToString(o.data, { displayMode: true, throwOnError: true, macros: getMacros(), strict: "ignore" });
      } catch {
        d.textContent = o.text ?? o.data;
      }
      return d;
    }
    case "html": {
      const d = h("div", "py-html");
      d.innerHTML = o.data.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
      return d;
    }
    case "markdown": {
      const d = h("div", "py-md md");
      d.innerHTML = blockMd(o.data);
      return d;
    }
    case "image": {
      const img = h("img", "py-img");
      sizeImage(img, o.png);
      img.src = `data:image/png;base64,${o.png}`;
      return img;
    }
    case "error": {
      const d = h("div", "py-error");
      d.appendChild(h("div", "py-ename", o.evalue ? `${o.ename}: ${o.evalue}` : o.ename));
      if (o.tb) d.appendChild(h("pre", "py-tb", o.tb.trim()));
      return d;
    }
  }
}

// ---------------------------------------------------------------- extension

export const codeCells = (path: string) => [
  notePath.of(path),
  field,
  loader,
  Prec.high(
    keymap.of([
      {
        key: "Shift-Enter",
        run: (view) => {
          const b = blockAtCursor(view);
          if (!b) return false;
          cellOf(b.id).view = view;
          runCell(b.id);
          return true;
        },
      },
      {
        key: "Mod-Shift-Enter",
        run: (view) => {
          if (!view.state.field(field).blocks.length) return false;
          runAll(view);
          return true;
        },
      },
    ]),
  ),
];
