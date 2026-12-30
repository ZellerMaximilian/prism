import { api } from "../lib/api";
import { noteText, setNoteText } from "../lib/noteEdit";
import { refreshVaultData } from "../lib/vaultData";
import { serializeTable } from "../editor/tableWidget";
import { useStore } from "../store";
import { col, DATE_COL, isoIn, rawTables } from "./tables";
import { ownFile } from "../lib/ownFiles";
import { tx } from "../lib/i18n";

/** One line of a log: column → text. "Datum" is always there. */
export type LogRow = Record<string, string> & { Datum: string };

const NUMERIC = /gewicht|weight|schlaf|sleep/i;
/** Columns a table may already have, by the name they have here. */
const KNOWN: Record<string, RegExp> = { Gewicht: /gewicht|weight|^kg/, Schlaf: /schlaf|sleep/ };

/** Put rows into a table, newest day last. One row per day; new values replace old ones. */
export function mergeLog(text: string, rows: LogRow[]): string {
  const lines = text.split("\n");
  const old = rawTables(text).find((t) => col(t.head, DATE_COL) >= 0);
  const dateHead = old ? old.head[col(old.head, DATE_COL)] : tx("Datum");
  const head = old ? [...old.head] : [tx("Datum")];
  // Existing columns keep their name, new ones get it in the chosen language.
  rows = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k === "Datum" ? k : (head.find((h) => KNOWN[k]?.test(h.toLowerCase())) ?? tx(k)), v])) as LogRow);
  for (const r of rows) for (const k of Object.keys(r)) if (k !== "Datum" && r[k] && !head.includes(k)) head.push(k);
  const data: LogRow[] = (old?.rows ?? []).map((r) => Object.fromEntries([...head.map((h, i) => [h, r.cells[i] ?? ""]), ["Datum", isoIn(r.cells[head.indexOf(dateHead)]) ?? ""]]) as LogRow);
  for (const r of rows) {
    const same = data.find((d) => d.Datum === r.Datum);
    if (!same) data.push({ ...r });
    else for (const [k, v] of Object.entries(r)) if (v) same[k] = v;
  }
  data.sort((a, b) => a.Datum.localeCompare(b.Datum));
  const table = serializeTable({
    head,
    align: head.map((h) => (NUMERIC.test(h) ? "r" : "")),
    rows: data.map((d) => head.map((h) => (h === dateHead ? d.Datum : (d[h] ?? "")))),
  });
  if (old) lines.splice(old.start, old.end - old.start + 1, ...table.split("\n"));
  else lines.push(...(lines[lines.length - 1]?.trim() ? [""] : []), ...table.split("\n"), "");
  return lines.join("\n");
}

/** Write into "Training/<name> <year>.md"; a note per year keeps the tables handy. */
export async function writeLog(name: string, intro: string, rows: LogRow[]) {
  const years = new Map<string, LogRow[]>();
  for (const r of rows) years.set(r.Datum.slice(0, 4), [...(years.get(r.Datum.slice(0, 4)) ?? []), r]);
  for (const [year, list] of years) {
    const path = ownFile((own) => `Training/${own(name)} ${year}.md`);
    if (useStore.getState().files.some((f) => f.path === path)) await setNoteText(path, mergeLog(await noteText(path), list));
    else {
      await api.writeNote(path, mergeLog(`${intro}\n`, list));
      await useStore.getState().refreshTree();
    }
  }
  useStore.getState().bump();
  await refreshVaultData();
}
