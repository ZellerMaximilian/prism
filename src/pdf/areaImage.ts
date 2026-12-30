import type { PDFDocumentProxy } from "pdfjs-dist";
import { api, Annotation } from "../lib/api";
import { registry } from "../editor/registry";
import { useStore } from "../store";
import { loadPdf } from "./pdfCache";
import { quoteIntoNote } from "./annStore";
import { tx, txErr } from "../lib/i18n";

/** Draw just the marked area of a page, `width` pixels wide at most. */
export async function areaCanvas(ann: Annotation, width: number, doc?: PDFDocumentProxy): Promise<HTMLCanvasElement | null> {
  if (!ann.rects.length) return null;
  const page = await (doc ?? (await loadPdf(ann.pdf))).getPage(ann.page);
  const base = page.getViewport({ scale: 1 });
  const pad = 6;
  const x0 = Math.max(0, Math.min(...ann.rects.map((r) => r.x)) * base.width - pad);
  const y0 = Math.max(0, Math.min(...ann.rects.map((r) => r.y)) * base.height - pad);
  const x1 = Math.min(base.width, Math.max(...ann.rects.map((r) => r.x + r.w)) * base.width + pad);
  const y1 = Math.min(base.height, Math.max(...ann.rects.map((r) => r.y + r.h)) * base.height + pad);
  const scale = Math.min(4, width / (x1 - x0));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((x1 - x0) * scale));
  canvas.height = Math.max(1, Math.round((y1 - y0) * scale));
  await page.render({ canvas, viewport: page.getViewport({ scale, offsetX: -x0 * scale, offsetY: -y0 * scale }) }).promise;
  return canvas;
}

/** Store a picture in the vault; returns its path. */
export async function saveCanvas(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) throw new Error(tx("Das Bild konnte nicht gespeichert werden"));
  const img = await api.saveAttachment(new Uint8Array(await blob.arrayBuffer()), "png", tx("Ausschnitt"));
  await useStore.getState().refreshTree();
  return img;
}

/** Put the area as a picture into the note last used for writing. */
export async function quoteArea(ann: Annotation) {
  if (!registry.target()) return void quoteIntoNote(ann); // tells the user what is missing
  try {
    const canvas = await areaCanvas(ann, 1400);
    if (canvas) quoteIntoNote(ann, await saveCanvas(canvas));
  } catch (e) {
    useStore.getState().notify(txErr(e));
  }
}
