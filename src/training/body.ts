import { isTemplate } from "../lib/vaultData";
import { col, isoIn, noteTables, num } from "./tables";
import { baseName } from "../lib/api";
import { addDays } from "../lib/chart";

/** Body weight and sleep: a table with "Datum", or "Gewicht: 72,5" and "Schlaf: 7:30" in a daily note. */
export interface BodyPoint {
  date: string;
  kg: number | null;
  /** hours */
  sleep: number | null;
  path: string;
}

/** "7:30", "7h 30", "7,5 h", "7,5" → hours */
export function parseSleep(s: string | undefined): number | null {
  const t = (s ?? "").trim().toLowerCase().replace(",", ".");
  const m = t.match(/^(\d{1,2})(?::|\s*(?:h|std\.?)\s*)(\d{1,2})?/);
  if (m && (m[2] || /h|std/.test(t))) return Number(m[1]) + Number(m[2] ?? 0) / 60;
  return num(t);
}
export const fmtSleep = (h: number) => {
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};

export function parseBody(notes: { path: string; body: string; mtime: number }[]): BodyPoint[] {
  const out = new Map<string, BodyPoint>();
  const add = (date: string, path: string, kg: number | null, sleep: number | null) => {
    if (kg === null && sleep === null) return;
    const old = out.get(date);
    out.set(date, { date, path, kg: kg ?? old?.kg ?? null, sleep: sleep ?? old?.sleep ?? null });
  };
  for (const t of noteTables(notes)) {
    if (!t.dated || col(t.head, /übung|uebung|exercise|sport/) >= 0) continue;
    const kg = col(t.head, /gewicht|weight|^kg/);
    const sleep = col(t.head, /schlaf|sleep/);
    if (kg < 0 && sleep < 0) continue;
    for (const r of t.rows) add(t.date, t.path, kg < 0 ? null : num(r.cells[kg]), sleep < 0 ? null : parseSleep(r.cells[sleep]));
  }
  // What stands in the daily note itself wins.
  for (const n of notes) {
    const date = isoIn(baseName(n.path));
    if (!date || isTemplate(n.path)) continue;
    const line = (re: RegExp) => n.body.match(re)?.[1];
    add(date, n.path, num(line(/^\s*(?:[-*]\s+)?(?:(?:körper)?gewicht|(?:body ?)?weight):\s*(\d[\d.,]*)/im)), parseSleep(line(/^\s*(?:[-*]\s+)?(?:schlaf|sleep):\s*(\d.*)$/im)));
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const valuesUntil = (points: BodyPoint[], pick: (p: BodyPoint) => number | null, date: string, days: number) => {
  const from = addDays(date, 1 - days);
  return points.filter((p) => p.date >= from && p.date <= date).map(pick).filter((v): v is number => v !== null);
};
const mean = (vs: number[]) => vs.reduce((a, b) => a + b, 0) / vs.length;

/** Mean of the values in the `days` up to and including `date`. */
export function meanUntil(points: BodyPoint[], pick: (p: BodyPoint) => number | null, date: string, days: number): number | null {
  const vs = valuesUntil(points, pick, date, days);
  return vs.length ? mean(vs) : null;
}

/** 7-day mean for the chart. Fewer than 3 values in a week are single values, not a trend. */
export function weekTrend(points: BodyPoint[], pick: (p: BodyPoint) => number | null, date: string): number | null {
  const vs = valuesUntil(points, pick, date, 7);
  return vs.length >= 3 ? mean(vs) : null;
}
