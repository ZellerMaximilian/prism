import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellRing, CalendarClock, Check, CheckSquare, GraduationCap, Plus, X } from "lucide-react";
import { api, stem } from "../lib/api";
import { useStore } from "../store";
import { registry } from "../editor/registry";
import { refreshVaultData, Task } from "../lib/vaultData";
import { Md, openAt, useVault, ViewHeader } from "./common";
import { PlanEntry, startPlanned } from "../training/plan";
import { useTraining } from "./training/useTraining";
import { openPlan, PlanIcon } from "./training/Week";
import { addTask, dueAt, inbox, parseQuick, reminders, setDue, taskLabel } from "../lib/deadlines";
import { isoDate } from "../lib/noteEdit";
import { Exam, useLearnSettings } from "../learn/settings";
import { testNotification, useReminderPrefs } from "../lib/reminderService";
import { LOCALE, tx } from "../lib/i18n";

const DAY = 86_400_000;

/** Toggle `[ ]` ↔ `[x]` on a line, in the open editor if there is one, else in the file. */
async function toggleTask(t: Task) {
  const view = registry.get(t.path);
  if (view) {
    const line = view.state.doc.line(t.line + 1);
    const m = line.text.match(/\[([ xX])\]/);
    if (m && m.index !== undefined) {
      view.dispatch({ changes: { from: line.from + m.index + 1, to: line.from + m.index + 2, insert: t.done ? " " : "x" } });
      setTimeout(() => void refreshVaultData(), 50);
      return;
    }
  }
  const text = await api.readNote(t.path);
  const lines = text.split("\n");
  lines[t.line] = lines[t.line].replace(/\[([ xX])\]/, t.done ? "[ ]" : "[x]");
  await api.writeNote(t.path, lines.join("\n"));
  useStore.getState().bump();
  await refreshVaultData();
}

const KINDS = [
  { tag: tx("Hausaufgabe").toLowerCase(), label: tx("Hausaufgabe") },
  { tag: tx("Abgabe").toLowerCase(), label: tx("Abgabe") },
  { tag: tx("Arbeit").toLowerCase(), label: tx("Arbeit") },
  { tag: tx("Lernen").toLowerCase(), label: tx("Lernen") },
  { tag: tx("Privat").toLowerCase(), label: tx("Privat") },
];

type Item = { kind: "task"; t: Task; at: number | null } | { kind: "exam"; e: Exam; at: number } | { kind: "training"; p: PlanEntry; date: string; at: number };

/** "in 3 Std", "morgen 14:00", "seit 2 T" … */
function countdown(at: number, hasTime: boolean, now = Date.now()) {
  const d = at - now;
  const today = new Date(now);
  today.setHours(12, 0, 0, 0);
  const day = new Date(at);
  day.setHours(12, 0, 0, 0);
  const days = Math.round((day.getTime() - today.getTime()) / DAY);
  const time = hasTime ? new Date(at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }) : "";
  if (d < 0) {
    if (days === 0) return hasTime ? tx`seit ${time}` : tx("heute");
    return tx`seit ${-days} T`;
  }
  if (hasTime && d < 3 * 3_600_000) return `in ${d < 3_600_000 ? Math.max(1, Math.round(d / 60_000)) + tx(" Min") : Math.round(d / 3_600_000) + tx(" Std")}`;
  if (days === 0) return hasTime ? tx`heute ${time}` : tx("heute");
  if (days === 1) return tx`morgen${time ? " " + time : ""}`;
  if (days < 7) return `${new Date(at).toLocaleDateString(LOCALE, { weekday: "long" })}${time ? " " + time : ""}`;
  return tx`${new Date(at).toLocaleDateString(LOCALE, { day: "numeric", month: "short" })}${time ? " " + time : ""} · in ${days} T`;
}

export function TasksView() {
  const { tasks, loaded } = useVault();
  const { plan, all } = useTraining();
  const exams = useLearnSettings((s) => s.exams);
  const learnLoaded = useLearnSettings((s) => s.loaded);
  const prefs = useReminderPrefs((s) => s.prefs);
  useEffect(() => {
    if (!learnLoaded) void useLearnSettings.getState().load();
    if (!useReminderPrefs.getState().loaded) void useReminderPrefs.getState().load();
  }, [learnLoaded]);
  const [showDone, setShowDone] = useState(false);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [bells, setBells] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const today = isoDate(new Date(now));
  const tomorrow = isoDate(new Date(now + DAY));
  const week = isoDate(new Date(now + 7 * DAY));
  const remindSet = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of reminders(tasks, [], prefs)) if (r.task && r.at > now) m.set(`${r.task.path}:${r.task.line}`, Math.min(m.get(`${r.task.path}:${r.task.line}`) ?? Infinity, r.at));
    return m;
  }, [tasks, prefs, now]);

  const groups = useMemo(() => {
    const ql = q.toLowerCase();
    const items: Item[] = [
      ...tasks
        .filter((t) => (showDone || !t.done) && (!q || (t.text + t.path).toLowerCase().includes(ql)) && (!kind || t.tags.includes(kind)))
        .map((t): Item => ({ kind: "task", t, at: t.due ? dueAt(t.due, t.time) : null })),
      ...(kind && kind !== "klausur" ? [] : exams)
        .filter((e) => e.date >= today && (!q || e.name.toLowerCase().includes(ql)))
        .map((e): Item => ({ kind: "exam", e, at: dueAt(e.date, e.time ?? null) })),
    ];
    // The weekly plan only looks as far as tomorrow, otherwise it would fill the list.
    if (!kind || kind === "training")
      for (const date of [today, tomorrow])
        for (const p of openPlan(plan, all, date)) if (!q || p.title.toLowerCase().includes(ql)) items.push({ kind: "training", p, date, at: new Date(date + "T23:59:00").getTime() });
    const dateOf = (i: Item) => (i.kind === "exam" ? i.e.date : i.kind === "training" ? i.date : i.t.due);
    const open = (i: Item) => i.kind !== "task" || !i.t.done;
    const g: [string, Item[]][] = [
      [tx("Überfällig"), items.filter((i) => open(i) && i.at != null && (dateOf(i)! < today || (i.kind === "task" && i.t.time && i.at < now)))],
      [tx("Heute"), items.filter((i) => open(i) && dateOf(i) === today && !(i.kind === "task" && i.t.time && i.at! < now))],
      [tx("Morgen"), items.filter((i) => open(i) && dateOf(i) === tomorrow)],
      [tx("Diese Woche"), items.filter((i) => open(i) && dateOf(i) && dateOf(i)! > tomorrow && dateOf(i)! <= week)],
      [tx("Später"), items.filter((i) => open(i) && dateOf(i) && dateOf(i)! > week)],
      [tx("Ohne Datum"), items.filter((i) => open(i) && !dateOf(i))],
      [tx("Erledigt"), items.filter((i) => !open(i))],
    ];
    for (const [, l] of g) l.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
    return g.filter(([, l]) => l.length);
  }, [tasks, exams, plan, all, showDone, q, kind, today, tomorrow, week, now]);

  if (!loaded) return <div className="view">{tx("Lade Aufgaben …")}</div>;
  const openCount = tasks.filter((t) => !t.done).length;
  const late = groups.find(([n]) => n === tx("Überfällig"))?.[1].length ?? 0;

  return (
    <div className="view">
      <ViewHeader title={tx("Aufgaben")} sub={tx`${openCount} offen${late ? tx` · ${late} überfällig` : ""} · aus allen Notizen`}>
        <input className="view-input" autoCorrect="off" spellCheck={false} placeholder={tx("Filtern …")} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-ghost" title={tx("Erinnerungen einstellen")} onClick={() => setBells(true)}>
          <Bell size={15} />
        </button>
      </ViewHeader>

      <QuickAdd />

      <div className="chip-row">
        <button className={`chip ${!kind ? "on" : ""}`} onClick={() => setKind(null)}>
          {tx("Alle")}
        </button>
        {[...KINDS, { tag: "klausur", label: tx("Klausur") }, ...(plan.length ? [{ tag: "training", label: "Training" }] : [])].map((k) => (
          <button key={k.tag} className={`chip ${kind === k.tag ? "on" : ""}`} onClick={() => setKind(kind === k.tag ? null : k.tag)}>
            {k.label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-[var(--fg-muted)]">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> {tx("Erledigte")}
        </label>
      </div>

      {!groups.length && (
        <div className="hint-box">
          <CheckSquare size={18} />
          <div>
            {tx("Nichts offen 🎉 Neue Aufgaben oben eintippen – z.B. „Übungsblatt 5 bis Freitag 14 Uhr“. In Notizen geht auch")}{" "}
            <code>- [ ] Text 📅 {today} 14:00</code>.
          </div>
        </div>
      )}
      {groups.map(([name, list]) => (
        <section key={name} className="task-group">
          <h3 className={`view-h ${name === tx("Überfällig") ? "text-[var(--pdf)]" : ""}`}>
            {name} <span className="text-[var(--fg-muted)]">{list.length}</span>
          </h3>
          {list.map((i) =>
            i.kind === "training" ? (
              <div key={`training:${i.date}:${i.p.title}`} className="task-row exam">
                <span className="task-box">
                  <PlanIcon title={i.p.title} size={16} />
                </span>
                <span className="task-text">
                  <b>Training:</b> {i.p.title}
                </span>
                <button className="task-src" onClick={() => startPlanned(i.p)}>
                  {tx("Eintragen")}
                </button>
              </div>
            ) : i.kind === "exam" ? (
              <div key={`exam:${i.e.id}`} className="task-row exam">
                <span className="task-box">
                  <GraduationCap size={16} />
                </span>
                <span className="task-text">
                  <b>{tx("Klausur:")}</b> {i.e.name}
                </span>
                <span className={`due ${urgency(i.at, now)}`}>{countdown(i.at, !!i.e.time, now)}</span>
                <button className="task-src" onClick={() => useStore.getState().openFile("prism:lernen")}>
                  {tx("Lernen")}
                </button>
              </div>
            ) : (
              <TaskRow
                key={`${i.t.path}:${i.t.line}`}
                t={i.t}
                at={i.at}
                now={now}
                remindAt={remindSet.get(`${i.t.path}:${i.t.line}`) ?? null}
                editing={editing === `${i.t.path}:${i.t.line}`}
                onEdit={(on) => setEditing(on ? `${i.t.path}:${i.t.line}` : null)}
              />
            ),
          )}
        </section>
      ))}
      {bells && <ReminderDialog onClose={() => setBells(false)} />}
    </div>
  );
}

const urgency = (at: number | null, now: number) => (at == null ? "" : at < now ? "late" : at - now < DAY ? "soon" : at - now < 3 * DAY ? "near" : "");

export function TaskRow({ t, at, now, remindAt, editing, onEdit }: { t: Task; at: number | null; now: number; remindAt: number | null; editing: boolean; onEdit(on: boolean): void }) {
  const [checking, setChecking] = useState(false);
  const label = taskLabel(t);
  return (
    <div className={`task-row ${t.done || checking ? "done" : ""} ${checking ? "checking" : ""}`}>
      <button
        className="task-box"
        onClick={() => {
          if (!t.done) {
            // Let the check animation play before the task moves to "Erledigt".
            setChecking(true);
            setTimeout(() => void toggleTask(t), 380);
          } else void toggleTask(t);
        }}
        aria-label={tx("Erledigt umschalten")}
      >
        <span className={`cbx ${t.done || checking ? "on" : ""}`}>{(t.done || checking) && <Check size={12} strokeWidth={3} />}</span>
      </button>
      <Md className="task-text" block={false} text={label} />
      {remindAt && !t.done && (
        <span className="task-bell" title={tx`Erinnerung ${new Date(remindAt).toLocaleString(LOCALE, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`}>
          <BellRing size={12} />
        </span>
      )}
      <span className="relative">
        <button className={`due ${t.done ? "" : urgency(at, now)} ${t.due ? "" : "empty"}`} onClick={() => onEdit(!editing)} title={tx("Termin ändern")}>
          {at != null ? countdown(at, !!t.time, now) : <CalendarClock size={13} />}
        </button>
        {editing && <DuePopover t={t} onClose={() => onEdit(false)} />}
      </span>
      <button className="task-src" onClick={() => openAt(t.path, t.line)}>
        {stem(t.path)}
      </button>
    </div>
  );
}

function DuePopover({ t, onClose }: { t: Task; onClose(): void }) {
  const [date, setDate] = useState(t.due ?? isoDate(new Date()));
  const [time, setTime] = useState(t.time ?? "");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    setTimeout(() => window.addEventListener("mousedown", close), 0);
    return () => window.removeEventListener("mousedown", close);
  }, [onClose]);
  const apply = (d: string | null, tm: string | null) => {
    void setDue(t, d, tm);
    onClose();
  };
  const plus = (n: number) => isoDate(new Date(Date.now() + n * DAY));
  return (
    <div ref={ref} className="due-pop" onKeyDown={(e) => (e.key === "Escape" ? onClose() : e.key === "Enter" && apply(date, time || null))}>
      <div className="flex gap-1.5">
        <input className="inp" type="date" value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
        <input className="inp" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <div className="due-quick">
        <button onClick={() => apply(plus(0), time || null)}>{tx("Heute")}</button>
        <button onClick={() => apply(plus(1), time || null)}>{tx("Morgen")}</button>
        <button onClick={() => apply(plus(7), time || null)}>{tx("+1 Woche")}</button>
        {t.due && <button onClick={() => apply(null, null)}>{tx("Entfernen")}</button>}
      </div>
      <button className="btn sm w-full justify-center" onClick={() => apply(date, time || null)}>
        {tx("Übernehmen")}
      </button>
    </div>
  );
}

function QuickAdd() {
  const [text, setText] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const parsed = parseQuick(text);
  const submit = async () => {
    if (!parsed.text) return;
    setBusy(true);
    await addTask(parsed.text, parsed.date, parsed.time, tag);
    setText("");
    setBusy(false);
    useStore.getState().notify(tx`Aufgabe in „${stem(inbox())}“ eingetragen`);
  };
  return (
    <div className="quick-add">
      <Plus size={16} className="text-[var(--fg-muted)]" />
      <input
        placeholder={tx("Neue Aufgabe … z.B. „Blatt 5 abgeben bis Freitag 14 Uhr“")}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !busy && void submit()}
      />
      {parsed.date && (
        <span className="qa-when fade-in">
          <CalendarClock size={12} /> {countdown(dueAt(parsed.date, parsed.time), !!parsed.time)}
        </span>
      )}
      <select className="qa-kind" value={tag ?? ""} onChange={(e) => setTag(e.target.value || null)} title={tx("Art")}>
        <option value="">{tx("Art …")}</option>
        {KINDS.map((k) => (
          <option key={k.tag} value={k.tag}>
            {k.label}
          </option>
        ))}
      </select>
      <button className="btn sm" disabled={!parsed.text || busy} onClick={() => void submit()}>
        {tx("Hinzufügen")}
      </button>
    </div>
  );
}

export function ReminderDialog({ onClose }: { onClose(): void }) {
  const saved = useReminderPrefs((s) => s.prefs);
  const [p, setP] = useState(saved);
  const toggle = (k: "dayBefore" | "morning" | "minutesBefore", def: number) => setP({ ...p, [k]: p[k] == null ? def : null });
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal narrow" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <div className="modal-head">
          <h2>{tx("Erinnerungen")}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={tx("Schließen")}>
            <X size={16} />
          </button>
        </div>
        <div className="set-grid">
          <label>{tx("Am Vortag")}</label>
          <div className="flex items-center gap-2">
            <input type="checkbox" checked={p.dayBefore != null} onChange={() => toggle("dayBefore", 18)} />
            <input className="inp w-16" type="number" min={0} max={23} disabled={p.dayBefore == null} value={p.dayBefore ?? 18} onChange={(e) => setP({ ...p, dayBefore: Number(e.target.value) })} />
            <span className="text-xs text-[var(--fg-muted)]">{tx("Uhr")}</span>
          </div>
          <label>{tx("Am Tag selbst")}</label>
          <div className="flex items-center gap-2">
            <input type="checkbox" checked={p.morning != null} onChange={() => toggle("morning", 8)} />
            <input className="inp w-16" type="number" min={0} max={23} disabled={p.morning == null} value={p.morning ?? 8} onChange={(e) => setP({ ...p, morning: Number(e.target.value) })} />
            <span className="text-xs text-[var(--fg-muted)]">{tx("Uhr (bei Terminen ohne Uhrzeit)")}</span>
          </div>
          <label>{tx("Vor Terminen mit Uhrzeit")}</label>
          <div className="flex items-center gap-2">
            <input type="checkbox" checked={p.minutesBefore != null} onChange={() => toggle("minutesBefore", 60)} />
            <input className="inp w-16" type="number" min={1} disabled={p.minutesBefore == null} value={p.minutesBefore ?? 60} onChange={(e) => setP({ ...p, minutesBefore: Number(e.target.value) })} />
            <span className="text-xs text-[var(--fg-muted)]">{tx("Minuten vorher")}</span>
          </div>
          <label>{tx("Mitteilungen")}</label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={p.system} onChange={(e) => setP({ ...p, system: e.target.checked })} /> {tx("auch als macOS-Mitteilung")}
          </label>
        </div>
        <p className="set-help">
          {tx("Eigene Erinnerung für eine Aufgabe:")} <code>⏰ 1d</code> {tx("(1 Tag vorher),")} <code>⏰ 2h</code>, <code>⏰ 30m</code> {tx("oder")} <code>⏰ 2026-12-14 18:00</code>{tx(". Erinnerungen kommen, solange Prism läuft; verpasste der letzten 12 Stunden beim nächsten Start.")}
        </p>
        <div className="modal-foot">
          <button className="btn-ghost" onClick={() => void testNotification()}>
            {tx("Test-Mitteilung")}
          </button>
          <span />
          <button className="btn-ghost" onClick={onClose}>
            {tx("Abbrechen")}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              void useReminderPrefs.getState().save(p);
              useStore.getState().notify(tx("Erinnerungen gespeichert"));
              onClose();
            }}
          >
            {tx("Speichern")}
          </button>
        </div>
      </div>
    </div>
  );
}
