import { EditorSelection } from "@codemirror/state";
import { api } from "./api";
import { iconChange } from "./frontmatter";
import { useStore } from "../store";
import { registry } from "../editor/registry";
import { useVaultData } from "./vaultData";

/** Emoji icon of a note (from its frontmatter), or undefined. */
export const iconOf = (path: string): string | undefined => useVaultData.getState().icons[path];
export const useIcon = (path: string): string | undefined => useVaultData((s) => s.icons[path]);

/** Set or remove a note's icon. Goes through the open editor if there is one, so undo works. */
export async function setIcon(path: string, icon: string | null) {
  const view = registry.get(path);
  const body = view ? view.state.doc.toString() : await api.readNote(path);
  const change = iconChange(body, icon);
  if (change) {
    if (view) {
      const cs = view.state.changes(change);
      const { anchor, head } = view.state.selection.main;
      view.dispatch({ changes: cs, selection: EditorSelection.single(cs.mapPos(anchor, 1), cs.mapPos(head, 1)) });
    } else {
      await api.writeNote(path, body.slice(0, change.from) + change.insert + body.slice(change.to));
      useStore.getState().bump();
    }
  }
  // Show it everywhere right away; the next refresh confirms it from the file.
  const icons = { ...useVaultData.getState().icons };
  if (icon) icons[path] = icon;
  else delete icons[path];
  useVaultData.setState({ icons });
}
