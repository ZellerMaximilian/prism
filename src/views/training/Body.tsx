import { useMemo, useState } from "react";
import { Scale } from "lucide-react";
import { LineChart } from "../../components/charts";
import { openAt } from "../common";
import { Stat } from "../Learn";
import { isoDate } from "../../lib/noteEdit";
import { useStore } from "../../store";
import { BodyPoint, fmtSleep, meanUntil, parseBody, parseSleep } from "../../training/body";
import { writeLog } from "../../training/log";
import { num } from "../../training/tables";
import { fmtDate } from "../../training/workouts";

const BODY_INTRO = "Körpergewicht und Schlaf. Prism zeigt die Werte unter „Training“.";
const kilo = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString("de-DE")} kg`;
const DAY = 86_400_000;

export function Body({ notes }: { notes: { path: string; body: string; mtime: number }[] }) {
  const points = useMemo(() => parseBody(notes), [notes]);
  const [range, setRange] = useState<30 | 90 | 365>(90);
  const today = isoDate(new Date());
  const from = isoDate(new Date(Date.now() - range * DAY));
  const shown = points.filter((p) => p.date >= from);
  const kg = (p: BodyPoint) => p.kg;
  const sleep = (p: BodyPoint) => p.sleep;
  const now = meanUntil(points, kg, today, 7) ?? [...points].reverse().find((p) => p.kg !== null)?.kg ?? null;
  const before = meanUntil(points, kg, isoDate(new Date(Date.now() - 30 * DAY)), 7);
  const s7 = meanUntil(points, sleep, today, 7);
  const s30 = meanUntil(points, sleep, today, 30);

  const chart = (title: string, pick: (p: BodyPoint) => number | null, format: (v: number) => string, steps?: number[]) => {
    const list = shown.filter((p) => pick(p) !== null);
    if (!list.length) return null;
    return (
      <section>
        <h3 className="view-h">{title}</h3>
        <div className="ex-chart">
          <LineChart
            points={list.map((p) => ({ date: p.date, v: pick(p)!, p }))}
            daily="max"
            steps={steps}
            trend={(date) => meanUntil(points, pick, date, 7)}
            format={format}
            onClick={({ p }) => openAt(p.path, 0)}
            label={({ p }) => `${fmtDate(p.date)} · Ø 7 Tage ${format(meanUntil(points, pick, p.date, 7)!)}`}
          />
        </div>
      </section>
    );
  };

  return (
    <>
      <Entry points={points} />
      {!points.length ? (
        <div className="hint-box">
          <Scale size={18} />
          <div>
            Trag oben Gewicht oder Schlaf ein. In einer Tagesnotiz zählen auch die Zeilen <code>Gewicht: 72,5</code> und <code>Schlaf: 7:30</code>.
          </div>
        </div>
      ) : (
        <>
          <div className="stat-row">
            {now !== null && <Stat label="Gewicht, Ø 7 Tage" value={kilo(now)} />}
            {now !== null && before !== null && <Stat label="Veränderung in 30 Tagen" value={`${now >= before ? "+" : "−"}${kilo(Math.abs(now - before))}`} hint={`Vorher ${kilo(before)}`} />}
            {s7 !== null && <Stat label="Schlaf, Ø 7 Tage" value={`${fmtSleep(s7)} Std.`} />}
            {s30 !== null && <Stat label="Schlaf, Ø 30 Tage" value={`${fmtSleep(s30)} Std.`} />}
          </div>
          <div className="seg sm">
            {([[30, "30 Tage"], [90, "3 Monate"], [365, "1 Jahr"]] as const).map(([d, l]) => (
              <button key={d} className={range === d ? "on" : ""} onClick={() => setRange(d)}>
                {l}
              </button>
            ))}
          </div>
          {chart("Gewicht", kg, kilo)}
          {chart("Schlaf", sleep, (v) => `${fmtSleep(v)} Std.`, [0.25, 0.5, 1, 2])}
          {!shown.length && <p className="rp-empty">In diesem Zeitraum gibt es keine Werte.</p>}
        </>
      )}
    </>
  );
}

/** Weight and sleep of a day; existing values show up and can be corrected. */
function Entry({ points }: { points: BodyPoint[] }) {
  const [date, setDate] = useState(isoDate(new Date()));
  const old = points.find((p) => p.date === date);
  const [kg, setKg] = useState<string | null>(null);
  const [sleep, setSleep] = useState<string | null>(null);
  const last = [...points].reverse().find((p) => p.kg !== null)?.kg;
  const w = kg === null ? null : num(kg);
  const h = sleep === null ? null : parseSleep(sleep);
  const ready = (w !== null && w > 20 && w < 400) || (h !== null && h > 0 && h < 24);
  const save = async () => {
    if (!ready) return;
    try {
      await writeLog("Körper", BODY_INTRO, [{ Datum: date, Gewicht: w ? kilo(w) : "", Schlaf: h ? fmtSleep(h) : "" }]);
      setKg(null);
      setSleep(null);
      useStore.getState().notify(`Werte vom ${fmtDate(date)} gespeichert`);
    } catch (e) {
      useStore.getState().notify(String(e));
    }
  };
  return (
    <form
      className="body-entry"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <input className="inp" type="date" aria-label="Datum" value={date} max={isoDate(new Date())} onChange={(e) => (setDate(e.target.value), setKg(null), setSleep(null))} />
      <label>
        Gewicht
        <input className="inp" inputMode="decimal" placeholder={last ? kilo(last) : "72,5 kg"} value={kg ?? (old?.kg ? kilo(old.kg) : "")} onChange={(e) => setKg(e.target.value)} />
      </label>
      <label>
        Schlaf
        <input className="inp" placeholder="7:30" value={sleep ?? (old?.sleep ? fmtSleep(old.sleep) : "")} onChange={(e) => setSleep(e.target.value)} />
      </label>
      <button className="btn sm" disabled={!ready}>
        Speichern
      </button>
    </form>
  );
}
