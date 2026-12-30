import { ask, open } from "@tauri-apps/plugin-dialog";
import { api, baseName } from "./api";
import { dropPdf } from "../pdf/pdfCache";
import { useStore } from "../store";
import { tx, txErr } from "./i18n";

/** PDFs for the iPad live in a synced folder; the vault keeps a link to them (see src-tauri/src/ipad.rs). */

export async function chooseIpadFolder(): Promise<string | null> {
  const picked = await open({ directory: true, title: tx("iPad-Ordner in OneDrive wählen") });
  if (typeof picked !== "string") return null;
  await api.ipadSetFolder(picked);
  useStore.getState().notify(tx`iPad-Ordner: „${baseName(picked)}“`);
  return picked;
}

async function ensureFolder(): Promise<boolean> {
  if (await api.ipadFolder()) return true;
  const suggestion = await api.ipadSuggest();
  if (!suggestion) return (await chooseIpadFolder()) !== null;
  const shown = suggestion.replace(/^\/Users\/[^/]+\/Library\/CloudStorage\//, "");
  const ok = await ask(tx`PDFs fürs iPad werden in „${shown}“ abgelegt und von OneDrive synchronisiert.`, {
    title: tx("iPad-Ordner einrichten"),
    okLabel: tx("Ordner verwenden"),
    cancelLabel: tx("Anderen wählen …"),
  });
  if (!ok) return (await chooseIpadFolder()) !== null;
  await api.ipadSetFolder(suggestion);
  return true;
}

export async function toggleIpad(path: string, onIpad: boolean) {
  const s = useStore.getState();
  try {
    if (!onIpad) {
      if (!(await ensureFolder())) return;
      await api.ipadAdd(path);
      s.notify(tx`„${baseName(path)}“ liegt jetzt im iPad-Ordner`);
    } else {
      await api.ipadRemove(path);
      s.notify(tx`„${baseName(path)}“ ist wieder nur in Prism`);
    }
  } catch (e) {
    s.notify(txErr(e));
  }
  dropPdf(path);
  await s.refreshTree();
}

async function adopt() {
  try {
    const added = await api.ipadAdopt();
    if (!added.length) return;
    const s = useStore.getState();
    await s.refreshTree();
    s.notify(added.length === 1 ? tx`Neu vom iPad: „${baseName(added[0])}“` : tx`${added.length} neue PDFs vom iPad`, {
      label: tx("Öffnen"),
      run: () => useStore.getState().openFile(added[0]),
    });
  } catch (e) {
    console.warn(tx("iPad-Ordner:"), e);
  }
}

/** Look for PDFs that were added on the iPad. Returns a stop function. */
export function watchIpad() {
  void adopt();
  const t = setInterval(() => void adopt(), 20000);
  return () => clearInterval(t);
}
