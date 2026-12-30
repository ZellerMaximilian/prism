import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { baseName, stem } from "../lib/api";
import { DEFAULT_PARAMS, DEFAULT_W, params as currentParams, previewGood, setParams, SrsParams } from "../learn/fsrs";
import { Exam, useLearnSettings } from "../learn/settings";
import { useStore } from "../store";
import { isoDate } from "../lib/noteEdit";
import { tx } from "../lib/i18n";

const parseSteps = (s: string) =>
  s
    .split(/[\s,;]+/)
    .map((x) => Number(x.replace(",", ".")))
    .filter((x) => x > 0 && isFinite(x));

/** Spaced repetition settings: retention, limits, learning steps, FSRS weights. */
export function SettingsDialog({ onClose }: { onClose(): void }) {
  const saved = useLearnSettings((s) => s.params);
  const [p, setP] = useState<SrsParams>(saved);
  const [steps, setSteps] = useState(saved.steps.join(" "));
  const [relearn, setRelearn] = useState(saved.relearn.join(" "));
  const [weights, setWeights] = useState((saved.weights ?? DEFAULT_W).join(", "));
  const [advanced, setAdvanced] = useState(!!saved.weights);

  const draft: SrsParams = useMemo(() => {
    const w = parseSteps(weights);
    return {
      ...p,
      steps: parseSteps(steps),
      relearn: parseSteps(relearn),
      weights: advanced && w.length === 19 && w.join() !== DEFAULT_W.join() ? w : null,
    };
  }, [p, steps, relearn, weights, advanced]);

  // Preview with the draft settings, then restore the active ones.
  const preview = useMemo(() => {
    const before = currentParams();
    setParams(draft);
    const out = previewGood(7);
    setParams(before);
    return out;
  }, [draft]);

  const weightsOk = !advanced || parseSteps(weights).length === 19;
  const save = async () => {
    await useLearnSettings.getState().saveParams(draft);
    useStore.getState().notify(tx("Lern-Einstellungen gespeichert"));
    onClose();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <div className="modal-head">
          <h2>{tx("Lern-Einstellungen")}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={tx("Schließen")}>
            <X size={16} />
          </button>
        </div>

        <div className="set-grid">
          <label>{tx("Behaltensquote")}</label>
          <div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={70}
                max={97}
                value={Math.round(p.retention * 100)}
                onChange={(e) => setP({ ...p, retention: Number(e.target.value) / 100 })}
                className="flex-1 accent-[var(--accent)]"
              />
              <b className="w-12 text-right">{Math.round(p.retention * 100)} %</b>
            </div>
            <p className="set-help">
              {tx("Wie sicher du eine Karte noch weißt, wenn sie wiederkommt. Höher = öfter wiederholen (mehr Arbeit, weniger Vergessen). 90 % ist ein guter Standard, vor Klausuren lohnen sich 93–95 %.")}
            </p>
          </div>

          <label>{tx("Neue Karten pro Tag")}</label>
          <div>
            <input className="inp w-24" type="number" min={0} max={999} value={p.newPerDay} onChange={(e) => setP({ ...p, newPerDay: Math.max(0, Number(e.target.value) || 0) })} />
            <p className="set-help">{tx("Für Karten mit Klausurtermin nimmt Prism automatisch so viele mehr, wie nötig sind.")}</p>
          </div>

          <label>{tx("Lernschritte")}</label>
          <div>
            <input className="inp w-40" value={steps} onChange={(e) => setSteps(e.target.value)} placeholder="1 10" />
            <span className="ml-2 text-xs text-[var(--fg-muted)]">{tx("Minuten")}</span>
            <p className="set-help">{tx("Abstände für neue Karten, bevor sie in die Wiederholung kommen. Leer = sofort.")}</p>
          </div>

          <label>{tx("Nach dem Vergessen")}</label>
          <div>
            <input className="inp w-40" value={relearn} onChange={(e) => setRelearn(e.target.value)} placeholder="10" />
            <span className="ml-2 text-xs text-[var(--fg-muted)]">{tx("Minuten")}</span>
          </div>

          <label>{tx("Längster Abstand")}</label>
          <div>
            <input className="inp w-24" type="number" min={1} value={p.maxIvl} onChange={(e) => setP({ ...p, maxIvl: Math.max(1, Number(e.target.value) || 1) })} />
            <span className="ml-2 text-xs text-[var(--fg-muted)]">{tx("Tage")}</span>
          </div>

          <label>{tx("Neuer Tag beginnt um")}</label>
          <div>
            <input className="inp w-20" type="number" min={0} max={12} value={p.dayStart} onChange={(e) => setP({ ...p, dayStart: Math.min(12, Math.max(0, Number(e.target.value) || 0)) })} />
            <span className="ml-2 text-xs text-[var(--fg-muted)]">{tx("Uhr")}</span>
          </div>

          <label>{tx("FSRS-Gewichte")}</label>
          <div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={advanced} onChange={(e) => setAdvanced(e.target.checked)} /> {tx("Eigene Gewichte (z.B. aus Anki optimiert)")}
            </label>
            {advanced && (
              <>
                <textarea className={`inp mt-2 w-full font-mono text-xs ${weightsOk ? "" : "bad"}`} rows={3} value={weights} onChange={(e) => setWeights(e.target.value)} />
                {!weightsOk && <p className="set-help text-red-500">{tx("Es werden genau 19 Zahlen gebraucht.")}</p>}
              </>
            )}
          </div>
        </div>

        <div className="set-preview">
          <span>{tx("Neue Karte, immer „Gut“:")}</span>
          {preview.map((x, i) => (
            <span key={i} className="pv">
              {x}
            </span>
          ))}
        </div>

        <div className="modal-foot">
          <button
            className="btn-ghost"
            onClick={() => {
              setP(DEFAULT_PARAMS);
              setSteps(DEFAULT_PARAMS.steps.join(" "));
              setRelearn(DEFAULT_PARAMS.relearn.join(" "));
              setWeights(DEFAULT_W.join(", "));
              setAdvanced(false);
            }}
          >
            {tx("Standard")}
          </button>
          <span />
          <button className="btn-ghost" onClick={onClose}>
            {tx("Abbrechen")}
          </button>
          <button className="btn primary" disabled={!weightsOk} onClick={() => void save()}>
            {tx("Speichern")}
          </button>
        </div>
      </div>
    </div>
  );
}

const deckName = (d: string) => (d ? (d.endsWith(".md") ? stem(d) : baseName(d)) : tx("Alle Karten"));

/** Add or edit an exam date for a deck. */
export function ExamDialog({ exam, decks, deck: preset, onClose }: { exam: Exam | null; decks: string[]; deck?: string; onClose(): void }) {
  const exams = useLearnSettings((s) => s.exams);
  // Folders at every level that contain cards, so you can pick "Uni" or "Uni/Analysis 2".
  const options = useMemo(() => {
    const set = new Set<string>(decks);
    for (const d of decks) {
      const parts = d.split("/");
      for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join("/"));
    }
    return [...set].filter((d) => !d.endsWith(".md")).sort();
  }, [decks]);
  const [name, setName] = useState(exam?.name ?? "");
  const [date, setDate] = useState(exam?.date ?? isoDate(new Date(Date.now() + 14 * 86_400_000)));
  const [time, setTime] = useState(exam?.time ?? "");
  const [deck, setDeck] = useState(exam?.deck ?? preset ?? options[0] ?? "");

  const save = async () => {
    const e: Exam = { id: exam?.id ?? crypto.randomUUID(), name: name.trim() || deckName(deck), date, deck, time: time || undefined };
    await useLearnSettings.getState().saveExams([...exams.filter((x) => x.id !== e.id), e]);
    useStore.getState().notify(exam ? tx("Klausur geändert") : tx`Klausur „${e.name}“ eingetragen`);
    onClose();
  };
  const remove = async () => {
    if (!exam) return;
    await useLearnSettings.getState().saveExams(exams.filter((x) => x.id !== exam.id));
    useStore.getState().notify(tx("Klausur entfernt"));
    onClose();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal narrow"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") void save();
        }}
      >
        <div className="modal-head">
          <h2>{exam ? tx("Klausur bearbeiten") : tx("Klausur eintragen")}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={tx("Schließen")}>
            <X size={16} />
          </button>
        </div>
        <div className="set-grid">
          <label>{tx("Fach / Stapel")}</label>
          <select className="inp" value={deck} onChange={(e) => setDeck(e.target.value)}>
            <option value="">{tx("Alle Karten")}</option>
            {options.map((d) => (
              <option key={d} value={d}>
                {d.split("/").join(" › ")}
              </option>
            ))}
          </select>
          <label>Name</label>
          <input className="inp" autoFocus placeholder={deckName(deck)} value={name} onChange={(e) => setName(e.target.value)} />
          <label>{tx("Datum")}</label>
          <div className="flex gap-2">
            <input className="inp" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <input className="inp" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <p className="set-help">
          {tx("Bis zu diesem Tag sollen alle Karten aus „")}{deckName(deck)}{tx("“ gelernt sein. Prism verteilt die neuen Karten auf die Tage bis dahin und legt jede Wiederholung spätestens auf den Tag vor der Klausur. Die Klausur erscheint auch bei den Aufgaben.")}
        </p>
        <div className="modal-foot">
          {exam && (
            <button className="btn-ghost text-red-500" onClick={() => void remove()}>
              {tx("Entfernen")}
            </button>
          )}
          <span />
          <button className="btn-ghost" onClick={onClose}>
            {tx("Abbrechen")}
          </button>
          <button className="btn primary" onClick={() => void save()}>
            {tx("Speichern")}
          </button>
        </div>
      </div>
    </div>
  );
}
