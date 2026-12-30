import type { PDFDocumentProxy } from "pdfjs-dist";
import { api, Annotation } from "../lib/api";
import { areaCanvas } from "./areaImage";
import { useAnn } from "./annStore";

/**
 * Reads the handwriting of pen notes in the background. `sig` describes the strokes of a note,
 * so only new or changed ones are read again.
 */

const toPng = (c: HTMLCanvasElement) => new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));

export async function readInk(pdf: string, doc: PDFDocumentProxy, notes: { ann: Annotation; sig: string }[]) {
  const known = new Map((await api.inkList(pdf)).map((i) => [i.id, i.sig]));
  for (const { ann, sig } of notes) {
    if (known.get(ann.id) === sig) continue;
    const canvas = await areaCanvas(ann, 1600, doc);
    const png = canvas && (await toPng(canvas));
    if (!png) continue;
    const text = await api.inkRead(ann.id, sig, new Uint8Array(await png.arrayBuffer()));
    const st = useAnn.getState();
    st.set({ ink: { ...st.ink, [ann.id]: text } });
  }
}
