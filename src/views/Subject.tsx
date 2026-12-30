import { useEffect, useMemo, useState } from "react";
import { BookOpen, ChevronRight, FileText, GraduationCap, LibraryBig, PenLine, Plus } from "lucide-react";
import { api, Annotation, baseName, dirName, stem } from "../lib/api";
import { dueAt } from "../lib/deadlines";
import { useIcon } from "../lib/icons";
import { subjectOf, tasksOf, within } from "../lib/subjects";
import { Card } from "../lib/vaultData";
import { daysUntil, Exam, examFor, inDeckPath } from "../learn/settings";
import { buildQueue, inDeck } from "../learn/srsStore";
import { useAnn } from "../pdf/annStore";
import { loadPos } from "../pdf/position";
import { useStore } from "../store";
import { AreaThumb } from "../components/RightPanel";
import { ago, useVault, ViewHeader } from "./common";
import { ExamRow, fmtDays, Stat, useLearnData } from "./Learn";
import { ExamDialog } from "./LearnSettings";
import { TaskRow } from "./Tasks";
import { count, tx } from "../lib/i18n";

const open = (path: string) => useStore.getState().openFile(path);
const queueSize = (cards: Card[], states: Parameters<typeof buildQueue>[1], exams: Exam[]) => {
  const q = buildQueue(cards, states, null, Date.now(), exams);
  return q.learning.length + q.review.length + q.fresh.length;
};
/** Next exam that covers the folder. */
const examOf = (folder: string, exams: Exam[]) =>
  exams.filter((e) => daysUntil(e.date) >= 0 && e.deck && (inDeckPath(folder, e.deck) || within(e.deck, folder))).sort((a, b) => a.date.localeCompare(b.date))[0];

/** "prism:fach/" lists all subjects, "prism:fach/Uni/Analysis 2" shows one. Everything here is put together from other places. */
export function SubjectView({ folder }: { folder: string }) {
  return folder ? <Subject folder={folder} /> : <SubjectList />;
}

function SubjectList() {
  const files = useStore((s) => s.files);
  const { cards, loaded, states, exams } = useLearnData();
  const { tasks } = useVault();
  const rows = useMemo(() => {
    const folders = [...new Set(files.map((f) => subjectOf(f.path)).filter((x): x is string => !!x))];
    return folders
      .map((folder) => ({
        folder,
        exam: examOf(folder, exams),
        due: queueSize(cards.filter((c) => inDeck(c, folder)), states, exams),
        tasks: tasksOf(tasks, folder).filter((t) => !t.done).length,
        files: files.filter((f) => within(f.path, folder)).length,
      }))
      .sort((a, b) => (a.exam?.date ?? "9999").localeCompare(b.exam?.date ?? "9999") || a.folder.localeCompare(b.folder));
  }, [files, cards, states, exams, tasks]);
  if (!loaded) return <div className="view">{tx("Lade Fächer …")}</div>;
  return (
    <div className="view">
      <ViewHeader title={tx("Fächer")} sub={tx("Jeder Ordner mit Notizen oder PDFs ist ein Fach")} />
      {!rows.length && (
        <div className="hint-box">
          <LibraryBig size={18} />
          <div>{tx("Leg einen Ordner wie „Uni/Analysis 2“ an und pack Notizen oder PDFs hinein, dann erscheint er hier.")}</div>
        </div>
      )}
      <div className="deck-list">
        {rows.map((r) => (
          <button key={r.folder} className="deck-row subject-row" onClick={() => open(`prism:fach/${r.folder}`)}>
            <div className="min-w-0 flex-1">
              <div className="deck-name">
                <LibraryBig size={14} /> {baseName(r.folder)}
                {r.exam && <span className="exam-chip">{tx("Klausur")} {fmtDays(daysUntil(r.exam.date))}</span>}
              </div>
              <div className="deck-sub">
                {[dirName(r.folder), count(r.files, "Datei", "Dateien"), r.tasks && count(r.tasks, "offene Aufgabe", "offene Aufgaben")].filter(Boolean).join(" · ")}
              </div>
            </div>
            {!!r.due && <span className="side-badge">{r.due}</span>}
            <ChevronRight size={15} className="text-[var(--fg-muted)]" />
          </button>
        ))}
      </div>
    </div>
  );
}

function Subject({ folder }: { folder: string }) {
  const files = useStore((s) => s.files);
  const { cards: all, loaded, states, exams } = useLearnData();
  const vault = useVault();
  const [dialog, setDialog] = useState<Exam | "new" | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const cards = useMemo(() => all.filter((c) => inDeck(c, folder)), [all, folder]);
  const tasks = useMemo(
    () =>
      tasksOf(vault.tasks, folder)
        .filter((t) => !t.done)
        .map((t) => ({ t, at: t.due ? dueAt(t.due, t.time) : null }))
        .sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity)),
    [vault.tasks, folder],
  );
  const pdfs = useMemo(
    () =>
      files
        .filter((f) => f.kind === "pdf" && within(f.path, folder))
        .map((f) => ({ path: f.path, pos: loadPos(f.path) }))
        .sort((a, b) => (b.pos?.at ?? 0) - (a.pos?.at ?? 0) || a.path.localeCompare(b.path)),
    [files, folder],
  );
  const notes = useMemo(() => vault.notes.filter((n) => within(n.path, folder)).sort((a, b) => b.mtime - a.mtime), [vault.notes, folder]);

  if (!loaded) return <div className="view">{tx("Lade Fach …")}</div>;
  const exam = examOf(folder, exams);
  const due = queueSize(cards, states, exams);
  const begun = cards.filter((c) => states[c.id] && states[c.id].state !== 0).length;
  const learn = () => open(`prism:abfrage/${folder}`);

  return (
    <div className="view">
      <ViewHeader title={baseName(folder)} sub={dirName(folder) || undefined}>
        {!exam && (
          <button className="btn-ghost" onClick={() => setDialog("new")}>
            <Plus size={15} /> {tx("Klausur")}
          </button>
        )}
        <button className="btn" disabled={!due} onClick={learn}>
          <GraduationCap size={15} /> {due ? tx`Weiterlernen (${due})` : tx("Nichts fällig")}
        </button>
      </ViewHeader>

      <div className="stat-row">
        <Stat label={tx("Klausur")} value={exam ? fmtDays(daysUntil(exam.date)) : "–"} />
        <Stat label={tx("Heute fällig")} value={due} />
        <Stat label={tx("Karten begonnen")} value={cards.length ? `${Math.round((begun / cards.length) * 100)} %` : "–"} hint={tx`${begun} von ${cards.length}`} />
        <Stat label={tx("Offene Aufgaben")} value={tasks.length} />
      </div>

      {exam && (
        <div className="exam-list subject-exam">
          <ExamRow exam={exam} cards={all.filter((c) => examFor(c.path, exams) === exam)} states={states} onEdit={() => setDialog(exam)} onStart={() => open(`prism:abfrage/${exam.deck}`)} />
        </div>
      )}

      {!!tasks.length && (
        <section>
          <h3 className="view-h">{tx("Aufgaben")}</h3>
          {tasks.slice(0, 8).map(({ t, at }) => {
            const id = `${t.path}:${t.line}`;
            return <TaskRow key={id} t={t} at={at} now={Date.now()} remindAt={null} editing={editing === id} onEdit={(on) => setEditing(on ? id : null)} />;
          })}
          {tasks.length > 8 && (
            <button className="link-btn" onClick={() => open("prism:aufgaben")}>
              {tasks.length - 8} {tx("weitere")}
            </button>
          )}
        </section>
      )}

      <div className="subject-cols">
        <section>
          <h3 className="view-h">{tx("Weiterlesen")}</h3>
          {!pdfs.length && <p className="rp-empty">{tx("Noch keine PDFs in diesem Ordner.")}</p>}
          {pdfs.slice(0, 6).map(({ path, pos }) => (
            <button key={path} className="subject-file" onClick={() => open(path)}>
              <BookOpen size={14} className="text-[var(--pdf)]" />
              <span className="truncate" title={path}>
                {baseName(path).replace(/\.pdf$/i, "")}
                {dirName(path) !== folder && <span className="subject-info"> · {baseName(dirName(path))}</span>}
              </span>
              <span className="subject-info">{pos?.page && pos.pages ? tx`S. ${pos.page} / ${pos.pages}` : pos ? "" : tx("neu")}</span>
              {pos?.page && pos.pages && (
                <span className="progress">
                  <span style={{ width: `${(pos.page / pos.pages) * 100}%` }} />
                </span>
              )}
            </button>
          ))}
        </section>
        <section>
          <h3 className="view-h">{tx("Zuletzt bearbeitet")}</h3>
          {!notes.length && <p className="rp-empty">{tx("Noch keine Notizen in diesem Ordner.")}</p>}
          {notes.slice(0, 6).map((n) => (
            <NoteRow key={n.path} path={n.path} mtime={n.mtime} />
          ))}
        </section>
      </div>

      <RecentMarks folder={folder} />
      {dialog && <ExamDialog exam={dialog === "new" ? null : dialog} decks={[folder]} deck={folder} onClose={() => setDialog(null)} />}
    </div>
  );
}

function NoteRow({ path, mtime }: { path: string; mtime: number }) {
  const icon = useIcon(path);
  return (
    <button className="subject-file" onClick={() => open(path)}>
      {icon ? <span className="row-emoji">{icon}</span> : <FileText size={14} className="text-[var(--fg-muted)]" />}
      <span className="truncate">{stem(path)}</span>
      <span className="subject-info">{ago(mtime)}</span>
    </button>
  );
}

/** Newest marks in the PDFs of the folder, made here or on the iPad. */
function RecentMarks({ folder }: { folder: string }) {
  const [marks, setMarks] = useState<Annotation[]>([]);
  const byPdf = useAnn((s) => s.byPdf);
  useEffect(() => {
    let live = true;
    void api.recentAnnotations(folder, 8).then((m) => live && setMarks(m));
    return () => {
      live = false;
    };
  }, [folder, byPdf]);
  if (!marks.length) return null;
  return (
    <section>
      <h3 className="view-h">{tx("Neueste Markierungen")}</h3>
      <div className="subject-marks">
        {marks.map((a) => (
          <button key={a.id} className="subject-mark" onClick={() => useStore.getState().openFile(a.pdf, { jump: { annId: a.id } })}>
            <span className="subject-info">
              <PenLine size={11} /> {baseName(a.pdf).replace(/\.pdf$/i, "")}{tx(", S.")} {a.page}
            </span>
            {a.text ? <span className="ann-item-text">{a.text}</span> : a.kind === "area" ? <AreaThumb a={a} /> : null}
            {a.comment && <span className="ann-item-text italic">{a.comment}</span>}
          </button>
        ))}
      </div>
    </section>
  );
}
