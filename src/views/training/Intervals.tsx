import { Plus, X } from "lucide-react";
import { SportLog } from "../../training/cardio";
import { average, best, fmtSplit, Interval, parseIntervals } from "../../training/intervals";
import { fmtDate } from "../../training/workouts";
import { tx } from "../../lib/i18n";

/** What is typed into the form for one series. */
export interface IntervalDraft {
  n: string;
  size: string;
  times: string;
  rest: string;
}
const emptyInterval = (size: string): IntervalDraft => ({ n: "", size, times: "", rest: "" });
export const intervalDraft = (i: Interval): IntervalDraft => ({ n: String(i.n), size: i.label, times: i.times.map(fmtSplit).join(", "), rest: i.rest });
/** Read with the same rules as a table cell. */
export const readIntervals = (ds: IntervalDraft[]) =>
  ds.flatMap((d) => parseIntervals(`${d.n.trim()} × ${d.size.trim()}: ${d.times.trim()}${d.rest.trim() ? tx` (Pause ${d.rest.trim()})` : ""}`.replace(/;/g, ",")));

export function IntervalFields({ list, size, set }: { list: IntervalDraft[]; size: string; set(l: IntervalDraft[]): void }) {
  const patch = (i: number, p: Partial<IntervalDraft>) => set(list.map((d, j) => (j === i ? { ...d, ...p } : d)));
  return (
    <div className="interval-fields">
      {list.map((d, i) => {
        const times = readIntervals([d])[0]?.times ?? [];
        return (
          <div key={i} className="interval-row">
            <input aria-label={tx("Anzahl")} className="inp" inputMode="numeric" placeholder="8" value={d.n} autoFocus={!d.n} onChange={(e) => patch(i, { n: e.target.value })} />
            <span>×</span>
            <input aria-label={tx("Strecke oder Zeit")} className="inp" placeholder={size} value={d.size} onChange={(e) => patch(i, { size: e.target.value })} />
            <input aria-label={tx("Zeiten")} className="inp times" placeholder={tx("Zeiten: 1:45, 1:43, 1:44 …")} value={d.times} onChange={(e) => patch(i, { times: e.target.value })} />
            <input aria-label={tx("Pause")} className="inp" placeholder={tx("Pause 20 s")} value={d.rest} onChange={(e) => patch(i, { rest: e.target.value.replace(/^pause\s*/i, "") })} />
            <button type="button" className="icon-btn sm" title={tx("Serie entfernen")} onClick={() => set(list.filter((_, j) => j !== i))}>
              <X size={13} />
            </button>
            {!!times.length && (
              <span className="interval-sum">
                {tx("Ø")} {fmtSplit(average(times)!)} {tx("· beste")} {fmtSplit(best(times)!)}
                {d.n && times.length !== Number(d.n) ? tx` · ${times.length} von ${d.n} Zeiten` : ""}
              </span>
            )}
          </div>
        );
      })}
      <button type="button" className="link-btn" onClick={() => set([...list, emptyInterval(size)])}>
        <Plus size={12} /> {list.length ? tx("Weitere Serie") : tx("Intervalle hinzufügen")}
      </button>
    </div>
  );
}

/** Repetitions as bars: the faster, the taller. */
export function IntervalBars({ list }: { list: Interval[] }) {
  return (
    <div className="interval-sets">
      {list.map((s, i) => {
        const lo = best(s.times) ?? 0;
        const hi = Math.max(...s.times, 0);
        const avg = average(s.times) ?? 0;
        // Differences to the average; below 2 % they stay small.
        const most = Math.max(hi - avg, avg - lo, avg * 0.02);
        return (
          <div key={i} className="interval-set">
            <div className="interval-head">
              <b>
                {s.n} × {s.label}
              </b>
              {!!s.times.length && (
                <span>
                  {tx("Ø")} {fmtSplit(average(s.times)!)} {tx("· beste")} {fmtSplit(lo)}
                  {hi > lo ? tx` · Spanne ${fmtSplit(hi - lo)}` : ""}
                </span>
              )}
              {s.rest && <span>{tx("Pause")} {s.rest}</span>}
            </div>
            {s.times.length > 1 && (
              <div className="interval-bars">
                {s.times.map((t, k) => (
                  <div key={k} title={tx`${k + 1}. Wiederholung: ${fmtSplit(t)}, ${fmtSplit(Math.abs(t - avg))} ${t > avg ? tx("langsamer") : tx("schneller")} als der Schnitt`} className={t === lo ? "top" : ""}>
                    <div>
                      <i className={t > avg ? "slow" : ""} style={{ height: `${(Math.abs(t - avg) / most) * 50}%` }} />
                    </div>
                    <span>{fmtSplit(t)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Same repetitions over time, e.g. every 100 m series of this sport. */
export function IntervalHistory({ log }: { log: SportLog }) {
  const groups = new Map<string, { date: string; n: number; avg: number; top: number }[]>();
  for (const p of log.points)
    for (const s of p.a.intervals) if (s.times.length) groups.set(s.label, [...(groups.get(s.label) ?? []), { date: p.date, n: s.n, avg: average(s.times)!, top: best(s.times)! }]);
  if (!groups.size) return null;
  return (
    <>
      <h4 className="interval-title">{tx("Intervalle")}</h4>
      <table className="wo-table">
        <thead>
          <tr>
            <th>{tx("Serie")}</th>
            <th>{tx("Datum")}</th>
            <th>{tx("Ø")}</th>
            <th>{tx("Beste")}</th>
            <th>{tx("vs. davor")}</th>
          </tr>
        </thead>
        <tbody>
          {[...groups].flatMap(([label, list]) =>
            list
              .map((x, i) => {
                const d = i ? x.avg - list[i - 1].avg : null;
                return (
                  <tr key={label + i}>
                    <td>
                      {x.n} × {label}
                    </td>
                    <td>{fmtDate(x.date)}</td>
                    <td>{fmtSplit(x.avg)}</td>
                    <td>{fmtSplit(x.top)}</td>
                    <td>{d === null ? "–" : Math.abs(d) < 1 / 600 ? tx("gleich") : <span className={d < 0 ? "up" : "down"}>{d < 0 ? "−" : "+"}{fmtSplit(Math.abs(d))}</span>}</td>
                  </tr>
                );
              })
              .reverse(),
          )}
        </tbody>
      </table>
    </>
  );
}
