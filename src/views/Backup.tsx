import { useEffect, useState } from "react";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { FolderOpen, History } from "lucide-react";
import { api } from "../lib/api";
import { backupDate, runBackup, shortPath } from "../lib/backup";
import { flushEditors } from "../editor/registry";
import { useStore } from "../store";
import { ViewHeader } from "./common";

const when = (name: string) =>
  backupDate(name).toLocaleString("de-DE", { weekday: "short", day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" });

export function BackupView() {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.backupInfo>> | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.backupInfo().then(setInfo);
  useEffect(() => void load(), []);

  const guard = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      useStore.getState().notify(String(e));
    } finally {
      setBusy(false);
      void load();
    }
  };

  const choose = () =>
    guard(async () => {
      const dir = await open({ directory: true, title: "Ordner für Backups wählen" });
      if (typeof dir !== "string") return;
      await api.backupSetFolder(dir);
      await runBackup(true);
    });

  const restore = (name: string) =>
    guard(async () => {
      const ok = await ask(
        `Lernstand, PDF-Markierungen, Klausuren und Einstellungen werden auf den Stand vom ${when(name)} gesetzt. Alles danach Gelernte und Markierte ist dann weg.\n\nNotizen und PDFs bleiben, wie sie sind. Vorher legt Prism noch ein Backup vom jetzigen Stand an.`,
        { title: "Backup wiederherstellen", kind: "warning", okLabel: "Wiederherstellen", cancelLabel: "Abbrechen" },
      );
      if (!ok) return;
      await flushEditors();
      await api.backupRestore(name);
      window.location.reload();
    });

  if (!info) return <div className="view">Lade …</div>;
  return (
    <div className="view">
      <ViewHeader title="Backup" sub={info.names[0] ? `Zuletzt: ${when(info.names[0])}` : "Noch kein Backup"}>
        <button className="btn" disabled={busy} onClick={() => void guard(async () => (await runBackup(true)) && useStore.getState().notify("Backup angelegt"))}>
          {busy ? "Läuft …" : "Jetzt sichern"}
        </button>
      </ViewHeader>
      <div className="backup-place">
        <FolderOpen size={16} />
        <span className="truncate" title={info.home}>
          {shortPath(info.home)}
        </span>
        {info.names.length > 0 && (
          <button className="btn-ghost" onClick={() => void guard(() => revealItemInDir(`${info.home}/${info.names[0]}`))}>
            Im Finder zeigen
          </button>
        )}
        <button className="btn-ghost" disabled={busy} onClick={() => void choose()}>
          Ordner wählen …
        </button>
      </div>
      <p className="backup-hint">
        Prism sichert einmal am Tag alle Notizen, PDFs, Bilder, den Lernstand und die PDF-Markierungen.
        {!info.chosen && " Der Ordner liegt auf demselben Mac: Wähl einen in OneDrive oder auf einer externen Platte, dann überlebt das Backup auch einen Defekt."}
      </p>
      {info.names.map((n) => (
        <div key={n} className="backup-row">
          <History size={15} /> <span className="truncate">{when(n)}</span>
          <button className="btn-ghost" title="Lernstand, Markierungen, Klausuren und Einstellungen auf diesen Stand setzen" disabled={busy} onClick={() => void restore(n)}>
            Wiederherstellen …
          </button>
        </div>
      ))}
    </div>
  );
}
