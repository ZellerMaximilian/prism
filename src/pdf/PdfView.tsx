import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import { DOC_OPTS, dropPdf, indexPendingPdfs } from "./pdfCache";
import { setPage, toggleLecture, useLecture } from "../lib/lecture";
import { toggleIpad } from "../lib/ipad";
import { loadPos, savePos } from "./position";
import { syncIpadAnns } from "./ipadAnns";
import { quoteArea, saveCanvas } from "./areaImage";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  EyeOff,
  GraduationCap,
  Highlighter,
  ListChecks,
  MessageSquarePlus,
  Minus,
  MousePointer2,
  NotebookPen,
  Plus,
  Quote,
  Search,
  SquareDashed,
  StickyNote,
  Tablet,
  Trash2,
  Underline,
  X,
} from "lucide-react";
import { summarizeAnnotations } from "./summary";
import { cardFromAnnotation, coverArea } from "./cards";
import { api, Annotation, Rect } from "../lib/api";
import { useStore } from "../store";
import { COLORS, anchorFor, cleanPdfText, colorValue, copyAsLink, isIpadAnn, newAnnotation, quoteIntoNote, useAnn } from "./annStore";
import { tx, txErr } from "../lib/i18n";


type Tool = "select" | "area" | "note";
interface PageSize {
  w: number;
  h: number;
}
interface Popover {
  x: number;
  y: number;
  page: number;
  rects: Rect[];
  text: string;
}

const EMPTY: Annotation[] = [];

interface SearchState {
  open: boolean;
  q: string;
  /** every match as (page, index on that page) */
  matches: { page: number; i: number }[];
  cur: number;
}

/** Text of each page, joined exactly like the text layer's spans so offsets line up. */
async function pageTexts(doc: PDFDocumentProxy): Promise<string[]> {
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    out.push(tc.items.map((it) => ("str" in it ? it.str : "")).join("").toLowerCase());
  }
  return out;
}

const countIn = (hay: string, needle: string) => {
  let n = 0;
  for (let i = hay.indexOf(needle); i >= 0 && needle; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
};

export function PdfView({ path, pane }: { path: string; pane: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [scale, setScale] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [color, setColor] = useState<string>("yellow");
  const [pop, setPop] = useState<Popover | null>(null);
  const [current, setCurrent] = useState(1);
  const shownPage = useRef(1);
  shownPage.current = current;
  const [flash, setFlash] = useState<string | null>(null);
  const anns = useAnn((s) => s.byPdf[path] ?? EMPTY);
  const selected = useAnn((s) => s.selected[path] ?? null);
  const jump = useStore((s) => s.jumps[path]);
  const fit = useRef(true);
  const restored = useRef(false);
  const texts = useRef<Promise<string[]> | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState<SearchState>({ open: false, q: "", matches: [], cur: 0 });

  const writing = useLecture((s) => s.session?.pdf === path);
  useEffect(() => void (doc && setPage(path, current)), [doc, path, current]);
  const onIpad = useStore((s) => !!s.files.find((f) => f.path === path)?.ipad);

  // ---------- load (and reload when the file changes, e.g. after writing on the iPad) ----------
  useEffect(() => {
    let cancelled = false;
    type Task = ReturnType<typeof pdfjs.getDocument>;
    let shownTask: Task | null = null;
    let pending: Task | null = null;
    let shownStamp = -1;
    let lastSeen = -1;
    let busy = true;
    const stampOf = async () => (await api.fileStamps([path]))[0];
    /** Show the file as it is now. The old pages stay until the new ones are ready. */
    const show = async () => {
      const stamp = await stampOf();
      const data = await api.readBinary(path);
      if (cancelled) return;
      const task = (pending = pdfjs.getDocument({ data, ...DOC_OPTS }));
      try {
        const loaded = await task.promise;
        const list: PageSize[] = [];
        for (let i = 1; i <= loaded.numPages; i++) {
          const vp = (await loaded.getPage(i)).getViewport({ scale: 1 });
          list.push({ w: vp.width, h: vp.height });
        }
        if (cancelled) return;
        const first = !shownTask;
        texts.current = null;
        setSizes(list);
        setDoc(loaded);
        setError(null);
        if (first) {
          const saved = loadPos(path);
          const width = scroller.current?.clientWidth ?? 900;
          fit.current = saved ? saved.fit : true;
          setScale(saved && !saved.fit ? saved.scale : Math.min(2.5, Math.max(0.3, (width - 64) / list[0].w)));
        }
        const old = shownTask;
        shownTask = task;
        pending = null;
        shownStamp = stamp;
        dropPdf(path);
        void syncIpadAnns(path, loaded, !!useStore.getState().files.find((f) => f.path === path)?.ipad);
        // Let the pages switch to the new document before the old one goes away.
        if (old) setTimeout(() => void old.destroy(), 1000);
      } catch (e) {
        void task.destroy();
        pending = null;
        throw e;
      }
    };
    setDoc(null);
    setError(null);
    restored.current = false;
    texts.current = null;
    (async () => {
      try {
        await show();
      } catch (e) {
        if (!cancelled) setError(txErr(e));
      }
      busy = false;
    })();
    const poll = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const now = await stampOf();
        // Wait until the file stopped changing, the sync may still be writing it.
        if (!cancelled && now && now !== shownStamp && now === lastSeen) {
          await show();
          void indexPendingPdfs();
        }
        lastSeen = now;
      } catch {
        lastSeen = -1; // half-written file: try again
      }
      busy = false;
    }, 2000);
    void useAnn.getState().load(path);
    return () => {
      cancelled = true;
      clearInterval(poll);
      void pending?.destroy();
      void shownTask?.destroy();
    };
  }, [path]);

  // ---------- zoom (keeps the reading position) ----------
  const zoomTo = useCallback((next: number, keepFit = false) => {
    const el = scroller.current;
    if (!keepFit) fit.current = false;
    setScale((prev) => {
      const s = Math.min(4, Math.max(0.3, next));
      if (el && prev) {
        const ratio = el.scrollTop / Math.max(1, el.scrollHeight);
        requestAnimationFrame(() => (el.scrollTop = ratio * el.scrollHeight));
      }
      return s;
    });
  }, []);
  const fitWidth = () => {
    if (!sizes[0] || !scroller.current) return;
    fit.current = true;
    zoomTo((scroller.current.clientWidth - 64) / sizes[0].w, true);
  };

  // Keep "fit width" when the pane is resized (split view, sidebar, window).
  useEffect(() => {
    const el = scroller.current;
    if (!el || !sizes[0]) return;
    let last = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (!fit.current || Math.abs(el.clientWidth - last) < 4) return;
      last = el.clientWidth;
      zoomTo((el.clientWidth - 64) / sizes[0].w, true);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [sizes, zoomTo]);

  // Restore where you stopped reading (unless a link says where to go).
  useEffect(() => {
    if (!doc || !scale || restored.current) return;
    restored.current = true;
    const saved = loadPos(path);
    if (!saved || jump) return;
    requestAnimationFrame(() => {
      const el = scroller.current;
      if (el) el.scrollTop = saved.ratio * el.scrollHeight;
    });
  }, [doc, scale, path, jump]);

  // Remember position and zoom.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !doc) return;
    let t: ReturnType<typeof setTimeout>;
    const save = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        savePos(path, { ratio: el.scrollTop / Math.max(1, el.scrollHeight), scale, fit: fit.current, page: shownPage.current, pages: doc.numPages, at: Date.now() });
      }, 300);
    };
    el.addEventListener("scroll", save, { passive: true });
    save();
    return () => {
      clearTimeout(t);
      el.removeEventListener("scroll", save);
    };
  }, [doc, scale, path]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      fit.current = false;
      setScale((s) => Math.min(4, Math.max(0.3, s * Math.exp(-e.deltaY * 0.01))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // ---------- jumps from links ----------
  const scrollToPage = useCallback((page: number, yFrac = 0) => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-page="${page}"]`);
    if (!el || !scroller.current) return;
    scroller.current.scrollTo({ top: el.offsetTop - 24 + yFrac * el.offsetHeight - (yFrac ? 120 : 0), behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (!jump || !doc || !scale) return;
    const run = () => {
      if (jump.annId) {
        const a = useAnn.getState().byPdf[path]?.find((x) => x.id === jump.annId);
        if (!a) return false;
        scrollToPage(a.page, a.rects[0]?.y ?? 0);
        useAnn.getState().select(path, a.id);
        setFlash(a.id);
        setTimeout(() => setFlash(null), 1600);
      } else if (jump.page) scrollToPage(jump.page);
      if (jump.search) void runSearch(jump.search, jump.page);
      return true;
    };
    // Annotations may still be loading.
    if (!run()) {
      const unsub = useAnn.subscribe(() => run() && unsub());
      return unsub;
    }
  }, [jump, doc, scale, path, scrollToPage]);

  // ---------- search (⌘F) ----------
  async function runSearch(q: string, preferPage?: number) {
    const needle = q.trim().toLowerCase();
    setSearch((s) => ({ ...s, open: true, q }));
    if (!doc || !needle) return setSearch((s) => ({ ...s, q, matches: [], cur: 0 }));
    texts.current ??= pageTexts(doc);
    const all = await texts.current;
    const matches: SearchState["matches"] = [];
    all.forEach((t, p) => {
      const n = countIn(t, needle);
      for (let i = 0; i < n; i++) matches.push({ page: p + 1, i });
    });
    let cur = 0;
    const from = preferPage ?? current;
    const idx = matches.findIndex((m) => m.page >= from);
    if (idx >= 0) cur = idx;
    setSearch({ open: true, q, matches, cur });
    if (matches[cur]) scrollToPage(matches[cur].page);
  }
  const stepSearch = (d: number) =>
    setSearch((s) => {
      if (!s.matches.length) return s;
      const cur = (s.cur + d + s.matches.length) % s.matches.length;
      scrollToPage(s.matches[cur].page);
      return { ...s, cur };
    });
  const openSearch = () => {
    setSearch((s) => ({ ...s, open: true }));
    setTimeout(() => {
      searchInput.current?.focus();
      searchInput.current?.select();
    }, 0);
  };
  const activeMatch = search.open ? search.matches[search.cur] : undefined;

  // ---------- current page indicator ----------
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const mid = el.scrollTop + el.clientHeight / 3;
    const pages = el.querySelectorAll<HTMLElement>("[data-page]");
    for (const p of pages) {
      if (p.offsetTop + p.offsetHeight > mid) {
        setCurrent(Number(p.dataset.page));
        break;
      }
    }
    if (pop) setPop(null);
  };

  // ---------- text selection → popover ----------
  /** The current text selection inside this PDF, in page-relative coordinates. */
  const readSelection = (): Popover | null => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !scroller.current) return null;
    const range = sel.getRangeAt(0);
    const startEl = (range.startContainer as Node).parentElement?.closest<HTMLElement>("[data-page]");
    if (!startEl || !scroller.current.contains(startEl)) return null;
    const page = Number(startEl.dataset.page);
    const box = startEl.getBoundingClientRect();
    const raw = Array.from(range.getClientRects()).filter(
      (r) => r.width > 1 && r.height > 1 && r.bottom > box.top && r.top < box.bottom && r.height < box.height / 4,
    );
    if (!raw.length) return null;
    const rects = mergeRects(
      raw.map((r) => ({
        x: (r.left - box.left) / box.width,
        y: (r.top - box.top) / box.height,
        w: r.width / box.width,
        h: r.height / box.height,
      })),
    );
    const last = raw[raw.length - 1];
    const sb = scroller.current.getBoundingClientRect();
    return {
      x: Math.min(Math.max(last.right - sb.left, 190), sb.width - 190) + scroller.current.scrollLeft,
      y: last.bottom - sb.top + scroller.current.scrollTop + 6,
      page,
      rects,
      text: cleanPdfText(sel.toString()),
    };
  };

  const onMouseUp = (e: React.MouseEvent) => {
    if (tool !== "select" || (e.target as HTMLElement).closest(".pdf-pop")) return;
    setTimeout(() => {
      const p = readSelection();
      if (p) setPop(p);
    }, 0);
  };

  /** ⌘C: copy the clean text, and remember the spot so pasting into a note makes a link. */
  const copySelection = (p: Popover | null, clipboard?: DataTransfer | null) => {
    if (!p?.text) return false;
    if (clipboard) clipboard.setData("text/plain", p.text);
    else {
      void navigator.clipboard.writeText(p.text);
      window.getSelection()?.removeAllRanges();
    }
    copyAsLink(p.text, anchorFor({ pdf: path, page: p.page, rects: p.rects, text: p.text }, color));
    useStore.getState().notify(tx("Kopiert – in einer Notiz mit ⌘V als Link einfügen"));
    setPop(null);
    return true;
  };

  const createFromSelection = async (kind: "highlight" | "underline", c = color) => {
    if (!pop) return null;
    const ann = await useAnn.getState().save(
      newAnnotation({ pdf: path, page: pop.page, kind, color: c, rects: pop.rects, text: pop.text }),
    );
    window.getSelection()?.removeAllRanges();
    setPop(null);
    return ann;
  };

  // ---------- area & note tools ----------
  const onAreaDone = async (page: number, rect: Rect, canvas: HTMLCanvasElement | null) => {
    setTool("select");
    if (!canvas || rect.w < 0.01 || rect.h < 0.01) return;
    const sx = rect.x * canvas.width;
    const sy = rect.y * canvas.height;
    const sw = rect.w * canvas.width;
    const sh = rect.h * canvas.height;
    const out = document.createElement("canvas");
    out.width = Math.round(sw);
    out.height = Math.round(sh);
    out.getContext("2d")!.drawImage(canvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
    const ann = await useAnn.getState().save(newAnnotation({ pdf: path, page, kind: "area", color, rects: [rect] }));
    useAnn.getState().select(path, ann.id);
    quoteIntoNote(ann, await saveCanvas(out));
  };

  const onNoteClick = async (page: number, x: number, y: number) => {
    setTool("select");
    const ann = await useAnn.getState().save(
      newAnnotation({ pdf: path, page, kind: "note", color, rects: [{ x, y, w: 0, h: 0 }] }),
    );
    useAnn.getState().select(path, ann.id);
    useAnn.getState().set({ editing: ann.id });
    useStore.getState().set({ rightOpen: true });
  };

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useStore.getState().focusedPane !== pane) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement).isContentEditable) return;
      if (e.metaKey && !e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        return openSearch();
      }
      if (e.key === "Escape") {
        setSearch((s) => ({ ...s, open: false }));
        setPop(null);
        setTool("select");
        useAnn.getState().select(path, null);
      }
      if ((e.key === "Backspace" || e.key === "Delete") && selected) void useAnn.getState().remove(path, selected);
      if (e.metaKey && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        zoomTo(scale * 1.15);
      }
      if (e.metaKey && e.key === "-") {
        e.preventDefault();
        zoomTo(scale / 1.15);
      }
      if (e.metaKey && e.key === "0") {
        e.preventDefault();
        fitWidth();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const selAnn = anns.find((a) => a.id === selected) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col" onMouseDown={() => useStore.getState().focusPane(pane)}>
      <div className="pdf-toolbar">
        <div className="flex items-center gap-0.5">
          <ToolBtn on={tool === "select"} onClick={() => setTool("select")} title={tx("Text markieren (Auswahl)")}>
            <MousePointer2 size={15} />
          </ToolBtn>
          <ToolBtn on={tool === "area"} onClick={() => setTool("area")} title={tx("Bereich ausschneiden → als Bild in Notiz")}>
            <SquareDashed size={15} />
          </ToolBtn>
          <ToolBtn on={tool === "note"} onClick={() => setTool("note")} title={tx("Notiz an Stelle anheften")}>
            <StickyNote size={15} />
          </ToolBtn>
          <div className="pdf-colors flex items-center gap-0.5">
            <div className="mx-2 h-4 w-px bg-[var(--border)]" />
            {COLORS.map((c) => (
              <button
                key={c.id}
                title={c.label}
                onClick={() => setColor(c.id)}
                className={`color-dot ${color === c.id ? "on" : ""}`}
                style={{ background: c.value }}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1 text-xs text-[var(--fg-muted)]">
          {search.open ? (
            <div className="pdf-search">
              <Search size={13} />
              <input
                ref={searchInput}
                value={search.q}
                placeholder={tx("Im PDF suchen …")}
                onChange={(e) => void runSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    stepSearch(e.shiftKey ? -1 : 1);
                  }
                  if (e.key === "Escape") setSearch((s) => ({ ...s, open: false }));
                }}
              />
              <span className="tabular-nums">
                {search.q.trim() ? `${search.matches.length ? search.cur + 1 : 0}/${search.matches.length}` : ""}
              </span>
              <button className="icon-btn sm" title={tx("Vorheriger Treffer (⇧↵)")} onClick={() => stepSearch(-1)}>
                <ChevronUp size={13} />
              </button>
              <button className="icon-btn sm" title={tx("Nächster Treffer (↵)")} onClick={() => stepSearch(1)}>
                <ChevronDown size={13} />
              </button>
              <button className="icon-btn sm" title={tx("Suche schließen (esc)")} onClick={() => setSearch((s) => ({ ...s, open: false }))}>
                <X size={13} />
              </button>
            </div>
          ) : (
            <ToolBtn onClick={openSearch} title={tx("Im PDF suchen (⌘F)")}>
              <Search size={14} />
            </ToolBtn>
          )}
          <ToolBtn
            on={writing}
            onClick={() => void toggleLecture(path, pane).catch((e) => useStore.getState().notify(txErr(e)))}
            title={writing ? tx("Mitschreiben beenden") : tx("Mitschreiben: Notiz daneben, jeder Absatz merkt sich die Seite")}
          >
            <NotebookPen size={15} />
          </ToolBtn>
          <ToolBtn on={onIpad} onClick={() => void toggleIpad(path, onIpad)} title={onIpad ? tx("Im iPad-Ordner – klicken zum Zurückholen") : tx("Aufs iPad legen (OneDrive)")}>
            <Tablet size={15} />
          </ToolBtn>
          <ToolBtn onClick={() => void summarizeAnnotations(path)} title={tx("Zusammenfassung aller Markierungen als Notiz")}>
            <ListChecks size={15} />
          </ToolBtn>
          <div className="mx-1 h-4 w-px bg-[var(--border)]" />
          <span className="pdf-pageinfo whitespace-nowrap tabular-nums">
            {current} / {sizes.length || "–"}
          </span>
          <div className="mx-2 h-4 w-px bg-[var(--border)]" />
          <ToolBtn onClick={() => zoomTo(scale / 1.15)} title={tx("Verkleinern (⌘−)")}>
            <Minus size={14} />
          </ToolBtn>
          <button className="w-12 rounded px-1 py-0.5 tabular-nums hover:bg-[var(--hover)]" onClick={fitWidth} title={tx("An Breite anpassen (⌘0)")}>
            {Math.round(scale * 100)}%
          </button>
          <ToolBtn onClick={() => zoomTo(scale * 1.15)} title={tx("Vergrößern (⌘+)")}>
            <Plus size={14} />
          </ToolBtn>
        </div>
      </div>

      <div
        ref={scroller}
        className={`pdf-scroll tool-${tool}`}
        onScroll={onScroll}
        onMouseUp={onMouseUp}
        onCopy={(e) => {
          if (copySelection(readSelection(), e.clipboardData)) e.preventDefault();
        }}
        onMouseDown={(e) => {
          if (!(e.target as HTMLElement).closest(".pdf-pop")) setPop(null);
          if (!(e.target as HTMLElement).closest(".ann")) useAnn.getState().select(path, null);
        }}
      >
        {error && <div className="p-8 text-sm text-red-500">{tx("PDF konnte nicht geöffnet werden:")} {error}</div>}
        {doc &&
          scale > 0 &&
          sizes.map((s, i) => (
            <PdfPage
              key={i}
              doc={doc}
              num={i + 1}
              size={s}
              scale={scale}
              tool={tool}
              anns={anns}
              selected={selected}
              flash={flash}
              searchQ={search.open ? search.q.trim().toLowerCase() : ""}
              activeHit={activeMatch?.page === i + 1 ? activeMatch.i : -1}
              onSelect={(id) => useAnn.getState().select(path, id)}
              onArea={onAreaDone}
              onNote={onNoteClick}
            />
          ))}

        {pop && (
          <div className="pdf-pop" style={{ left: pop.x, top: pop.y }} onMouseDown={(e) => e.preventDefault()}>
            {COLORS.map((c) => (
              <button
                key={c.id}
                title={tx`Markieren: ${c.label}`}
                className="color-dot"
                style={{ background: c.value }}
                onClick={() => createFromSelection("highlight", c.id)}
              />
            ))}
            <div className="mx-1 h-4 w-px bg-[var(--border)]" />
            <PopBtn title={tx("Unterstreichen")} onClick={() => createFromSelection("underline")}>
              <Underline size={14} />
            </PopBtn>
            <PopBtn
              title={tx("Kommentieren")}
              onClick={async () => {
                const a = await createFromSelection("highlight");
                if (a) {
                  useAnn.getState().select(path, a.id);
                  useAnn.getState().set({ editing: a.id });
                  useStore.getState().set({ rightOpen: true });
                }
              }}
            >
              <MessageSquarePlus size={14} />
            </PopBtn>
            <PopBtn
              title={tx("Markieren und in Notiz zitieren")}
              onClick={async () => {
                const a = await createFromSelection("highlight");
                if (a) quoteIntoNote(a);
              }}
              label={tx("Zitieren")}
            >
              <Quote size={14} />
            </PopBtn>
            <PopBtn title={tx("Als Link kopieren (⌘C) – in Notiz mit ⌘V einfügen")} onClick={() => copySelection(pop)} label="Link">
              <Copy size={14} />
            </PopBtn>
          </div>
        )}

        {selAnn && !pop && <AnnPopover ann={selAnn} scroller={scroller} />}
      </div>
    </div>
  );
}

/** Small action bar under the selected annotation. */
function AnnPopover({ ann, scroller }: { ann: Annotation; scroller: React.RefObject<HTMLDivElement | null> }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  useEffect(() => setQuestion(null), [ann.id]);
  useLayoutEffect(() => {
    const sc = scroller.current;
    const el = sc?.querySelector<HTMLElement>(`[data-ann="${ann.id}"]`);
    if (!sc || !el) return setPos(null);
    const r = el.getBoundingClientRect();
    const sb = sc.getBoundingClientRect();
    const half = 150;
    const x = Math.min(Math.max(r.left + r.width / 2 - sb.left, half + 8), sb.width - half - 8);
    setPos({ x: x + sc.scrollLeft, y: r.bottom - sb.top + sc.scrollTop + 6 });
  }, [ann, scroller]);
  if (!pos) return null;
  const ipad = isIpadAnn(ann);
  const update = (p: Partial<Annotation>) => void useAnn.getState().save({ ...ann, ...p });
  return (
    <div className="pdf-pop" style={{ left: pos.x, top: pos.y }} onMouseDown={(e) => e.stopPropagation()}>
      {!ipad && COLORS.map((c) => (
        <button
          key={c.id}
          title={c.label}
          className={`color-dot ${ann.color === c.id ? "on" : ""}`}
          style={{ background: c.value }}
          onClick={() => update({ color: c.id, kind: ann.kind === "link" ? "highlight" : ann.kind })}
        />
      ))}
      {!ipad && <div className="mx-1 h-4 w-px bg-[var(--border)]" />}
      {!ipad && (ann.kind === "highlight" || ann.kind === "underline") && (
        <PopBtn title={tx("Unterstreichen / Markieren")} onClick={() => update({ kind: ann.kind === "underline" ? "highlight" : "underline" })}>
          {ann.kind === "underline" ? <Highlighter size={14} /> : <Underline size={14} />}
        </PopBtn>
      )}
      {ann.kind === "link" && (
        <PopBtn title={tx("Farbig markieren")} onClick={() => update({ kind: "highlight" })}>
          <Highlighter size={14} />
        </PopBtn>
      )}
      <PopBtn
        title={tx("Kommentieren")}
        onClick={() => {
          useAnn.getState().set({ editing: ann.id });
          useStore.getState().set({ rightOpen: true });
        }}
      >
        <MessageSquarePlus size={14} />
      </PopBtn>
      <PopBtn title={tx("In Notiz zitieren")} onClick={() => (ann.kind === "area" ? void quoteArea(ann) : quoteIntoNote(ann))} label={tx("Zitieren")}>
        <Quote size={14} />
      </PopBtn>
      {ann.text && (
        <PopBtn
          title={tx("Als Link kopieren – in Notiz mit ⌘V einfügen")}
          onClick={() => {
            void navigator.clipboard.writeText(ann.text);
            copyAsLink(ann.text, Promise.resolve(ann));
            useStore.getState().notify(tx("Kopiert – in einer Notiz mit ⌘V als Link einfügen"));
          }}
          label="Link"
        >
          <Copy size={14} />
        </PopBtn>
      )}
      <PopBtn title={tx("Karteikarte aus dieser Stelle")} onClick={() => setQuestion((q) => (q === null ? "" : null))} label={tx("Karte")}>
        <GraduationCap size={14} />
      </PopBtn>
      {ann.kind === "area" && (
        <PopBtn title={tx("Teile abdecken und abfragen")} onClick={() => void coverArea(ann).catch((e) => useStore.getState().notify(txErr(e)))} label={tx("Abdecken")}>
          <EyeOff size={14} />
        </PopBtn>
      )}
      {!ipad && (
        <PopBtn title={tx("Löschen (⌫)")} onClick={() => void useAnn.getState().remove(ann.pdf, ann.id)}>
          <Trash2 size={14} />
        </PopBtn>
      )}
      {question !== null && (
        <div className="pop-card" onKeyDown={(e) => e.stopPropagation()}>
          <input
            autoFocus
            value={question}
            placeholder={tx("Frage – Antwort ist die markierte Stelle")}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuestion(null);
              if (e.key === "Enter" && question.trim()) {
                void cardFromAnnotation(ann, question);
                setQuestion(null);
              }
            }}
          />
          <span className="text-[11px] text-[var(--fg-muted)]">↵</span>
        </div>
      )}
    </div>
  );
}

interface PageProps {
  doc: PDFDocumentProxy;
  num: number;
  size: PageSize;
  scale: number;
  tool: Tool;
  anns: Annotation[];
  selected: string | null;
  flash: string | null;
  searchQ: string;
  activeHit: number;
  onSelect(id: string): void;
  onArea(page: number, rect: Rect, canvas: HTMLCanvasElement | null): void;
  onNote(page: number, x: number, y: number): void;
}

const PdfPage = memo(function PdfPage({ doc, num, size, scale, tool, anns, selected, flash, searchQ, activeHit, onSelect, onArea, onNote }: PageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [layerReady, setLayerReady] = useState(0);
  const [hits, setHits] = useState<Rect[][]>([]);
  const activeRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const w = size.w * scale;
  const h = size.h * scale;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "1200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) {
      const c = canvasRef.current;
      if (c) {
        c.width = 0;
        c.height = 0;
      }
      if (textRef.current) textRef.current.innerHTML = "";
      return;
    }
    let task: RenderTask | null = null;
    let textLayer: pdfjs.TextLayer | null = null;
    let cancelled = false;
    (async () => {
      try {
      const page: PDFPageProxy = await doc.getPage(num);
      if (cancelled) return;
      const viewport = page.getViewport({ scale });
      const dpr = window.devicePixelRatio || 1;
      const canvas = canvasRef.current!;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      task = page.render({ canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      await task.promise;
      if (cancelled || !textRef.current) return;
      textRef.current.innerHTML = "";
      textLayer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: textRef.current, viewport });
      await textLayer.render();
      // pdf.js' viewer adds this block; it keeps drag-selections from spilling over the page.
      const end = document.createElement("div");
      end.className = "endOfContent";
      textRef.current?.appendChild(end);
      setRenderError(null);
      setLayerReady((n) => n + 1);
      } catch (e) {
        const msg = e instanceof Error ? `${e.name}: ${e.message}` : txErr(e);
        if (!cancelled && !/cancel/i.test(msg)) {
          console.error(tx("PDF-Seite"), num, e);
          setRenderError(msg);
        }
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
      textLayer?.cancel();
    };
  }, [visible, scale, doc, num]);

  // Find search matches in the rendered text layer and turn them into rectangles.
  useEffect(() => {
    const layer = textRef.current;
    const page = ref.current;
    if (!layer || !page || !searchQ || !visible) return setHits([]);
    const nodes: { node: Text; start: number }[] = [];
    let text = "";
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      nodes.push({ node: n as Text, start: text.length });
      text += (n as Text).data;
    }
    const lower = text.toLowerCase();
    const box = page.getBoundingClientRect();
    const at = (off: number) => {
      let k = nodes.length - 1;
      while (k > 0 && nodes[k].start > off) k--;
      return { node: nodes[k].node, offset: Math.min(off - nodes[k].start, nodes[k].node.data.length) };
    };
    const found: Rect[][] = [];
    for (let i = lower.indexOf(searchQ); i >= 0 && nodes.length; i = lower.indexOf(searchQ, i + searchQ.length)) {
      const range = document.createRange();
      const a = at(i);
      const b = at(i + searchQ.length);
      range.setStart(a.node, a.offset);
      range.setEnd(b.node, b.offset);
      found.push(
        Array.from(range.getClientRects())
          .filter((r) => r.width > 0.5)
          .map((r) => ({ x: (r.left - box.left) / box.width, y: (r.top - box.top) / box.height, w: r.width / box.width, h: r.height / box.height })),
      );
    }
    setHits(found);
  }, [searchQ, layerReady, visible, scale]);

  useEffect(() => {
    if (activeHit >= 0) activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeHit, hits]);

  const pageAnns = anns.filter((a) => a.page === num);

  const rel = (e: React.MouseEvent) => {
    const b = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height };
  };

  return (
    <div
      ref={ref}
      data-page={num}
      className="pdf-page"
      style={{ width: w, height: h, ["--total-scale-factor" as string]: scale }}
      onMouseDown={(e) => {
        // Like pdf.js' viewer: while dragging, stretch the end-of-content block so the
        // selection does not jump to the start of the page when the pointer leaves the text.
        if (tool === "select" && textRef.current) {
          const layer = textRef.current;
          layer.classList.add("selecting");
          window.addEventListener("mouseup", () => layer.classList.remove("selecting"), { once: true });
        }
        if (tool === "area") {
          e.preventDefault();
          const p = rel(e);
          setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
        }
      }}
      onMouseMove={(e) => {
        if (drag) {
          const p = rel(e);
          setDrag({ ...drag, x1: p.x, y1: p.y });
        }
      }}
      onMouseUp={() => {
        if (!drag) return;
        const r = { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
        setDrag(null);
        onArea(num, r, canvasRef.current);
      }}
      onClick={(e) => {
        const p = rel(e);
        if (tool === "note") return onNote(num, p.x, p.y);
        if (tool !== "select") return;
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) return;
        // Highlights sit below the text layer, so hit-test them by position.
        const size = (a: Annotation) => a.rects.reduce((n, r) => n + r.w * r.h, 0);
        const hit = [...pageAnns]
          .reverse()
          .sort((a, b) => size(a) - size(b))
          .find((a) => a.kind !== "note" && a.rects.some((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y - 0.003 && p.y <= r.y + r.h + 0.003));
        if (hit) onSelect(hit.id);
      }}
    >
      <canvas ref={canvasRef} style={{ width: w, height: h }} />
      <div className="ann-layer">
        {hits.map((rs, i) =>
          rs.map((r, j) => (
            <div
              key={`${i}-${j}`}
              ref={i === activeHit && j === 0 ? activeRef : undefined}
              className={`search-hit ${i === activeHit ? "cur" : ""}`}
              style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
            />
          )),
        )}
        {pageAnns
          .filter((a) => a.kind !== "note")
          .map((a) => (
            <AnnShape key={a.id} a={a} on={selected === a.id} flash={flash === a.id} onSelect={onSelect} />
          ))}
      </div>
      <div ref={textRef} className="textLayer" />
      <div className="ann-layer ann-top">
        {pageAnns
          .filter((a) => a.kind === "note")
          .map((a) => (
            <AnnShape key={a.id} a={a} on={selected === a.id} flash={flash === a.id} onSelect={onSelect} />
          ))}
      </div>
      {drag && (
        <div
          className="area-drag"
          style={{
            left: `${Math.min(drag.x0, drag.x1) * 100}%`,
            top: `${Math.min(drag.y0, drag.y1) * 100}%`,
            width: `${Math.abs(drag.x1 - drag.x0) * 100}%`,
            height: `${Math.abs(drag.y1 - drag.y0) * 100}%`,
          }}
        />
      )}
      <div className="pdf-pagenum">{num}</div>
      {renderError && <div className="absolute inset-x-4 top-4 z-10 rounded bg-red-50 p-2 text-xs text-red-700">{tx("Seite konnte nicht gerendert werden:")} {renderError}</div>}
    </div>
  );
});

function AnnShape({ a, on, flash, onSelect }: { a: Annotation; on: boolean; flash: boolean; onSelect(id: string): void }) {
  const c = colorValue(a.color);
  const cls = `ann ann-${a.kind} ${isIpadAnn(a) ? "ann-ipad" : ""} ${on ? "on" : ""} ${flash ? "flash" : ""}`;
  const pick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelect(a.id);
  };
  if (a.kind === "note") {
    const r = a.rects[0];
    return (
      <div
        data-ann={a.id}
        className={cls}
        style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, background: c }}
        onMouseDown={pick}
        title={a.comment || tx("Notiz")}
      >
        <StickyNote size={13} />
      </div>
    );
  }
  return (
    <>
      {a.rects.map((r, i) => (
        <div
          key={i}
          data-ann={i === a.rects.length - 1 ? a.id : undefined}
          className={cls}
          style={{
            left: `${r.x * 100}%`,
            top: `${r.y * 100}%`,
            width: `${r.w * 100}%`,
            height: `${r.h * 100}%`,
            ["--ann" as string]: c,
          }}
          onMouseDown={pick}
          title={a.comment || undefined}
        />
      ))}
    </>
  );
}

function ToolBtn({ on, onClick, title, children }: { on?: boolean; onClick(): void; title: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={title} aria-label={title} className={`icon-btn ${on ? "on" : ""}`}>
      {children}
    </button>
  );
}

function PopBtn({ onClick, title, label, children }: { onClick(): void; title: string; label?: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={title} aria-label={title} className="pop-btn">
      {children}
      {label && <span>{label}</span>}
    </button>
  );
}

/** Merge client rects of a text selection into one rect per line. */
function mergeRects(rects: Rect[]): Rect[] {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: Rect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    const sameLine = last && Math.abs(last.y + last.h / 2 - (r.y + r.h / 2)) < Math.min(last.h, r.h) * 0.5;
    if (sameLine && r.x <= last.x + last.w + 0.02) {
      const x = Math.min(last.x, r.x);
      const y = Math.min(last.y, r.y);
      last.w = Math.max(last.x + last.w, r.x + r.w) - x;
      last.h = Math.max(last.y + last.h, r.y + r.h) - y;
      last.x = x;
      last.y = y;
    } else out.push({ ...r });
  }
  return out;
}
