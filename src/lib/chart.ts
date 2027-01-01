/** The arithmetic behind all charts; drawing happens in components/charts.tsx. */

/** Local calendar day as YYYY-MM-DD. `dayStart`: hour at which a new day begins (learning late at night). */
export function dayKey(t: number | Date, dayStart = 0): string {
  const d = new Date(t);
  d.setHours(d.getHours() - dayStart);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Calendar arithmetic, so days with 23 or 25 hours do not shift anything. */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + n, 12));
}
const dayNumber = (iso: string) => Math.round(Date.parse(iso + "T00:00:00Z") / 86_400_000);
export const daysBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a);

/** One value per day: everything of a day added up, or its best one. */
export function perDay<T extends { date: string; v: number }>(points: T[], how: "sum" | "max" | "min"): T[] {
  const days = new Map<string, T>();
  for (const p of points) {
    const old = days.get(p.date);
    if (!old) days.set(p.date, p);
    else if (how === "sum") days.set(p.date, { ...(p.v > old.v ? p : old), v: old.v + p.v });
    else if (how === "max" ? p.v > old.v : p.v < old.v) days.set(p.date, p);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Steps that read well on a clock, in minutes. */
export const CLOCK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].map((s) => s / 60);

/**
 * Round axis values around the data, about four of them.
 * `zero`: start at 0, needed whenever the height itself stands for the amount.
 */
export function axis(values: number[], { zero = false, steps }: { zero?: boolean; steps?: number[] } = {}): number[] {
  const lo = zero ? 0 : Math.min(...values);
  const hi = Math.max(...values, zero ? 0 : -Infinity);
  const raw = (hi - lo || Math.abs(hi) * 0.2 || 1) / 3;
  const ten = 10 ** Math.floor(Math.log10(raw));
  const step = steps?.find((s) => s >= raw * 0.999) ?? [1, 2, 5, 10].map((f) => f * ten).find((s) => s >= raw * 0.999)!;
  // Work in whole steps; adding up fractions would drift.
  const from = Math.floor(lo / step + 1e-9);
  const to = Math.max(Math.ceil(hi / step - 1e-9), from + 1);
  return Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)));
}

/** Up to `n` evenly spread days from first to last. */
export function dateTicks(first: string, last: string, n: number): string[] {
  const span = daysBetween(first, last);
  const count = Math.min(n, span + 1);
  return count < 2 ? [first] : Array.from({ length: count }, (_, i) => addDays(first, Math.round((span * i) / (count - 1))));
}

/** Split where more than `days` lie between two values, so no line crosses a break. */
export function segments<T extends { date: string }>(points: T[], days: number): T[][] {
  const out: T[][] = [];
  points.forEach((p, i) => (i && daysBetween(points[i - 1].date, p.date) <= days ? out[out.length - 1].push(p) : out.push([p])));
  return out;
}

/** Units in a row up to now; the current one may still be empty. */
export function streak(has: (stepsBack: number) => boolean, max = 1000): number {
  let n = has(0) ? 1 : 0;
  for (let i = 1; i < max && has(i); i++) n++;
  return n;
}
