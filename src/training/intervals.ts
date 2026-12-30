import { POINT, tx } from "../lib/i18n";


/** Intervals in one table cell: "8 × 100 m: 1:45, 1:43, 1:44 (Pause 20 s); 4 × 50 m". */

export interface Interval {
  n: number;
  /** "100 m", "3 min" */
  label: string;
  /** length of one repetition, null if it is given as a time */
  km: number | null;
  /** minutes, one per repetition */
  times: number[];
  rest: string;
}

/** "1:45", "1:43,5", "48" (seconds), "48,2" → minutes */
export function parseSplit(s: string): number | null {
  const m = s.trim().replace(",", ".").match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) + Number(m[2]) / 60 : null;
}
/** 1.725 → "1:43,5" */
export const fmtSplit = (min: number) => {
  const tenths = Math.round(min * 600);
  const sec = (tenths % 600) / 10;
  const whole = Math.floor(sec);
  return `${Math.floor(tenths / 600)}:${String(whole).padStart(2, "0")}${sec > whole ? POINT + Math.round((sec - whole) * 10) : ""}`;
};

/** "1:45, 1:43 1:44" – a comma inside a number is a decimal, with a space after it a separator */
const parseSplits = (s: string) =>
  s
    .split(/\s*[/;]\s*|,\s+|\s+/)
    .map(parseSplit)
    .filter((x): x is number => x !== null && x > 0);

export function parseIntervals(text: string | undefined): Interval[] {
  return (text ?? "").split(";").flatMap((part): Interval[] => {
    const m = part.match(/(\d+)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(km|min|sek|sec|m|s)?\b\s*(?::|in\b)?\s*([^(]*)(?:\((?:pause|rest|p\.?)?\s*([^)]*)\))?/i);
    if (!m) return [];
    const size = Number(m[2].replace(",", "."));
    const unit = (m[3] ?? (size >= 10 ? "m" : "km")).toLowerCase();
    return [
      {
        n: Number(m[1]),
        label: `${m[2]} ${unit}`,
        km: unit === "km" ? size : unit === "m" ? size / 1000 : null,
        times: parseSplits(m[4] ?? ""),
        rest: (m[5] ?? "").trim(),
      },
    ];
  });
}

export const formatIntervals = (list: Interval[]) =>
  list.map((i) => `${i.n} × ${i.label}${i.times.length ? ": " + i.times.map(fmtSplit).join(", ") : ""}${i.rest ? tx` (Pause ${i.rest})` : ""}`).join("; ");

export const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const best = (xs: number[]) => (xs.length ? Math.min(...xs) : null);
/** Distance of all repetitions together, null if one of them has none. */
export const intervalKm = (list: Interval[]) => (list.length && list.every((i) => i.km) ? list.reduce((n, i) => n + i.n * i.km!, 0) : null);
