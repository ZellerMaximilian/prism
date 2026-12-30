import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { ViewPlugin, ViewUpdate } from "@codemirror/view";
import { baseName } from "../lib/api";
import { pageLink, useLecture } from "../lib/lecture";
import { notePath } from "./cells";

/** Adding a link would break these, or they are not prose. */
const SKIP = new Set(["FencedCode", "BlockMath", "Table", "CommentBlock", "HTMLBlock", "ATXHeading1", "ATXHeading2", "ATXHeading3", "ATXHeading4", "ATXHeading5", "ATXHeading6"]);

/** Text to append to the line at `pos`, so that it remembers the page; null if there is nothing to add. */
function pageMark(state: EditorState, pos: number, pdf: string, page: number): string | null {
  const line = state.doc.lineAt(pos);
  const text = line.text.trim();
  // `Frage ::` continues on the next line; `---` is a rule or frontmatter.
  if (!text.replace(/^(?:[-*+>]|\d+[.)])\s*/, "") || /(::|;;)$/.test(text) || /^-{3,}$/.test(text)) return null;
  for (let n = syntaxTree(state).resolveInner(line.to, -1); n.parent; n = n.parent) if (SKIP.has(n.name)) return null;
  // The nearest mark above already says the same page: one is enough for all that follows.
  const mark = `[[${baseName(pdf)}#p`.toLowerCase();
  for (let n = line.number; n > 0; n--) {
    const t = state.doc.line(n).text;
    const at = t.toLowerCase().lastIndexOf(mark);
    if (at < 0) continue;
    if (n === line.number || parseInt(t.slice(at + mark.length), 10) === page) return null;
    break;
  }
  return ` ${pageLink(pdf, page)}`;
}

/** While a lecture is running: once a newly written line is left, the page of the PDF is noted at its end. */
export const lectureMarks = ViewPlugin.fromClass(
  class {
    /** line being written and the page shown when it was started */
    private writing: { pos: number; page: number } | null = null;

    update(u: ViewUpdate) {
      const { session, pages } = useLecture.getState();
      if (!session || session.note !== u.state.facet(notePath)) {
        this.writing = null;
        return;
      }
      const { doc } = u.state;
      const head = doc.lineAt(u.state.selection.main.head);
      if (u.docChanged && this.writing) this.writing.pos = u.changes.mapPos(this.writing.pos, -1);
      const left = this.writing && doc.lineAt(this.writing.pos).from !== head.from;
      if (this.writing && (left || (u.focusChanged && !u.view.hasFocus))) {
        const { pos, page } = this.writing;
        this.writing = null;
        // The view must not be changed from within an update.
        setTimeout(() => {
          const { state } = u.view;
          if (pos > state.doc.length) return;
          const insert = pageMark(state, pos, session.pdf, page);
          if (insert) u.view.dispatch({ changes: { from: state.doc.lineAt(pos).to, insert } });
        });
      }
      const typed = u.transactions.some((t) => t.isUserEvent("input.type") || t.isUserEvent("input.paste") || t.isUserEvent("input.complete"));
      if (typed && !this.writing && pages[session.pdf]) this.writing = { pos: head.from, page: pages[session.pdf] };
    }
  },
);
