import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Dumbbell, FileText, Minus, Pencil, Plus, Trash2, Trophy, X } from "lucide-react";
import { stem } from "../lib/api";
import { bySport, CardioRecord, cardioRecords, CardioSession, describe, fmtDist, fmtTime, sum } from "../training/cardio";
import { saveWorkout } from "../training/save";
import { CardioForm } from "./training/CardioForm";
import { Bars, LineChart, Spark } from "../components/charts";
import { streak } from "../lib/chart";
import { CardioDetail, Endurance } from "./training/Endurance";
import { SportIcon } from "./training/SportIcon";
import { Stat } from "./Learn";
import { useStore } from "../store";
import { openAt, ViewHeader } from "./common";
import { Body } from "./training/Body";
import { useTraining } from "./training/useTraining";
import { Week } from "./training/Week";
import { isCardioTitle, useTrainingStart } from "../training/plan";
import { isoDate } from "../lib/noteEdit";
import { serializeTable } from "../editor/tableWidget";
import {
  e1rm,
  Exercise,
  exercises as toExercises,
  fmtDate,
  fmtKg,
  fmtVol,
  previousFor,
  prs as toPrs,
  Session,
  sessionSets,
  sessionVolume,
  SetRow,
  weekStart,
  Workout,
} from "../training/workouts";
import { comma, count, LOCALE, tx, txErr } from "../lib/i18n";

type Tab = "overview" | "workouts" | "exercises" | "endurance" | "body";
const DAY = 86_400_000;

export function TrainingView() {
  const { strength: sessions, cardio, all, plan, notes, loaded } = useTraining();
  const planned = useTrainingStart((s) => s.entry);
  const [tab, setTab] = useState<Tab>("overview");
  const [selEx, setSelEx] = useState<string | null>(null);
  const [selSession, setSelSession] = useState<string | null>(null);
  const [selSport, setSelSport] = useState<string | null>(null);
  const [editing, setEditing] = useState<Workout | "new" | null>(null);
  /** kind of a new workout: the one entered last */
  const [kind, setKind] = useState<Workout["kind"] | null>(null);

  const logs = useMemo(() => bySport(cardio), [cardio]);
  const records = useMemo(() => cardioRecords(logs), [logs]);
  const exs = useMemo(() => toExercises(sessions), [sessions]);
  const prList = useMemo(() => toPrs(exs), [exs]);

  useEffect(() => {
    if (!planned) return;
    setKind(null);
    setEditing("new");
  }, [planned]);
  const close = () => {
    setEditing(null);
    useTrainingStart.setState({ entry: null });
  };

  if (!loaded) return <div className="view">{tx("Lade …")}</div>;
  // One day of a table with many is changed in the note itself.
  const edit = (s: Workout) => (s.dated ? openAt(s.path, s.start, { pane: "other" }) : setEditing(s));

  const openSession = (s: Workout) => {
    setSelSession(s.id);
    setTab("workouts");
  };
  const openExercise = (name: string) => {
    setSelEx(name);
    setTab("exercises");
  };

  const openSport = (id: string) => {
    setSelSport(id);
    setTab("endurance");
  };
  const newKind = kind ?? (planned ? (isCardioTitle(planned.title) ? "cardio" : "strength") : undefined) ?? (tab === "endurance" ? "cardio" : tab === "exercises" ? "strength" : undefined) ?? all[all.length - 1]?.kind ?? "strength";
  const switcher = editing === "new" && (
    <div className="seg sm">
      {([["strength", tx("Kraft")], ["cardio", tx("Ausdauer")]] as const).map(([k, l]) => (
        <button key={k} className={newKind === k ? "on" : ""} onClick={() => setKind(k)}>
          {l}
        </button>
      ))}
    </div>
  );
  const sub = [all.length && tx`${all.length} Workouts`, exs.length && tx`${exs.length} Übungen`, logs.length && logs.map((l) => l.sport.name).slice(0, 3).join(", ")].filter(Boolean).join(" · ");

  return (
    <div className="view training-view">
      <ViewHeader title="Training" sub={sub || tx("Noch keine Workouts")}>
        <button className="btn" onClick={() => (setKind(null), setEditing("new"))}>
          <Plus size={15} /> {tx("Workout eintragen")}
        </button>
      </ViewHeader>

      {!all.length && !plan.length && tab !== "body" ? (
        <div className="hint-box">
          <Dumbbell size={18} />
          <div>
            {tx("Noch keine Trainingsdaten. Klick auf")} <b>{tx("Workout eintragen")}</b> {tx("– Prism legt die Tabelle in der Tagesnotiz an. Du kannst auch einen")}{" "}
            <button className="link-btn" onClick={() => setTab("body")}>
              {tx("Verlauf für Gewicht und Schlaf")}
            </button>{" "}
            {tx("führen oder Tabellen selbst schreiben:")} <b>{tx("Übung")}</b> {tx("und")} <b>{tx("Gewicht")}</b> {tx("für Kraft,")} <b>Sport</b>, <b>{tx("Strecke")}</b> {tx("oder")} <b>{tx("Bahnen")}</b> {tx("und")} <b>{tx("Dauer")}</b> {tx("für Ausdauer.")}
          </div>
        </div>
      ) : (
        <>
          <div className="seg">
            {(
              [
                ["overview", tx("Übersicht")],
                ["workouts", "Workouts"],
                ["exercises", tx("Kraftübungen")],
                ["endurance", tx("Ausdauer")],
                ["body", tx("Körper")],
              ] as [Tab, string][]
            ).map(([k, l]) => (
              <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </div>
          <div className="fade-in" key={tab}>
            {tab === "body" && <Body notes={notes} />}
            {tab === "overview" && <Week all={all} plan={plan} />}
            {tab === "overview" && !!all.length && <Overview all={all} prs={prList} records={records} onSession={openSession} onExercise={openExercise} onSport={openSport} />}
            {tab === "workouts" && (
              <Workouts all={all} sessions={sessions} cardio={cardio} selected={selSession} onSelect={setSelSession} onEdit={edit} onExercise={openExercise} onSport={openSport} />
            )}
            {tab === "endurance" && <Endurance logs={logs} selected={selSport} onSelect={setSelSport} onSession={openSession} onNew={() => (setKind("cardio"), setEditing("new"))} />}
            {tab === "exercises" && <Exercises list={exs} selected={selEx} onSelect={setSelEx} onSession={openSession} />}
          </div>
        </>
      )}
      {editing &&
        (editing === "new" ? newKind : editing.kind) === "cardio" && (
          <CardioForm session={editing === "new" ? null : (editing as CardioSession)} sessions={cardio} preset={planned?.title} switcher={switcher} onClose={close} />
        )}
      {editing && (editing === "new" ? newKind : editing.kind) === "strength" && (
        <WorkoutEditor
          key={editing === "new" ? "new" : editing.id}
          session={editing === "new" ? null : (editing as Session)}
          sessions={sessions}
          known={exs.map((e) => e.name)}
          preset={planned?.items}
          switcher={switcher}
          onClose={close}
          onOpen={(s) => setEditing(s)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- overview

const short = (n: number) => n.toLocaleString(LOCALE, { maximumFractionDigits: 1 });
const isCardio = (w: Workout): w is CardioSession => w.kind === "cardio";
const minutes = (list: Workout[]) => sum(list, (w) => (isCardio(w) ? sum(w.rows, (a) => a.min) : 0));
const kilometres = (list: Workout[]) => sum(list, (w) => (isCardio(w) ? sum(w.rows, (a) => a.km) : 0));
const tonnage = (list: Workout[]) => sum(list, (w) => (isCardio(w) ? 0 : sessionVolume(w)));
const names = (w: Workout) => (isCardio(w) ? w.rows.map((a) => a.name) : w.rows.map((r) => r.ex));
const summary = (w: Workout) => (isCardio(w) ? w.rows.map(describe).join(", ") : tx`${sessionSets(w)} Sätze · ${fmtVol(sessionVolume(w))}`);

function Overview({
  all,
  prs,
  records,
  onSession,
  onExercise,
  onSport,
}: {
  all: Workout[];
  prs: ReturnType<typeof toPrs>;
  records: CardioRecord[];
  onSession(s: Workout): void;
  onExercise(name: string): void;
  onSport(id: string): void;
}) {
  const today = isoDate(new Date());
  const since = (days: number) => isoDate(new Date(Date.now() - days * DAY));
  const last30 = all.filter((s) => s.date > since(30));
  const weekOf = (d: Date) => all.filter((s) => weekStart(s.date).getTime() === d.getTime());
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const start = weekStart(today);
    start.setDate(start.getDate() - (11 - i) * 7);
    const list = weekOf(start);
    return { start, n: list.length, vol: tonnage(list), min: minutes(list), km: kilometres(list) };
  });
  const thisWeek = weeks[weeks.length - 1];
  const active = new Set(all.map((s) => weekStart(s.date).getTime()));
  const row = streak((back) => {
    const start = weekStart(today);
    start.setDate(start.getDate() - back * 7);
    return active.has(start.getTime());
  });
  // Whole weeks only: the current one would pull the average down until Sunday.
  const whole = weeks.slice(-9, -1).filter((w) => w.start >= weekStart(all[0].date));
  const avg = whole.length ? sum(whole, (w) => w.n) / whole.length : thisWeek.n;
  const recent = [...all].reverse().slice(0, 6);
  const strength = all.some((w) => !isCardio(w));
  const cardio = all.some(isCardio);
  const [shown, setShown] = useState<"vol" | "min" | null>(null);
  const metric = shown ?? (strength ? "vol" : "min");

  const best = [
    ...prs.map((p) => ({ date: p.date, name: p.name, value: `${fmtKg(p.weight)} kg`, extra: `+${fmtKg(p.weight - p.prev)}`, open: () => onExercise(p.name) })),
    ...records.map((r) => ({ date: r.date, name: `${r.sport.name}: ${r.what}`, value: r.value, extra: "", open: () => onSport(r.sport.id) })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <div className="stat-row">
        <Stat label={tx("Diese Woche")} value={thisWeek.n} hint={tx("Workouts seit Montag, Kraft und Ausdauer")} />
        <Stat label={tx("Ø pro Woche")} value={comma(avg.toFixed(1))} hint={tx("Letzte 8 volle Wochen")} />
        <Stat label={tx("Wochen in Folge")} value={row} hint={tx("Mit mindestens einem Workout")} />
        {strength && <Stat label={tx("Volumen 30 Tage")} value={fmtVol(tonnage(last30))} hint={tx("Sätze × Wdh × Gewicht")} />}
        {cardio && <Stat label={tx("Ausdauer 30 Tage")} value={fmtTime(minutes(last30))} hint={tx`Diese Woche ${fmtTime(thisWeek.min)}`} />}
        {cardio && <Stat label={tx("Strecke 30 Tage")} value={fmtDist(kilometres(last30))} hint={tx`Diese Woche ${fmtDist(thisWeek.km)}`} />}
      </div>

      <div className="learn-charts">
        <div>
          <div className="view-h-row">
            <h3 className="view-h">{metric === "vol" ? tx("Kraftvolumen pro Woche in Tonnen") : tx("Ausdauer pro Woche in Stunden")}</h3>
            {strength && cardio && (
              <div className="seg sm">
                <button className={metric === "vol" ? "on" : ""} onClick={() => setShown("vol")}>
                  {tx("Kraft")}
                </button>
                <button className={metric === "min" ? "on" : ""} onClick={() => setShown("min")}>
                  {tx("Ausdauer")}
                </button>
              </div>
            )}
          </div>
          <Bars
            bars={weeks.map((w, i) => ({
              label: w.start.toLocaleDateString(LOCALE, { day: "numeric", month: "numeric" }),
              v: w[metric],
              text: metric === "vol" ? short(w.vol / 1000) : short(w.min / 60),
              title: tx`Woche ab ${w.start.toLocaleDateString(LOCALE, { day: "numeric", month: "short" })}: ${metric === "vol" ? fmtVol(w.vol) : `${fmtTime(w.min)}, ${fmtDist(w.km)}`} (${count(w.n, "Workout", "Workouts")} insgesamt)`,
              open: i === weeks.length - 1,
            }))}
          />
        </div>
        <div>
          <h3 className="view-h">{tx("Neue Bestleistungen")}</h3>
          {!best.length ? (
            <p className="text-sm text-[var(--fg-muted)]">{tx("Sobald du mehr Gewicht schaffst, weiter oder schneller unterwegs bist als je zuvor, taucht es hier auf.")}</p>
          ) : (
            <div className="pr-list">
              {best.slice(0, 6).map((p, i) => (
                <button key={i} className="pr-row" onClick={p.open}>
                  <Trophy size={14} className="text-amber-500" />
                  <span className="truncate">{p.name}</span>
                  <span className="pr-w">
                    {p.value} {p.extra && <span className="up">{p.extra}</span>}
                  </span>
                  <span className="pr-d">{fmtDate(p.date, { day: "numeric", month: "short" })}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <h3 className="view-h">{tx("Letzte Workouts")}</h3>
      <div className="session-cards">
        {recent.map((s) => (
          <button key={s.id} className="session-card" onClick={() => onSession(s)}>
            <div className="sc-date">
              <KindIcon w={s} /> {fmtDate(s.date, { weekday: "long", day: "numeric", month: "long" })}
            </div>
            <div className="sc-ex">{names(s).join(" · ")}</div>
            <div className="sc-meta">
              {summary(s)}
              {s.feel != null ? tx` · Gefühl ${s.feel}/10` : ""}
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

const KindIcon = ({ w }: { w: Workout }) => (isCardio(w) ? <SportIcon id={w.rows[0].sport.id} size={14} /> : <Dumbbell size={14} />);


// ---------------------------------------------------------------- single workouts

function Workouts({
  all,
  sessions,
  cardio,
  selected,
  onSelect,
  onEdit,
  onExercise,
  onSport,
}: {
  all: Workout[];
  sessions: Session[];
  cardio: CardioSession[];
  selected: string | null;
  onSelect(id: string): void;
  onEdit(s: Workout): void;
  onExercise(name: string): void;
  onSport(id: string): void;
}) {
  const list = [...all].reverse();
  const cur = list.find((s) => s.id === selected) ?? list[0];
  // Group by month for the list
  const months = new Map<string, Workout[]>();
  for (const s of list) {
    const m = fmtDate(s.date, { month: "long", year: "numeric" });
    months.set(m, [...(months.get(m) ?? []), s]);
  }
  return (
    <div className="training">
      <div className="ex-list">
        {[...months.entries()].map(([m, ss]) => (
          <div key={m}>
            <div className="ex-month">{m}</div>
            {ss.map((s) => (
              <button key={s.id} className={`ex-row two ${cur === s ? "on" : ""}`} onClick={() => onSelect(s.id)}>
                <span className="truncate">
                  <b className="sport-name">
                    <KindIcon w={s} /> {fmtDate(s.date)}
                  </b>
                  <span className="ex-sub">{names(s).join(", ")}</span>
                </span>
                <span className="ex-val">{isCardio(s) ? (kilometres([s]) ? fmtDist(kilometres([s]), s.rows[0].sport) : fmtTime(minutes([s]))) : fmtVol(sessionVolume(s))}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
      {cur &&
        (isCardio(cur) ? (
          <CardioDetail session={cur} sessions={cardio} onEdit={onEdit} onSport={onSport} />
        ) : (
          <SessionDetail session={cur} sessions={sessions} onEdit={onEdit} onExercise={onExercise} />
        ))}
    </div>
  );
}

function SessionDetail({
  session: s,
  sessions,
  onEdit,
  onExercise,
}: {
  session: Session;
  sessions: Session[];
  onEdit(s: Session): void;
  onExercise(name: string): void;
}) {
  return (
    <div className="ex-chart session-detail">
      <div className="flex flex-wrap items-baseline gap-3">
        <h3 className="text-lg font-semibold">{fmtDate(s.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h3>
        <span className="text-sm text-[var(--fg-muted)]">
          {s.rows.length} {tx("Übungen ·")} {sessionSets(s)} {tx("Sätze ·")} {fmtVol(sessionVolume(s))}
          {s.feel != null ? tx` · Gefühl ${s.feel}/10` : ""}
        </span>
        <div className="ml-auto flex gap-1.5">
          <button className="btn sm" onClick={() => onEdit(s)}>
            <Pencil size={13} /> {tx("Bearbeiten")}
          </button>
          <button className="btn-ghost sm" onClick={() => openAt(s.path, s.start)} title={s.path}>
            <FileText size={13} /> {stem(s.path)}
          </button>
        </div>
      </div>
      <table className="wo-table">
        <thead>
          <tr>
            <th>{tx("Übung")}</th>
            <th>{tx("Sätze × Wdh")}</th>
            <th>{tx("Gewicht")}</th>
            <th>{tx("vs. letztes Mal")}</th>
            <th>{tx("1RM (geschätzt)")}</th>
          </tr>
        </thead>
        <tbody>
          {s.rows.map((r, i) => {
            const prev = previousFor(sessions, s, r.ex);
            const d = prev?.weight != null && r.weight != null ? r.weight - prev.weight : null;
            const e = e1rm(r);
            return (
              <tr key={i}>
                <td>
                  <button className="link-btn" onClick={() => onExercise(r.ex)}>
                    {r.ex}
                  </button>
                  {r.note && <div className="wo-note">{r.note}</div>}
                </td>
                <td>
                  {r.sets ?? 1} × {r.reps ?? "–"}
                </td>
                <td>{r.weight != null ? `${fmtKg(r.weight)} kg` : "–"}</td>
                <td>
                  {d === null ? (
                    <span className="text-[var(--fg-muted)]">{prev ? "–" : tx("neu")}</span>
                  ) : d > 0 ? (
                    <span className="up">
                      <ArrowUp size={12} /> {fmtKg(d)} kg
                    </span>
                  ) : d < 0 ? (
                    <span className="down">
                      <ArrowDown size={12} /> {fmtKg(-d)} kg
                    </span>
                  ) : (
                    <span className="text-[var(--fg-muted)]">
                      <Minus size={12} className="inline" /> {tx("gleich")}
                    </span>
                  )}
                </td>
                <td>{e != null ? `${fmtKg(e)} kg` : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- exercises

type Metric = "weight" | "e1rm" | "volume";

function Exercises({
  list,
  selected,
  onSelect,
  onSession,
}: {
  list: Exercise[];
  selected: string | null;
  onSelect(n: string): void;
  onSession(s: Session): void;
}) {
  const [metric, setMetric] = useState<Metric>("weight");
  const [q, setQ] = useState("");
  const cur = list.find((e) => e.name.toLowerCase() === (selected ?? "").toLowerCase()) ?? list[0];
  const shown = list.filter((e) => !q || e.name.toLowerCase().includes(q.toLowerCase()));
  const val = (p: Exercise["points"][number]) => (metric === "weight" ? p.weight : metric === "e1rm" ? p.e1rm : p.volume);
  return (
    <div className="training">
      <div className="ex-list">
        <input className="view-input w-full mb-1" placeholder={tx("Übung suchen …")} value={q} onChange={(e) => setQ(e.target.value)} />
        {shown.map((e) => {
          const last = e.points[e.points.length - 1];
          const isPr = last.weight != null && last.weight >= (e.best ?? 0) && e.points.length > 1;
          return (
            <button key={e.key} className={`ex-row ${cur === e ? "on" : ""}`} onClick={() => onSelect(e.name)}>
              <span className="truncate">{e.name}</span>
              <span className="ex-val">
                {last.weight != null ? `${fmtKg(last.weight)} kg` : tx`${last.reps ?? ""} Wdh`}
                {isPr ? " 🏆" : ""}
              </span>
              <Spark points={e.points.map((p) => p.weight ?? p.reps ?? 0)} />
            </button>
          );
        })}
      </div>
      {cur && (
        <div className="ex-chart">
          <div className="flex flex-wrap items-baseline gap-3">
            <h3 className="text-lg font-semibold">{cur.name}</h3>
            <span className="text-sm text-[var(--fg-muted)]">
              {cur.points.length} {tx("Einheiten · Bestwert")} {fmtKg(cur.best)} kg · 1RM ≈ {fmtKg(cur.bestE1rm)} kg
            </span>
            <div className="seg sm ml-auto">
              {(
                [
                  ["weight", tx("Gewicht")],
                  ["e1rm", "1RM"],
                  ["volume", tx("Volumen")],
                ] as [Metric, string][]
              ).map(([k, l]) => (
                <button key={k} className={metric === k ? "on" : ""} onClick={() => setMetric(k)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <LineChart
            points={cur.points.filter((p) => val(p) != null).map((p) => ({ date: p.date, v: val(p)!, p }))}
            format={(v) => `${fmtKg(v)} kg`}
            daily={metric === "volume" ? "sum" : "max"}
            zero={metric === "volume"}
            onClick={(p) => onSession(p.p.session)}
            label={(p) => `${fmtDate(p.date)}: ${p.p.sets ?? 1} × ${p.p.reps ?? "–"} × ${fmtKg(p.p.weight)} kg`}
          />
          <table className="wo-table">
            <thead>
              <tr>
                <th>{tx("Datum")}</th>
                <th>{tx("Bester Satz")}</th>
                <th>{tx("Sätze")}</th>
                <th>{tx("Volumen")}</th>
                <th>1RM</th>
              </tr>
            </thead>
            <tbody>
              {[...cur.points].reverse().map((p, i) => (
                <tr key={i} className="clickable" onClick={() => onSession(p.session)}>
                  <td>{fmtDate(p.date)}</td>
                  <td>
                    {p.reps ?? "–"} × {fmtKg(p.weight)} kg {p.weight != null && p.weight === cur.best ? "🏆" : ""}
                  </td>
                  <td>{p.sets ?? "–"}</td>
                  <td>{fmtVol(p.volume)}</td>
                  <td>{fmtKg(p.e1rm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- entering / editing a workout

interface Draft {
  ex: string;
  sets: string;
  reps: string;
  weight: string;
  note: string;
}

const toDraft = (r: SetRow): Draft => ({
  ex: r.ex,
  sets: r.sets != null ? String(r.sets) : "",
  reps: r.reps != null ? String(r.reps) : "",
  weight: r.weight != null ? fmtKg(r.weight) : "",
  note: r.note,
});
const empty = (): Draft => ({ ex: "", sets: "", reps: "", weight: "", note: "" });

function WorkoutEditor({
  session,
  sessions,
  known,
  preset,
  switcher,
  onClose,
  onOpen,
}: {
  session: Session | null;
  sessions: Session[];
  known: string[];
  /** exercises from the weekly plan */
  preset?: string[];
  switcher?: React.ReactNode;
  onClose(): void;
  onOpen(s: Session): void;
}) {
  const [date, setDate] = useState(session?.date ?? isoDate(new Date()));
  const [rows, setRows] = useState<Draft[]>(() => {
    if (session) return session.rows.map(toDraft);
    // Planned exercises start with the values from last time.
    const from = (ex: string) => [...sessions].reverse().flatMap((s) => s.rows).find((r) => r.ex.trim().toLowerCase() === ex.toLowerCase());
    return preset?.length ? preset.map((ex) => ({ ...empty(), ...(from(ex) ? { ...toDraft(from(ex)!), note: "" } : {}), ex })) : [empty()];
  });
  const [feel, setFeel] = useState(session?.feel != null ? String(session.feel) : "");
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const last = sessions[sessions.length - 1];
  const existing = !session ? sessions.find((s) => s.date === date && s.path === `Daily/${date}.md`) : null;

  const lastFor = (ex: string) => {
    const k = ex.trim().toLowerCase();
    for (let i = sessions.length - 1; i >= 0; i--) {
      if (session && sessions[i] === session) continue;
      const r = sessions[i].rows.find((x) => x.ex.trim().toLowerCase() === k);
      if (r) return r;
    }
    return null;
  };

  const set = (i: number, patch: Partial<Draft>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) =>
    setRows((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const out = [...rs];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    });

  const save = async () => {
    const clean = rows.filter((r) => r.ex.trim());
    if (!clean.length) return onClose();
    setBusy(true);
    const withNote = clean.some((r) => r.note.trim());
    const head = [tx("Übung"), tx("Sätze"), tx("Wdh"), tx("Gewicht"), ...(withNote ? [tx("Notiz")] : [])];
    const table = serializeTable({
      head,
      align: head.map((_, i) => (i > 0 && i < 4 ? "r" : "")) as ("" | "l" | "r" | "c")[],
      rows: clean.map((r) => [r.ex.trim(), r.sets.trim(), r.reps.trim(), r.weight.trim(), ...(withNote ? [r.note.trim()] : [])]),
    });
    try {
      await saveWorkout({ old: session, date, title: "Workout", table, feel });
      onClose();
    } catch (e) {
      useStore.getState().notify(txErr(e));
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal wo-editor"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && e.metaKey) void save();
        }}
      >
        <div className="modal-head">
          <h2>{session ? tx("Workout bearbeiten") : tx("Workout eintragen")}</h2>
          {switcher}
          <button className="icon-btn" onClick={onClose} aria-label={tx("Schließen")}>
            <X size={16} />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="field">
            {tx("Datum")}
            <input type="date" value={date} disabled={!!session} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            {tx("Gefühl")}
            <input className="w-16" inputMode="decimal" placeholder="–" value={feel} onChange={(e) => setFeel(e.target.value)} />
            <span className="text-[var(--fg-muted)]">/10</span>
          </label>
          {!session && last && (
            <button className="btn-ghost sm ml-auto" onClick={() => setRows(last.rows.map(toDraft))} title={tx`Übungen vom ${fmtDate(last.date)}`}>
              <Copy size={13} /> {tx("Letztes Workout übernehmen")}
            </button>
          )}
        </div>
        {existing && (
          <div className="wo-hint">
            {tx("Für diesen Tag gibt es schon ein Workout.")}{" "}
            <button className="link-btn" onClick={() => onOpen(existing)}>
              {tx("Das bearbeiten")}
            </button>{" "}
            {tx("oder ein zweites anlegen.")}
          </div>
        )}
        <datalist id="wo-known">
          {known.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
        <div className="wo-grid">
          <div className="wo-h">{tx("Übung")}</div>
          <div className="wo-h">{tx("Sätze")}</div>
          <div className="wo-h">{tx("Wdh")}</div>
          <div className="wo-h">kg</div>
          <div className="wo-h">{tx("Notiz")}</div>
          <div />
          {rows.map((r, i) => {
            const prev = r.ex.trim() ? lastFor(r.ex) : null;
            return (
              <div key={i} className="wo-row">
                <input
                  ref={i === 0 ? first : undefined}
                  list="wo-known"
                  placeholder={tx("z.B. Bankdrücken")}
                  value={r.ex}
                  onChange={(e) => set(i, { ex: e.target.value })}
                  onBlur={() => {
                    // Prefill from last time, so you only change what changed.
                    if (prev && !r.sets && !r.reps && !r.weight) set(i, { sets: prev.sets != null ? String(prev.sets) : "", reps: prev.reps != null ? String(prev.reps) : "", weight: prev.weight != null ? fmtKg(prev.weight) : "" });
                  }}
                />
                <input inputMode="numeric" placeholder={prev?.sets != null ? String(prev.sets) : "3"} value={r.sets} onChange={(e) => set(i, { sets: e.target.value })} />
                <input inputMode="numeric" placeholder={prev?.reps != null ? String(prev.reps) : "8"} value={r.reps} onChange={(e) => set(i, { reps: e.target.value })} />
                <div className="wo-kg">
                  <button tabIndex={-1} onClick={() => set(i, { weight: fmtKg(Math.max(0, (Number(r.weight.replace(",", ".")) || 0) - 2.5)) })}>
                    −
                  </button>
                  <input inputMode="decimal" placeholder={prev?.weight != null ? fmtKg(prev.weight) : "0"} value={r.weight} onChange={(e) => set(i, { weight: e.target.value })} />
                  <button tabIndex={-1} onClick={() => set(i, { weight: fmtKg((Number(r.weight.replace(",", ".")) || prev?.weight || 0) + 2.5) })}>
                    +
                  </button>
                </div>
                <input
                  placeholder=""
                  value={r.note}
                  onChange={(e) => set(i, { note: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.metaKey && i === rows.length - 1) {
                      e.preventDefault();
                      setRows((rs) => [...rs, empty()]);
                      setTimeout(() => (document.querySelectorAll<HTMLInputElement>(".wo-row input[list]")[rows.length] ?? null)?.focus(), 0);
                    }
                  }}
                />
                <div className="wo-actions">
                  <button tabIndex={-1} title={tx("Nach oben")} onClick={() => move(i, -1)}>
                    <ArrowUp size={12} />
                  </button>
                  <button tabIndex={-1} title={tx("Nach unten")} onClick={() => move(i, 1)}>
                    <ArrowDown size={12} />
                  </button>
                  <button tabIndex={-1} title={tx("Entfernen")} onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [empty()]))}>
                    <Trash2 size={12} />
                  </button>
                </div>
                {prev && (
                  <div className="wo-prev">
                    {tx("Letztes Mal:")} {prev.sets ?? 1} × {prev.reps ?? "–"} × {fmtKg(prev.weight)} kg
                    {r.weight && prev.weight != null && Number(r.weight.replace(",", ".")) > prev.weight ? <span className="up"> {tx("· neuer Bestwert? 💪")}</span> : ""}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <button className="btn-ghost sm" onClick={() => setRows((rs) => [...rs, empty()])}>
          <Plus size={13} /> {tx("Übung hinzufügen")}
        </button>
        <div className="modal-foot">
          <span className="text-xs text-[var(--fg-muted)]">
            {tx("Wird als Tabelle in")} {session ? stem(session.path) : tx`der Tagesnotiz vom ${fmtDate(date)}`} {tx("gespeichert · ⌘↵ speichert")}
          </span>
          <button className="btn-ghost" onClick={onClose}>
            {tx("Abbrechen")}
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>
            {tx("Speichern")}
          </button>
        </div>
      </div>
    </div>
  );
}
