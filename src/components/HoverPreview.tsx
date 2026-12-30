import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import katex from "katex";
import { BookOpen, FileText } from "lucide-react";
import { api, Annotation, baseName, stem } from "../lib/api";
import { stripFrontmatter } from "../lib/frontmatter";
import { resolveTarget, useStore } from "../store";
import { parsePictureFrag } from "../lib/occlusion";
import { loadDiagram } from "../lib/drawio";
import { loadPdf } from "../pdf/pdfCache";
import { colorValue, isIpadAnn, useAnn } from "../pdf/annStore";
import { getMacros } from "../editor/mathMacros";
import { tx } from "../lib/i18n";

interface HoverState {
  target: string | null;
  rect: DOMRect | null;
}
const useHover = create<HoverState>(() => ({ target: null, rect: null }));

let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;

/** Called by link widgets in the editor. */
export const hoverPreview = {
  enter(target: string, el: HTMLElement) {
    clearTimeout(hideTimer);
    clearTimeout(showTimer);
    showTimer = setTimeout(() => useHover.setState({ target, rect: el.getBoundingClientRect() }), 380);
  },
  leave() {
    clearTimeout(showTimer);
    hideTimer = setTimeout(() => useHover.setState({ target: null, rect: null }), 220);
  },
  hideNow() {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    useHover.setState({ target: null, rect: null });
  },
};

// ---------- PDF snippets ----------

const imageCache = new Map<string, { src: string; w: number; h: number }>();

/** Render the part of a PDF page around an annotation (or the top of a page) to an image. */
export async function pdfSnippet(pdf: string, page: number, ann: Annotation | null) {
  const key = `${pdf}#${page}#${ann?.id ?? ""}#${ann?.color ?? ""}#${useAnn.getState().version[pdf] ?? 0}`;
  const hit = imageCache.get(key);
  if (hit) return hit;
  const doc = await loadPdf(pdf);
  const p = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
  const base = p.getViewport({ scale: 1 });
  const targetW = 480 * (window.devicePixelRatio || 2);
  const vp = p.getViewport({ scale: targetW / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  await p.render({ canvas, viewport: vp }).promise;

  let y0 = 0;
  let y1 = 0.42;
  if (ann && ann.rects.length) {
    const top = Math.min(...ann.rects.map((r) => r.y));
    const bottom = Math.max(...ann.rects.map((r) => r.y + r.h));
    y0 = Math.max(0, top - 0.05);
    y1 = Math.min(1, Math.max(bottom + 0.05, y0 + 0.14));
  }
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = Math.floor((y1 - y0) * canvas.height);
  const ctx = out.getContext("2d")!;
  ctx.drawImage(canvas, 0, y0 * canvas.height, canvas.width, out.height, 0, 0, out.width, out.height);
  if (ann && ann.kind !== "note" && !isIpadAnn(ann)) {
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = colorValue(ann.color);
    ctx.globalAlpha = ann.kind === "link" ? 0.35 : 0.55;
    for (const r of ann.rects) ctx.fillRect(r.x * out.width, (r.y - y0) * canvas.height, r.w * out.width, r.h * canvas.height);
  }
  const result = { src: out.toDataURL("image/png"), w: out.width, h: out.height };
  if (imageCache.size > 60) imageCache.clear();
  imageCache.set(key, result);
  return result;
}

// ---------- tiny markdown preview ----------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function inline(s: string) {
  const parts: string[] = [];
  // Math first, so its contents are not touched by the other rules.
  s = s.replace(/\$([^$\n]+)\$/g, (_, m) => {
    parts.push(katex.renderToString(m, { throwOnError: false, macros: getMacros() }));
    return `\u0000${parts.length - 1}\u0000`;
  });
  s = esc(s)
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '<span class="hp-link">$2</span>')
    .replace(/!?\[\[([^\]#]+)(#[^\]]*)?\]\]/g, '<span class="hp-link">$1</span>')
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\*([^*]+)\*/g, "<i>$1</i>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => parts[Number(i)]);
}
function renderNote(md: string) {
  const lines = stripFrontmatter(md).split("\n").slice(0, 40);
  const html: string[] = [];
  let math: string[] | null = null;
  for (const l of lines) {
    if (math) {
      if (/\$\$\s*$/.test(l)) {
        math.push(l.replace(/\$\$\s*$/, ""));
        html.push(katex.renderToString(math.join("\n"), { displayMode: true, throwOnError: false, macros: getMacros() }));
        math = null;
      } else math.push(l);
      continue;
    }
    if (/^\s*\$\$/.test(l) && !/^\s*\$\$.*\$\$\s*$/.test(l)) {
      math = [l.replace(/^\s*\$\$/, "")];
      continue;
    }
    if (/^<!--/.test(l)) continue;
    const h = l.match(/^(#{1,6})\s+(.*)/);
    if (h) html.push(`<div class="hp-h hp-h${h[1].length}">${inline(h[2])}</div>`);
    else if (/^\s*[-*+]\s+\[[ xX]\]/.test(l)) html.push(`<div class="hp-li">${/\[[xX]\]/.test(l) ? "☑" : "☐"} ${inline(l.replace(/^\s*[-*+]\s+\[[ xX]\]\s*/, ""))}</div>`);
    else if (/^\s*([-*+]|\d+\.)\s+/.test(l)) html.push(`<div class="hp-li">• ${inline(l.replace(/^\s*([-*+]|\d+\.)\s+/, ""))}</div>`);
    else if (/^>\s?/.test(l)) html.push(`<div class="hp-quote">${inline(l.replace(/^>\s?/, ""))}</div>`);
    else if (l.trim()) html.push(`<p>${inline(l)}</p>`);
  }
  return html.join("");
}

// ---------- component ----------

type Content =
  | { kind: "loading" }
  | { kind: "missing"; name: string }
  | { kind: "note"; title: string; html: string }
  | { kind: "pdf"; title: string; sub: string; img: { src: string; w: number; h: number }; text?: string; comment?: string };

export function HoverPreview() {
  const { target, rect } = useHover();
  const [content, setContent] = useState<Content>({ kind: "loading" });
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!target) return;
    let live = true;
    setContent({ kind: "loading" });
    (async () => {
      const [name, frag = ""] = target.split("#");
      const file = resolveTarget(useStore.getState().files, name);
      if (!file) return live && setContent({ kind: "missing", name });
      if (file.kind === "diagram") {
        const [stamp] = await api.fileStamps([file.path]);
        const d = await loadDiagram(file.path, parsePictureFrag(frag).page || 0, stamp);
        if (live) setContent({ kind: "pdf", title: baseName(file.path), sub: d.pages.length > 1 ? d.pages[d.page] : "", img: d });
      } else if (file.kind === "pdf") {
        const annId = frag.match(/ann=([\w-]+)/)?.[1];
        const pageNo = Number(frag.match(/(?:page=|p)(\d+)/)?.[1] ?? 1);
        const ann = annId ? (await api.listAnnotations(file.path)).find((a) => a.id === annId) ?? null : null;
        const page = ann?.page ?? pageNo;
        const img = await pdfSnippet(file.path, page, ann);
        if (live)
          setContent({
            kind: "pdf",
            title: baseName(file.path).replace(/\.pdf$/i, ""),
            sub: tx`Seite ${page}`,
            img,
            comment: ann?.comment || undefined,
          });
      } else if (file.kind === "note") {
        const md = await api.readNote(file.path);
        if (live) setContent({ kind: "note", title: stem(file.path), html: renderNote(md) });
      }
    })().catch(() => live && setContent({ kind: "missing", name: target }));
    return () => {
      live = false;
    };
  }, [target]);

  // Place below the link, or above if there is no room.
  useLayoutEffect(() => {
    if (!rect || !box.current) return setPos(null);
    const b = box.current.getBoundingClientRect();
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - b.width - 8);
    const below = rect.bottom + 8;
    const top = below + b.height < window.innerHeight - 8 ? below : Math.max(8, rect.top - b.height - 8);
    setPos({ left, top });
  }, [rect, content]);

  useEffect(() => {
    if (!target) return;
    const hide = () => hoverPreview.hideNow();
    window.addEventListener("wheel", hide, { passive: true });
    window.addEventListener("keydown", hide);
    return () => {
      window.removeEventListener("wheel", hide);
      window.removeEventListener("keydown", hide);
    };
  }, [target]);

  if (!target || !rect) return null;
  return (
    <div
      ref={box}
      className="hover-preview"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      onMouseEnter={() => clearTimeout(hideTimer)}
      onMouseLeave={() => hoverPreview.leave()}
    >
      {content.kind === "loading" && <div className="hp-loading">{tx("Lade Vorschau …")}</div>}
      {content.kind === "missing" && (
        <div className="hp-loading">„{content.name}{tx("“ gibt es noch nicht – ein Klick legt die Notiz an.")}</div>
      )}
      {content.kind === "note" && (
        <>
          <div className="hp-head">
            <FileText size={13} /> {content.title}
          </div>
          <div className="hp-note" dangerouslySetInnerHTML={{ __html: content.html }} />
        </>
      )}
      {content.kind === "pdf" && (
        <>
          <div className="hp-head">
            <BookOpen size={13} className="text-[var(--pdf)]" /> {content.title}
            <span className="ml-auto font-normal text-[var(--fg-muted)]">{content.sub}</span>
          </div>
          <img className="hp-img" src={content.img.src} alt="" style={{ aspectRatio: `${content.img.w} / ${content.img.h}` }} />
          {content.comment && <div className="hp-comment">{content.comment}</div>}
        </>
      )}
    </div>
  );
}
