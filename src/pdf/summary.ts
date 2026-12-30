import { api, Annotation, baseName, dirName, stem } from "../lib/api";
import { useStore } from "../store";
import { isIpadAnn, useAnn } from "./annStore";
import { forgetEditorState } from "../editor/NoteEditor";
import { ownFile } from "../lib/ownFiles";
import { tx } from "../lib/i18n";

const START = "<!-- prism:markierungen -->";
const END = "<!-- /prism:markierungen -->";

const label = (s: string) => s.replace(/\|/g, "/").replace(/\[/g, "(").replace(/\]/g, ")").replace(/\s+/g, " ").trim();
const indent = (s: string) => s.split("\n").map((l) => `    ${l}`).join("\n");

function render(pdf: string, anns: Annotation[]) {
  const name = baseName(pdf);
  const lines: string[] = [START, tx`*Automatisch aus den Markierungen in [[${name}]] erzeugt – erneut erzeugen aktualisiert nur diesen Abschnitt.*`, ""];
  let page = 0;
  for (const a of anns) {
    if (a.page !== page) {
      page = a.page;
      lines.push(tx`### Seite ${page}`, "");
    }
    const link = (text: string) => `[[${name}#ann=${a.id}|${label(text)}]]`;
    if (a.kind === "note") lines.push(`- 📌 ${link(tx`Notiz S. ${a.page}`)}`);
    else if (a.kind === "area") lines.push(`- ${link(a.text || useAnn.getState().ink[a.id] || tx`${isIpadAnn(a) ? tx("Stiftnotiz") : tx("Ausschnitt")} S. ${a.page}`)}`);
    else if (a.text) lines.push(`- ${link(a.text)}`);
    else continue;
    if (a.comment.trim()) lines.push(indent(`- ${a.comment.trim()}`));
  }
  if (!anns.length) lines.push(tx("Noch keine Markierungen."));
  lines.push("", END);
  return lines.join("\n");
}

/** Create or refresh "<PDF> – Markierungen.md" next to the PDF and open it beside the PDF. */
export async function summarizeAnnotations(pdf: string) {
  const st = useStore.getState();
  await useAnn.getState().load(pdf);
  const anns = (useAnn.getState().byPdf[pdf] ?? []).filter((a) => a.kind !== "link" || a.comment.trim());
  const dir = dirName(pdf);
  const path = ownFile((own) => `${dir ? dir + "/" : ""}${baseName(pdf).replace(/\.pdf$/i, "")} – ${own("Markierungen")}.md`);
  const title = stem(path);
  const block = render(pdf, anns);
  const existing = st.files.some((f) => f.path === path) ? await api.readNote(path) : null;
  let text: string;
  if (existing === null) text = `${block}\n`;
  else if (existing.includes(START) && existing.includes(END))
    text = existing.slice(0, existing.indexOf(START)) + block + existing.slice(existing.indexOf(END) + END.length);
  else text = `${existing.trimEnd()}\n\n${block}\n`;
  // An open editor would overwrite the file with its old text, so close it first.
  st.panes.forEach((p, i) => p.tabs.filter((t) => t.path === path).forEach((t) => st.closeTab(i, t.id)));
  forgetEditorState(path);
  await api.writeNote(path, text);
  await st.refreshTree();
  st.bump();
  st.openFile(path, { pane: "other" });
  st.notify(tx`${anns.length} Markierung(en) in „${title}“ zusammengefasst`);
}
