import { useEffect, useRef, useState } from "react";
import { addDays, axis, dateTicks, daysBetween, perDay, segments } from "../lib/chart";
import { LOCALE, tx } from "../lib/i18n";

const shortDate = (iso: string, long = false) =>
  new Date(iso + "T12:00:00").toLocaleDateString(LOCALE, long ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" });

// ---------------------------------------------------------------- bars

export interface Bar {
  label: string;
  v: number;
  /** above the bar */
  text: string;
  title: string;
  /** still running, e.g. the current week */
  open?: boolean;
  /** today: the label stands out */
  now?: boolean;
}

/** Heights are proportional to the values, 0 is no bar. */
export function Bars({ bars }: { bars: Bar[] }) {
  const max = Math.max(...bars.map((b) => b.v), 0);
  return (
    <div className="bars" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
      {bars.map((b, i) => (
        <div key={i} title={b.title}>
          <div className="bar-area">
            <span>{b.v > 0 && b.text}</span>
            <i className={b.open ? "open" : ""} style={{ height: max ? `${(b.v / max) * 100}%` : 0 }} />
          </div>
          <span className={`bar-label ${b.now ? "now" : ""}`}>{b.label}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- calendar

/** One square per day, a column per week (Monday on top). */
export function Calendar({ counts, today, weeks, unit }: { counts: Map<string, number>; today: string; weeks: number; unit: string }) {
  const weekday = (new Date(today + "T12:00:00").getDay() + 6) % 7;
  const first = addDays(today, -weekday - (weeks - 1) * 7);
  const days = Array.from({ length: daysBetween(first, today) + 1 }, (_, i) => addDays(first, i));
  const max = Math.max(1, ...days.map((d) => counts.get(d) ?? 0));
  return (
    <div className="heatmap" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}>
      {days.map((d, i) => {
        const n = counts.get(d) ?? 0;
        // The month stands over the week in which it begins.
        const month = d.endsWith("-01") || (i === 0 && Number(d.slice(8)) < 15);
        const column = Math.floor(i / 7) + 1;
        return [
          month && (
            <span key={d + "m"} style={{ gridRow: 1, gridColumn: `${column} / span 4` }}>
              {new Date(d + "T12:00:00").toLocaleDateString(LOCALE, { month: "short" })}
            </span>
          ),
          <i
            key={d}
            title={`${new Date(d + "T12:00:00").toLocaleDateString(LOCALE)}: ${n} ${unit}`}
            style={{ gridRow: (i % 7) + 2, gridColumn: column, ...(n && { background: `color-mix(in srgb, var(--accent) ${Math.round(25 + (75 * n) / max)}%, var(--bg-sunken))` }) }}
          />,
        ];
      })}
    </div>
  );
}

// ---------------------------------------------------------------- lines

/** Small line without axes. */
export function Spark({ points }: { points: number[] }) {
  if (points.length < 2) return <svg width="60" height="18" />;
  const min = Math.min(...points);
  const span = Math.max(...points) - min;
  const d = points.map((p, i) => `${(i / (points.length - 1)) * 58 + 1},${span ? 17 - ((p - min) / span) * 16 : 9}`).join(" ");
  return (
    <svg width="60" height="18">
      <polyline points={d} fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

const H = 230;
const PAD = { r: 16, t: 14, b: 26 };

/** Values over time, one per day. */
export function LineChart<T extends { date: string; v: number }>({
  points: all,
  format,
  tick = (v) => format(v).replace(/ \D+.*$/, ""),
  daily,
  zero = false,
  steps,
  lowIsGood = false,
  trend = [],
  from,
  to,
  onClick,
  label,
}: {
  points: T[];
  format(v: number): string;
  /** text on the axis; the unit stands in every tooltip */
  tick?(v: number): string;
  /** what counts if there are several values on a day */
  daily: "sum" | "max" | "min";
  /** the axis starts at 0 and the area is filled: for amounts */
  zero?: boolean;
  /** allowed distances between axis values */
  steps?: number[];
  /** small values on top, e.g. pace */
  lowIsGood?: boolean;
  /** smoothed values: they become the line, the single values stay as dots */
  trend?: { date: string; v: number }[];
  /** first and last day of the axis; otherwise those of the values */
  from?: string;
  to?: string;
  onClick(p: T): void;
  label(p: T): string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(560);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(260, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const points = perDay(all, daily);
  if (!points.length) return <p className="text-sm text-[var(--fg-muted)]">{tx("Keine Werte.")}</p>;
  const ticks = axis([...points, ...trend].map((p) => p.v), { zero, steps });
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];
  // Wide enough for the labels; the minimum keeps charts below each other aligned.
  const left = Math.max(46, Math.max(...ticks.map((t) => tick(t).length)) * 6.5 + 12);
  const first = from ?? points[0].date;
  const last = to ?? points[points.length - 1].date;
  const span = daysBetween(first, last);
  const x = (d: string) => left + (span ? daysBetween(first, d) / span : 0.5) * (W - left - PAD.r);
  const y = (v: number) => {
    const part = (v - min) / (max - min);
    return PAD.t + (lowIsGood ? part : 1 - part) * (H - PAD.t - PAD.b);
  };
  const line = (ps: { date: string; v: number }[]) => ps.map((p) => `${x(p.date)},${y(p.v)}`).join(" ");
  const days = dateTicks(first, last, Math.max(2, Math.floor((W - left) / 130)));
  const dot = points.length > W / 14 ? 2 : 3.5;
  const h = hover === null ? null : points[hover];
  return (
    <div className="chart-wrap" ref={box}>
      <svg width={W} height={H} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--border)" />
            <text x={left - 8} y={y(t) + 4} textAnchor="end">
              {tick(t)}
            </text>
          </g>
        ))}
        {days.map((d, i) => (
          <text key={d} x={x(d)} y={H - 6} textAnchor={days.length < 2 ? "middle" : i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}>
            {shortDate(d, span > 300)}
          </text>
        ))}
        {zero && points.length > 1 && <polygon points={`${x(points[0].date)},${y(0)} ${line(points)} ${x(points[points.length - 1].date)},${y(0)}`} fill="var(--accent)" opacity="0.1" />}
        {(trend.length ? segments(trend, 7) : [points]).map((ps) => (
          <polyline key={ps[0].date} points={line(ps)} fill="none" stroke="var(--accent)" strokeWidth={trend.length ? 2.5 : 2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {points.map((p, i) => (
          <circle
            key={p.date}
            cx={x(p.date)}
            cy={y(p.v)}
            r={hover === i ? dot + 2 : dot}
            fill="var(--bg)"
            stroke="var(--accent)"
            strokeWidth={trend.length ? 1.5 : 2}
            opacity={trend.length && hover !== i ? 0.45 : 1}
            className="cursor-pointer chart-dot"
            onMouseEnter={() => setHover(i)}
            onClick={() => onClick(p)}
          />
        ))}
      </svg>
      {h && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(x(h.date), 90), W - 90), top: y(h.v) }}>
          <b>{format(h.v)}</b>
          <span>{label(h)}</span>
        </div>
      )}
    </div>
  );
}
