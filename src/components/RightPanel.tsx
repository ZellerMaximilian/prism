import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Unlink } from "lucide-react";
import { ago, useVault, openAt } from "../views/common";
import { stripFrontmatter } from "../lib/frontmatter";
import { isTemplate, parseNote, refreshVaultData } from "../lib/vaultData";
import { Info, NotebookPen, PenLine, Type, Link2, ListTree, Quote, StickyNote, Trash2, Highlighter, SquareDashed } from "lucide-react";
import { useLecture } from "../lib/lecture";
import { api, Annotation, Backlink, baseName, stem } from "../lib/api";
import { activeTab, useStore } from "../store";
import { registry } from "../editor/registry";
import { colorValue, isIpadAnn, quoteIntoNote, useAnn } from "../pdf/annStore";
import { areaCanvas, quoteArea } from "../pdf/areaImage";
import { count, LOCALE, tx } from "../lib/i18n";

export function RightPanel() {
  const tab = useStore((s) => activeTab(s));
  // Views have nothing to show here and use the space themselves.
  if (!tab || tab.kind === "view") return null;
  return (
    <aside className="rightpanel">
      <div className="rightpanel-top" data-tauri-drag-region />
      <div className="rightpanel-body">
        {tab.kind === "note" && <Outline path={tab.path} />}
        {tab.kind === "pdf" && <PageNotes pdf={tab.path} />}
        {tab.kind === "pdf" && <Annotations pdf={tab.path} />}
        <Backlinks path={tab.path} />
        {tab.kind === "note" && <Mentions path={tab.path} />}
        {tab.kind === "note" && <NoteInfo path={tab.path} />}
      </div>
    </aside>
  );
}

function Section({ icon, title, count, children }: { icon: React.ReactNode; title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="rp-section">
      <h3 className="rp-title">
        {icon}
        {title}
        {count !== undefined && <span className="rp-count">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

function Outline({ path }: { path: string }) {
  const text = useStore((s) => s.live[path] ?? "");
  const heads = useMemo(() => {
    const out: { level: number; text: string; line: number }[] = [];
    let fence = false;
    text.split("\n").forEach((l, i) => {
      if (/^\s*(```|~~~)/.test(l)) fence = !fence;
      const m = !fence && l.match(/^(#{1,6})\s+(.+?)\s*#*$/);
      if (m) out.push({ level: m[1].length, text: m[2].replace(/[*_`$]/g, ""), line: i + 1 });
    });
    return out;
  }, [text]);
  const min = Math.min(...heads.map((h) => h.level));
  return (
    <Section icon={<ListTree size={14} />} title={tx("Gliederung")}>
      {!heads.length && <p className="rp-empty">{tx("Überschriften erscheinen hier.")}</p>}
      {heads.map((h, i) => (
        <button
          key={i}
          className="outline-item"
          style={{ paddingLeft: 8 + (h.level - min) * 12 }}
          onClick={() => registry.scrollToLine(path, h.line)}
        >
          {h.text}
        </button>
      ))}
    </Section>
  );
}

/** Size of the note and what is in it. */
function NoteInfo({ path }: { path: string }) {
  const text = useDeferredValue(useStore((s) => s.live[path] ?? ""));
  const mtime = useVault().notes.find((n) => n.path === path)?.mtime;
  const { words, cards, open } = useMemo(() => {
    const prose = stripFrontmatter(text).replace(/```[\s\S]*?(```|$)/g, " ").replace(/\$\$[\s\S]*?\$\$/g, " ").replace(/\[\[[^\]|]*\|/g, " ");
    const { cards, tasks } = parseNote(path, text);
    return { words: prose.match(/\p{L}[\p{L}\p{N}’'-]*/gu)?.length ?? 0, cards: cards.length, open: tasks.filter((t) => !t.done).length };
  }, [text, path]);
  if (!words) return null;
  const rows: [string, string][] = [
    [tx("Wörter"), words.toLocaleString(LOCALE)],
    [tx("Lesezeit"), tx`${Math.max(1, Math.round(words / 200))} Min.`],
    ...(cards ? ([[tx("Karteikarten"), String(cards)]] as [string, string][]) : []),
    ...(open ? ([[tx("Offene Aufgaben"), String(open)]] as [string, string][]) : []),
    ...(mtime ? ([[tx("Geändert"), ago(mtime)]] as [string, string][]) : []),
  ];
  return (
    <Section icon={<Info size={14} />} title={tx("Infos")}>
      <dl className="note-info">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Backlinks({ path }: { path: string }) {
  const revision = useStore((s) => s.revision);
  const [links, setLinks] = useState<Backlink[]>([]);
  useEffect(() => {
    let live = true;
    api
      .backlinks(path)
      .then((l) => live && setLinks(l))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [path, revision]);
  const grouped = useMemo(() => {
    const m = new Map<string, Backlink[]>();
    links.forEach((l) => m.set(l.path, [...(m.get(l.path) ?? []), l]));
    return [...m.entries()];
  }, [links]);
  return (
    <Section icon={<Link2 size={14} />} title="Backlinks" count={grouped.length}>
      {!grouped.length && <p className="rp-empty">{tx("Noch keine Notiz verlinkt hierher.")}</p>}
      {grouped.map(([p, items]) => (
        <button key={p} className="backlink" onClick={(e) => useStore.getState().openFile(p, e.metaKey ? { pane: "other" } : {})}>
          <div className="backlink-title">{stem(p)}</div>
          {items.slice(0, 3).map((it, i) => (
            <div key={i} className="backlink-ctx">
              {plain(it.ctx)}
            </div>
          ))}
        </button>
      ))}
    </Section>
  );
}

/** Lines of a backlink or note without link syntax and list marks. */
const plain = (s: string) =>
  s
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/!?\[\[([^\]#]+)(#[^\]]*)?\]\]/g, "$1")
    .replace(/!?\[\[[^\]|]*\|/g, "")
    .replace(/^(\s*(>|[-*+]|\d+\.|#+)\s*)+/, "")
    .replace(/^—\s*/, "");

/** What the notes say about the page currently shown: page links and links to its annotations. */
function PageNotes({ pdf }: { pdf: string }) {
  const { notes } = useVault();
  const page = useLecture((s) => s.pages[pdf]);
  const anns = useAnn((s) => s.byPdf[pdf] ?? EMPTY);
  const byPage = useMemo(() => {
    const pageOf = new Map(anns.map((a) => [a.id, a.page]));
    const esc = baseName(pdf).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\[\\[(?:[^\\]|#]*/)?${esc}#(?:(?:page=|p)(\\d+)|ann=([\\w-]+))[^\\]]*\\]\\]`, "gi");
    const out = new Map<number, { path: string; line: number; text: string }[]>();
    for (const n of notes) {
      // Summaries and cards made from the annotations would only repeat them.
      if (/ – (Markierungen|Karteikarten)\.md$/.test(n.path)) continue;
      n.body.split("\n").forEach((l, line) => {
        const text = plain(l.replace(re, "")).trim();
        for (const p of new Set([...l.matchAll(re)].map((m) => (m[1] ? Number(m[1]) : pageOf.get(m[2]))))) {
          if (p && text) out.set(p, [...(out.get(p) ?? []), { path: n.path, line, text }]);
        }
      });
    }
    return out;
  }, [notes, pdf, anns]);
  const list = byPage.get(page) ?? [];
  if (!list.length) return null;
  return (
    <Section icon={<NotebookPen size={14} />} title={tx`Notizen zu S. ${page}`} count={list.length}>
      {list.slice(0, 12).map((n) => (
        <button key={`${n.path}:${n.line}`} className="backlink" onClick={() => openAt(n.path, n.line, { pane: "other" })}>
          <div className="backlink-title">{stem(n.path)}</div>
          <div className="backlink-ctx">{n.text}</div>
        </button>
      ))}
    </Section>
  );
}

interface Mention {
  path: string;
  line: number;
  index: number;
  match: string;
  text: string;
}

/** Places that mention this note's name without linking it, with a one-click "Verlinken". */
function Mentions({ path }: { path: string }) {
  const { notes } = useVault();
  const title = stem(path);
  const [open, setOpen] = useState(false);
  const found = useMemo(() => {
    if (title.length < 3 || /^unbenannt/i.test(title)) return [];
    const esc = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![\\p{L}\\d])${esc}(?![\\p{L}\\d])`, "giu");
    const out: Mention[] = [];
    for (const n of notes) {
      if (n.path === path || isTemplate(n.path)) continue;
      const lines = n.body.split("\n");
      let fence = false;
      lines.forEach((l, i) => {
        if (/^\s*```/.test(l)) fence = !fence;
        if (fence || /^#{1,6}\s/.test(l)) return;
        // Ignore text inside existing links, code and math.
        const masked = l.replace(/!?\[\[[^\]]*\]\]|`[^`]*`|\$[^$]*\$|\[[^\]]*\]\([^)]*\)/g, (m) => " ".repeat(m.length));
        for (const m of masked.matchAll(re)) out.push({ path: n.path, line: i, index: m.index!, match: l.slice(m.index!, m.index! + m[0].length), text: l });
      });
    }
    return out;
  }, [notes, path, title]);
  if (!found.length) return null;
  const link = async (m: Mention) => {
    const repl = m.match === title ? `[[${title}]]` : `[[${title}|${m.match}]]`;
    const view = registry.get(m.path);
    if (view) {
      const line = view.state.doc.line(m.line + 1);
      if (line.text.slice(m.index, m.index + m.match.length) === m.match)
        view.dispatch({ changes: { from: line.from + m.index, to: line.from + m.index + m.match.length, insert: repl } });
    } else {
      const lines = (await api.readNote(m.path)).split("\n");
      const l = lines[m.line];
      if (l?.slice(m.index, m.index + m.match.length) !== m.match) return;
      lines[m.line] = l.slice(0, m.index) + repl + l.slice(m.index + m.match.length);
      await api.writeNote(m.path, lines.join("\n"));
      useStore.getState().bump();
    }
    void refreshVaultData();
  };
  return (
    <Section icon={<Unlink size={14} />} title={tx("Unverlinkte Erwähnungen")} count={found.length}>
      {!open ? (
        <button className="rp-more" onClick={() => setOpen(true)}>
          {count(found.length, "Stelle", "Stellen")} {tx("nennen „")}{title}{tx("“ ohne Link – anzeigen")}
        </button>
      ) : (
        found.slice(0, 30).map((m) => (
          <div key={`${m.path}:${m.line}:${m.index}`} className="mention">
            <button className="backlink" onClick={() => openAt(m.path, m.line)}>
              <div className="backlink-title">{stem(m.path)}</div>
              <div className="backlink-ctx">
                {m.text.slice(Math.max(0, m.index - 50), m.index).replace(/^(\s*(>|[-*+]|\d+\.)\s*)+/, "")}
                <mark>{m.match}</mark>
                {m.text.slice(m.index + m.match.length, m.index + m.match.length + 60)}
              </div>
            </button>
            <button className="mention-link" onClick={() => void link(m)} title={tx("An dieser Stelle verlinken")}>
              {tx("Verlinken")}
            </button>
          </div>
        ))
      )}
    </Section>
  );
}

const EMPTY: Annotation[] = [];
const kindIcon = { highlight: Highlighter, underline: Highlighter, note: StickyNote, area: SquareDashed, link: Link2 };

function Annotations({ pdf }: { pdf: string }) {
  const anns = useAnn((s) => s.byPdf[pdf] ?? EMPTY);
  const selected = useAnn((s) => s.selected[pdf] ?? null);
  const editing = useAnn((s) => s.editing);
  return (
    <Section icon={<Highlighter size={14} />} title={tx("Annotationen")} count={anns.length}>
      {!anns.length && <p className="rp-empty">{tx("Markiere Text im PDF, um Annotationen anzulegen.")}</p>}
      {anns.map((a) => (
        <AnnItem key={a.id} a={a} on={a.id === selected} focusComment={a.id === editing} />
      ))}
    </Section>
  );
}

/** Small picture of the area; drawn once it scrolls into view. */
export function AreaThumb({ a }: { a: Annotation }) {
  const box = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const version = useAnn((s) => s.version[a.pdf] ?? 0);
  const rects = JSON.stringify(a.rects);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      areaCanvas(a, 440)
        .then((c) => live && c && setSrc(c.toDataURL("image/png")))
        .catch(() => {});
    });
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id, rects, version]);
  return (
    <div ref={box} className="ann-thumb">
      {src ? <img src={src} alt={tx("Ausschnitt")} draggable={false} /> : <span>{tx("Bildausschnitt")}</span>}
    </div>
  );
}

function AnnItem({ a, on, focusComment }: { a: Annotation; on: boolean; focusComment: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const item = useRef<HTMLDivElement>(null);
  const [comment, setComment] = useState(a.comment);
  useEffect(() => setComment(a.comment), [a.comment]);
  useEffect(() => {
    if (focusComment) {
      ref.current?.focus();
      useAnn.getState().set({ editing: null });
    }
  }, [focusComment]);
  useEffect(() => {
    if (on) item.current?.scrollIntoView({ block: "nearest" });
  }, [on]);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "0";
      el.style.height = el.scrollHeight + "px";
    }
  }, [comment]);
  const ipad = isIpadAnn(a);
  const ink = useAnn((s) => s.ink[a.id]);
  const Icon = ipad ? PenLine : kindIcon[a.kind];
  const save = () => comment !== a.comment && void useAnn.getState().save({ ...a, comment });
  return (
    <div
      ref={item}
      className={`ann-item ${on ? "on" : ""}`}
      style={{ ["--ann" as string]: colorValue(a.color) }}
      onClick={() => {
        useAnn.getState().select(a.pdf, a.id);
        useStore.getState().openFile(a.pdf, { jump: { annId: a.id } });
      }}
    >
      <div className="ann-item-head">
        <Icon size={12} />
        <span>{tx("S.")} {a.page}{ipad && " · iPad"}</span>
        <div className="ml-auto flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 ann-item-actions">
          <button
            className="icon-btn sm"
            title={tx("In Notiz zitieren")}
            onClick={(e) => {
              e.stopPropagation();
              if (a.kind === "area") void quoteArea(a);
              else quoteIntoNote(a);
            }}
          >
            <Quote size={12} />
          </button>
          {ink && (
            <button
              className="icon-btn sm"
              title={tx("Erkannte Handschrift als Text zitieren")}
              onClick={(e) => {
                e.stopPropagation();
                quoteIntoNote({ ...a, text: ink.replace(/\n/g, " ") });
              }}
            >
              <Type size={12} />
            </button>
          )}
          {!ipad && (
            <button
              className="icon-btn sm"
              title={tx("Löschen")}
              onClick={(e) => {
                e.stopPropagation();
                void useAnn.getState().remove(a.pdf, a.id);
              }}
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      </div>
      {a.text && <div className="ann-item-text">{a.text}</div>}
      {a.kind === "area" && !a.text && <AreaThumb a={a} />}
      {ink && <div className="ann-ink" title={tx("Erkannte Handschrift")}>{ink}</div>}
      <textarea
        ref={ref}
        className="ann-comment"
        placeholder={tx("Kommentar …")}
        value={comment}
        rows={1}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setComment(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || !e.shiftKey)) {
            e.preventDefault();
            (e.target as HTMLTextAreaElement).blur();
          }
        }}
      />
    </div>
  );
}
