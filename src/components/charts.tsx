import { useEffect, useRef, useState } from "react";
import { addDays, axis, dateTicks, daysBetween, perDay } from "../lib/chart";
import { LOCALE, tx } from "../lib/i18n";

const shortDate = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString(LOCALE, { day: "numeric", month: "short" });

// ---------------------------------------------------------------- bars

export interface Bar {
  label: string;
  v: number;
  /** above the bar */
  text: string;
  title: string;
  /** still running, e.g. the current week */
  open?: boolean;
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
          <span className="bar-label">{b.label}</span>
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
const PAD = { l: 58, r: 16, t: 14, b: 26 };

/** Values over time, one per day. */
export function LineChart<T extends { date: string; v: number }>({
  points: all,
  format,
  tick = (v) => format(v).replace(/ \D+.*$/, ""),
  daily,
  zero = false,
  steps,
  lowIsGood = false,
  trend,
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
  /** smoothed value for a day, drawn over the single ones */
  trend?(date: string): number | null;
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
  const smooth = trend ? points.flatMap((p) => (trend(p.date) === null ? [] : [{ date: p.date, v: trend(p.date)! }])) : [];
  const ticks = axis([...points, ...smooth].map((p) => p.v), { zero, steps });
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];
  const first = points[0].date;
  const last = points[points.length - 1].date;
  const span = daysBetween(first, last);
  const x = (d: string) => PAD.l + (span ? daysBetween(first, d) / span : 0.5) * (W - PAD.l - PAD.r);
  const y = (v: number) => {
    const part = (v - min) / (max - min);
    return PAD.t + (lowIsGood ? part : 1 - part) * (H - PAD.t - PAD.b);
  };
  const line = (ps: { date: string; v: number }[]) => ps.map((p) => `${x(p.date)},${y(p.v)}`).join(" ");
  const days = dateTicks(first, last, Math.max(2, Math.floor((W - PAD.l) / 130)));
  const dot = points.length > W / 14 ? 2 : 3.5;
  const h = hover === null ? null : points[hover];
  return (
    <div className="chart-wrap" ref={box}>
      <svg width={W} height={H} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--border)" />
            <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end">
              {tick(t)}
            </text>
          </g>
        ))}
        {days.map((d, i) => (
          <text key={d} x={x(d)} y={H - 6} textAnchor={days.length < 2 ? "middle" : i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}>
            {shortDate(d)}
          </text>
        ))}
        {zero && points.length > 1 && <polygon points={`${x(first)},${y(0)} ${line(points)} ${x(last)},${y(0)}`} fill="var(--accent)" opacity="0.1" />}
        <polyline points={line(points)} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" opacity={smooth.length ? 0.3 : 1} />
        {smooth.length > 1 && <polyline points={line(smooth)} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" />}
        {points.map((p, i) => (
          <circle
            key={p.date}
            cx={x(p.date)}
            cy={y(p.v)}
            r={hover === i ? dot + 2 : dot}
            fill="var(--bg)"
            stroke="var(--accent)"
            strokeWidth="2"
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
