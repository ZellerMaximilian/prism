import { create } from "zustand";
import { api, Annotation, baseName, stem } from "../lib/api";
import { registry } from "../editor/registry";
import { useStore } from "../store";
import { tx } from "../lib/i18n";

export const COLORS = [
  { id: "yellow", label: tx("Gelb"), value: "#fcd34d" },
  { id: "green", label: tx("Grün"), value: "#86efac" },
  { id: "blue", label: tx("Blau"), value: "#93c5fd" },
  { id: "pink", label: "Pink", value: "#f9a8d4" },
  { id: "purple", label: tx("Lila"), value: "#c4b5fd" },
] as const;
export const colorValue = (id: string) => COLORS.find((c) => c.id === id)?.value ?? COLORS[0].value;

/** Drawn on the iPad, see ipadAnns.ts. The drawing is part of the PDF, so it can only be changed there. */
export const isIpadAnn = (a: { id: string }) => a.id.startsWith("ipad-");

const byPosition = (a: Annotation, b: Annotation) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0);

interface AnnState {
  byPdf: Record<string, Annotation[]>;
  selected: Record<string, string | null>;
  /** annotation whose comment field should get focus */
  editing: string | null;
  /** counts up when a PDF was changed on the iPad, so pictures of it get redrawn */
  version: Record<string, number>;
  /** recognised handwriting by annotation id, see ink.ts */
  ink: Record<string, string>;
  load(pdf: string): Promise<void>;
  save(ann: Annotation): Promise<Annotation>;
  remove(pdf: string, id: string): Promise<void>;
  select(pdf: string, id: string | null): void;
  set(p: Partial<AnnState>): void;
}

export const useAnn = create<AnnState>((set, get) => ({
  byPdf: {},
  selected: {},
  editing: null,
  version: {},
  ink: {},
  async load(pdf) {
    const [list, ink] = await Promise.all([api.listAnnotations(pdf), api.inkList(pdf)]);
    set({
      byPdf: { ...get().byPdf, [pdf]: list.sort(byPosition) },
      ink: { ...get().ink, ...Object.fromEntries(ink.map((i) => [i.id, i.text])) },
    });
  },
  async save(ann) {
    const saved = await api.saveAnnotation(ann);
    const list = get().byPdf[ann.pdf] ?? [];
    const i = list.findIndex((a) => a.id === saved.id);
    const next = i >= 0 ? list.map((a) => (a.id === saved.id ? saved : a)) : [...list, saved];
    next.sort(byPosition);
    set({ byPdf: { ...get().byPdf, [ann.pdf]: next } });
    return saved;
  },
  async remove(pdf, id) {
    if (isIpadAnn({ id })) {
      useStore.getState().notify(tx("Vom iPad – zum Löschen dort ausradieren"));
      return;
    }
    await api.deleteAnnotation(id);
    set({
      byPdf: { ...get().byPdf, [pdf]: (get().byPdf[pdf] ?? []).filter((a) => a.id !== id) },
      selected: { ...get().selected, [pdf]: get().selected[pdf] === id ? null : get().selected[pdf] },
    });
  },
  select(pdf, id) {
    set({ selected: { ...get().selected, [pdf]: id } });
  },
  set: (p) => set(p),
}));

export const newAnnotation = (p: Partial<Annotation> & Pick<Annotation, "pdf" | "page" | "kind">): Annotation => ({
  id: "",
  color: "yellow",
  rects: [],
  text: "",
  comment: "",
  created: 0,
  ...p,
});

/** Clean up text copied from a PDF text layer (line breaks, hyphenation). */
export const cleanPdfText = (s: string) =>
  s
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

/** Make text safe as the label of a [[link|label]]. */
const safeLabel = (s: string) => s.replace(/\|/g, "/").replace(/\[/g, "(").replace(/\]/g, ")").replace(/\s+/g, " ").trim();

/** Link to an annotation whose visible text is the marked passage. */
const textLink = (ann: Annotation) => `[[${baseName(ann.pdf)}#ann=${ann.id}|${safeLabel(ann.text) || tx`S. ${ann.page}`}]]`;

/**
 * Last text copied from a PDF. When the same text is pasted into a note, it becomes a link to that spot.
 * The link is a promise because the anchor annotation is still being saved when ⌘C returns.
 */
export const pdfClipboard: { current: { text: string; link: Promise<string> } | null } = { current: null };

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
export const isPdfClip = (text: string) => !!pdfClipboard.current && norm(text) === norm(pdfClipboard.current.text);

/** Reuse an existing annotation of the same passage, otherwise store an invisible-ish "link" anchor. */
export async function anchorFor(sel: { pdf: string; page: number; rects: Annotation["rects"]; text: string }, color: string) {
  const existing = (useAnn.getState().byPdf[sel.pdf] ?? []).find((a) => a.page === sel.page && a.text && norm(a.text) === norm(sel.text));
  if (existing) return existing;
  return useAnn.getState().save(newAnnotation({ pdf: sel.pdf, page: sel.page, kind: "link", color, rects: sel.rects, text: sel.text }));
}

/** Put text on the clipboard and remember where it came from. */
export function copyAsLink(text: string, ann: Promise<Annotation>) {
  pdfClipboard.current = { text, link: ann.then(textLink) };
}

/** Link back to an annotation, e.g. [[Skript.pdf#ann=ab12|Skript S. 3]]. */
const annLink = (ann: Annotation) => tx`[[${baseName(ann.pdf)}#ann=${ann.id}|${stem(baseName(ann.pdf)).replace(/\.pdf$/i, "")}, S. ${ann.page}]]`;

/** Insert a quote of the annotation into the note last used for writing. */
export function quoteIntoNote(ann: Annotation, imagePath?: string) {
  const target = registry.target();
  if (!target) {
    useStore.getState().notify(tx("Öffne zuerst eine Notiz daneben (⌘\\ teilt die Ansicht), um zu zitieren."));
    return false;
  }
  const lines: string[] = [];
  if (imagePath) lines.push(`![[${imagePath}]]`, `> ${annLink(ann)}`);
  else {
    lines.push(`> ${ann.text}`);
    lines.push(`> — ${annLink(ann)}`);
  }
  if (ann.comment) lines.push("", ann.comment);
  registry.insertBlock(target.view, lines.join("\n"));
  useStore.getState().notify(tx`In „${stem(target.path)}“ eingefügt`);
  return true;
}
