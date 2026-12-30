import { open } from "@tauri-apps/plugin-dialog";
import { EditorView } from "@codemirror/view";
import { api, baseName, dirName } from "../lib/api";
import { registry } from "./registry";
import { useStore } from "../store";
import { txErr } from "../lib/i18n";

/** Pick a .drawio file, copy it next to the note (unless it is in the vault already) and embed it. */
export async function insertDiagram(view: EditorView) {
  const st = useStore.getState();
  try {
    const picked = await open({ filters: [{ name: "draw.io-Diagramm", extensions: ["drawio", "dio"] }] });
    if (typeof picked !== "string") return;
    const root = `${st.vault}/`;
    let path: string;
    if (picked.startsWith(root)) path = picked.slice(root.length);
    else {
      const note = st.panes[st.focusedPane]?.tabs.find((t) => t.id === st.panes[st.focusedPane].active);
      [path] = await api.importFiles([picked], note?.kind === "note" ? dirName(note.path) : "");
      await st.refreshTree();
    }
    const twins = useStore.getState().files.filter((f) => baseName(f.path).toLowerCase() === baseName(path).toLowerCase());
    registry.insertBlock(view, `![[${twins.length > 1 ? path : baseName(path)}]]`);
  } catch (e) {
    st.notify(txErr(e));
  }
}
