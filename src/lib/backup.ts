import { api } from "./api";
import { flushEditors } from "../editor/registry";
import { useStore } from "../store";
import { tx, txErr } from "./i18n";

export const shortPath = (p: string) => p.replace(/^\/Users\/[^/]+\/Library\/CloudStorage\//, "").replace(/^\/Users\/[^/]+/, "~");

/** "2026-12-12 18-30-05" → Date */
export const backupDate = (name: string) => new Date(name.slice(0, 10) + "T" + name.slice(11).replace(/-/g, ":"));

export async function runBackup(force: boolean) {
  await flushEditors();
  const done = await api.backupRun(force);
  if (done?.skipped.length) useStore.getState().notify(tx`Backup fertig, aber nicht kopiert: ${done.skipped.join(", ")}`);
  return done;
}

/** One backup per day while Prism is open. Returns a stop function. */
export function startAutoBackup() {
  let complained = "";
  const tick = async () => {
    try {
      const first = !(await api.backupInfo()).names.length;
      const done = await runBackup(false);
      complained = "";
      if (first && done && !done.skipped.length)
        useStore.getState().notify(tx`Erstes Backup angelegt in ${shortPath((await api.backupInfo()).home)}`, {
          label: tx("Ansehen"),
          run: () => useStore.getState().openFile("prism:backup"),
        });
    } catch (e) {
      // Once per problem, not every hour.
      if (complained !== String(e)) useStore.getState().notify(tx`Backup fehlgeschlagen: ${txErr(e)}`);
      complained = String(e);
    }
  };
  const first = setTimeout(() => void tick(), 10_000);
  const t = setInterval(() => void tick(), 3_600_000);
  return () => {
    clearTimeout(first);
    clearInterval(t);
  };
}
