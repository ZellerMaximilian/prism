import { useEffect, useState } from "react";
import { Check, Pencil, Plus, Target, X } from "lucide-react";
import { isoDate } from "../../lib/noteEdit";
import { useStore } from "../../store";
import { SPORTS, sportOf } from "../../training/cardio";
import { fmtGoal, Goal, goalTitle, goalValue, GOAL_WHAT, unitsFor, useGoals } from "../../training/goals";
import { DAYS, isCardioTitle, isDone, PlanEntry, savePlan, startPlanned, weekday } from "../../training/plan";
import { weekStart, Workout } from "../../training/workouts";
import { Modal } from "./Modal";
import { SportIcon } from "./SportIcon";
import { tx, txErr } from "../../lib/i18n";

const guard = (p: Promise<unknown>) => void p.catch((e) => useStore.getState().notify(txErr(e)));
export const PlanIcon = ({ title, size = 14 }: { title: string; size?: number }) => <SportIcon id={isCardioTitle(title) ? sportOf(title).id : "kraft"} size={size} />;

// ---------------------------------------------------------------- goals

export function GoalBars({ all }: { all: Workout[] }) {
  const goals = useGoals((s) => s.goals);
  const loaded = useGoals((s) => s.loaded);
  useEffect(() => {
    if (!loaded) void useGoals.getState().load();
  }, [loaded]);
  const today = isoDate(new Date());
  return (
    <>
      {goals.map((g) => {
        const v = goalValue(g, all, today);
        const part = Math.min(1, v / g.target);
        return (
          <div key={g.id} className={`goal ${part >= 1 ? "done" : ""}`}>
            <div>
              <span>{goalTitle(g)}</span>
              <span>
                {fmtGoal(g, v)} <em>{tx("von")} {fmtGoal(g, g.target)}</em> {part >= 1 && <Check size={13} strokeWidth={3} />}
              </span>
            </div>
            <div className="progress" role="progressbar" aria-valuenow={Math.round(part * 100)} aria-label={goalTitle(g)}>
              <div style={{ width: `${part * 100}%` }} />
            </div>
          </div>
        );
      })}
    </>
  );
}

const UNIT = { count: tx("Einheiten"), km: "km", min: tx("Minuten") };

function GoalDialog({ onClose }: { onClose(): void }) {
  const saved = useGoals((s) => s.goals);
  const fresh = (): Goal => ({ id: crypto.randomUUID(), what: "all", unit: "count", target: 3 });
  const [list, setList] = useState<Goal[]>(saved.length ? saved : [fresh()]);
  const set = (i: number, p: Partial<Goal>) => setList(list.map((g, j) => (j === i ? { ...g, ...p } : g)));
  const save = () => {
    guard(useGoals.getState().save(list.filter((g) => g.target > 0)));
    onClose();
  };
  return (
    <Modal
      title={tx("Wochenziele")}
      narrow
      onClose={onClose}
      onSave={save}
      foot={
        <>
          <span className="text-xs text-[var(--fg-muted)]">{tx("Gezählt wird von Montag bis Sonntag")}</span>
          <button className="btn" onClick={save}>
            {tx("Speichern")}
          </button>
        </>
      }
    >
      {list.map((g, i) => (
        <div key={g.id} className="goal-row">
          <input className="inp" type="number" min={1} aria-label={tx("Ziel")} value={g.target || ""} onChange={(e) => set(i, { target: Number(e.target.value) })} />
          <select className="inp" aria-label={tx("Einheit")} value={g.unit} onChange={(e) => set(i, { unit: e.target.value as Goal["unit"] })}>
            {unitsFor(g.what).map((u) => (
              <option key={u} value={u}>
                {UNIT[u]}
              </option>
            ))}
          </select>
          <select className="inp" aria-label={tx("Wovon")} value={g.what} onChange={(e) => set(i, { what: e.target.value, unit: unitsFor(e.target.value).includes(g.unit) ? g.unit : "count" })}>
            {GOAL_WHAT.map(([id, name]) => (
              <option key={id} value={id}>
                {id === "all" ? tx("egal was") : name}
              </option>
            ))}
          </select>
          <button className="icon-btn sm" title={tx("Ziel entfernen")} onClick={() => setList(list.filter((_, j) => j !== i))}>
            <X size={13} />
          </button>
        </div>
      ))}
      <button className="link-btn" onClick={() => setList([...list, { ...fresh(), what: "laufen", unit: "km", target: 10 }])}>
        <Plus size={12} /> {tx("Weiteres Ziel")}
      </button>
    </Modal>
  );
}

// ---------------------------------------------------------------- plan

function PlanDialog({ plan, onClose }: { plan: PlanEntry[]; onClose(): void }) {
  const [rows, setRows] = useState(() => (plan.length ? plan : [{ day: 0, title: "", items: [] }]).map((e) => ({ day: e.day, title: e.title, items: e.items.join(", ") })));
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const save = () => {
    const clean = (s: string) => s.replace(/\|/g, "/").trim();
    guard(savePlan(rows.filter((r) => r.title.trim()).map((r) => ({ day: r.day, title: clean(r.title), items: r.items.split(/[,;]/).map(clean).filter(Boolean) }))));
    onClose();
  };
  return (
    <Modal
      title={tx("Trainingsplan")}
      onClose={onClose}
      onSave={save}
      foot={
        <>
          <span className="text-xs text-[var(--fg-muted)]">{tx("Steht als Tabelle in „Training/Trainingsplan“")}</span>
          <button className="btn" onClick={save}>
            {tx("Speichern")}
          </button>
        </>
      }
    >
      <datalist id="plan-titles">
        {["Push", "Pull", tx("Beine"), tx("Oberkörper"), tx("Unterkörper"), tx("Ganzkörper"), ...SPORTS.map((s) => s.name), "Yoga"].map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <div className="plan-rows">
        {rows.map((r, i) => (
          <div key={i} className="plan-row">
            <select className="inp" aria-label={tx("Tag")} value={r.day} onChange={(e) => set(i, { day: Number(e.target.value) })}>
              {DAYS.map((d, k) => (
                <option key={d} value={k}>
                  {d}
                </option>
              ))}
            </select>
            <input className="inp" list="plan-titles" placeholder={tx("Push, Schwimmen …")} aria-label="Training" value={r.title} onChange={(e) => set(i, { title: e.target.value })} />
            <input
              className="inp"
              placeholder={isCardioTitle(r.title) ? "–" : tx("Übungen: Bankdrücken, Dips …")}
              disabled={isCardioTitle(r.title)}
              aria-label={tx("Übungen")}
              value={r.items}
              onChange={(e) => set(i, { items: e.target.value })}
            />
            <button className="icon-btn sm" title={tx("Entfernen")} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
      <button className="link-btn" onClick={() => setRows([...rows, { day: Math.min(6, (rows[rows.length - 1]?.day ?? -1) + 1), title: "", items: "" }])}>
        <Plus size={12} /> {tx("Weiterer Tag")}
      </button>
    </Modal>
  );
}

/** Plan and goals of the current week, on top of the overview. */
export function Week({ all, plan }: { all: Workout[]; plan: PlanEntry[] }) {
  const goals = useGoals((s) => s.goals);
  const [dialog, setDialog] = useState<"goals" | "plan" | null>(null);
  const today = isoDate(new Date());
  const start = weekStart(today);
  const days = DAYS.map((name, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const date = isoDate(d);
    const planned = plan.filter((e) => e.day === i);
    return { name, date, planned, extra: all.filter((w) => w.date === date).length > 0 && !planned.length };
  });
  return (
    <div className="week">
      <section className="week-card grow">
        <header>
          <h3>{tx("Diese Woche")}</h3>
          <button className="btn-ghost sm" onClick={() => setDialog("plan")}>
            {plan.length ? <Pencil size={12} /> : <Plus size={13} />} {tx("Trainingsplan")}
          </button>
        </header>
        <div className="week-days">
          {days.map((d) => (
            <div key={d.date} className={`week-day ${d.date === today ? "today" : ""} ${d.date < today ? "past" : ""}`}>
              <span>{d.name.slice(0, 2)}</span>
              {d.planned.map((e, i) => {
                const done = isDone(e, d.date, all);
                return (
                  <button key={i} className={done ? "done" : ""} title={done ? tx`${e.title}: erledigt` : tx`${e.title} eintragen`} onClick={() => !done && startPlanned(e)}>
                    {done ? <Check size={13} strokeWidth={3} /> : <PlanIcon title={e.title} size={13} />}
                    <span>{e.title}</span>
                  </button>
                );
              })}
              {d.extra && (
                <em title={tx("Trainiert, ohne dass etwas geplant war")}>
                  <Check size={13} strokeWidth={3} />
                </em>
              )}
            </div>
          ))}
        </div>
      </section>
      <section className="week-card">
        <header>
          <h3>{tx("Wochenziele")}</h3>
          <button className="btn-ghost sm" onClick={() => setDialog("goals")}>
            {goals.length ? <Pencil size={12} /> : <Plus size={13} />} {goals.length ? tx("Ändern") : tx("Ziel setzen")}
          </button>
        </header>
        {!goals.length && (
          <p className="week-empty">
            <Target size={14} /> {tx("z.B. 3 Workouts oder 10 km Laufen")}
          </p>
        )}
        <GoalBars all={all} />
      </section>
      {dialog === "goals" && <GoalDialog onClose={() => setDialog(null)} />}
      {dialog === "plan" && <PlanDialog plan={plan} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** What the plan says for a date and is not done yet. */
export const openPlan = (plan: PlanEntry[], all: Workout[], date: string) => plan.filter((e) => e.day === weekday(date) && !isDone(e, date, all));
