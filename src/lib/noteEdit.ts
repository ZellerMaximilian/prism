import { dayKey } from "./chart";
import { api } from "./api";
import { useStore } from "../store";
import { flushEditors, registry } from "../editor/registry";
import { refreshVaultData } from "./vaultData";

/**
 * Replace lines [from, to] (0-based, inclusive) of a note with `text`.
 * Goes through the open editor when there is one (keeps undo), else edits the file.
 * Pass to = from - 1 to insert before line `from`.
 */
export async function replaceLines(path: string, from: number, to: number, text: string) {
  const view = registry.get(path);
  if (view) {
    const doc = view.state.doc;
    if (to < from) {
      const pos = from >= doc.lines ? doc.length : doc.line(from + 1).from;
      const insert = from >= doc.lines ? (doc.length && doc.sliceString(doc.length - 1) !== "\n" ? "\n" : "") + text : text + "\n";
      view.dispatch({ changes: { from: pos, insert } });
    } else {
      const a = doc.line(Math.min(from + 1, doc.lines)).from;
      const b = doc.line(Math.min(to + 1, doc.lines)).to;
      view.dispatch({ changes: { from: a, to: b, insert: text } });
    }
  } else {
    const lines = (await api.readNote(path).catch(() => "")).split("\n");
    lines.splice(from, Math.max(0, to - from + 1), ...text.split("\n"));
    await api.writeNote(path, lines.join("\n"));
  }
  useStore.getState().bump();
  setTimeout(() => void refreshVaultData(), 50);
}

/** Text of a note, from the open editor if there is one. */
export async function noteText(path: string) {
  const view = registry.get(path);
  return view ? view.state.doc.toString() : api.readNote(path).catch(() => "");
}

/** Replace the whole text of a note, keeping the current one as a version. */
export async function setNoteText(path: string, text: string) {
  await flushEditors();
  await api.keepNoteVersion(path);
  const view = registry.get(path);
  if (view) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  else await api.writeNote(path, text);
  useStore.getState().bump();
}

/** Append a block at the end of a note (creating the note if needed). */
export async function appendBlock(path: string, block: string, init = "") {
  const exists = useStore.getState().files.some((f) => f.path === path);
  if (!exists) {
    await api.writeNote(path, (init ? init.trimEnd() + "\n\n" : "") + block.trimEnd() + "\n");
    await useStore.getState().refreshTree();
    useStore.getState().bump();
    setTimeout(() => void refreshVaultData(), 50);
    return;
  }
  const text = await noteText(path);
  const lines = text.split("\n");
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  await replaceLines(path, 0, Math.max(0, text.split("\n").length - 1), [...lines, "", block.trimEnd(), ""].join("\n"));
}

export const isoDate = (d: Date) => dayKey(d);
