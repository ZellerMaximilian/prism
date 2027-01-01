import { ask } from "@tauri-apps/plugin-dialog";
import { api, baseName, Entry, stem } from "./api";
import { useStore } from "../store";
import { forgetEditorState, moveEditorState } from "../editor/NoteEditor";
import { flushEditors, fromFile, openEditors } from "../editor/registry";
import { useLearnSettings } from "../learn/settings";
import { useFavorites } from "./favorites";
import { parseNote } from "./vaultData";
import { count, tx, txErr } from "./i18n";

const lines = (s: string) => s.split(/\r?\n/);

/** Rename or move a file or folder. Links, open editors, learning state and exams follow. */
export async function moveFile(from: string, to: string) {
  if (from === to) return;
  const moved = (p: string) => (p === from ? to : p.startsWith(from + "/") ? to + p.slice(from.length) : p);
  await flushEditors();
  const { changed, failed } = await api.movePath(from, to);

  for (const ed of openEditors) {
    ed.path = moved(ed.path);
    const view = ed.view();
    const c = changed.find((x) => x.path === ed.path);
    if (!view || !c) continue;
    const after = lines(c.after);
    const { doc } = view.state;
    const changes = lines(c.before).flatMap((l, i) => {
      if (l === after[i] || i >= doc.lines) return [];
      const at = doc.line(i + 1);
      return at.text === l ? [{ from: at.from, to: at.to, insert: after[i] }] : [];
    });
    view.dispatch({ changes, annotations: fromFile.of(true) });
  }
  moveEditorState(from, to);

  // A card is known by its question: if that contained the link, its learning state moves along.
  const ids = new Map<string, string>();
  for (const c of changed) {
    const now = parseNote(c.path, c.after).cards;
    parseNote(c.path, c.before).cards.forEach((card, i) => now[i] && now[i].id !== card.id && ids.set(card.id, now[i].id));
  }
  if (ids.size) await api.srsRekey([...ids]);

  const learn = useLearnSettings.getState();
  if (learn.exams.some((e) => moved(e.deck) !== e.deck)) await learn.saveExams(learn.exams.map((e) => ({ ...e, deck: moved(e.deck) })));

  const fav = useFavorites.getState();
  if (fav.paths.some((p) => moved(p) !== p)) await fav.save(fav.paths.map(moved));

  const s = useStore.getState();
  s.pathMoved(from, to);
  await s.refreshTree();
  s.bump();
  const notes = (n: number) => count(n, "Notiz", "Notizen");
  if (failed) s.notify(tx`${count(failed, "Link", "Links")} nicht angepasst: [ ] | und # gehen in Links nicht`);
  else if (changed.length) s.notify(tx`Links in ${notes(changed.length)} angepasst`);
}

const countFiles = (e: Entry): number => (e.kind === "dir" ? (e.children ?? []).reduce((n, c) => n + countFiles(c), 0) : 1);

function findEntry(entries: Entry[], path: string): Entry | null {
  for (const e of entries) {
    if (e.path === path) return e;
    if (e.children) {
      const f = findEntry(e.children, path);
      if (f) return f;
    }
  }
  return null;
}

/**
 * Move a note, PDF or folder to the macOS trash.
 * Notes can be restored right away from the toast ("Rückgängig"); everything stays in the trash anyway.
 */
export async function deletePath(path: string) {
  const s = useStore.getState();
  const entry = findEntry(s.tree, path);
  const isDir = entry?.kind === "dir";
  if (isDir) {
    const n = countFiles(entry!);
    if (n > 0) {
      const ok = await ask(tx`Den Ordner „${baseName(path)}“ mit ${count(n, "Datei", "Dateien")} in den Papierkorb legen?`, {
        title: tx("Ordner löschen"),
        kind: "warning",
        okLabel: tx("In den Papierkorb"),
        cancelLabel: tx("Abbrechen"),
      });
      if (!ok) return;
    }
  }
  const content = path.endsWith(".md") ? await api.readNote(path).catch(() => null) : null;
  try {
    await api.deletePath(path);
  } catch (e) {
    s.notify(txErr(e));
    return;
  }
  forgetEditorState(path);
  s.pathDeleted(path);
  await s.refreshTree();
  s.bump();
  const name = path.endsWith(".md") ? stem(path) : baseName(path);
  if (content !== null) {
    s.notify(tx`„${name}“ gelöscht`, {
      label: tx("Rückgängig"),
      run: async () => {
        await api.writeNote(path, content);
        await useStore.getState().refreshTree();
        useStore.getState().bump();
        useStore.getState().openFile(path);
      },
    });
  } else s.notify(tx`„${name}“ in den Papierkorb gelegt`);
}
