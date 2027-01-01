import { EditorState, Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { SyntaxNodeRef } from "@lezer/common";
import katex from "katex";
import { watchDiagram } from "../lib/drawio";
import { fileUrl, isImage } from "../lib/api";
import { resolveTarget, useStore } from "../store";
import { parseWikiLink } from "./markdownExt";
import { getMacros, macrosVersion } from "./mathMacros";
import { hoverPreview } from "../components/HoverPreview";
import { TableWidget } from "./tableWidget";
import { iconOf } from "../lib/icons";
import { editMasks, masksHtml, parsePictureFrag, pictureFrag } from "../lib/occlusion";
import { findClozes } from "../lib/miniMarkdown";
import { parseCallout } from "../lib/callouts";
import { tx } from "../lib/i18n";

/** Dispatch to re-render decorations (e.g. after the file list changed). */
export const refreshDecorations = StateEffect.define<null>();

// ---------- widgets ----------

const mathCache = new Map<string, string>();
function renderMath(src: string, display: boolean) {
  const key = `${display ? "D" : "I"}${macrosVersion()}:${src}`;
  let html = mathCache.get(key);
  if (html === undefined) {
    // Definitions themselves (the macro file) are rendered without the user macros to avoid "already defined".
    const defines = /\\(re)?newcommand|\\def\b|\\DeclareMathOperator/.test(src);
    html = katex.renderToString(src, {
      throwOnError: false,
      displayMode: display,
      strict: "ignore",
      trust: false,
      macros: defines ? {} : getMacros(),
    });
    if (mathCache.size > 2000) mathCache.clear();
    mathCache.set(key, html);
  }
  return html;
}

class MathWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly display: boolean,
    readonly block = false,
    readonly preview = false,
  ) {
    super();
  }
  readonly v = macrosVersion();
  eq(o: MathWidget) {
    return o.src === this.src && o.display === this.display && o.block === this.block && o.preview === this.preview && o.v === this.v;
  }
  toDOM() {
    const el = document.createElement(this.block ? "div" : "span");
    el.className = this.block ? (this.preview ? "cm-math-block cm-math-preview" : "cm-math-block") : "cm-math-inline";
    el.innerHTML = renderMath(this.src, this.display);
    return el;
  }
  ignoreEvent() {
    return this.preview;
  }
}

class LinkWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly target: string,
    readonly exists: boolean,
    readonly kind: string,
    readonly icon = "",
  ) {
    super();
  }
  eq(o: LinkWidget) {
    return o.label === this.label && o.target === this.target && o.exists === this.exists && o.icon === this.icon;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = `cm-wikilink${this.exists ? "" : " cm-wikilink-missing"}${this.kind === "pdf" ? " cm-wikilink-pdf" : ""}`;
    el.textContent = this.icon ? `${this.icon} ${this.label}` : this.label;
    el.addEventListener("mouseenter", () => hoverPreview.enter(this.target, el));
    el.addEventListener("mouseleave", () => hoverPreview.leave());
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      hoverPreview.hideNow();
      void useStore.getState().openLink(this.target, e.metaKey ? { pane: "other" } : {});
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

/** Small button on a picture, visible while hovering. */
function pictureButton(label: string, title: string, run: () => void) {
  const b = document.createElement("button");
  b.textContent = label;
  b.title = title;
  b.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    run();
  });
  return b;
}

/** Draw covers on an embedded picture and write them back into its link. */
function coverEmbed(view: EditorView, el: HTMLElement, src: string) {
  const from = view.posAtDOM(el);
  const raw = view.state.doc.lineAt(from).text.slice(from - view.state.doc.lineAt(from).from).match(/^!\[\[[^\]]*\]\]/)?.[0];
  if (!raw) return;
  const link = parseWikiLink(raw);
  const { page, masks } = parsePictureFrag(link.frag);
  editMasks({
    src,
    masks,
    save(next) {
      // The note may have been edited meanwhile.
      if (view.state.sliceDoc(from, from + raw.length) !== raw) throw new Error(tx("Die Notiz wurde geändert, bitte noch einmal abdecken"));
      const frag = pictureFrag(page, next);
      view.dispatch({ changes: { from, to: from + raw.length, insert: `![[${link.target}${frag && "#" + frag}${link.alias && "|" + link.alias}]]` } });
    },
  });
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    /** fragment of an embedded vault picture; null for ![](…) */
    readonly frag: string | null = null,
  ) {
    super();
  }
  eq(o: ImageWidget) {
    return o.src === this.src && o.frag === this.frag;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("span");
    wrap.className = "cm-image";
    const img = document.createElement("img");
    img.src = this.src;
    img.alt = this.alt;
    img.draggable = false;
    wrap.appendChild(img);
    if (this.frag !== null) {
      wrap.classList.add("occ");
      wrap.insertAdjacentHTML("beforeend", masksHtml(parsePictureFrag(this.frag)));
      const bar = document.createElement("span");
      bar.className = "cm-picture-bar";
      bar.appendChild(pictureButton(tx("Abdecken"), tx("Teile abdecken und als Karteikarten lernen"), () => coverEmbed(view, wrap, this.src)));
      wrap.appendChild(bar);
    }
    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

/** May carry covered parts like any picture. `![[Modell.drawio]]`, `![[Modell.drawio#Seite-2]]`, `![[Modell.drawio|400]]` */
class DiagramWidget extends WidgetType {
  private stop?: () => void;
  constructor(
    readonly path: string,
    readonly frag: string,
    readonly width: number,
  ) {
    super();
  }
  eq(o: DiagramWidget) {
    return o.path === this.path && o.frag === this.frag && o.width === this.width;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("span");
    el.className = "cm-image cm-diagram";
    el.textContent = tx("Zeichne Diagramm …");
    const img = document.createElement("img");
    img.draggable = false;
    img.alt = this.path;
    const p = parsePictureFrag(this.frag);
    const bar = document.createElement("span");
    bar.className = "cm-picture-bar";
    bar.append(
      pictureButton(tx("Abdecken"), tx("Teile abdecken und als Karteikarten lernen"), () => coverEmbed(view, el, img.src)),
      pictureButton(tx("Öffnen"), tx("Groß anzeigen"), () => useStore.getState().openFile(this.path, { pane: "other" })),
    );
    this.stop = watchDiagram(this.path, p.page || 0, (d, error) => {
      if (!d) el.textContent = tx`Diagramm kann nicht angezeigt werden: ${error}`;
      else {
        img.src = d.src;
        img.width = Math.round(this.width || d.w);
        img.style.aspectRatio = `${d.w} / ${d.h}`;
        const box = document.createElement("span");
        box.className = "occ";
        box.appendChild(img);
        box.insertAdjacentHTML("beforeend", masksHtml(p));
        el.replaceChildren(box, bar);
      }
      view.requestMeasure();
    });
    return el;
  }
  destroy() {
    this.stop?.();
  }
  ignoreEvent() {
    return false;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-bullet";
    return el;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(o: CheckboxWidget) {
    return o.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("input");
    el.type = "checkbox";
    el.className = "cm-task";
    el.checked = this.checked;
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(el);
      const marker = view.state.doc.sliceString(pos, pos + 3);
      if (!/^\[[ xX]\]$/.test(marker)) return;
      view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: this.checked ? " " : "x" } });
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-hr";
    return el;
  }
}

/** "Tip" in place of `[!tip]` */
class CalloutWidget extends WidgetType {
  constructor(readonly label: string) {
    super();
  }
  eq(o: CalloutWidget) {
    return o.label === this.label;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "callout-label";
    el.textContent = this.label;
    return el;
  }
}

// ---------- decoration building ----------

const hide = Decoration.replace({});
const line = (cls: string) => Decoration.line({ class: cls });
const mark = (cls: string, attrs?: Record<string, string>) => Decoration.mark({ class: cls, attributes: attrs });

function imageSrc(target: string) {
  if (/^(https?:|data:)/.test(target)) return target;
  const file = resolveTarget(useStore.getState().files, decodeURI(target));
  return fileUrl(file ? file.path : decodeURI(target));
}

function build(state: EditorState): DecorationSet {
  const tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
  const doc = state.doc;
  const out: Range<Decoration>[] = [];

  // Lines touched by a cursor/selection show their raw markdown.
  const activeLines = new Set<number>();
  for (const r of state.selection.ranges) {
    const a = doc.lineAt(r.from).number;
    const b = doc.lineAt(r.to).number;
    for (let i = a; i <= b; i++) activeLines.add(i);
  }
  const isActive = (from: number, to = from) => {
    const a = doc.lineAt(from).number;
    const b = doc.lineAt(to).number;
    for (let i = a; i <= b; i++) if (activeLines.has(i)) return true;
    return false;
  };
  const selTouches = (from: number, to: number) => state.selection.ranges.some((r) => r.from <= to && r.to >= from);
  const lineClass = (from: number, to: number, cls: string) => {
    for (let pos = from; pos <= to; ) {
      const l = doc.lineAt(pos);
      out.push(line(cls).range(l.from));
      pos = l.to + 1;
    }
  };
  /** Hide a markup token plus one following space. */
  const hideMark = (n: SyntaxNodeRef, withSpace = true) => {
    let to = n.to;
    if (withSpace && doc.sliceString(to, to + 1) === " ") to++;
    if (to > n.from) out.push(hide.range(n.from, to));
  };
  const files = useStore.getState().files;

  tree.iterate({
    enter(n) {
      const name = n.name;
      const active = isActive(n.from, n.to);

      if (/^ATXHeading(\d)$/.test(name)) {
        out.push(line(`cm-h cm-h${name.slice(-1)}`).range(doc.lineAt(n.from).from));
        return;
      }
      switch (name) {
        case "HeaderMark":
          if (!active && n.node.parent?.name.startsWith("ATXHeading")) hideMark(n);
          return;
        case "Emphasis":
          out.push(mark("cm-em").range(n.from, n.to));
          return;
        case "StrongEmphasis":
          out.push(mark("cm-strong").range(n.from, n.to));
          return;
        case "Strikethrough":
          out.push(mark("cm-strike").range(n.from, n.to));
          return;
        case "InlineCode":
          out.push(mark("cm-icode").range(n.from, n.to));
          return;
        case "EmphasisMark":
        case "StrikethroughMark":
          if (!active) hideMark(n, false);
          else out.push(mark("cm-markup").range(n.from, n.to));
          return;
        case "CodeMark":
          if (n.node.parent?.name === "InlineCode") {
            if (!active) hideMark(n, false);
            else out.push(mark("cm-markup").range(n.from, n.to));
          }
          return;
        case "Link": {
          if (/^\[![\p{L}-]+\]$/u.test(doc.sliceString(n.from, n.to)) && /^\s*>\s*$/.test(doc.sliceString(doc.lineAt(n.from).from, n.from))) return false; // callout, see Blockquote
          const url = n.node.getChild("URL");
          const href = url ? doc.sliceString(url.from, url.to) : "";
          out.push(mark("cm-link", { "data-href": href }).range(n.from, n.to));
          if (!active) {
            const c = n.node.cursor();
            if (c.firstChild())
              do {
                if (c.name === "LinkMark" || c.name === "URL" || c.name === "LinkTitle") {
                  // Hide everything from "](" to ")" in one go.
                  if (c.name === "LinkMark" && doc.sliceString(c.from, c.to) === "]") {
                    out.push(hide.range(c.from, n.to));
                    break;
                  }
                  out.push(hide.range(c.from, c.to));
                }
              } while (c.nextSibling());
          }
          return false;
        }
        case "Autolink":
        case "URL":
          if (n.node.parent?.name !== "Link" && n.node.parent?.name !== "Image") {
            const href = doc.sliceString(n.from, n.to).replace(/^<|>$/g, "");
            out.push(mark("cm-link", { "data-href": href }).range(n.from, n.to));
          }
          return false;
        case "Image": {
          if (active) return false;
          const url = n.node.getChild("URL");
          if (!url) return false;
          const src = doc.sliceString(url.from, url.to);
          const alt = doc.sliceString(n.from, n.to).match(/^!\[([^\]]*)\]/)?.[1] ?? "";
          out.push(Decoration.replace({ widget: new ImageWidget(imageSrc(src), alt) }).range(n.from, n.to));
          return false;
        }
        case "WikiLink":
        case "Embed": {
          const raw = doc.sliceString(n.from, n.to);
          const link = parseWikiLink(raw);
          if (active) {
            out.push(mark("cm-wikilink-src").range(n.from, n.to));
            return false;
          }
          if (name === "Embed" && isImage(link.target)) {
            out.push(Decoration.replace({ widget: new ImageWidget(imageSrc(link.target), link.alias, link.frag) }).range(n.from, n.to));
            return false;
          }
          const file = resolveTarget(files, link.target);
          if (name === "Embed" && file?.kind === "diagram") {
            out.push(Decoration.replace({ widget: new DiagramWidget(file.path, link.frag ?? "", Number(link.alias) || 0) }).range(n.from, n.to));
            return false;
          }
          const label = link.alias || (link.frag && !link.frag.startsWith("ann=") ? `${link.target} › ${link.frag}` : link.target);
          out.push(
            Decoration.replace({
              widget: new LinkWidget(label, link.full, !!file, file?.kind ?? "note", (file && iconOf(file.path)) ?? ""),
            }).range(n.from, n.to),
          );
          return false;
        }
        case "InlineMath": {
          const raw = doc.sliceString(n.from, n.to);
          const display = raw.startsWith("$$");
          const src = raw.slice(display ? 2 : 1, display ? -2 : -1);
          if (selTouches(n.from, n.to)) out.push(mark("cm-math-src").range(n.from, n.to));
          else out.push(Decoration.replace({ widget: new MathWidget(src, display) }).range(n.from, n.to));
          return false;
        }
        case "BlockMath": {
          const first = doc.lineAt(n.from);
          const last = doc.lineAt(n.to);
          const raw = doc.sliceString(first.from, last.to).trim();
          const src = raw.replace(/^\$\$/, "").replace(/\$\$$/, "");
          if (selTouches(first.from, last.to)) {
            lineClass(first.from, last.to, "cm-math-src-line");
            if (src.trim())
              out.push(
                Decoration.widget({ widget: new MathWidget(src, true, true, true), block: true, side: 1 }).range(last.to),
              );
          } else {
            out.push(
              Decoration.replace({ widget: new MathWidget(src, true, true), block: true }).range(first.from, last.to),
            );
          }
          return false;
        }
        case "ListMark": {
          const item = n.node.parent;
          const list = item?.parent;
          const task = item?.getChild("Task");
          if (task) {
            if (!active) hideMark(n);
            return;
          }
          if (list?.name === "BulletList") {
            if (!active) out.push(Decoration.replace({ widget: new BulletWidget() }).range(n.from, n.to));
            else out.push(mark("cm-markup").range(n.from, n.to));
          } else out.push(mark("cm-olmark").range(n.from, n.to));
          return;
        }
        case "Task": {
          const marker = n.node.getChild("TaskMarker");
          const checked = marker ? /x/i.test(doc.sliceString(marker.from, marker.to)) : false;
          if (checked) out.push(mark("cm-task-done").range(marker ? marker.to : n.from, n.to));
          return;
        }
        case "TaskMarker": {
          const checked = /x/i.test(doc.sliceString(n.from, n.to));
          if (!active) out.push(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(n.from, n.to));
          return;
        }
        case "Blockquote":
        {
          const first = doc.lineAt(n.from);
          const lead = doc.sliceString(n.from, first.to).match(/^>\s?/)?.[0].length ?? 0;
          const box = parseCallout(doc.sliceString(n.from + lead, first.to));
          if (!box) return lineClass(n.from, n.to, "cm-quote");
          lineClass(n.from, n.to, `cm-callout co-${box.kind}`);
          out.push(line("cm-callout-first").range(first.from), line("cm-callout-last").range(doc.lineAt(n.to).from));
          const from = n.from + lead;
          if (!activeLines.has(first.number)) out.push(Decoration.replace({ widget: new CalloutWidget(box.label) }).range(from, from + box.length));
          else out.push(mark("cm-markup").range(from, from + box.length));
          return;
        }
        case "QuoteMark":
          if (!active) hideMark(n);
          else out.push(mark("cm-markup").range(n.from, n.to));
          return;
        case "HorizontalRule":
          if (!active) out.push(Decoration.replace({ widget: new HrWidget() }).range(n.from, n.to));
          return false;
        case "FencedCode": {
          const first = doc.lineAt(n.from);
          const last = doc.lineAt(n.to);
          lineClass(first.from, last.to, "cm-code-line");
          out.push(line("cm-code-first").range(first.from));
          out.push(line("cm-code-last").range(last.from));
          return;
        }
        case "CodeInfo":
          out.push(mark("cm-code-info").range(n.from, n.to));
          return;
        case "CommentBlock": {
          // HTML comments (e.g. Prism's generated-section markers) are hidden unless edited.
          const first = doc.lineAt(n.from);
          const last = doc.lineAt(n.to);
          if (!selTouches(first.from, last.to)) out.push(Decoration.replace({ block: true }).range(first.from, last.to));
          else lineClass(first.from, last.to, "cm-comment-line");
          return false;
        }
        case "Table": {
          const first = doc.lineAt(n.from);
          const last = doc.lineAt(n.to);
          if (selTouches(first.from, last.to)) lineClass(n.from, n.to, "cm-table-line");
          else
            out.push(
              Decoration.replace({ widget: new TableWidget(doc.sliceString(first.from, last.to), first.from), block: true }).range(
                first.from,
                last.to,
              ),
            );
          return false;
        }
      }
    },
  });

  // Flashcards (Frage :: Antwort, ;; both ways), cloze gaps {{…}} and #tags — line-based.
  const skip = new Set(["InlineCode", "FencedCode", "CodeText", "InlineMath", "BlockMath", "WikiLink", "Embed", "URL", "Link", "CommentBlock", "HTMLBlock"]);
  const plain = (pos: number) => {
    for (let n: SyntaxNodeRef["node"] | null = tree.resolveInner(pos, 1); n; n = n.parent) if (skip.has(n.name)) return false;
    return true;
  };
  for (let i = 1; i <= doc.lines; i++) {
    const l = doc.line(i);
    const t = l.text;
    if (!t.includes("::") && !t.includes(";;") && !t.includes("{{") && !t.includes("#")) continue;
    const act = activeLines.has(i);
    const sep = t.match(/\s(::|;;)(\s|$)/);
    if (sep && sep.index !== undefined && plain(l.from + sep.index + 1) && !/^\s*(```|\|)/.test(t)) {
      out.push(line("cm-card").range(l.from));
      const from = l.from + sep.index + 1;
      out.push(mark(`cm-card-sep ${sep[1] === ";;" ? "both" : ""}`, { title: sep[1] === ";;" ? tx("Karteikarte (beide Richtungen)") : tx("Karteikarte") }).range(from, from + 2));
    }
    for (const c of findClozes(t)) {
      const from = l.from + c.start;
      const len = c.end - c.start;
      if (!plain(from)) continue;
      out.push(mark("cm-cloze").range(from, from + len));
      if (!act) {
        out.push(hide.range(from, from + 2));
        out.push(hide.range(from + len - 2, from + len));
      }
    }
    if (/^#{1,6}\s/.test(t) && !t.slice(t.indexOf(" ")).includes("#")) continue;
    for (const m of t.matchAll(/(^|\s)#([\p{L}\d_][\p{L}\d_/-]*)/gu)) {
      if (/^\d+$/.test(m[2])) continue;
      const from = l.from + m.index! + m[1].length;
      if (!plain(from)) continue;
      out.push(mark("cm-tag", { "data-tag": m[2].toLowerCase() }).range(from, from + m[2].length + 1));
    }
  }
  return Decoration.set(out, true);
}

export const livePreview = StateField.define<DecorationSet>({
  create: (state) => build(state),
  update(deco, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      tr.effects.some((e) => e.is(refreshDecorations)) ||
      syntaxTree(tr.state) !== syntaxTree(tr.startState)
    )
      return build(tr.state);
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});
