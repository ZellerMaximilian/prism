import { baseName } from "../lib/api";
import { splitRow } from "../lib/miniMarkdown";
import { TEMPLATE_DIR } from "../lib/vaultData";

export interface RawTable {
  /** first and last line (0-based, inclusive) */
  start: number;
  end: number;
  head: string[];
  rows: { cells: string[]; line: number }[];
}

/** A table in a note, with everything the training views need around it. */
export interface NoteTable extends RawTable {
  path: string;
  /** "Datum" column, else the file name (daily note), the frontmatter or the file date */
  date: string;
  /** "Gefühl: 7/10" right below, or a column of that name */
  feel: number | null;
  /** the table has a "Datum" column and holds several days; this is one of them */
  dated: boolean;
}

export const num = (s: string | undefined) => {
  if (!s) return null;
  const m = s.replace(",", ".").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};
export const col = (head: string[], re: RegExp) => head.findIndex((h) => re.test(h.toLowerCase()));
export const NOTE_COL = /notiz|note|kommentar|bemerkung/;
export const DATE_COL = /datum|date/;

/** "2026-12-10" or "10.12.2026" → ISO */
export const isoIn = (s: string | undefined) => {
  const iso = s?.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  const de = !iso && s?.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  return iso ?? (de ? `${de[3]}-${de[2].padStart(2, "0")}-${de[1].padStart(2, "0")}` : null);
};

export function rawTables(body: string): RawTable[] {
  const out: RawTable[] = [];
  const lines = body.split("\n");
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^\s*\|/.test(lines[i]) || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) continue;
    const rows: RawTable["rows"] = [];
    let j = i + 2;
    for (; j < lines.length && /^\s*\|/.test(lines[j]); j++) rows.push({ cells: splitRow(lines[j]), line: j });
    out.push({ start: i, end: j - 1, head: splitRow(lines[i]), rows });
    i = j - 1;
  }
  return out;
}

/** Date of a whole note: file name, frontmatter or file date. */
const noteDate = (n: { path: string; body: string; mtime: number }) =>
  isoIn(baseName(n.path)) ?? n.body.match(/^(?:datum|date):\s*(\d{4}-\d{2}-\d{2})/im)?.[1] ?? new Date(n.mtime).toISOString().slice(0, 10);

const FEEL = /(\d+(?:[.,]\d)?)(?:\s*\/\s*10)?/;

export function noteTables(notes: { path: string; body: string; mtime: number }[]): NoteTable[] {
  const out: NoteTable[] = [];
  for (const n of notes) {
    if (n.path.startsWith(TEMPLATE_DIR + "/")) continue;
    const lines = n.body.split("\n");
    for (const t of rawTables(n.body)) {
      let feel: number | null = null;
      for (let k = t.end + 1; k < Math.min(lines.length, t.end + 4); k++) {
        const m = lines[k].match(/gefühl:\s*(\d+(?:[.,]\d)?)\s*\/\s*10/i);
        if (m) feel = num(m[1]);
      }
      const dateCol = col(t.head, DATE_COL);
      if (dateCol < 0) {
        out.push({ ...t, path: n.path, date: noteDate(n), feel, dated: false });
        continue;
      }
      const feelCol = col(t.head, /gefühl/);
      const days = new Map<string, RawTable["rows"]>();
      let date = noteDate(n);
      for (const r of t.rows) {
        date = isoIn(r.cells[dateCol]) ?? date;
        days.set(date, [...(days.get(date) ?? []), r]);
      }
      for (const [day, rows] of days) {
        const own = feelCol < 0 ? undefined : rows.map((r) => r.cells[feelCol]?.match(FEEL)?.[1]).find(Boolean);
        out.push({ ...t, rows, path: n.path, date: day, feel: own ? num(own) : days.size === 1 ? feel : null, dated: true });
      }
    }
  }
  return out;
}

/** Stable id of a workout within all notes. */
export const tableId = (t: NoteTable) => `${t.path}:${t.start}${t.dated ? ":" + t.date : ""}`;
