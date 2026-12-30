import { Util } from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { api, Annotation, AnnKind, Rect } from "../lib/api";
import { readInk } from "./ink";
import { cleanPdfText, isIpadAnn, newAnnotation, useAnn } from "./annStore";

/**
 * Turns what was drawn on the iPad into Prism annotations, so it can be quoted, linked and learned.
 * The OneDrive app stores every stroke (marker too) as a drawing without saying which text it belongs to,
 * so a flat stroke on or under a line of text counts as a text mark and the rest is grouped into pen notes.
 * Entries have ids starting with "ipad-"; the drawing itself is painted by pdf.js.
 */

interface Word extends Rect {
  text: string;
}
/** All measures in points, y pointing down. */
interface Found {
  kind: AnnKind;
  rects: Rect[];
  text: string;
  comment: string;
  time: number | null;
  /** pen notes: changes whenever a stroke is added or removed */
  sig?: string;
}
interface Stroke extends Rect {
  time: number | null;
}

const DRAWN = new Set(["Stamp", "Ink", "Line", "Square", "Circle", "Polygon", "PolyLine"]);
const TEXT_MARK = new Set(["Highlight", "Underline", "Squiggly", "StrikeOut"]);
/** Strokes closer than this belong to the same pen note. */
const NEAR = 14;

const overlapX = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
const overlapY = (a: Rect, b: Rect) => Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const midY = (r: Rect) => r.y + r.h / 2;
const union = (rs: Rect[]): Rect => {
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
};

/** Words in reading order, with a line break where the line changes. */
const joinWords = (ws: Word[]) => ws.map((w, i) => (i && Math.abs(midY(w) - midY(ws[i - 1])) > w.h * 0.6 ? "\n" : i ? " " : "") + w.text).join("");

/** "D:20261211113222Z00'00'" → seconds */
const pdfTime = (s: unknown): number | null => {
  const m = typeof s === "string" && s.match(/(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 : null;
};

/** The text a stroke marks, if it is a marker stroke on one line or a line under it. */
function textUnder(stroke: Rect, words: Word[]): { kind: AnnKind; words: Word[] } | null {
  const touched = words.filter((w) => overlapX(stroke, w) > w.w * 0.5);
  const covers = (ws: Word[]) => ws.length > 0 && ws.reduce((n, w) => n + overlapX(stroke, w), 0) >= stroke.w * 0.6;
  const on = touched.filter((w) => midY(w) >= stroke.y && midY(w) <= stroke.y + stroke.h);
  if (on.length) {
    const oneLine = on.every((w) => Math.abs(midY(w) - midY(on[0])) < on[0].h * 0.6);
    return oneLine && stroke.h <= on[0].h * 2.4 && covers(on) ? { kind: "highlight", words: on } : null;
  }
  const above = touched.filter((w) => stroke.h <= w.h * 1.2 && midY(stroke) > midY(w) && midY(stroke) <= w.y + w.h * 1.6);
  if (!above.length) return null;
  const nearest = Math.max(...above.map(midY));
  const line = above.filter((w) => nearest - midY(w) < w.h * 0.6);
  return covers(line) ? { kind: "underline", words: line } : null;
}

/** Group strokes that are close together. */
function cluster(strokes: Stroke[]): { box: Rect; strokes: Stroke[] }[] {
  const groups: { box: Rect; strokes: Stroke[] }[] = [];
  for (const s of strokes) {
    let box: Rect = s;
    let members = [s];
    // Joining one group can bring the next one into reach.
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i].box;
      const far = g.x > box.x + box.w + NEAR || box.x > g.x + g.w + NEAR || g.y > box.y + box.h + NEAR || box.y > g.y + g.h + NEAR;
      if (far) continue;
      box = union([box, g]);
      members = [...groups[i].strokes, ...members];
      groups.splice(i, 1);
      i = -1;
    }
    groups.push({ box, strokes: members });
  }
  return groups;
}

/** A sentence marked over several lines is one mark per line: join those drawn right after each other. */
function joinLines(marks: Found[]): Found[] {
  const out: Found[] = [];
  for (const m of [...marks].sort((a, b) => a.rects[0].y - b.rects[0].y)) {
    const prev = out.find((o) => {
      const last = o.rects[o.rects.length - 1];
      const gap = midY(m.rects[0]) - midY(last);
      return (
        o.kind === m.kind && o.time !== null && m.time !== null && Math.abs(m.time - o.time) <= 12 &&
        gap > 0.5 * last.h && gap < 2.2 * Math.max(last.h, m.rects[0].h, 10)
      );
    });
    if (prev) {
      prev.rects.push(...m.rects);
      prev.text += "\n" + m.text;
      prev.time = m.time;
    } else out.push({ ...m, rects: [...m.rects] });
  }
  return out;
}

async function detect(doc: PDFDocumentProxy): Promise<(Found & { page: number })[]> {
  const out: (Found & { page: number })[] = [];
  for (let num = 1; num <= doc.numPages; num++) {
    const page = await doc.getPage(num);
    const raw = (await page.getAnnotations()).filter((a) => DRAWN.has(a.subtype) || TEXT_MARK.has(a.subtype) || a.subtype === "Text" || a.subtype === "FreeText");
    if (!raw.length) continue;
    const vp = page.getViewport({ scale: 1 });
    const box = (x0: number, y0: number, x1: number, y1: number): Rect => {
      const [ax, ay] = vp.convertToViewportPoint(x0, y0);
      const [bx, by] = vp.convertToViewportPoint(x1, y1);
      return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(ax - bx), h: Math.abs(ay - by) };
    };
    const words: Word[] = [];
    for (const it of (await page.getTextContent()).items) {
      if (!("str" in it) || !it.str.trim()) continue;
      const t = Util.transform(vp.transform, it.transform);
      const h = Math.hypot(t[2], t[3]);
      // pdf.js only knows the width of the whole run; spread it evenly over the characters.
      for (const m of it.str.matchAll(/\S+/g)) {
        const cw = it.width / it.str.length;
        words.push({ x: t[4] + m.index * cw, y: t[5] - h * 0.85, w: m[0].length * cw, h, text: m[0] });
      }
    }
    const found: Found[] = [];
    const marks: Found[] = [];
    const strokes: Stroke[] = [];
    for (const a of raw) {
      const rect = box(a.rect[0], a.rect[1], a.rect[2], a.rect[3]);
      const comment = String(a.contentsObj?.str ?? "").trim();
      const time = pdfTime(a.modificationDate);
      if (TEXT_MARK.has(a.subtype)) {
        const q: number[] = Array.from(a.quadPoints ?? [], Number);
        const rects: Rect[] = [];
        for (let i = 0; i + 7 < q.length; i += 8) {
          const xs = [q[i], q[i + 2], q[i + 4], q[i + 6]];
          const ys = [q[i + 1], q[i + 3], q[i + 5], q[i + 7]];
          rects.push(box(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)));
        }
        if (!rects.length) rects.push(rect);
        const text = joinWords(words.filter((w) => rects.some((r) => overlapX(r, w) > w.w * 0.5 && overlapY(r, w) > w.h * 0.5)));
        const same = cleanPdfText(comment) === cleanPdfText(text);
        found.push({ kind: a.subtype === "Highlight" ? "highlight" : "underline", rects, text, comment: same ? "" : comment, time });
      } else if (a.subtype === "Text") found.push({ kind: "note", rects: [{ ...rect, w: 0, h: 0 }], text: "", comment, time });
      else if (a.subtype === "FreeText") found.push({ kind: "area", rects: [rect], text: comment, comment: "", time });
      else {
        const t = textUnder(rect, words);
        if (t) marks.push({ kind: t.kind, rects: [rect], text: joinWords(t.words), comment: "", time });
        else strokes.push({ ...rect, time });
      }
    }
    found.push(...joinLines(marks));
    for (const g of cluster(strokes))
      found.push({ kind: "area", rects: [g.box], text: "", comment: "", time: null, sig: `${g.strokes.length}:${Math.max(...g.strokes.map((s) => s.time ?? 0))}:${Math.round(g.box.w)}x${Math.round(g.box.h)}` });
    const norm = (r: Rect): Rect => {
      const x = Math.max(0, r.x / vp.width);
      const y = Math.max(0, r.y / vp.height);
      return { x, y, w: Math.min(1 - x, r.w / vp.width), h: Math.min(1 - y, r.h / vp.height) };
    };
    for (const f of found) out.push({ ...f, page: num, text: cleanPdfText(f.text), rects: f.rects.map(norm) });
  }
  return out;
}

/** 0…1, how well two marks cover the same spot. */
const similarity = (a: Rect[], b: Rect[]) => {
  const p = union(a);
  const q = union(b);
  const both = overlapX(p, q) * overlapY(p, q);
  // Compare with the smaller one, so a pen note that grew is still the same note.
  const min = Math.min(p.w * p.h, q.w * q.h);
  return min > 0 ? both / min : Math.abs(p.x - q.x) + Math.abs(p.y - q.y) < 0.01 ? 1 : 0;
};

const group = (k: AnnKind) => (k === "note" || k === "area" ? k : "text");

async function run(pdf: string, doc: PDFDocumentProxy, onIpad: boolean) {
  const old = (await api.listAnnotations(pdf)).filter(isIpadAnn);
  // Other PDFs may contain drawings too, but those are not the user's. Brought back from the iPad: keep going.
  if (!onIpad && !old.length) return;
  const found = await detect(doc);
  const free = new Set(old);
  const save: Annotation[] = [];
  const pen: { ann: Annotation; sig: string }[] = [];
  for (const f of found) {
    // Keep the id of a mark that is already known, notes and cards link to it.
    let best: Annotation | null = null;
    let score = 0.5;
    for (const o of free) {
      if (o.page !== f.page || group(o.kind) !== group(f.kind)) continue;
      const s = similarity(o.rects, f.rects) + (o.kind === f.kind ? 0.1 : 0);
      if (s > score) [best, score] = [o, s];
    }
    if (best) free.delete(best);
    const next = best
      ? { ...best, kind: f.kind, rects: f.rects, text: f.text, comment: best.comment || f.comment }
      : newAnnotation({ pdf, page: f.page, kind: f.kind, rects: f.rects, text: f.text, comment: f.comment, id: `ipad-${crypto.randomUUID().slice(0, 8)}` });
    if (f.sig) pen.push({ ann: next, sig: f.sig });
    if (!best || JSON.stringify(best) !== JSON.stringify(next)) save.push(next);
  }
  for (const a of save) await api.saveAnnotation(a);
  // Erased on the iPad: forget it, unless something in Prism still hangs on it.
  if (free.size) {
    const notes = await api.allNotes();
    for (const a of free) if (!a.comment.trim() && !notes.some((n) => n.body.includes(`#ann=${a.id}`))) await api.deleteAnnotation(a.id);
  }
  const st = useAnn.getState();
  st.set({ version: { ...st.version, [pdf]: (st.version[pdf] ?? 0) + 1 } });
  await st.load(pdf);
  await readInk(pdf, doc, pen);
}

let queue: Promise<void> = Promise.resolve();
/** Bring Prism's list in line with what is drawn in the PDF. One at a time, the PDF may be open twice. */
export function syncIpadAnns(pdf: string, doc: PDFDocumentProxy, onIpad: boolean) {
  queue = queue.then(() => run(pdf, doc, onIpad)).catch((e) => console.warn("iPad-Markierungen:", pdf, e));
  return queue;
}
