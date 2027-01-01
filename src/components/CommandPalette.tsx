import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, FileText, Image as ImageIcon, Search, TextSearch, Workflow, Zap } from "lucide-react";
import { insertTemplate, listTemplates, newFromTemplate } from "../lib/templates";
import { api, baseName, dirName, Hit, stem } from "../lib/api";
import { subjectOf } from "../lib/subjects";
import { deletePath } from "../lib/fileActions";
import { importFromAnki } from "../lib/ankiFiles";
import { printNote } from "../lib/print";
import { useVaultData } from "../lib/vaultData";
import { useStore } from "../store";
import { tx } from "../lib/i18n";

interface Item {
  key: string;
  path: string;
  title: string;
  sub: string;
  kind: "note" | "pdf" | "image" | "diagram" | "text" | "pdftext" | "cmd";
  snippet?: string;
  page?: number;
  ann?: string;
  run?: () => void;
}

/** Actions reachable from ⌘K. */
function commands(): { title: string; sub: string; keys: string; run: () => void }[] {
  const s = useStore.getState();
  const view = (p: string) => () => s.openFile(p);
  const names = listTemplates();
  return [
    { title: tx("Fächer"), sub: tx("Klausur, Karten, Aufgaben und PDFs pro Fach"), keys: tx("fach fächer uni übersicht"), run: view("prism:fach/") },
    ...[...new Set(s.files.map((f) => subjectOf(f.path)).filter((x): x is string => !!x))].map((f) => ({ title: tx`Fach: ${baseName(f)}`, sub: f, keys: tx`fach ${f.toLowerCase()}`, run: view(`prism:fach/${f}`) })),
    { title: tx("Lernen"), sub: tx("Karteikarten-Übersicht"), keys: tx("lernen karteikarten flashcards anki"), run: view("prism:lernen") },
    { title: tx("Alle fälligen Karten lernen"), sub: tx("Abfrage starten"), keys: tx("lernen abfrage review"), run: view("prism:abfrage/") },
    { title: tx("Aufgaben"), sub: tx("Alle Aufgaben aus allen Notizen"), keys: tx("aufgaben todo tasks"), run: view("prism:aufgaben") },
    { title: tx("Kalender"), sub: tx("Fristen, Klausuren und Training im Monat"), keys: tx("kalender monat termine calendar"), run: view("prism:kalender") },
    { title: "Training", sub: tx("Workout-Verlauf"), keys: "training workout gym fitness", run: view("prism:training") },
    { title: "Graph", sub: tx("Verlinkungen als Netz"), keys: tx("graph netz karte"), run: view("prism:graph") },
    { title: tx("Karteikarten durchsuchen"), sub: tx("Alle Karten nach Fach, mit Verlauf"), keys: tx("karten browser fach verlauf karteikarten"), run: view("prism:karten") },
    { title: tx("Karten aus Anki importieren"), sub: tx("Textdatei aus Anki"), keys: tx("anki import karten"), run: () => void importFromAnki() },
    { title: tx("Klausuren"), sub: tx("Prüfungstermine und Lernplan"), keys: tx("klausur prüfung exam termin"), run: view("prism:lernen") },
    { title: tx("Startseite"), sub: tx("Heute Fälliges und zuletzt Geöffnetes"), keys: tx("start home startseite übersicht"), run: view("prism:start") },
    { title: tx("Hilfe & Tipps"), sub: tx("Funktionen und Tastenkürzel"), keys: tx("hilfe tipps help tastenkürzel shortcuts anleitung"), run: view("prism:hilfe") },
    { title: tx("Einstellungen"), sub: tx("Design, Schrift, Lernen, Dateien …"), keys: tx("einstellungen settings optionen design schrift farbe python"), run: view("prism:einstellungen") },
    { title: "Backup", sub: tx("Sichern und wiederherstellen"), keys: tx("backup sicherung sichern wiederherstellen"), run: view("prism:backup") },
    ...(() => {
      const p = s.panes[s.focusedPane];
      const t = p?.tabs.find((x) => x.id === p.active);
      if (!t || t.kind === "view") return [];
      return [
        ...(t.kind === "note"
          ? [{ title: tx("Drucken oder als PDF sichern"), sub: t.path, keys: tx("drucken print pdf export exportieren"), run: () => void printNote(t.path) }, { title: tx("Frühere Versionen"), sub: t.path, keys: tx("versionen verlauf history wiederherstellen"), run: view(`prism:versionen/${t.path}`) }]
          : []),
        { title: tx("Aktuelle Datei löschen"), sub: t.path, keys: tx("löschen delete papierkorb entfernen notiz"), run: () => void deletePath(t.path) },
      ];
    })(),
    ...names.map((n) => ({ title: tx`Neue Notiz: ${n}`, sub: tx("aus Vorlage"), keys: tx`vorlage template neu ${n}`, run: () => void newFromTemplate(n) })),
    ...names.map((n) => ({ title: tx`Vorlage einfügen: ${n}`, sub: tx("in die aktuelle Notiz"), keys: tx`vorlage template einfügen ${n}`, run: () => void insertTemplate(n) })),
  ];
}

/** PDF hits open beside the current note, so you keep writing while reading. */
const hasNoteOpen = () => {
  const s = useStore.getState();
  const p = s.panes[s.focusedPane];
  return p?.tabs.find((t) => t.id === p.active)?.kind === "note";
};

/** Simple fuzzy score: all query chars in order, bonus for word starts and contiguity. */
function fuzzy(q: string, s: string): number {
  if (!q) return 1;
  const t = s.toLowerCase();
  const direct = t.indexOf(q);
  if (direct >= 0) return 100 - direct + (direct === 0 ? 50 : 0);
  let score = 0;
  let pos = -1;
  for (const ch of q) {
    const i = t.indexOf(ch, pos + 1);
    if (i < 0) return 0;
    score += i === pos + 1 ? 3 : /[\s/_-]/.test(t[i - 1] ?? " ") ? 2 : 1;
    pos = i;
  }
  return score;
}

function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/);
  return (
    <>
      {parts.map((p, i) => (p.startsWith("\u0001") ? <mark key={i}>{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>))}
    </>
  );
}

export function CommandPalette() {
  const files = useStore((s) => s.files);
  const icons = useVaultData((s) => s.icons);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [sel, setSel] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const close = () => useStore.getState().set({ paletteOpen: false });

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) return setHits([]);
    const t = setTimeout(() => {
      api
        .search(query)
        .then(setHits)
        .catch(() => setHits([]));
    }, 120);
    return () => clearTimeout(t);
  }, [q]);

  const items = useMemo<Item[]>(() => {
    const query = q.trim().toLowerCase();
    const named = files
      .map((f) => ({ f, score: fuzzy(query, f.path.replace(/\.md$/, "")) + fuzzy(query, baseName(f.path)) * 2 }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, query ? 12 : 20)
      .map(({ f }) => ({
        key: "f" + f.path,
        path: f.path,
        title: f.kind === "note" ? stem(f.path) : baseName(f.path),
        sub: dirName(f.path),
        kind: f.kind as Item["kind"],
      }));
    const cmds: Item[] = query
      ? commands()
          .map((c) => ({ c, score: Math.max(fuzzy(query, c.title), fuzzy(query, c.keys) * 0.8) }))
          .filter((x) => x.score > 4)
          .sort((a, b) => b.score - a.score)
          .slice(0, 4)
          .map(({ c }) => ({ key: "c" + c.title, path: "", title: c.title, sub: c.sub, kind: "cmd" as const, run: c.run }))
      : [];
    named.splice(Math.min(named.length, 3), 0, ...cmds);
    const seen = new Set(named.map((n) => n.path));
    const text = hits
      .filter((h) => h.snippet.includes("\u0001"))
      .map((h) => ({
        key: `h${h.path}#${h.ann ?? h.page ?? ""}`,
        path: h.path,
        title: h.page ? tx`${h.title.replace(/\.pdf$/i, "")} · S. ${h.page}${h.ann ? tx(" · Handschrift") : ""}` : h.title,
        sub: dirName(h.path),
        kind: (h.page ? "pdftext" : "text") as Item["kind"],
        snippet: h.snippet,
        page: h.page ?? undefined,
        ann: h.ann ?? undefined,
        dup: seen.has(h.path),
      }));
    return [...named, ...text];
  }, [files, hits, q]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const choose = async (it: Item | undefined, other = false) => {
    if (!it) {
      // No match → create a note with that name.
      const name = q.trim();
      if (!name) return;
      const path = await api.createNote("", name, `# ${name}\n\n`);
      await useStore.getState().refreshTree();
      useStore.getState().openFile(path);
      return close();
    }
    if (it.run) {
      close();
      return it.run();
    }
    const jump = it.ann ? { annId: it.ann } : it.page ? { page: it.page, search: q.trim() } : undefined;
    useStore.getState().openFile(it.path, { ...(other || (it.page && hasNoteOpen()) ? { pane: "other" as const } : {}), jump });
    close();
  };

  const firstText = items.findIndex((i) => i.kind === "text" || i.kind === "pdftext");

  return (
    <div className="palette-backdrop" onMouseDown={close}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={tx("Schnellsuche")}>
        <div className="palette-input">
          <Search size={16} className="text-[var(--fg-muted)]" />
          <input
            autoFocus
            autoCorrect="off"
            spellCheck={false}
            value={q}
            placeholder={tx("Notiz oder PDF suchen, Volltext durchsuchen …")}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, items.length - 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              }
              if (e.key === "Enter") {
                e.preventDefault();
                void choose(items[sel], e.metaKey);
              }
            }}
          />
        </div>
        <div className="palette-list" ref={list}>
          {items.map((it, i) => {
            const Icon = it.kind === "cmd" ? Zap : it.kind === "pdf" || it.kind === "pdftext" ? BookOpen : it.kind === "image" ? ImageIcon : it.kind === "diagram" ? Workflow : it.kind === "text" ? TextSearch : FileText;
            return (
              <div key={it.key}>
                {i === firstText && <div className="palette-group">{tx("Volltext")}</div>}
                <button
                  data-i={i}
                  className={`palette-item ${i === sel ? "on" : ""}`}
                  onMouseMove={() => setSel(i)}
                  onClick={(e) => void choose(it, e.metaKey)}
                >
                  {it.kind === "note" && icons[it.path] ? <span className="row-emoji">{icons[it.path]}</span> : <Icon size={15} className={`mt-0.5 shrink-0 ${it.kind === "pdf" || it.kind === "pdftext" ? "text-[var(--pdf)]" : "text-[var(--fg-muted)]"}`} />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="truncate font-medium">{it.title}</span>
                      <span className="truncate text-xs text-[var(--fg-muted)]">{it.sub}</span>
                    </div>
                    {it.snippet && (
                      <div className="palette-snippet">
                        <Snippet text={it.snippet} />
                      </div>
                    )}
                  </div>
                </button>
              </div>
            );
          })}
          {!items.length && q.trim() && (
            <button className="palette-item on" onClick={() => void choose(undefined)}>
              <FileText size={15} className="shrink-0 text-[var(--accent)]" />
              <span>
                {tx("Neue Notiz „")}<b>{q.trim()}</b>{tx("“ anlegen")}
              </span>
            </button>
          )}
        </div>
        <div className="palette-foot">
          <span>
            <kbd>↵</kbd> {tx("öffnen")}
          </span>
          <span>
            <kbd>⌘↵</kbd> {tx("daneben öffnen")}
          </span>
          <span>
            <kbd>esc</kbd> {tx("schließen")}
          </span>
        </div>
      </div>
    </div>
  );
}
