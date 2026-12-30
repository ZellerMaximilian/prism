import { useState } from "react";
import { FileText, Pencil, Plus } from "lucide-react";
import { stem } from "../../lib/api";
import { CardioSession, describe, faster, fmtClock, fmtDist, fmtPace, fmtTime, pace, previousActivity, SportLog, SportPoint, sum } from "../../training/cardio";
import { fmtDate } from "../../training/workouts";
import { LineChart, Spark } from "../../components/charts";
import { CLOCK_STEPS } from "../../lib/chart";
import { openAt } from "../common";
import { Stat } from "../Learn";
import { IntervalBars, IntervalHistory } from "./Intervals";
import { SportIcon } from "./SportIcon";
import { count, LOCALE, tx } from "../../lib/i18n";

type Metric = "km" | "pace" | "min";

/** Every sport with its history, like the exercises of strength training. */
export function Endurance({ logs, selected, onSelect, onSession, onNew }: { logs: SportLog[]; selected: string | null; onSelect(id: string): void; onSession(s: CardioSession): void; onNew(): void }) {
  const [metric, setMetric] = useState<Metric>("km");
  const cur = logs.find((l) => l.sport.id === selected) ?? logs[0];
  if (!cur)
    return (
      <div className="hint-box">
        <SportIcon id="schwimmen" size={18} />
        <div>
          {tx("Noch keine Ausdauer-Einheit. Trag Schwimmen mit")} <b>{tx("Bahnen")}</b> {tx("ein, Laufen und Radfahren mit")} <b>{tx("Strecke und Zeit")}</b>{tx(", alles andere einfach mit der Dauer.")}
          <button className="btn sm mt-3" onClick={onNew}>
            <Plus size={13} /> {tx("Einheit eintragen")}
          </button>
        </div>
      </div>
    );

  const { sport, points } = cur;
  const value = (p: SportPoint, m: Metric) => (m === "km" ? p.a.km : m === "min" ? p.a.min : pace(p.a));
  const metrics = ([["km", tx("Strecke")], ["pace", tx("Tempo")], ["min", tx("Dauer")]] as [Metric, string][]).filter(([m]) => points.some((p) => value(p, m) !== null) && (m !== "pace" || Number.isFinite(sport.from)));
  const m = metrics.some(([k]) => k === metric) ? metric : metrics[0][0];
  const format = (v: number) => (m === "km" ? fmtDist(v, sport) : m === "min" ? fmtClock(v) : fmtPace(v, sport));
  // Less time per distance is better, so it goes up.
  const lessIsMore = m === "pace" && sport.pace !== "kmh";
  const recent = points.filter((p) => new Date(p.date).getTime() > Date.now() - 30 * 86_400_000);
  const has = (f: (p: SportPoint) => number | null) => points.some((p) => f(p) !== null);

  return (
    <div className="training">
      <div className="ex-list">
        {logs.map((l) => {
          const last = l.points[l.points.length - 1].a;
          return (
            <button key={l.sport.id} className={`ex-row ${cur === l ? "on" : ""}`} onClick={() => onSelect(l.sport.id)}>
              <span className="sport-name">
                <SportIcon id={l.sport.id} /> {l.sport.name}
              </span>
              <span className="ex-val">{last.km ? fmtDist(last.km, l.sport) : fmtTime(last.min ?? 0)}</span>
              <Spark points={l.points.map((p) => p.a.km ?? p.a.min ?? 0)} />
            </button>
          );
        })}
      </div>
      <div className="ex-chart">
        <div className="flex flex-wrap items-baseline gap-3">
          <h3 className="text-lg font-semibold">{sport.name}</h3>
          <span className="text-sm text-[var(--fg-muted)]">{count(points.length, "Einheit", "Einheiten")}</span>
          {metrics.length > 1 && (
            <div className="seg sm ml-auto">
              {metrics.map(([k, l]) => (
                <button key={k} className={m === k ? "on" : ""} onClick={() => setMetric(k)}>
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="stat-row cardio-stats">
          {has((p) => p.a.km) && <Stat label={tx("Strecke 30 Tage")} value={fmtDist(sum(recent, (p) => p.a.km), sport)} hint={tx`Insgesamt ${fmtDist(sum(points, (p) => p.a.km), sport)}`} />}
          {has((p) => p.a.min) && <Stat label={tx("Zeit 30 Tage")} value={fmtTime(sum(recent, (p) => p.a.min))} hint={tx`Insgesamt ${fmtTime(sum(points, (p) => p.a.min))}`} />}
          {cur.longest ? (
            <Stat label={tx("Weiteste Strecke")} value={fmtDist(cur.longest.a.km!, sport)} hint={fmtDate(cur.longest.date)} />
          ) : (
            cur.longestTime && <Stat label={tx("Längste Einheit")} value={fmtTime(cur.longestTime.a.min!)} hint={fmtDate(cur.longestTime.date)} />
          )}
          {cur.fastest && <Stat label={tx`Bestes Tempo ab ${fmtDist(sport.from, sport)}`} value={fmtPace(pace(cur.fastest.a)!, sport)} hint={`${describe(cur.fastest.a)}, ${fmtDate(cur.fastest.date)}`} />}
        </div>
        <LineChart
          points={points.flatMap((p) => {
            const v = value(p, m);
            return v === null ? [] : [{ date: p.date, v, p }];
          })}
          format={format}
          tick={m === "km" && !sport.laps ? (v) => v.toLocaleString(LOCALE) : undefined}
          zero={m !== "pace"}
          steps={m === "min" || lessIsMore ? CLOCK_STEPS : undefined}
          daily={m !== "pace" ? "sum" : lessIsMore ? "min" : "max"}
          lowIsGood={lessIsMore}
          onClick={({ p }) => onSession(p.session)}
          label={({ p }) => `${fmtDate(p.date)}: ${describe(p.a)}`}
        />
        <table className="wo-table">
          <thead>
            <tr>
              <th>{tx("Datum")}</th>
              {has((p) => p.a.laps) && <th>{tx("Bahnen")}</th>}
              {has((p) => p.a.km) && <th>{tx("Strecke")}</th>}
              {has((p) => p.a.min) && <th>{tx("Dauer")}</th>}
              {has((p) => pace(p.a)) && Number.isFinite(sport.from) && <th>{tx("Tempo")}</th>}
              {has((p) => p.a.climb) && <th>{tx("Höhenmeter")}</th>}
              {has((p) => p.a.pulse) && <th>{tx("Puls")}</th>}
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((p, i) => (
              <tr key={i} className="clickable" onClick={() => onSession(p.session)}>
                <td>
                  {fmtDate(p.date)}
                  {p.a.note && <div className="wo-note">{p.a.note}</div>}
                </td>
                {has((x) => x.a.laps) && <td>{p.a.laps ?? "–"}</td>}
                {has((x) => x.a.km) && <td>{p.a.km ? fmtDist(p.a.km, sport) : "–"}</td>}
                {has((x) => x.a.min) && <td>{p.a.min ? fmtClock(p.a.min) : "–"}</td>}
                {has((x) => pace(x.a)) && Number.isFinite(sport.from) && (
                  <td>
                    {pace(p.a) !== null ? fmtPace(pace(p.a)!, sport) : "–"} {p === cur.fastest && points.length > 1 ? "🏆" : ""}
                  </td>
                )}
                {has((x) => x.a.climb) && <td>{p.a.climb ?? "–"}</td>}
                {has((x) => x.a.pulse) && <td>{p.a.pulse ?? "–"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        <IntervalHistory log={cur} />
      </div>
    </div>
  );
}

/** One endurance workout, next to the list of all workouts. */
export function CardioDetail({ session: s, sessions, onEdit, onSport }: { session: CardioSession; sessions: CardioSession[]; onEdit(s: CardioSession): void; onSport(id: string): void }) {
  return (
    <div className="ex-chart session-detail">
      <div className="flex flex-wrap items-baseline gap-3">
        <h3 className="text-lg font-semibold">{fmtDate(s.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h3>
        {s.feel != null && <span className="text-sm text-[var(--fg-muted)]">{tx("Gefühl")} {s.feel}/10</span>}
        <div className="ml-auto flex gap-1.5">
          <button className="btn sm" onClick={() => onEdit(s)}>
            <Pencil size={13} /> {tx("Bearbeiten")}
          </button>
          <button className="btn-ghost sm" onClick={() => openAt(s.path, s.start)} title={s.path}>
            <FileText size={13} /> {stem(s.path)}
          </button>
        </div>
      </div>
      {s.rows.map((a, i) => {
        const prev = previousActivity(sessions, a.sport, s);
        const now = pace(a);
        const then = prev && pace(prev);
        return (
          <section key={i} className="cardio-unit">
            <button className="sport-name link-btn" onClick={() => onSport(a.sport.id)}>
              <SportIcon id={a.sport.id} /> {a.name}
            </button>
            <div className="stat-row cardio-stats">
              {a.laps && <Stat label={a.pool ? tx`Bahnen à ${a.pool} m` : tx("Bahnen")} value={a.laps} />}
              {a.km && <Stat label={tx("Strecke")} value={fmtDist(a.km, a.sport)} />}
              {a.min && <Stat label={tx("Dauer")} value={fmtClock(a.min)} />}
              {now !== null && Number.isFinite(a.sport.from) && <Stat label={tx("Tempo")} value={fmtPace(now, a.sport)} />}
              {a.climb && <Stat label={tx("Höhenmeter")} value={a.climb} />}
              {a.pulse && <Stat label={tx("Puls")} value={a.pulse} />}
            </div>
            {!!a.intervals.length && <IntervalBars list={a.intervals} />}
            {prev && (
              <p className="wo-note">
                {tx("Letztes Mal:")} {describe(prev)}
                {now !== null && then && Number.isFinite(a.sport.from) && Math.abs(now - then) > 0.005 ? (
                  <span className={faster(a.sport, now, then) ? "up" : "down"}> · {faster(a.sport, now, then) ? tx("diesmal schneller") : tx("diesmal langsamer")}</span>
                ) : null}
              </p>
            )}
            {a.note && <p className="text-sm mt-1">{a.note}</p>}
          </section>
        );
      })}
    </div>
  );
}
