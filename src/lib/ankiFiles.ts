import { api, stem } from "./api";
import { exportAnki, parseAnki } from "./anki";
import { appendBlock } from "./noteEdit";
import { Card, parseNote, refreshVaultData, useVaultData } from "./vaultData";
import { useStore } from "../store";
import { count, tx, txErr } from "./i18n";

const cardCount = (n: number) => count(n, "Karte", "Karten");
const fail = (e: unknown) => useStore.getState().notify(txErr(e));

export async function saveForAnki(cards: Card[], name: string) {
  const { text, count: n, skipped } = exportAnki(cards);
  const { notify } = useStore.getState();
  if (!n) return notify(tx("Hier gibt es keine Karten, die Anki lesen kann"));
  try {
    if (!(await api.exportText(`${name}.txt`, text))) return;
    notify(tx`${cardCount(n)} gespeichert${skipped ? tx`, ${skipped} mit Bild ausgelassen` : ""}. In Anki: Datei → Importieren`);
  } catch (e) {
    fail(e);
  }
}

/** One note per deck in the folder "Anki". Cards that are already in the vault are not added again. */
export async function importFromAnki() {
  const { notify, openFile } = useStore.getState();
  try {
    const file = await api.importText();
    if (!file) return;
    const { cards, skipped } = parseAnki(file.text);
    await refreshVaultData();
    const known = new Set(useVaultData.getState().cards.map((c) => c.id));
    const notes = new Map<string, string[]>();
    let added = 0;
    for (const c of cards) {
      const ids = parseNote("x.md", c.md).cards.map((x) => x.id);
      if (ids.every((id) => known.has(id))) continue;
      ids.forEach((id) => known.add(id));
      const deck = (c.deck || stem(file.name).replace(/\.\w+$/, "")).split("::").map((p) => p.replace(/[/\\:*?"<>|#^[\]]/g, "-").replace(/^\.+/, "").trim()).filter(Boolean);
      const path = `Anki/${deck.join("/") || tx("Karten")}.md`;
      notes.set(path, [...(notes.get(path) ?? []), c.md]);
      added++;
    }
    for (const [path, list] of notes) await appendBlock(path, list.join("\n"));
    await refreshVaultData();
    const first = notes.keys().next().value;
    if (first) openFile(first);
    const rest = cards.length - added + skipped;
    notify(added ? tx`${cardCount(added)} importiert${rest ? tx`, ${rest} übersprungen (schon da oder ohne Text)` : ""}` : tx("Keine neuen Karten in dieser Datei"));
  } catch (e) {
    fail(e);
  }
}
