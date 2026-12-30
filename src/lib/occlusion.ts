import { create } from "zustand";

/**
 * Covered parts of a picture, each one a flashcard. They are written into the embed itself:
 * `![[Bild.png#abdecken=120,80,300,150;…]]`, a page of a diagram may come first: `#Seite-2&abdecken=…`.
 * x, y, width, height in thousandths of the picture, so the size on screen does not matter.
 */
export interface Mask {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PictureFrag {
  page: string;
  masks: Mask[];
  /** while learning: which mask is asked, and whether it is uncovered already */
  ask: number | null;
  shown: boolean;
}

const KEY = "abdecken=";

export function parsePictureFrag(frag: string): PictureFrag {
  const out: PictureFrag = { page: "", masks: [], ask: null, shown: false };
  for (const part of frag.split("&")) {
    if (part.startsWith(KEY))
      for (const m of part.slice(KEY.length).split(";")) {
        const [x, y, w, h] = m.split(",").map(Number);
        if ([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0) out.masks.push({ x, y, w, h });
      }
    else if (part.startsWith("frage=")) out.ask = Number(part.slice(6));
    else if (part.startsWith("antwort=")) [out.ask, out.shown] = [Number(part.slice(8)), true];
    else out.page = part;
  }
  return out;
}

export const formatMask = (m: Mask) => [m.x, m.y, m.w, m.h].map(Math.round).join(",");

/** Fragment (without #) for an embed. */
export const pictureFrag = (page: string, masks: Mask[]) => [page, masks.length ? KEY + masks.map(formatMask).join(";") : ""].filter(Boolean).join("&");

/** An embed with covered parts: target, fragment, the |rest. */
export const OCCLUSION_RE = /!\[\[([^\]|#]+)#([^\]|]*abdecken=[^\]|]*)(\|[^\]]*)?\]\]/;

const maskStyle = (m: Mask) => `left:${m.x / 10}%;top:${m.y / 10}%;width:${m.w / 10}%;height:${m.h / 10}%`;

/** Boxes over a picture as HTML: outlines when reading, solid while learning. */
export function masksHtml({ masks, ask, shown }: PictureFrag) {
  return masks
    .map((m, i) => {
      const cls = ask === null ? "" : shown ? (i === ask ? "answer" : "gone") : i === ask ? "ask" : "cover";
      return `<i class="occ-box ${cls}" style="${maskStyle(m)}">${cls === "ask" ? "?" : ""}</i>`;
    })
    .join("");
}

/** The dialog for drawing covers, see components/OcclusionDialog.tsx. */
interface Editing {
  src: string;
  masks: Mask[];
  save(masks: Mask[]): unknown;
}
export const useOcclusionDialog = create<{ editing: Editing | null }>(() => ({ editing: null }));
export const editMasks = (e: Editing) => useOcclusionDialog.setState({ editing: e });
