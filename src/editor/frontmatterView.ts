import { EditorState, StateField } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { parseFrontmatter } from "../lib/frontmatter";
import { tx } from "../lib/i18n";

/** Hides the frontmatter block; properties other than the icon stay visible as one quiet line. Cursor inside = raw text. */
class PropsWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(o: PropsWidget) {
    return o.text === this.text;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = this.text ? "cm-props" : "cm-props empty";
    el.textContent = this.text;
    if (this.text) el.title = tx("Klicken zum Bearbeiten");
    el.addEventListener("mousedown", (e) => {
      if (!this.text) return;
      e.preventDefault();
      view.dispatch({ selection: { anchor: 4 } });
      view.focus();
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

const head = (state: EditorState) => (state.doc.line(1).text.startsWith("---") ? parseFrontmatter(state.sliceDoc(0, 4000)) : null);

function build(state: EditorState): DecorationSet {
  const fm = head(state);
  if (!fm || state.selection.main.head <= fm.end) return Decoration.none;
  const text = fm.lines
    .filter((l) => l.trim() && !/^icon\s*:/.test(l))
    .join(" · ");
  return Decoration.set([Decoration.replace({ widget: new PropsWidget(text), block: true }).range(0, fm.end)]);
}

/** Where the cursor of a freshly opened note goes: after the frontmatter. */
export const bodyStart = (text: string) => {
  const fm = parseFrontmatter(text);
  return fm ? Math.min(text.length, fm.end + 1) : 0;
};

export const frontmatterView = StateField.define<DecorationSet>({
  create: build,
  update: (deco, tr) => (tr.docChanged || tr.selection ? build(tr.state) : deco),
  provide: (f) => EditorView.decorations.from(f),
});
