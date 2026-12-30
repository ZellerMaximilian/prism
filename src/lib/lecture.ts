import { create } from "zustand";
import { api, baseName, dirName, stem } from "./api";
import { registry } from "../editor/registry";
import { useStore } from "../store";
import { ownFile } from "./ownFiles";
import { tx } from "./i18n";

/** Lecture mode: what is written in `note` remembers the page of `pdf` shown at that moment. */
interface Lecture {
  session: { pdf: string; note: string } | null;
  /** page currently shown, by PDF (kept up to date by the viewer) */
  pages: Record<string, number>;
}
export const useLecture = create<Lecture>(() => ({ session: null, pages: {} }));

export const setPage = (pdf: string, page: number) =>
  useLecture.getState().pages[pdf] !== page && useLecture.setState((s) => ({ pages: { ...s.pages, [pdf]: page } }));

export const pageLink = (pdf: string, page: number) => tx`[[${baseName(pdf)}#p${page}|S. ${page}]]`;

const ownNote = (pdf: string) => {
  const dir = dirName(pdf);
  return ownFile((own) => `${dir ? dir + "/" : ""}${baseName(pdf).replace(/\.pdf$/i, "")} – ${own("Mitschrift")}.md`);
};

async function begin(pdf: string, note: string) {
  const s = useStore.getState();
  if (!s.files.some((f) => f.path === note)) {
    await api.writeNote(note, tx`Mitschrift zu [[${baseName(pdf)}]].\n\n`);
    await s.refreshTree();
    s.bump();
  }
  useLecture.setState({ session: { pdf, note } });
  useStore.getState().openFile(note, { pane: "other" });
  if (note !== ownNote(pdf)) return;
  // The editor needs a moment to open; then continue where the notes end.
  for (let i = 0; i < 40 && !registry.get(note); i++) await new Promise((r) => setTimeout(r, 50));
  registry.focusEnd(note);
}

/** Start or stop. A note already open beside the PDF is used, otherwise the PDF gets its own. */
export async function toggleLecture(pdf: string, pane: number) {
  const s = useStore.getState();
  if (useLecture.getState().session?.pdf === pdf) {
    useLecture.setState({ session: null });
    return s.notify(tx("Mitschreiben beendet"));
  }
  s.focusPane(pane);
  const beside = s.panes[1 - pane];
  const tab = beside?.tabs.find((t) => t.id === beside.active);
  const own = ownNote(pdf);
  const note = tab?.kind === "note" ? tab.path : own;
  await begin(pdf, note);
  s.notify(
    tx`Mitschrift in „${stem(note)}“`,
    note === own ? undefined : { label: tx("Eigene Notiz anlegen"), run: () => (useStore.getState().focusPane(pane), begin(pdf, own)) },
  );
}

// A session follows renames and ends when its PDF is gone.
useStore.subscribe((s, prev) => {
  const cur = useLecture.getState().session;
  if (!cur || s.files === prev.files) return;
  if (![cur.pdf, cur.note].every((p) => s.files.some((f) => f.path === p))) useLecture.setState({ session: null });
});
