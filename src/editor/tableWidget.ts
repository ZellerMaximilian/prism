import { wireDiagrams } from "../lib/drawio";
import { EditorView, WidgetType } from "@codemirror/view";
import { inlineMd, splitRow } from "../lib/miniMarkdown";
import { tx } from "../lib/i18n";

/**
 * Markdown tables as an editable grid (like Notion). The markdown stays the
 * source of truth: every committed cell edit rewrites the table text.
 * Moving the cursor into the table with the keyboard shows the raw markdown.
 */

type Align = "" | "l" | "c" | "r";
interface Table {
  head: string[];
  align: Align[];
  rows: string[][];
}

function parseTable(text: string): Table {
  const lines = text.split("\n").filter((l) => l.trim());
  const head = splitRow(lines[0] ?? "");
  const align = splitRow(lines[1] ?? "").map((c): Align => {
    const l = c.startsWith(":");
    const r = c.endsWith(":");
    return l && r ? "c" : r ? "r" : l ? "l" : "";
  });
  const rows = lines.slice(2).map(splitRow);
  const n = Math.max(head.length, ...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(Math.max(0, n - r.length)).fill("")].slice(0, n);
  return { head: pad(head), align: pad(align) as Align[], rows: rows.map(pad) };
}

const width = (s: string) => [...s].length;
export function serializeTable(t: Table): string {
  const n = t.head.length;
  const w = Array.from({ length: n }, (_, i) => Math.max(3, width(t.head[i]), ...t.rows.map((r) => width(r[i] ?? ""))));
  const cell = (s: string, i: number) => s + " ".repeat(Math.max(0, w[i] - width(s)));
  const row = (r: string[]) => `| ${r.map((c, i) => cell(c.replace(/\n/g, " "), i)).join(" | ")} |`;
  const sep = `| ${t.align
    .map((a, i) => {
      const d = "-".repeat(Math.max(1, w[i] - (a === "c" ? 2 : a ? 1 : 0)));
      return a === "c" ? `:${d}:` : a === "l" ? `:${d}` : a === "r" ? `${d}:` : d;
    })
    .join(" | ")} |`;
  return [row(t.head), sep, ...t.rows.map(row)].join("\n");
}

/** Where to put the caret after the widget has been rebuilt. */
let pendingFocus: { from: number; r: number; c: number } | null = null;

export class TableWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly from: number,
  ) {
    super();
  }
  eq(o: TableWidget) {
    return o.text === this.text && o.from === this.from;
  }
  ignoreEvent() {
    return true;
  }

  toDOM(view: EditorView) {
    const t = parseTable(this.text);
    const wrap = document.createElement("div");
    wrap.className = "cm-tablewrap";
    const table = document.createElement("table");
    table.className = "cm-grid";
    wrap.appendChild(table);
    const from = this.from;
    const origText = this.text;

    /** Replace the table in the document (r/c = cell to focus afterwards). */
    const commit = (next: Table, focus?: { r: number; c: number }) => {
      const text = serializeTable(next);
      if (focus) pendingFocus = { from, r: focus.r, c: focus.c };
      if (text === origText) {
        if (focus) focusCell(focus.r, focus.c);
        return;
      }
      view.dispatch({ changes: { from, to: from + origText.length, insert: text }, userEvent: "input.table" });
    };
    const read = (): Table => {
      const copy: Table = { head: [...t.head], align: [...t.align], rows: t.rows.map((r) => [...r]) };
      table.querySelectorAll<HTMLElement>("[data-r]").forEach((el) => {
        if (el.dataset.dirty !== "1") return;
        const r = Number(el.dataset.r);
        const c = Number(el.dataset.c);
        const v = (el.querySelector("input") as HTMLInputElement | null)?.value ?? el.dataset.raw ?? "";
        const val = v.replace(/(?<!\\)\|/g, "\\|");
        if (r < 0) copy.head[c] = val;
        else copy.rows[r][c] = val;
      });
      return copy;
    };
    const cellEl = (r: number, c: number) => table.querySelector<HTMLElement>(`[data-r="${r}"][data-c="${c}"]`);
    const focusCell = (r: number, c: number) => {
      const el = cellEl(r, c);
      if (el) edit(el);
    };

    const edit = (el: HTMLElement) => {
      if (el.querySelector("input")) return;
      const raw = el.dataset.raw ?? "";
      const input = document.createElement("input");
      input.value = raw;
      input.className = "cm-grid-input";
      el.textContent = "";
      el.appendChild(input);
      el.classList.add("editing");
      input.focus();
      input.select();
      const r = Number(el.dataset.r);
      const c = Number(el.dataset.c);
      input.addEventListener("input", () => (el.dataset.dirty = "1"));
      input.addEventListener("keydown", (e) => {
        const rows = t.rows.length;
        const cols = t.head.length;
        let to: { r: number; c: number } | null = null;
        let next = read();
        if (e.key === "Tab") {
          e.preventDefault();
          if (e.shiftKey) to = c > 0 ? { r, c: c - 1 } : r > -1 ? { r: r - 1, c: cols - 1 } : { r, c };
          else if (c < cols - 1) to = { r, c: c + 1 };
          else if (r < rows - 1) to = { r: r + 1, c: 0 };
          else {
            next.rows.push(Array(cols).fill(""));
            to = { r: r + 1, c: 0 };
          }
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (r >= rows - 1) next.rows.push(Array(cols).fill(""));
          to = { r: r + 1, c };
        } else if (e.key === "ArrowDown" && r < rows - 1) to = { r: r + 1, c };
        else if (e.key === "ArrowUp" && r > -1) to = { r: r - 1, c };
        else if (e.key === "Escape") {
          e.preventDefault();
          input.blur();
          view.focus();
          return;
        } else return;
        e.preventDefault();
        commit(next, to);
      });
      input.addEventListener("blur", () => {
        // Moving to another cell of this table is handled by the key handler.
        setTimeout(() => {
          if (table.contains(document.activeElement)) return;
          if (el.dataset.dirty === "1") commit(read());
          else render(el);
        }, 0);
      });
    };

    const render = (el: HTMLElement) => {
      el.classList.remove("editing");
      el.innerHTML = inlineMd(el.dataset.raw ?? "") || "&nbsp;";
      wireDiagrams(el);
    };

    const makeCell = (tag: "th" | "td", raw: string, r: number, c: number) => {
      const el = document.createElement(tag);
      el.dataset.r = String(r);
      el.dataset.c = String(c);
      el.dataset.raw = raw;
      const a = t.align[c];
      if (a) el.style.textAlign = a === "c" ? "center" : a === "r" ? "right" : "left";
      render(el);
      el.addEventListener("mousedown", (e) => {
        if ((e.target as HTMLElement).closest("a, .cm-grid-x")) return;
        e.preventDefault();
        edit(el);
      });
      el.addEventListener("dblclick", (e) => e.preventDefault());
      return el;
    };

    const thead = table.createTHead().insertRow();
    t.head.forEach((h, c) => {
      const th = makeCell("th", h, -1, c);
      if (t.head.length > 1) {
        const x = document.createElement("button");
        x.className = "cm-grid-x col";
        x.title = tx("Spalte löschen");
        x.textContent = "×";
        x.onmousedown = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const n = read();
          n.head.splice(c, 1);
          n.align.splice(c, 1);
          n.rows.forEach((row) => row.splice(c, 1));
          commit(n);
        };
        th.appendChild(x);
      }
      thead.appendChild(th);
    });
    const tbody = table.createTBody();
    t.rows.forEach((row, r) => {
      const tr = tbody.insertRow();
      row.forEach((v, c) => tr.appendChild(makeCell("td", v, r, c)));
      const x = document.createElement("button");
      x.className = "cm-grid-x row";
      x.title = tx("Zeile löschen");
      x.textContent = "×";
      x.onmousedown = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const n = read();
        n.rows.splice(r, 1);
        commit(n);
      };
      tr.lastElementChild?.appendChild(x);
    });

    const bar = document.createElement("div");
    bar.className = "cm-grid-bar";
    const btn = (label: string, title: string, fn: () => void) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.title = title;
      b.onmousedown = (e) => {
        e.preventDefault();
        fn();
      };
      bar.appendChild(b);
    };
    btn(tx("+ Zeile"), tx("Zeile anhängen"), () => {
      const n = read();
      n.rows.push(Array(n.head.length).fill(""));
      commit(n, { r: n.rows.length - 1, c: 0 });
    });
    btn(tx("+ Spalte"), tx("Spalte anhängen"), () => {
      const n = read();
      n.head.push(tx`Spalte ${n.head.length + 1}`);
      n.align.push("");
      n.rows.forEach((row) => row.push(""));
      commit(n, { r: -1, c: n.head.length - 1 });
    });
    btn("Markdown", tx("Als Text bearbeiten"), () => {
      view.dispatch({ selection: { anchor: from }, scrollIntoView: true });
      view.focus();
    });
    wrap.appendChild(bar);

    if (pendingFocus && pendingFocus.from === from) {
      const { r, c } = pendingFocus;
      pendingFocus = null;
      requestAnimationFrame(() => focusCell(r, c));
    }
    return wrap;
  }
}
