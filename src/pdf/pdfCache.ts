import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api } from "../lib/api";
import { useStore } from "../store";
import { tx } from "../lib/i18n";

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

export const docOpts = () => {
  // Complete address: the PDF.js worker would resolve a relative one from its own folder.
  const dir = new URL(`${import.meta.env.BASE_URL}pdfjs/`, document.baseURI).href;
  return { cMapUrl: `${dir}cmaps/`, cMapPacked: true, standardFontDataUrl: `${dir}standard_fonts/`, wasmUrl: `${dir}wasm/` };
};

/** Small cache of loaded PDFs for previews (the viewer loads its own copy). */
const cache = new Map<string, { doc: Promise<PDFDocumentProxy>; destroy: () => void }>();
export function loadPdf(path: string): Promise<PDFDocumentProxy> {
  let entry = cache.get(path);
  if (!entry) {
    let task: ReturnType<typeof pdfjs.getDocument> | null = null;
    const doc = api.readBinary(path).then((data) => {
      task = pdfjs.getDocument({ data, ...docOpts() });
      return task.promise;
    });
    doc.catch(() => cache.delete(path));
    entry = { doc, destroy: () => void task?.destroy() };
    cache.set(path, entry);
    if (cache.size > 4) {
      const [oldest, old] = cache.entries().next().value!;
      cache.delete(oldest);
      old.destroy();
    }
  }
  return entry.doc;
}
/** Forget a cached PDF (e.g. after it was replaced on disk). */
export const dropPdf = (path: string) => {
  cache.get(path)?.destroy();
  cache.delete(path);
};

let running = false;
let again = false;

/** Extract the text of new or changed PDFs so ⌘K can search them. Runs in the background. */
export async function indexPendingPdfs() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      const todo = await api.pdfsToIndex();
      for (const path of todo) {
        try {
          const task = pdfjs.getDocument({ data: await api.readBinary(path), ...docOpts() });
          const doc = await task.promise;
          const pages: string[] = [];
          for (let i = 1; i <= doc.numPages; i++) {
            const tc = await (await doc.getPage(i)).getTextContent();
            pages.push(
              tc.items
                .map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : "") : ""))
                .join("")
                .replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2"),
            );
          }
          // Also when the PDF is not open: what was written on the iPad should be found.
          if (useStore.getState().files.find((f) => f.path === path)?.ipad) await (await import("./ipadAnns")).syncIpadAnns(path, doc, true);
          await task.destroy();
          await api.indexPdf(path, pages);
        } catch (e) {
          console.warn(tx("PDF-Text konnte nicht gelesen werden:"), path, e);
        }
      }
    } while (again);
  } finally {
    running = false;
  }
}
