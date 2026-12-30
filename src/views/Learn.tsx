import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BookOpen, CalendarClock, FilePen, GraduationCap, Layers, ListTree, Plus, Settings2 } from "lucide-react";
import { api, baseName, stem } from "../lib/api";
import { useStore } from "../store";
import { Bars, Calendar } from "../components/charts";
import { addDays, dayKey, streak } from "../lib/chart";
import { Card } from "../lib/vaultData";
import { buildQueue, inDeck, startOfToday, useSrs } from "../learn/srsStore";
import { formatIvl, Grade, params, schedule, SrsState } from "../learn/fsrs";
import { capFor, daysUntil, Exam, examFor, useLearnSettings } from "../learn/settings";
import { examProgress } from "../learn/progress";
import { ExamDialog, SettingsDialog } from "./LearnSettings";
import { Md, openAt, PdfRefs, useVault, ViewHeader } from "./common";
import { count, LOCALE, tx } from "../lib/i18n";

const DAY = 86_400_000;
/** Gaps and covered pictures show the answer where the question was. */
const answersInPlace = (c: Card) => c.kind === "cloze" || c.kind === "image";
const deckLabel = (deck: string) => (deck ? (deck.endsWith(".md") ? stem(deck) : baseName(deck)) : tx("Alle Karten"));

export function useLearnData() {
  const vault = useVault();
  const srs = useSrs();
  const settings = useLearnSettings();
  useEffect(() => {
    if (!srs.loaded) void srs.load();
  }, [srs.loaded]);
  useEffect(() => {
    if (!settings.loaded) void settings.load();
  }, [settings.loaded]);
  return { cards: vault.cards, loaded: vault.loaded && srs.loaded && settings.loaded, states: srs.states, exams: settings.exams, params: settings.params };
}

// ---------------------------------------------------------------- review session

export function ReviewView({ deck }: { deck: string }) {
  const { cards, loaded, states, exams, params: prm } = useLearnData();
  const [revealed, setRevealed] = useState(false);
  const [done, setDone] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [lastId, setLastId] = useState<string | null>(null);

  // Learning steps become due after a few minutes: re-check regularly.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const queue = useMemo(() => buildQueue(cards, states, deck || null, now, exams), [cards, states, deck, now, exams, prm]);
  const dueLearning = queue.learning.filter((c) => states[c.id].due <= now);
  // Avoid showing the same card twice in a row while others are waiting.
  const pick = (list: Card[]) => list.find((c) => c.id !== lastId) ?? list[0];
  const card = pick(dueLearning) ?? pick(queue.review) ?? pick(queue.fresh) ?? null;
  const waiting = queue.learning.length - dueLearning.length;

  const grade = async (g: Grade) => {
    if (!card) return;
    setLastId(card.id);
    await useSrs.getState().review(card, g);
    setRevealed(false);
    setDone((n) => n + 1);
    setNow(Date.now());
  };

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), [card?.id]);

  if (!loaded) return <div className="view">{tx("Lade Karten …")}</div>;
  const back = () => useStore.getState().openFile("prism:lernen", { replace: true });

  return (
    <div
      className="view review"
      tabIndex={0}
      ref={box}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || (e.target as HTMLElement).tagName === "INPUT") return;
        if (!revealed && (e.key === " " || e.key === "Enter")) {
          e.preventDefault();
          setRevealed(true);
        } else if (revealed && ["1", "2", "3", "4"].includes(e.key)) void grade(Number(e.key) as Grade);
        else if (revealed && (e.key === " " || e.key === "Enter")) void grade(3);
      }}
    >
      <div className="review-top">
        <button className="btn-ghost" onClick={back}>
          <ArrowLeft size={14} /> {tx("Übersicht")}
        </button>
        <span className="text-[var(--fg-muted)]">{deckLabel(deck)}</span>
        <div className="review-counts">
          <span className="c-new" title={tx("Neu")}>{queue.fresh.length}</span>
          <span className="c-learn" title={tx("Lernen")}>{queue.learning.length}</span>
          <span className="c-due" title={tx("Wiederholen")}>{queue.review.length}</span>
        </div>
      </div>

      {!card ? (
        <div className="review-empty">
          <GraduationCap size={40} strokeWidth={1.4} />
          <h2>{done ? tx("Geschafft für jetzt! 🎉") : tx("Nichts fällig")}</h2>
          <p>
            {done ? tx`${count(done, "Karte", "Karten")} wiederholt. ` : ""}
            {waiting
              ? tx`${count(waiting, "Karte", "Karten")} in ein paar Minuten noch einmal.`
              : tx("Neue Karten schreibst du direkt in Notizen: „Frage :: Antwort“ oder Lücken mit {{…}}.")}
          </p>
          <button className="btn" onClick={back}>
            {tx("Zur Übersicht")}
          </button>
        </div>
      ) : (
        <>
          <div className="flashcard" key={card.id}>
            <div className="card-meta">
              <span>
                {stem(card.path)}
                {card.context ? ` › ${card.context}` : ""}
              </span>
              {(() => {
                const e = examFor(card.path, exams);
                return e ? <span className="exam-chip">{e.name} · {fmtDays(daysUntil(e.date))}</span> : null;
              })()}
              <button className="icon-btn sm" title={tx("In Notiz bearbeiten")} onClick={() => openAt(card.path, card.line, { pane: "other" })}>
                <FilePen size={13} />
              </button>
            </div>
            <Md className="card-front" text={revealed && card.kind === "image" ? card.back : card.front} cloze={card.kind === "cloze" ? (revealed ? "show" : "hide") : "plain"} />
            {revealed && !answersInPlace(card) && (
              <>
                <hr />
                <Md className="card-back" text={card.back} />
              </>
            )}
            {revealed && card.kind !== "image" && <PdfRefs text={card.back + " " + card.front} />}
          </div>
          <div className="grade-bar">
            {!revealed ? (
              <button className="btn wide" onClick={() => setRevealed(true)}>
                {tx("Antwort zeigen")} <kbd>{tx("Leertaste")}</kbd>
              </button>
            ) : (
              ([1, 2, 3, 4] as Grade[]).map((g) => {
                const next = schedule(states[card.id], g, Date.now(), capFor(card.path, exams, prm.dayStart));
                return (
                  <button key={g} className={`grade g${g}`} onClick={() => void grade(g)}>
                    <span className="ivl">{formatIvl(next.due - Date.now())}</span>
                    {[tx("Nochmal"), tx("Schwer"), tx("Gut"), tx("Einfach")][g - 1]}
                    <kbd>{g}</kbd>
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- dashboard

export function LearnDashboard() {
  const { cards, loaded, states, exams, params: prm } = useLearnData();
  const [dialog, setDialog] = useState<null | "settings" | Exam | "new-exam">(null);
  const [log, setLog] = useState<{ ts: number; id: string; grade: number }[]>([]);
  const revision = useStore((s) => s.revision);
  useEffect(() => {
    void api.srsLog(Date.now() - 370 * DAY).then(setLog);
  }, [states, revision]);

  const decks = useMemo(() => {
    const map = new Map<string, Card[]>();
    for (const c of cards) {
      const parts = c.path.split("/");
      // Group by the first two folder levels, e.g. "Uni/Analysis 2"; notes at the top by themselves.
      const key = parts.length > 2 ? parts.slice(0, 2).join("/") : parts.length === 2 ? parts[0] : c.path;
      map.set(key, [...(map.get(key) ?? []), c]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [cards]);

  if (!loaded) return <div className="view">{tx("Lade Karten …")}</div>;
  const all = buildQueue(cards, states, null, Date.now(), exams);
  const dueAll = all.learning.length + all.review.length + all.fresh.length;
  const start = (deck: string) => useStore.getState().openFile(`prism:abfrage/${deck}`, { replace: true });

  // Statistics
  const today = startOfToday();
  const todayLog = log.filter((l) => l.ts >= today);
  const month = log.filter((l) => l.ts >= Date.now() - 30 * DAY && l.grade > 0);
  const retention = month.length ? Math.round((month.filter((l) => l.grade > 1).length / month.length) * 100) : null;
  const known = Object.values(states).filter((s) => s.state === 2 && s.s >= 21).length;
  const perDay = new Map<string, number>();
  for (const l of log) perDay.set(dayKey(l.ts, prm.dayStart), (perDay.get(dayKey(l.ts, prm.dayStart)) ?? 0) + 1);
  const day = dayKey(Date.now(), prm.dayStart);
  const row = streak((back) => perDay.has(addDays(day, -back)));

  return (
    <div className="view">
      <ViewHeader title={tx("Lernen")} sub={`${count(cards.length, "Karte", "Karten")} in ${count(decks.length, "Stapel", "Stapeln")}`}>
        <button className="btn-ghost" onClick={() => useStore.getState().openFile("prism:karten")} title={tx("Alle Karten nach Fach, mit Verlauf")}>
          <ListTree size={15} /> {tx("Karten")}
        </button>
        <button className="btn-ghost" onClick={() => setDialog("settings")} title={tx("Lern-Einstellungen")}>
          <Settings2 size={15} />
        </button>
        <button className="btn" disabled={!dueAll} onClick={() => start("")}>
          <GraduationCap size={15} /> {tx("Alles lernen (")}{dueAll})
        </button>
      </ViewHeader>

      <div className="stat-row">
        <Stat label={tx("Heute wiederholt")} value={todayLog.length} />
        <Stat label={tx("Tage am Stück")} value={row} />
        <Stat label={tx("Behalten (30 T)")} value={retention === null ? "–" : `${retention} %`} />
        <Stat label={tx("Sicher gelernt")} value={known} hint={tx("Stabilität ≥ 3 Wochen")} />
      </div>

      <div className="view-h-row">
        <h3 className="view-h">{tx("Klausuren")}</h3>
        <button className="btn-ghost sm" onClick={() => setDialog("new-exam")}>
          <Plus size={13} /> {tx("Klausur")}
        </button>
      </div>
      {!exams.filter((e) => daysUntil(e.date) >= 0).length ? (
        <p className="mb-4 text-sm text-[var(--fg-muted)]">
          {tx("Trag deine Prüfungstermine ein – Prism verteilt dann die neuen Karten so, dass bis zur Klausur alles gelernt ist, und holt jede Karte am Tag davor noch einmal.")}
        </p>
      ) : (
        <div className="exam-list">
          {exams
            .filter((e) => daysUntil(e.date) >= 0)
            .map((e) => (
              <ExamRow key={e.id} exam={e} cards={cards.filter((c) => examFor(c.path, exams) === e)} states={states} onEdit={() => setDialog(e)} onStart={() => start(e.deck)} />
            ))}
        </div>
      )}

      <h3 className="view-h">{tx("Stapel")}</h3>
      {!decks.length ? (
        <div className="hint-box">
          <Layers size={18} />
          <div>
            <b>{tx("Noch keine Karteikarten.")}</b> {tx("Schreib sie einfach in deine Notizen:")}
            <pre>{tx`Ableitung von sin(x) :: $\\cos(x)$
Kettenregel ;; $(f \\circ g)' = f'(g) \\cdot g'$     ← beide Richtungen
Die Hauptstadt von Frankreich ist {{Paris}}.       ← Lückentext
Definition Stetigkeit ::
  - für alle ε > 0 gibt es δ > 0 …                  ← mehrzeilige Antwort`}</pre>
            {tx("Aus PDF-Markierungen geht es auch: Markierung anklicken → „Karteikarte“.")}
          </div>
        </div>
      ) : (
        <div className="deck-list">
          {decks.map(([deck, list]) => {
            const q = buildQueue(list, states, null, Date.now(), exams);
            const learned = list.filter((c) => states[c.id] && states[c.id].state !== 0).length;
            return (
              <div key={deck} className="deck-row">
                <div className="min-w-0 flex-1">
                  <div className="deck-name">
                    {deck.endsWith(".md") ? <BookOpen size={14} /> : <Layers size={14} />} {deckLabel(deck)}
                  </div>
                  <div className="deck-sub">
                    {list.length} {tx("Karten ·")} {Math.round((learned / list.length) * 100)} {tx("% begonnen")}
                  </div>
                  <div className="progress">
                    <div style={{ width: `${(learned / list.length) * 100}%` }} />
                  </div>
                </div>
                <div className="review-counts">
                  <span className="c-new" title={tx("Neu (heute)")}>{q.fresh.length}</span>
                  <span className="c-learn" title={tx("Lernen")}>{q.learning.length}</span>
                  <span className="c-due" title={tx("Fällig")}>{q.review.length}</span>
                </div>
                <button className="btn-ghost sm" title={tx("Karten ansehen")} onClick={() => useStore.getState().openFile(`prism:karten/${deck}`)}>
                  <ListTree size={13} />
                </button>
                <button className="btn sm" disabled={!q.fresh.length && !q.learning.length && !q.review.length} onClick={() => start(deck)}>
                  {tx("Lernen")}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="learn-charts">
        <div>
          <h3 className="view-h">{tx("Aktivität")}</h3>
          <Calendar counts={perDay} today={day} weeks={26} unit={tx("Wiederholungen")} />
        </div>
        <div>
          <h3 className="view-h">{tx("Fällig in den nächsten 14 Tagen")}</h3>
          <Forecast states={cards.flatMap((c) => states[c.id] ?? [])} />
        </div>
      </div>
      <p className="mt-6 text-xs text-[var(--fg-muted)]">
        {tx("Planung mit FSRS (wie in Anki) für")} {Math.round(prm.retention * 100)} {tx("% Behaltensquote ·")} {prm.newPerDay} {tx("neue Karten pro Tag")}
        {exams.some((e) => daysUntil(e.date) >= 0) ? tx(" (mehr, wenn eine Klausur es braucht)") : ""} ·{" "}
        <button className="link-btn" onClick={() => setDialog("settings")}>
          {tx("ändern")}
        </button>
      </p>
      {dialog === "settings" && <SettingsDialog onClose={() => setDialog(null)} />}
      {(dialog === "new-exam" || (dialog && typeof dialog === "object")) && (
        <ExamDialog exam={dialog === "new-exam" ? null : (dialog as Exam)} decks={decks.map(([d]) => d)} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="stat" title={hint}>
      <div className="stat-v">{value}</div>
      <div className="stat-l">{label}</div>
    </div>
  );
}

function Forecast({ states }: { states: SrsState[] }) {
  const { dayStart } = params();
  const today = dayKey(Date.now(), dayStart);
  const due = new Map<string, number>();
  let late = 0;
  for (const s of states) {
    if (s.state === 0 || s.susp) continue;
    const day = dayKey(s.due, dayStart);
    if (day < today) late++;
    const key = day < today ? today : day;
    due.set(key, (due.get(key) ?? 0) + 1);
  }
  const bars = Array.from({ length: 14 }, (_, i) => {
    const day = addDays(today, i);
    const n = due.get(day) ?? 0;
    const at = new Date(day + "T12:00:00");
    return {
      label: i ? at.toLocaleDateString(LOCALE, { weekday: "short" }).slice(0, 2) : tx("heute"),
      v: n,
      text: String(n),
      title: `${at.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" })}: ${count(n, "Karte", "Karten")}${!i && late ? tx`, davon ${late} von früher` : ""}`,
    };
  });
  return <Bars bars={bars} />;
}

export const fmtDays = (n: number) => (n === 0 ? tx("heute") : n === 1 ? tx("morgen") : tx`in ${n} Tagen`);

export function ExamRow({ exam, cards, states, onEdit, onStart }: { exam: Exam; cards: Card[]; states: Record<string, SrsState>; onEdit(): void; onStart(): void }) {
  const left = daysUntil(exam.date);
  const { unseen, percent: pct } = examProgress(exam, cards, states);
  const perDay = left > 1 ? Math.ceil(unseen / (left - 1)) : unseen;
  return (
    <div className={`exam-row ${left <= 3 ? "soon" : ""}`}>
      <div className="exam-date">
        <span className="exam-d">{new Date(exam.date + "T12:00:00").getDate()}</span>
        <span className="exam-m">{new Date(exam.date + "T12:00:00").toLocaleDateString(LOCALE, { month: "short" })}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="deck-name">
          <CalendarClock size={14} /> {exam.name}
          <span className="exam-left">{fmtDays(left)}</span>
        </div>
        <div className="deck-sub">
          {deckLabel(exam.deck)} · {cards.length} {tx("Karten ·")} {pct} {tx("% sicher bis zur Klausur")}
          {unseen ? tx` · noch ${unseen} neu (${perDay}/Tag)` : tx(" · alle begonnen ✓")}
        </div>
        <div className="progress">
          <div style={{ width: `${pct}%` }} />
        </div>
      </div>
      <button className="btn-ghost sm" onClick={onEdit}>
        {tx("Bearbeiten")}
      </button>
      <button className="btn sm" onClick={onStart}>
        {tx("Lernen")}
      </button>
    </div>
  );
}

/** Badge number for the sidebar. */
export function useDueCount() {
  const { cards, loaded, states, exams } = useLearnData();
  if (!loaded) return 0;
  const q = buildQueue(cards, states, null, Date.now(), exams);
  return q.learning.length + q.review.length + q.fresh.length;
}

export { inDeck };
