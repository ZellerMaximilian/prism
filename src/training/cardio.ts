import { Interval, intervalKm, parseIntervals } from "./intervals";
import { col, NOTE_COL, NoteTable, num, tableId } from "./tables";
import { lang, LOCALE, tx } from "../lib/i18n";

/** Endurance training: tables with a "Sport" column and a distance, a duration or laps. */

export type PaceKind = "km" | "100m" | "500m" | "kmh";
export interface Sport {
  id: string;
  name: string;
  match: RegExp;
  pace: PaceKind;
  /** counted in laps of a pool */
  laps?: boolean;
  climb?: boolean;
  /** from this distance (km) on, the average pace counts as a record */
  from: number;
}

export const SPORTS: Sport[] = [
  { id: "schwimmen", name: tx("Schwimmen"), match: /schwimm|swim|kraul/, pace: "100m", laps: true, from: 0.4 },
  { id: "laufen", name: tx("Laufen"), match: /lauf|jogg|\brun/, pace: "km", climb: true, from: 3 },
  { id: "radfahren", name: tx("Radfahren"), match: /\brad|rennrad|fahrrad|bike|cycl|spinning|ergometer/, pace: "kmh", climb: true, from: 10 },
  { id: "rudern", name: tx("Rudern"), match: /ruder|\brow/, pace: "500m", from: 1 },
  { id: "wandern", name: tx("Wandern"), match: /wander|\bhik/, pace: "km", climb: true, from: 5 },
  { id: "gehen", name: tx("Gehen"), match: /^geh|spazier|walk/, pace: "km", from: 2 },
];
const OTHER = (name: string): Sport => ({ id: name.toLowerCase(), name: name.replace(/^\p{L}/u, (c) => c.toUpperCase()), match: /$^/, pace: "kmh", from: Infinity });
/** "Joggen" → Laufen; unknown names become a sport of their own (Yoga, Fußball …). */
export const sportOf = (name: string): Sport => SPORTS.find((s) => s.match.test(name.toLowerCase())) ?? OTHER(name.trim());

export const POOL = 25;

export interface Activity {
  sport: Sport;
  /** as written in the note */
  name: string;
  km: number | null;
  min: number | null;
  laps: number | null;
  pool: number | null;
  climb: number | null;
  pulse: number | null;
  intervals: Interval[];
  note: string;
}

export interface CardioSession {
  kind: "cardio";
  id: string;
  date: string;
  path: string;
  start: number;
  end: number;
  rows: Activity[];
  feel: number | null;
  dated: boolean;
}

/** "45:30" = min:sec, "1:05:00" = h:min:sec, "1h 5", "1,5 h", "45 min", "45" → minutes */
export function parseDuration(s: string | undefined): number | null {
  const t = (s ?? "").trim().toLowerCase().replace(/,/g, ".");
  if (!t) return null;
  const clock = t.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?/);
  if (clock) {
    const [a, b, c] = clock.slice(1).map((x) => Number(x ?? 0));
    return clock[3] !== undefined ? a * 60 + b + c / 60 : a + b / 60;
  }
  const h = t.match(/(\d+(?:\.\d+)?)\s*(?:h|std|stunden?)/);
  const rest = h ? t.slice(h.index! + h[0].length) : t;
  const m = rest.match(/(\d+(?:\.\d+)?)/);
  if (!h && !m) return null;
  return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
}

/** "5,2 km", "1500 m"; a bare number is km, for swimming (and from 100 on) metres */
export function parseDistance(s: string | undefined, sport: Sport, metres = false): number | null {
  // "1.500 m" is grouped in German, "1,500 m" in English; in km a comma is always a decimal.
  const grouped = /[.,]\d{3}\s*m\b/i.test(s ?? "") ? /(\d)[.,](\d{3})(?!\d)/g : lang === "de" ? /(\d)\.(\d{3})(?!\d)/g : /(\d),(\d{3})(?!\d)/g;
  const n = num((s ?? "").replace(grouped, "$1$2"));
  if (n === null || n <= 0) return null;
  const t = s!.toLowerCase();
  if (/km/.test(t)) return n;
  if (/m/.test(t) || metres || n >= 100 || (sport.laps && n >= 10)) return n / 1000;
  return n;
}

export function parseCardio(tables: NoteTable[]): CardioSession[] {
  const out: CardioSession[] = [];
  for (const t of tables) {
    const c = {
      sport: col(t.head, /^(sport|sportart|aktivität|activity|ausdauer|endurance|cardio)\b/),
      dist: col(t.head, /strecke|distanz|distance|^km\b|^m\b|meter$(?<!höhenmeter)/),
      time: col(t.head, /dauer|zeit|time|duration/),
      laps: col(t.head, /bahn|längen|laps/),
      pool: col(t.head, /becken|pool/),
      climb: col(t.head, /höhen|^hm\b|anstieg|elevation|climb|ascent/),
      pulse: col(t.head, /puls|^h[fr]\b|bpm|herz|heart/),
      intervals: col(t.head, /interval|serie/),
      note: col(t.head, NOTE_COL),
    };
    if (c.sport < 0 || (c.dist < 0 && c.time < 0 && c.laps < 0 && c.intervals < 0)) continue;
    const metres = c.dist >= 0 && /(^|[\s(])m([\s)]|$)|^meter/.test(t.head[c.dist].toLowerCase());
    const rows = t.rows.flatMap(({ cells }): Activity[] => {
      const name = cells[c.sport]?.replace(/\*|_/g, "").trim();
      if (!name) return [];
      const at = (i: number) => (i >= 0 ? cells[i] : undefined);
      const sport = sportOf(name);
      const laps = num(at(c.laps));
      const pool = num(at(c.pool));
      const intervals = parseIntervals(at(c.intervals));
      const km = parseDistance(at(c.dist), sport, metres) ?? (laps ? (laps * (pool ?? POOL)) / 1000 : intervalKm(intervals));
      const min = parseDuration(at(c.time));
      if (km === null && min === null) return [];
      return [{ sport, name, km, min, laps, pool, climb: num(at(c.climb)), pulse: num(at(c.pulse)), intervals, note: (at(c.note) ?? "").trim() }];
    });
    if (rows.length) out.push({ kind: "cardio", id: tableId(t), dated: t.dated, date: t.date, path: t.path, start: t.start, end: t.end, rows, feel: t.feel });
  }
  return out;
}

// ---------------------------------------------------------------- numbers

const PER: Record<PaceKind, { km: number; unit: string }> = { km: { km: 1, unit: "/km" }, "100m": { km: 0.1, unit: "/100 m" }, "500m": { km: 0.5, unit: "/500 m" }, kmh: { km: 1, unit: "km/h" } };

/** Average speed in the unit of the sport: minutes per distance, or km/h. */
export function pace(a: Pick<Activity, "sport" | "km" | "min">): number | null {
  if (!a.km || !a.min) return null;
  return a.sport.pace === "kmh" ? a.km / (a.min / 60) : (a.min / a.km) * PER[a.sport.pace].km;
}
/** Is pace `a` better than `b`? */
export const faster = (s: Sport, a: number, b: number) => (s.pace === "kmh" ? a > b : a < b);

const de = (n: number, digits = 1) => n.toLocaleString(LOCALE, { maximumFractionDigits: digits });
/** 5.2 → "5:12" */
const fmtMinSec = (min: number) => {
  const sec = Math.round(min * 60);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};
/** For tables and labels: "45:30", "1:05:00" */
export const fmtClock = (min: number) => {
  const sec = Math.round(min * 60);
  const h = Math.floor(sec / 3600);
  return h ? `${h}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}` : fmtMinSec(min);
};
/** For totals: "45 Min.", "3:20 Std." */
export const fmtTime = (min: number) => {
  const m = Math.round(min);
  return m < 60 ? tx`${m} Min.` : tx`${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} Std.`;
};
export const fmtDist = (km: number, s?: Sport) => (s?.laps || km < 1 ? `${de(Math.round(km * 1000), 0)} m` : `${de(km, 2)} km`);
export const fmtPace = (p: number, s: Sport) => (s.pace === "kmh" ? `${de(p)} km/h` : `${fmtMinSec(p)} ${PER[s.pace].unit}`);

export const sum = <T>(list: T[], f: (t: T) => number | null) => list.reduce((n, t) => n + (f(t) ?? 0), 0);

/** "1.500 m in 32:10 · 2:09 /100 m" */
export const describe = (a: Activity) => {
  const p = pace(a);
  return [[a.km && fmtDist(a.km, a.sport), a.min && fmtClock(a.min)].filter(Boolean).join(" in "), p && Number.isFinite(a.sport.from) ? fmtPace(p, a.sport) : ""].filter(Boolean).join(" · ");
};

// ---------------------------------------------------------------- per sport

export interface SportPoint {
  date: string;
  a: Activity;
  session: CardioSession;
}
export interface SportLog {
  sport: Sport;
  points: SportPoint[];
  longest: SportPoint | null;
  longestTime: SportPoint | null;
  fastest: SportPoint | null;
}

export function bySport(sessions: CardioSession[]): SportLog[] {
  const map = new Map<string, SportPoint[]>();
  for (const s of sessions) for (const a of s.rows) map.set(a.sport.id, [...(map.get(a.sport.id) ?? []), { date: s.date, a, session: s }]);
  const best = (ps: SportPoint[], f: (a: Activity) => number | null, better: (x: number, y: number) => boolean) =>
    ps.reduce<SportPoint | null>((b, p) => {
      const v = f(p.a);
      return v !== null && (!b || better(v, f(b.a)!)) ? p : b;
    }, null);
  const more = (x: number, y: number) => x > y;
  return [...map.values()]
    .map((points) => {
      const { sport } = points[0].a;
      return {
        sport,
        points,
        longest: best(points, (a) => a.km, more),
        longestTime: best(points, (a) => a.min, more),
        fastest: best(points, (a) => ((a.km ?? 0) >= sport.from ? pace(a) : null), (x, y) => faster(sport, x, y)),
      };
    })
    .sort((a, b) => b.points[b.points.length - 1].date.localeCompare(a.points[a.points.length - 1].date));
}

export interface CardioRecord {
  date: string;
  sport: Sport;
  what: string;
  value: string;
  session: CardioSession;
}

/** Every time a sport got a new longest distance or a faster average pace. */
export function cardioRecords(logs: SportLog[]): CardioRecord[] {
  const out: CardioRecord[] = [];
  for (const { sport, points } of logs) {
    let km: number | null = null;
    let top: number | null = null;
    for (const { a, date, session } of points) {
      if (a.km) {
        if (km !== null && a.km > km + 1e-9) out.push({ date, sport, what: tx("weiteste Strecke"), value: fmtDist(a.km, sport), session });
        km = Math.max(km ?? 0, a.km);
      }
      const p = (a.km ?? 0) >= sport.from ? pace(a) : null;
      if (p !== null) {
        if (top !== null && faster(sport, p, top)) out.push({ date, sport, what: tx("bestes Tempo"), value: fmtPace(p, sport), session });
        if (top === null || faster(sport, p, top)) top = p;
      }
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/** Last unit of the same sport before `session` (or overall). */
export function previousActivity(sessions: CardioSession[], sport: Sport, before?: CardioSession): Activity | null {
  const i = before ? sessions.findIndex((s) => s.id === before.id) : -1;
  for (const s of sessions.slice(0, i < 0 ? sessions.length : i).reverse()) {
    const a = s.rows.find((r) => r.sport.id === sport.id);
    if (a) return a;
  }
  return null;
}
