import { useEffect, useMemo, useState } from "react";
import { ChevronRight, CirclePause, CirclePlay, MoreHorizontal, FilePen, Folder, FileText, Layers, RotateCcw, Search, Zap } from "lucide-react";
import { api, baseName, stem } from "../lib/api";
import { Card } from "../lib/vaultData";
import { useStore } from "../store";
import { CardStatus, inDeck, STATUS_LABEL, statusOf, useSrs } from "../learn/srsStore";
import { formatIvl, Grade, retrievability, schedule, SrsState } from "../learn/fsrs";
import { capFor, useLearnSettings } from "../learn/settings";
import { importFromAnki, saveForAnki } from "../lib/ankiFiles";
import { ContextMenu } from "../components/ContextMenu";
import { OCCLUSION_RE } from "../lib/occlusion";
import { Md, openAt, useVault, ViewHeader } from "./common";
import { comma, LOCALE, tx } from "../lib/i18n";

const DAY = 86_400_000;

interface Node {
  path: string;
  name: string;
  isNote: boolean;
  count: number;
  children: Node[];
}

/** Folder tree of everything that contains cards ("Fach" = folder). */
function buildTree(cards: Card[]): Node {
  const root: Node = { path: "", name: tx("Alle Karten"), isNote: false, count: 0, children: [] };
  const get = (parent: Node, path: string, name: string, isNote: boolean) => {
    let n = parent.children.find((c) => c.path === path);
    if (!n) parent.children.push((n = { path, name, isNote, count: 0, children: [] }));
    return n;
  };
  for (const c of cards) {
    root.count++;
    const parts = c.path.split("/");
    let node = root;
    for (let i = 0; i < parts.length; i++) {
      const path = parts.slice(0, i + 1).join("/");
      const isNote = i === parts.length - 1;
      node = get(node, path, isNote ? stem(parts[i]) : parts[i], isNote);
      node.count++;
    }
  }
  const sort = (n: Node) => {
    n.children.sort((a, b) => Number(a.isNote) - Number(b.isNote) || a.name.localeCompare(b.name));
    n.children.forEach(sort);
  };
  sort(root);
  return root;
}

const FILTERS: (CardStatus | "all")[] = ["all", "new", "learning", "due", "review", "known", "suspended"];

/** A covered picture in one line of text. */
const pictureTitle = (c: Card) => {
  const m = c.front.match(OCCLUSION_RE);
  return (m && c.front.replace(m[0], "").trim()) || baseName(m?.[1] ?? tx("Bild"));
};

export function CardsView({ deck: initial }: { deck: string }) {
  const { cards, loaded } = useVault();
  const srs = useSrs();
  const settings = useLearnSettings();
  useEffect(() => {
    if (!srs.loaded) void srs.load();
  }, [srs.loaded]);
  const [deck, setDeck] = useState(initial);
  const [filter, setFilter] = useState<CardStatus | "all">("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set(initial.split("/").map((_, i, a) => a.slice(0, i + 1).join("/"))));
  const tree = useMemo(() => buildTree(cards), [cards]);
  const now = Date.now();

  const list = useMemo(() => {
    const ql = q.toLowerCase();
    return cards
      .filter((c) => inDeck(c, deck || null))
      .filter((c) => filter === "all" || statusOf(srs.states[c.id], now) === filter)
      .filter((c) => !q || (c.front + " " + c.back + " " + c.context).toLowerCase().includes(ql))
      .sort((a, b) => {
        const sa = srs.states[a.id];
        const sb = srs.states[b.id];
        return (sa && sa.state ? sa.due : Infinity) - (sb && sb.state ? sb.due : Infinity) || a.path.localeCompare(b.path) || a.line - b.line;
      });
  }, [cards, deck, filter, q, srs.states]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cards) if (inDeck(c, deck || null)) m.set(statusOf(srs.states[c.id], now), (m.get(statusOf(srs.states[c.id], now)) ?? 0) + 1);
    return m;
  }, [cards, deck, srs.states]);

  if (!loaded || !srs.loaded) return <div className="view">{tx("Lade Karten …")}</div>;
  const current = list.find((c) => c.id === sel) ?? null;

  const renderNode = (n: Node, depth: number): React.ReactNode => {
    const isOpen = open.has(n.path);
    return (
      <div key={n.path || "root"}>
        <button
          className={`deck-node ${deck === n.path ? "on" : ""}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          onClick={() => {
            setDeck(n.path);
            setSel(null);
            if (!n.isNote && n.path) setOpen((o) => new Set(o).add(n.path));
          }}
        >
          {n.children.length && n.path ? (
            <ChevronRight
              size={12}
              className={`chev ${isOpen ? "open" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setOpen((o) => {
                  const x = new Set(o);
                  if (x.has(n.path)) x.delete(n.path);
                  else x.add(n.path);
                  return x;
                });
              }}
            />
          ) : (
            <span className="w-3 shrink-0" />
          )}
          {n.path === "" ? <Layers size={13} /> : n.isNote ? <FileText size={13} /> : <Folder size={13} />}
          <span className="truncate">{n.name}</span>
          <span className="deck-count">{n.count}</span>
        </button>
        {(isOpen || !n.path) && n.children.map((c) => renderNode(c, depth + 1))}
      </div>
    );
  };

  return (
    <div className="view cards-view">
      <ViewHeader title={tx("Karteikarten")} sub={tx`${list.length} von ${cards.length} Karten`}>
        <div className="search-inp">
          <Search size={14} />
          <input placeholder={tx("Karten durchsuchen …")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn" onClick={() => useStore.getState().openFile(`prism:abfrage/${deck}`)}>
          {tx("Lernen")}
        </button>
        <button
          className="icon-btn"
          title={tx("Anki: Karten importieren oder exportieren")}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.right - 230, y: r.bottom + 4 });
          }}
        >
          <MoreHorizontal size={16} />
        </button>
        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            items={[
              { label: tx("Aus Anki importieren …"), action: () => void importFromAnki() },
              { label: tx`${list.length} Karten für Anki sichern …`, action: () => void saveForAnki(list, deck ? stem(deck) : "Prism") },
            ]}
          />
        )}
      </ViewHeader>
      <div className="cards-layout">
        <div className="deck-tree">{renderNode(tree, 0)}</div>
        <div className="min-w-0">
          <div className="chip-row">
            {FILTERS.map((f) => (
              <button key={f} className={`chip ${filter === f ? "on" : ""} st-${f}`} onClick={() => setFilter(f)}>
                {f === "all" ? tx("Alle") : STATUS_LABEL[f]}
                <span>{f === "all" ? [...counts.values()].reduce((a, b) => a + b, 0) : (counts.get(f) ?? 0)}</span>
              </button>
            ))}
          </div>
          <div className="card-table">
            <div className="ct-head">
              <span>{tx("Frage")}</span>
              <span>Status</span>
              <span>{tx("Fällig")}</span>
              <span title={tx("Wie lange die Erinnerung hält (Stabilität)")}>{tx("Hält")}</span>
              <span title={tx("Wahrscheinlichkeit, dass du sie gerade weißt")}>{tx("Jetzt")}</span>
            </div>
            {list.slice(0, 400).map((c) => {
              const s = srs.states[c.id];
              const st = statusOf(s, now);
              const r = s && s.state !== 0 ? retrievability(Math.max(0, (now - s.last) / DAY), s.s) : null;
              return (
                <button key={c.id} className={`ct-row ${sel === c.id ? "on" : ""}`} onClick={() => setSel(sel === c.id ? null : c.id)}>
                  <span className="ct-q">
                    <Md block={false} text={c.kind === "image" ? pictureTitle(c) : c.front} cloze="plain" />
                    <span className="ct-src">
                      {stem(c.path)}
                      {c.kind === "reverse" ? tx(" · umgekehrt") : c.kind === "cloze" ? tx(" · Lücke") : c.kind === "image" ? tx(" · Abdeckung") : ""}
                    </span>
                  </span>
                  <span>
                    <span className={`st st-${st}`}>{STATUS_LABEL[st]}</span>
                  </span>
                  <span className="ct-n">{s && s.state ? relDue(s.due, now) : "–"}</span>
                  <span className="ct-n">{s && s.state ? formatIvl(s.s * DAY) : "–"}</span>
                  <span className="ct-n">{r != null ? `${Math.round(r * 100)} %` : "–"}</span>
                </button>
              );
            })}
            {list.length > 400 && <div className="p-3 text-xs text-[var(--fg-muted)]">{tx("… und")} {list.length - 400} {tx("weitere – grenz mit der Suche ein.")}</div>}
            {!list.length && <div className="p-6 text-center text-sm text-[var(--fg-muted)]">{tx("Keine Karten für diesen Filter.")}</div>}
          </div>
        </div>
        {current && <CardDetail card={current} state={srs.states[current.id]} exams={settings.exams} onClose={() => setSel(null)} />}
      </div>
    </div>
  );
}

const relDue = (due: number, now: number) => {
  const d = due - now;
  if (d <= 0) return tx("jetzt");
  return "in " + formatIvl(d);
};

const GRADE = ["", tx("Nochmal"), tx("Schwer"), tx("Gut"), tx("Einfach")];

function CardDetail({ card, state, exams, onClose }: { card: Card; state: SrsState | undefined; exams: import("../learn/settings").Exam[]; onClose(): void }) {
  const [hist, setHist] = useState<{ ts: number; grade: number }[] | null>(null);
  useEffect(() => {
    setHist(null);
    void api.srsHistory(card.id).then(setHist);
  }, [card.id, state?.reps]);

  // Replay the reviews to show which interval each one gave.
  const steps = useMemo(() => {
    if (!hist) return [];
    let s: SrsState | undefined;
    return hist.map((h) => {
      s = schedule(s, Math.min(4, Math.max(1, h.grade)) as Grade, h.ts, capFor(card.path, exams, 4));
      return { ...h, ivl: s.due - h.ts, stab: s.s };
    });
  }, [hist]);
  const maxIvl = Math.max(1, ...steps.map((x) => x.ivl));
  const srs = useSrs.getState();
  const now = Date.now();

  return (
    <aside className="card-detail fade-in">
      <div className="cd-head">
        <span className="text-xs text-[var(--fg-muted)]">
          {baseName(card.path).replace(/\.md$/, "")}
          {card.context ? ` › ${card.context}` : ""}
        </span>
        <button className="icon-btn sm" onClick={onClose} aria-label={tx("Schließen")}>
          ×
        </button>
      </div>
      <Md className="cd-front" text={card.kind === "image" ? card.back : card.front} cloze={card.kind === "cloze" ? "show" : "plain"} />
      {card.kind !== "cloze" && card.kind !== "image" && (
        <>
          <hr />
          <Md className="cd-back" text={card.back} />
        </>
      )}
      <div className="cd-stats">
        <div>
          <b>{state?.reps ?? 0}</b> {tx("Wiederholungen")}
        </div>
        <div>
          <b>{state?.lapses ?? 0}</b> {tx("vergessen")}
        </div>
        <div>
          <b>{state && state.state ? comma(state.d.toFixed(1)) : "–"}</b> {tx("Schwierigkeit")}
        </div>
        <div>
          <b>{state && state.state ? new Date(state.due).toLocaleDateString(LOCALE, { day: "numeric", month: "short" }) : "–"}</b> {tx("nächstes Mal")}
        </div>
      </div>

      <h4 className="cd-h">{tx("Verlauf")}</h4>
      {!hist ? (
        <p className="text-xs text-[var(--fg-muted)]">{tx("Lade …")}</p>
      ) : !steps.length ? (
        <p className="text-xs text-[var(--fg-muted)]">{tx("Noch nie abgefragt.")}</p>
      ) : (
        <div className="cd-hist">
          {steps.map((h, i) => (
            <div key={i} className="cd-step">
              <span className="cd-when">{new Date(h.ts).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "2-digit" })}</span>
              <span className={`gchip g${h.grade}`}>{GRADE[h.grade] ?? h.grade}</span>
              <span className="cd-bar">
                <span style={{ width: `${Math.max(4, (Math.log(1 + h.ivl / 60_000) / Math.log(1 + maxIvl / 60_000)) * 100)}%` }} />
              </span>
              <span className="cd-ivl">{formatIvl(h.ivl)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="cd-actions">
        <button className="btn-ghost sm" onClick={() => openAt(card.path, card.line, { pane: "other" })}>
          <FilePen size={13} /> {tx("In Notiz")}
        </button>
        {state && state.state !== 0 && (
          <button className="btn-ghost sm" title={tx("Heute noch einmal abfragen")} onClick={() => void srs.put(card.id, { ...state, due: now })}>
            <Zap size={13} /> {tx("Jetzt fällig")}
          </button>
        )}
        <button
          className="btn-ghost sm"
          title={state?.susp ? tx("Wieder abfragen") : tx("Nicht mehr abfragen")}
          onClick={() =>
            void srs.put(card.id, state ? { ...state, susp: !state.susp } : { state: 0, s: 0, d: 0, due: now, last: now, reps: 0, lapses: 0, step: 0, first: 0, susp: true })
          }
        >
          {state?.susp ? <CirclePlay size={13} /> : <CirclePause size={13} />} {state?.susp ? tx("Fortsetzen") : tx("Aussetzen")}
        </button>
        {state && (
          <button className="btn-ghost sm text-red-500" title={tx("Lernstand löschen – die Karte ist wieder neu")} onClick={() => void srs.put(card.id, null)}>
            <RotateCcw size={13} /> {tx("Zurücksetzen")}
          </button>
        )}
      </div>
    </aside>
  );
}
