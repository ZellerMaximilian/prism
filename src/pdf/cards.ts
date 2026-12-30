import { api, Annotation, baseName, dirName, stem } from "../lib/api";
import { useStore } from "../store";
import { registry } from "../editor/registry";
import { editMasks, pictureFrag } from "../lib/occlusion";
import { areaCanvas, saveCanvas } from "./areaImage";
import { refreshVaultData } from "../lib/vaultData";
import { ownFile } from "../lib/ownFiles";
import { tx } from "../lib/i18n";

const clean = (s: string) => s.replace(/\s+/g, " ").replace(/\|/g, "/").replace(/\[\[|\]\]/g, "").trim();

const source = (ann: Annotation) => tx`[[${baseName(ann.pdf)}#ann=${ann.id}|↗ S. ${ann.page}]]`;

/** Turn a marked passage into a flashcard. */
export function cardFromAnnotation(ann: Annotation, question: string) {
  const answer = ann.kind === "area" || !ann.text ? tx("Siehe Ausschnitt") : clean(ann.text);
  return addCard(ann.pdf, `- ${clean(question)} :: ${answer} ${source(ann)}`);
}

/** Cover parts of a marked area; the picture is only stored when there is something to learn. */
export async function coverArea(ann: Annotation) {
  const canvas = await areaCanvas(ann, 1400);
  if (!canvas) return;
  editMasks({
    src: canvas.toDataURL("image/png"),
    masks: [],
    async save(masks) {
      if (!masks.length) return;
      const img = await saveCanvas(canvas);
      await addCard(ann.pdf, `- ![[${img}#${pictureFrag("", masks)}]] ${source(ann)}`);
    },
  });
}

/** Append a card to "<PDF> – Karteikarten.md" next to the PDF. */
async function addCard(pdf: string, line: string) {
  const st = useStore.getState();
  const name = baseName(pdf);
  const dir = dirName(pdf);
  const path = ownFile((own) => `${dir ? dir + "/" : ""}${name.replace(/\.pdf$/i, "")} – ${own("Karteikarten")}.md`);
  const title = stem(path);
  const view = registry.get(path);
  if (view) {
    // Note is open: append in the editor so nothing gets overwritten.
    const end = view.state.doc.length;
    const sep = view.state.doc.sliceString(end - 1, end) === "\n" || end === 0 ? "" : "\n";
    view.dispatch({ changes: { from: end, insert: sep + line + "\n" } });
  } else {
    const exists = st.files.some((f) => f.path === path);
    const text = exists ? await api.readNote(path) : tx`Karteikarten aus [[${name}]]. Lernen über „Lernen“ in der Seitenleiste.\n\n`;
    await api.writeNote(path, `${text.replace(/\n*$/, "\n")}${line}\n`);
    if (!exists) await st.refreshTree();
    st.bump();
  }
  void refreshVaultData();
  st.notify(tx`Karteikarte in „${title}“ angelegt`);
}
