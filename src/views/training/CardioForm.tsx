import { useState } from "react";
import { Plus, X } from "lucide-react";
import { serializeTable } from "../../editor/tableWidget";
import { stem } from "../../lib/api";
import { isoDate } from "../../lib/noteEdit";
import { useStore } from "../../store";
import { Activity, CardioSession, describe, faster, fmtClock, fmtDist, fmtPace, pace, parseDistance, parseDuration, POOL, previousActivity, sportOf, SPORTS } from "../../training/cardio";
import { saveWorkout } from "../../training/save";
import { fmtDate } from "../../training/workouts";
import { formatIntervals, intervalKm } from "../../training/intervals";
import { IntervalDraft, intervalDraft, IntervalFields, readIntervals } from "./Intervals";
import { SportIcon } from "./SportIcon";

interface Draft {
  name: string;
  laps: string;
  pool: string;
  dist: string;
  time: string;
  climb: string;
  pulse: string;
  intervals: IntervalDraft[];
  note: string;
}
const text = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));

const toDraft = (a: Activity): Draft => ({
  name: a.name,
  laps: text(a.laps),
  pool: text(a.pool),
  dist: a.km && !a.laps && a.km !== intervalKm(a.intervals) ? fmtDist(a.km, a.sport).replace(/\.(?=\d{3})/g, "") : "",
  time: a.min ? fmtClock(a.min) : "",
  climb: text(a.climb),
  pulse: text(a.pulse),
  intervals: a.intervals.map(intervalDraft),
  note: a.note,
});
const empty = (name: string): Draft => ({ name, laps: "", pool: "", dist: "", time: "", climb: "", pulse: "", intervals: [], note: "" });

/** Pool as chosen, else the one from last time. */
const poolOf = (d: Draft, prev: Activity | null) => d.pool || text(prev?.pool ?? null) || String(POOL);

/** What the fields mean, with the same rules as for tables in notes. */
function read(d: Draft, prev: Activity | null): Activity {
  const sport = sportOf(d.name);
  const int = (s: string) => Number(s.replace(",", ".")) || null;
  const laps = sport.laps ? int(d.laps) : null;
  const intervals = readIntervals(d.intervals);
  const pool = laps ? int(poolOf(d, prev)) : null;
  return {
    sport,
    name: d.name.trim(),
    laps,
    pool,
    km: laps ? (laps * pool!) / 1000 : (parseDistance(d.dist, sport) ?? intervalKm(intervals)),
    min: parseDuration(d.time),
    climb: sport.climb ? int(d.climb) : null,
    pulse: int(d.pulse),
    intervals,
    note: d.note.trim(),
  };
}

/** Only the columns that are used. */
function toTable(rows: Activity[]) {
  const cols: [string, (a: Activity) => string][] = [
    ["Sport", (a) => a.name],
    ["Bahnen", (a) => text(a.laps)],
    ["Becken", (a) => (a.pool ? `${text(a.pool)} m` : "")],
    ["Strecke", (a) => (a.km ? fmtDist(a.km, a.sport) : "")],
    ["Dauer", (a) => (a.min ? fmtClock(a.min) : "")],
    ["Höhenmeter", (a) => text(a.climb)],
    ["Puls", (a) => text(a.pulse)],
    ["Intervalle", (a) => formatIntervals(a.intervals)],
    ["Notiz", (a) => a.note.replace(/\|/g, "/")],
  ];
  const used = cols.filter(([, f], i) => i === 0 || rows.some((a) => f(a)));
  return serializeTable({
    head: used.map(([h]) => h),
    align: used.map(([h]) => (["Sport", "Intervalle", "Notiz"].includes(h) ? "" : "r")) as ("" | "l" | "r" | "c")[],
    rows: rows.map((a) => used.map(([, f]) => f(a))),
  });
}

export function CardioForm({ session, sessions, preset, switcher, onClose }: { session: CardioSession | null; sessions: CardioSession[]; /** sport from the weekly plan */ preset?: string; switcher?: React.ReactNode; onClose(): void }) {
  const last = sessions[sessions.length - 1]?.rows[0];
  const [date, setDate] = useState(session?.date ?? isoDate(new Date()));
  const [feel, setFeel] = useState(session?.feel != null ? String(session.feel) : "");
  const [rows, setRows] = useState<Draft[]>(session ? session.rows.map(toDraft) : [empty((preset && (SPORTS.find((s) => s === sportOf(preset))?.name ?? preset)) || last?.name || "Schwimmen")]);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<Draft>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const before = (d: Draft) => previousActivity(sessions, sportOf(d.name), session ?? undefined);
  const ready = rows.map((d) => read(d, before(d))).filter((a) => a.name && (a.km || a.min));

  const save = async () => {
    if (!ready.length || busy) return;
    setBusy(true);
    try {
      await saveWorkout({ old: session, date, title: [...new Set(ready.map((a) => a.sport.name))].join(" und "), table: toTable(ready), feel });
      onClose();
    } catch (e) {
      useStore.getState().notify(String(e));
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal wo-editor"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && (e.metaKey || (e.target as HTMLElement).tagName === "INPUT")) void save();
        }}
      >
        <div className="modal-head">
          <h2>{session ? "Einheit bearbeiten" : "Workout eintragen"}</h2>
          {switcher}
          <button className="icon-btn" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="field">
            Datum
            <input type="date" value={date} disabled={!!session} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            Gefühl
            <input className="w-16" inputMode="decimal" placeholder="–" value={feel} onChange={(e) => setFeel(e.target.value)} />
            <span className="text-[var(--fg-muted)]">/10</span>
          </label>
        </div>
        {rows.map((d, i) => (
          <Unit
            key={i}
            d={d}
            prev={before(d)}
            set={(patch) => set(i, patch)}
            remove={rows.length > 1 ? () => setRows(rows.filter((_, j) => j !== i)) : undefined}
          />
        ))}
        <button className="btn-ghost sm" onClick={() => setRows([...rows, empty("Laufen")])}>
          <Plus size={13} /> Weitere Einheit
        </button>
        <div className="modal-foot">
          <span className="text-xs text-[var(--fg-muted)]">Wird als Tabelle in {session ? stem(session.path) : `der Tagesnotiz vom ${fmtDate(date)}`} gespeichert</span>
          <button className="btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn" disabled={busy || !ready.length} onClick={() => void save()}>
            Speichern
          </button>
        </div>
      </div>
    </div>
  );
}

function Unit({ d, prev, set, remove }: { d: Draft; prev: Activity | null; set(p: Partial<Draft>): void; remove?(): void }) {
  const a = read(d, prev);
  const { sport } = a;
  const known = SPORTS.some((s) => s.name === d.name);
  const now = pace(a);
  const then = prev && pace(prev);
  const field = (label: string, k: Exclude<keyof Draft, "intervals">, placeholder: string, unit = "", wide = false) => (
    <label className={`cardio-field ${wide ? "wide" : ""}`}>
      <span>{label}</span>
      <span>
        <input inputMode={wide ? undefined : "text"} autoCorrect="off" placeholder={placeholder} value={d[k]} onChange={(e) => set({ [k]: e.target.value })} />
        {unit && <em>{unit}</em>}
      </span>
    </label>
  );
  return (
    <fieldset className="cardio-unit">
      <div className="sport-pick">
        {SPORTS.map((s) => (
          <button key={s.id} type="button" className={d.name === s.name ? "on" : ""} aria-pressed={d.name === s.name} onClick={() => set({ name: s.name })}>
            <SportIcon id={s.id} /> {s.name}
          </button>
        ))}
        <input className={known ? "" : "on"} placeholder="Andere …" value={known ? "" : d.name} onChange={(e) => set({ name: e.target.value })} aria-label="Andere Sportart" />
        {remove && (
          <button type="button" className="icon-btn sm" title="Entfernen" onClick={remove}>
            <X size={13} />
          </button>
        )}
      </div>
      <div className="cardio-fields">
        {sport.laps ? (
          <>
            {field("Bahnen", "laps", text(prev?.laps ?? null) || "40")}
            <label className="cardio-field">
              <span>Becken</span>
              <select className="inp" value={poolOf(d, prev)} onChange={(e) => set({ pool: e.target.value })}>
                {[...new Set(["25", "50", "20", "33,33", d.pool, text(prev?.pool ?? null)].filter(Boolean))].map((p) => (
                  <option key={p} value={p}>
                    {p} m
                  </option>
                ))}
              </select>
            </label>
            {!d.laps && field("oder Strecke", "dist", "1500", "m")}
          </>
        ) : (
          field("Strecke", "dist", prev?.km ? text(Math.round(prev.km * 100) / 100) : "5", "km")
        )}
        {field("Dauer", "time", prev?.min ? fmtClock(prev.min) : "45:00", "min:sek")}
        {sport.climb && field("Höhenmeter", "climb", "–", "m")}
        {field("Ø Puls", "pulse", "–")}
        <div className="cardio-field wide">
          <span>Intervalle</span>
          <IntervalFields list={d.intervals} size={sport.laps ? "100 m" : "400 m"} set={(intervals) => set({ intervals })} />
        </div>
        {field("Notiz", "note", sport.laps ? "z.B. Kraul, ruhiges Tempo" : "z.B. Strecke, Wetter, Schuhe", "", true)}
      </div>
      <p className="cardio-sum" aria-live="polite">
        {a.km || a.min ? <b>{describe(a)}</b> : "Trag Strecke oder Dauer ein, Prism rechnet das Tempo aus. Über eine Stunde: 1:05:00"}
        {prev && (a.km || a.min) ? (
          <span>
            {" "}
            · letztes Mal {describe(prev)}
            {now !== null && then && Number.isFinite(sport.from) && faster(sport, now, then) ? <span className="up"> · {fmtPace(now, sport)} ist schneller 💪</span> : null}
          </span>
        ) : null}
      </p>
    </fieldset>
  );
}
