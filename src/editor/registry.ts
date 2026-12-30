import { Annotation } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** Marks changes that are already in the file, so the editor doesn't save them again. */
export const fromFile = Annotation.define<boolean>();

/** Every mounted note editor (the same note can be open in both panes). */
export interface OpenEditor {
  path: string;
  view(): EditorView | null;
  /** write unsaved text now */
  flush(): Promise<void>;
}
export const openEditors = new Set<OpenEditor>();
export const flushEditors = () => Promise.all([...openEditors].map((e) => e.flush()));

/** Open note editors, so other parts of the app (PDF quotes, outline) can reach them. */
const views = new Map<string, EditorView>();
let lastFocused: string | null = null;

export const registry = {
  add(path: string, view: EditorView) {
    views.set(path, view);
    if (!lastFocused) lastFocused = path;
  },
  remove(path: string, view: EditorView) {
    if (views.get(path) === view) views.delete(path);
    if (lastFocused === path) lastFocused = views.keys().next().value ?? null;
  },
  focused(path: string) {
    lastFocused = path;
  },
  get(path: string) {
    return views.get(path);
  },
  /** The note that should receive quotes from a PDF. */
  target(): { path: string; view: EditorView } | null {
    if (lastFocused && views.has(lastFocused)) return { path: lastFocused, view: views.get(lastFocused)! };
    const first = views.entries().next().value;
    return first ? { path: first[0], view: first[1] } : null;
  },
  /** Insert a block of markdown on its own lines at the cursor. */
  insertBlock(view: EditorView, text: string) {
    const { state } = view;
    const pos = state.selection.main.head;
    const line = state.doc.lineAt(pos);
    const atEnd = line.text.trim() === "" ? line.from : line.to;
    // Right below a quote or list the new block would become part of it.
    const prev = line.number > 1 ? state.doc.line(line.number - 1).text : "";
    const before = line.text.trim() !== "" ? "\n\n" : /^\s*(>|[-*+]\s|\d+[.)]\s)/.test(prev) ? "\n" : "";
    const nextLine = line.number < state.doc.lines ? state.doc.line(line.number + 1) : null;
    const insert = before + text + (nextLine && nextLine.text.trim() === "" ? "" : "\n");
    view.dispatch({
      changes: { from: atEnd, to: line.text.trim() === "" ? line.to : atEnd, insert },
      selection: { anchor: atEnd + insert.length },
      scrollIntoView: true,
    });
  },
  focusEnd(path: string) {
    const view = views.get(path);
    if (!view) return;
    view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
    view.focus();
  },
  scrollToLine(path: string, lineNo: number) {
    const view = views.get(path);
    if (!view) return;
    const line = view.state.doc.line(Math.min(lineNo, view.state.doc.lines));
    view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 40 }) });
    view.focus();
  },
};
