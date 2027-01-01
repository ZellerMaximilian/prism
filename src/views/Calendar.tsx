import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Dumbbell, GraduationCap, NotebookPen, Plus } from "lucide-react";
import { openDaily } from "../components/Sidebar";
import { useStore } from "../store";
import { addDays, dayKey } from "../lib/chart";
import { addTask, parseQuick, setDue, taskLabel } from "../lib/deadlines";
import { startDrag, useDrag, useDropTarget } from "../lib/pointerDrag";
import { stem } from "../lib/api";
import { Task } from "../lib/vaultData";
import { Exam, useLearnSettings } from "../learn/settings";
import { PlanEntry, startPlanned, weekday } from "../training/plan";
import { openPlan, PlanIcon } from "./training/Week";
import { useTraining } from "./training/useTraining";
import { Md, openAt, useVault, ViewHeader } from "./common";
import { LOCALE, tx } from "../lib/i18n";

interface Day {
  tasks: Task[];
  exams: Exam[];
  plan: PlanEntry[];
  trained: boolean;
  note: boolean;
}

const MAX = 3;
const noon = (iso: string) => new Date(iso + "T12:00:00");
const byTime = (a: Task, b: Task) => Number(a.done) - Number(b.done) || (a.time ?? "24").localeCompare(b.time ?? "24");

/** Six weeks with deadlines, exams, planned training and daily notes. Tasks can be dragged to another day. */
export function CalendarView() {
  const { tasks } = useVault();
  const { all, plan } = useTraining();
  const exams = useLearnSettings((s) => s.exams);
  const files = useStore((s) => s.files);
  const today = dayKey(Date.now());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [sel, setSel] = useState(today);
  const over = useDrag((s) => (s.item?.kind === "task" ? s.over : null));
  useEffect(() => {
    if (!useLearnSettings.getState().loaded) void useLearnSettings.getState().load();
  }, []);
  useDropTarget("day:*", {
    accept: (item) => item.kind === "task",
    drop: (item, _x, _y, key) => item.kind === "task" && item.task.due !== key.slice(4) && void setDue(item.task, key.slice(4), item.task.time),
  });

  const first = month + "-01";
  const start = addDays(first, -weekday(first));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const shown = days.slice(0, days[35].startsWith(month) ? 42 : 35);

  const at = useMemo(() => {
    const due = new Map<string, Task[]>();
    for (const t of tasks) if (t.due) due.set(t.due, [...(due.get(t.due) ?? []), t]);
    const trained = new Set(all.map((w) => w.date));
    const notes = new Set(files.filter((f) => f.path.startsWith("Daily/")).map((f) => stem(f.path)));
    return (d: string): Day => ({
      tasks: [...(due.get(d) ?? [])].sort(byTime),
      exams: exams.filter((e) => e.date === d),
      plan: d >= today ? openPlan(plan, all, d) : [],
      trained: trained.has(d),
      note: notes.has(d),
    });
  }, [tasks, all, plan, exams, files, today]);

  const go = (n: number) => {
    const d = noon(first);
    d.setMonth(d.getMonth() + n);
    setMonth(dayKey(d).slice(0, 7));
  };
  const pick = (d: string) => {
    setSel(d);
    if (!d.startsWith(month)) setMonth(d.slice(0, 7));
  };

  return (
    <div className="view calendar">
      <ViewHeader title={noon(first).toLocaleDateString(LOCALE, { month: "long", year: "numeric" })}>
        <button className="btn-ghost" onClick={() => pick(today)}>
          {tx("Heute")}
        </button>
        <button className="icon-btn" title={tx("Voriger Monat")} onClick={() => go(-1)}>
          <ChevronLeft size={17} />
        </button>
        <button className="icon-btn" title={tx("Nächster Monat")} onClick={() => go(1)}>
          <ChevronRight size={17} />
        </button>
      </ViewHeader>
      <div className="cal-grid">
        {days.slice(0, 7).map((d) => (
          <div key={d} className="cal-wd">
            {noon(d).toLocaleDateString(LOCALE, { weekday: "short" })}
          </div>
        ))}
        {shown.map((d) => {
          const c = at(d);
          const items = [
            ...c.exams.map((e) => (
              <span key={e.id} className="cal-item exam">
                <GraduationCap size={11} /> <span className="truncate">{e.name}</span>
              </span>
            )),
            ...c.tasks.map((t) => (
              <span
                key={`${t.path}:${t.line}`}
                className={`cal-item ${t.done ? "done" : d < today ? "late" : ""}`}
                title={taskLabel(t)}
                onPointerDown={(e) => !t.done && startDrag(e, { kind: "task", task: t, label: taskLabel(t) })}
              >
                {t.time && <b>{t.time}</b>} <span className="truncate">{taskLabel(t).replace(/#[\p{L}\d_/-]+/gu, "")}</span>
              </span>
            )),
            ...c.plan.map((p) => (
              <span key={p.title} className="cal-item plan">
                <PlanIcon title={p.title} size={11} /> <span className="truncate">{p.title}</span>
              </span>
            )),
          ];
          const cut = items.length > MAX ? MAX - 1 : MAX;
          return (
            <div
              key={d}
              data-drop={`day:${d}`}
              className={`cal-day ${d.startsWith(month) ? "" : "out"} ${d === today ? "today" : ""} ${d === sel ? "on" : ""} ${over === `day:${d}` ? "drop" : ""}`}
              onClick={() => setSel(d)}
              onDoubleClick={() => void openDaily(noon(d))}
            >
              <div className="cal-num">
                <span>{Number(d.slice(8))}</span>
                {c.trained && <Dumbbell size={11} aria-label={tx("Trainiert")} />}
                {c.note && <NotebookPen size={11} aria-label={tx("Tagesnotiz")} />}
              </div>
              {items.slice(0, cut)}
              {items.length > cut && <span className="cal-more">+{items.length - cut}</span>}
            </div>
          );
        })}
      </div>
      <DayPanel key={sel} date={sel} day={at(sel)} />
    </div>
  );
}

function DayPanel({ date, day }: { date: string; day: Day }) {
  const [text, setText] = useState("");
  const add = async () => {
    const p = parseQuick(text);
    if (!p.text) return;
    setText("");
    // A date typed into the text wins over the day that is open.
    const typed = p.date && !(p.time && p.date === dayKey(Date.now()));
    await addTask(p.text, typed ? p.date : date, p.time, null);
  };
  return (
    <section className="cal-panel">
      <div className="cal-panel-head">
        <h3>{noon(date).toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })}</h3>
        <button className="btn-ghost sm" onClick={() => void openDaily(noon(date))}>
          <NotebookPen size={13} /> {day.note ? tx("Tagesnotiz öffnen") : tx("Tagesnotiz anlegen")}
        </button>
      </div>
      {day.exams.map((e) => (
        <button key={e.id} className="cal-row" onClick={() => useStore.getState().openFile("prism:lernen")}>
          <GraduationCap size={14} /> <b>{e.name}</b> <em>{e.time}</em>
        </button>
      ))}
      {day.tasks.map((t) => (
        <button key={`${t.path}:${t.line}`} className={`cal-row ${t.done ? "done" : ""}`} onClick={() => openAt(t.path, t.line)}>
          <span className="cal-dot" /> <Md block={false} text={taskLabel(t)} /> <em>{[t.time, stem(t.path)].filter(Boolean).join(" · ")}</em>
        </button>
      ))}
      {day.plan.map((p) => (
        <button key={p.title} className="cal-row" onClick={() => (date === dayKey(Date.now()) ? startPlanned(p) : useStore.getState().openFile("prism:training"))}>
          <PlanIcon title={p.title} size={14} /> {p.title} <em>Training</em>
        </button>
      ))}
      <label className="cal-add">
        <Plus size={14} />
        <input value={text} placeholder={tx("Aufgabe für diesen Tag … z.B. „Blatt 5 14 Uhr“")} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void add()} />
      </label>
    </section>
  );
}
