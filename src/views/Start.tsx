import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, CalendarClock, CalendarDays, FilePlus2, FileText, FileUp, GraduationCap, Image as ImageIcon, Lightbulb, Search, Workflow } from "lucide-react";
import { GuideText } from "../components/Hint";
import { importPdfs, newNote, openDaily } from "../components/Sidebar";
import { baseName, dirName, Entry, stem } from "../lib/api";
import { dueAt } from "../lib/deadlines";
import { tipOfDay } from "../lib/help";
import { isoDate } from "../lib/noteEdit";
import { usePrefs } from "../lib/prefs";
import { recentFiles } from "../lib/recent";
import { useVaultData } from "../lib/vaultData";
import { daysUntil } from "../learn/settings";
import { buildQueue } from "../learn/srsStore";
import { useStore } from "../store";
import { ago, useVault } from "./common";
import { fmtDays, useLearnData } from "./Learn";
import { TaskRow } from "./Tasks";
import { useGoals } from "../training/goals";
import { startPlanned } from "../training/plan";
import { useTraining } from "./training/useTraining";
import { GoalBars, openPlan, PlanIcon } from "./training/Week";
import { count, LOCALE, tx } from "../lib/i18n";

const open = (path: string) => useStore.getState().openFile(path);

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? tx("Noch wach?") : h < 11 ? tx("Guten Morgen") : h < 18 ? tx("Guten Tag") : tx("Guten Abend");
};

const SHOWN = 6;
const KIND_ICON = { note: FileText, pdf: BookOpen, image: ImageIcon, diagram: Workflow, dir: FileText };

/** What matters now: due cards, tasks, exams and the files you were in. Also shown when no tab is open. */
export function StartView() {
  const files = useStore((s) => s.files);
  const icons = useVaultData((s) => s.icons);
  const { cards, loaded, states, exams } = useLearnData();
  const { tasks, notes } = useVault();
  const [editing, setEditing] = useState<string | null>(null);

  const recent = useMemo(() => {
    const byPath = new Map(files.map((f) => [f.path, f]));
    const opened = new Map(recentFiles().map((r) => [r.path, r.at]));
    // Until there is a history, the notes edited last fill the list.
    for (const n of [...notes].sort((a, b) => b.mtime - a.mtime)) if (opened.size < SHOWN && !opened.has(n.path)) opened.set(n.path, n.mtime);
    return [...opened].flatMap(([path, at]) => (byPath.has(path) ? [{ file: byPath.get(path)!, at }] : [])).slice(0, SHOWN);
  }, [files, notes]);
  const today = isoDate(new Date());
  const urgent = tasks.filter((t) => !t.done && t.due && t.due <= today).map((t) => ({ t, at: dueAt(t.due!, t.time) })).sort((a, b) => a.at - b.at);
  const queue = loaded ? buildQueue(cards, states, null, Date.now(), exams) : null;
  const due = queue ? queue.learning.length + queue.review.length + queue.fresh.length : 0;
  const coming = exams.filter((e) => daysUntil(e.date) >= 0).slice(0, 3);

  return (
    <div className="view start">
      <header>
        <p className="start-date">{new Date().toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })}</p>
        <h1>{greeting()}</h1>
      </header>

      <div className="start-actions">
        <Action Icon={FilePlus2} label={tx("Neue Notiz")} keys="⌘N" run={() => newNote()} />
        <Action Icon={CalendarDays} label={tx("Tagesnotiz")} keys="⌘D" run={openDaily} />
        <Action Icon={Search} label={tx("Suchen")} keys="⌘K" run={() => useStore.getState().set({ paletteOpen: true })} />
        <Action Icon={FileUp} label={tx("PDF importieren")} run={() => importPdfs()} />
      </div>

      {(due > 0 || coming.length > 0) && (
        <div className="start-learn">
          <div className="min-w-0 flex-1">
            <b>{due ? tx`${count(due, "Karte wartet", "Karten warten")} auf dich` : tx("Für heute ist alles gelernt")}</b>
            <div className="start-exams">
              {coming.map((e) => (
                <button key={e.id} className="exam-chip" onClick={() => open(e.deck && !e.deck.endsWith(".md") ? `prism:fach/${e.deck}` : "prism:lernen")}>
                  <CalendarClock size={11} /> {e.name} {fmtDays(daysUntil(e.date))}
                </button>
              ))}
            </div>
          </div>
          {due > 0 && (
            <button className="btn" onClick={() => open("prism:abfrage/")}>
              <GraduationCap size={15} /> {tx("Lernen")}
            </button>
          )}
        </div>
      )}

      <TodayTraining />

      {!!urgent.length && (
        <section>
          <h3 className="view-h">{tx("Heute fällig")}</h3>
          {urgent.slice(0, 5).map(({ t, at }) => {
            const id = `${t.path}:${t.line}`;
            return <TaskRow key={id} t={t} at={at} now={Date.now()} remindAt={null} editing={editing === id} onEdit={(on) => setEditing(on ? id : null)} />;
          })}
          {urgent.length > 5 && (
            <button className="link-btn" onClick={() => open("prism:aufgaben")}>
              {tx("Alle")} {urgent.length} {tx("ansehen")}
            </button>
          )}
        </section>
      )}

      {!!recent.length && (
        <section>
          <h3 className="view-h">{tx("Zuletzt geöffnet")}</h3>
          <div className="recent-grid">
            {recent.map(({ file, at }) => (
              <Recent key={file.path} file={file} at={at} icon={icons[file.path]} />
            ))}
          </div>
        </section>
      )}

      <TipCard />
    </div>
  );
}

/** Planned for today, and how the weekly goals stand. Nothing if neither exists. */
function TodayTraining() {
  const { all, plan } = useTraining();
  const goals = useGoals((s) => s.goals);
  const todo = openPlan(plan, all, isoDate(new Date()));
  useEffect(() => {
    if (!useGoals.getState().loaded) void useGoals.getState().load();
  }, []);
  if (!todo.length && !goals.length) return null;
  return (
    <section>
      <h3 className="view-h">Training</h3>
      <div className="week-card start-training">
        {todo.map((e, i) => (
          <div key={i} className="start-plan">
            <PlanIcon title={e.title} size={16} />
            <b>{e.title}</b>
            <span>{tx("heute geplant")}</span>
            <button className="btn sm" onClick={() => startPlanned(e)}>
              {tx("Eintragen")}
            </button>
          </div>
        ))}
        <GoalBars all={all} />
      </div>
    </section>
  );
}

function Action({ Icon, label, keys, run }: { Icon: typeof Search; label: string; keys?: string; run(): unknown }) {
  return (
    <button className="start-action" onClick={() => void run()}>
      <Icon size={17} />
      <span>{label}</span>
      {keys && <kbd>{keys}</kbd>}
    </button>
  );
}

function Recent({ file, at, icon }: { file: Entry; at: number; icon?: string }) {
  const Icon = KIND_ICON[file.kind];
  return (
    <button className="recent" onClick={() => open(file.path)}>
      <span className="recent-icon">{icon ?? <Icon size={17} className={file.kind === "pdf" ? "text-[var(--pdf)]" : ""} />}</span>
      <span className="min-w-0">
        <span className="recent-name">{file.kind === "note" ? stem(file.path) : baseName(file.path)}</span>
        <span className="recent-sub">{[baseName(dirName(file.path)), ago(at)].filter(Boolean).join(" · ")}</span>
      </span>
    </button>
  );
}

function TipCard() {
  const on = usePrefs((p) => p.tips);
  const [n, setN] = useState(0);
  if (!on) return null;
  const tip = tipOfDay(n);
  return (
    <section className="tip-card">
      <Lightbulb size={17} />
      <div className="min-w-0 flex-1">
        <b>{tip.title}</b>
        <p>
          <GuideText text={tip.text} />
        </p>
      </div>
      <button className="btn-ghost sm" onClick={() => setN(n + 1)}>
        {tx("Nächster Tipp")} <ArrowRight size={13} />
      </button>
    </section>
  );
}
