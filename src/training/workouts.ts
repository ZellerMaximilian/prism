import { CardioSession, parseCardio } from "./cardio";
import { col, NOTE_COL, NoteTable, noteTables, num, tableId } from "./tables";
import { comma, LOCALE } from "../lib/i18n";

/** One line of a workout table. */
export interface SetRow {
  ex: string;
  sets: number | null;
  reps: number | null;
  weight: number | null;
  note: string;
  /** 0-based line in the note */
  line: number;
}

/** One workout = one table with an "Übung" column. */
export interface Session {
  kind: "strength";
  id: string;
  date: string;
  path: string;
  /** first and last line of the table (0-based, inclusive) */
  start: number;
  end: number;
  rows: SetRow[];
  /** optional "Gefühl: 7/10" next to the table */
  feel: number | null;
  /** one day of a table with several, so it is edited in the note */
  dated: boolean;
}

export type Workout = Session | CardioSession;

/** Strength workouts: tables with an "Übung" column and weight or repetitions. */
function parseSessions(tables: NoteTable[]): Session[] {
  const out: Session[] = [];
  for (const t of tables) {
    const ex = col(t.head, /übung|exercise|uebung/);
    const w = col(t.head, /gewicht|kg|weight|last/);
    const reps = col(t.head, /wdh|wiederh|reps/);
    if (ex < 0 || (w < 0 && reps < 0)) continue;
    const sets = col(t.head, /sätze|saetze|sets|satz/);
    const note = col(t.head, NOTE_COL);
    const rows = t.rows.flatMap(({ cells, line }): SetRow[] => {
      const name = cells[ex]?.replace(/\*|_/g, "").trim();
      if (!name) return [];
      return [
        {
          ex: name,
          sets: sets >= 0 ? num(cells[sets]) : null,
          reps: reps >= 0 ? num(cells[reps]) : null,
          weight: w >= 0 ? num(cells[w]) : null,
          note: note >= 0 ? (cells[note] ?? "").trim() : "",
          line,
        },
      ];
    });
    if (rows.length) out.push({ kind: "strength", id: tableId(t), dated: t.dated, date: t.date, path: t.path, start: t.start, end: t.end, rows, feel: t.feel });
  }
  return out;
}

/** All workouts, oldest first. */
export function parseWorkouts(notes: { path: string; body: string; mtime: number }[]): { strength: Session[]; cardio: CardioSession[]; all: Workout[] } {
  const tables = noteTables(notes);
  const order = (a: Workout, b: Workout) => a.date.localeCompare(b.date) || a.path.localeCompare(b.path) || a.start - b.start;
  const strength = parseSessions(tables).sort(order);
  const cardio = parseCardio(tables).sort(order);
  return { strength, cardio, all: [...strength, ...cardio].sort(order) };
}

export const volume = (r: SetRow) => (r.sets ?? 1) * (r.reps ?? 0) * (r.weight ?? 0);
export const sessionVolume = (s: Session) => s.rows.reduce((v, r) => v + volume(r), 0);
export const sessionSets = (s: Session) => s.rows.reduce((v, r) => v + (r.sets ?? 1), 0);
/** Estimated one-rep max (Epley), only meaningful up to ~12 reps. */
export const e1rm = (r: SetRow) => (r.weight == null ? null : r.reps && r.reps > 1 ? r.weight * (1 + Math.min(r.reps, 12) / 30) : r.weight);

const key = (ex: string) => ex.trim().toLowerCase();
const prettyName = (ex: string) => ex.trim().replace(/^\p{L}/u, (c) => c.toUpperCase());

export interface ExercisePoint {
  date: string;
  weight: number | null;
  e1rm: number | null;
  volume: number;
  reps: number | null;
  sets: number | null;
  session: Session;
  row: SetRow;
}

export interface Exercise {
  key: string;
  name: string;
  points: ExercisePoint[];
  best: number | null;
  bestE1rm: number | null;
}

/** Per exercise: the best set of every workout. */
export function exercises(sessions: Session[]): Exercise[] {
  const map = new Map<string, Exercise>();
  for (const s of sessions) {
    const perEx = new Map<string, SetRow[]>();
    for (const r of s.rows) perEx.set(key(r.ex), [...(perEx.get(key(r.ex)) ?? []), r]);
    for (const [k, rows] of perEx) {
      const best = rows.reduce((a, b) => ((b.weight ?? -1) > (a.weight ?? -1) ? b : a));
      const ex = map.get(k) ?? { key: k, name: prettyName(rows[0].ex), points: [], best: null, bestE1rm: null };
      const e = Math.max(...rows.map((r) => e1rm(r) ?? 0));
      ex.points.push({
        date: s.date,
        weight: best.weight,
        e1rm: e || null,
        volume: rows.reduce((v, r) => v + volume(r), 0),
        reps: best.reps,
        sets: rows.reduce((v, r) => v + (r.sets ?? 1), 0),
        session: s,
        row: best,
      });
      if (best.weight != null) ex.best = Math.max(ex.best ?? 0, best.weight);
      if (e) ex.bestE1rm = Math.max(ex.bestE1rm ?? 0, e);
      map.set(k, ex);
    }
  }
  return [...map.values()].sort((a, b) => b.points[b.points.length - 1].date.localeCompare(a.points[a.points.length - 1].date));
}

export interface Pr {
  date: string;
  name: string;
  weight: number;
  prev: number;
  session: Session;
}

/** Every time an exercise got a new top weight. */
export function prs(list: Exercise[]): Pr[] {
  const out: Pr[] = [];
  for (const ex of list) {
    let max: number | null = null;
    for (const p of ex.points) {
      if (p.weight == null) continue;
      if (max !== null && p.weight > max) out.push({ date: p.date, name: ex.name, weight: p.weight, prev: max, session: p.session });
      max = Math.max(max ?? 0, p.weight);
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/** The workout before `s` that had this exercise. */
export function previousFor(sessions: Session[], s: Session, ex: string): SetRow | null {
  const idx = sessions.indexOf(s);
  for (let i = (idx < 0 ? sessions.length : idx) - 1; i >= 0; i--) {
    const r = sessions[i].rows.find((x) => key(x.ex) === key(ex));
    if (r) return r;
  }
  return null;
}

/** Monday of the week of an ISO date. */
export const weekStart = (iso: string) => {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
};

export const fmtKg = (n: number | null | undefined) => (n == null ? "–" : comma(String(Math.round(n * 10) / 10)));
export const fmtVol = (n: number) => (n >= 10000 ? `${comma((n / 1000).toFixed(1))} t` : `${Math.round(n).toLocaleString(LOCALE)} kg`);
export const fmtDate = (iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Date(iso + "T12:00:00").toLocaleDateString(LOCALE, opts);
