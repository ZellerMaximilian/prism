/** Where you stopped reading a PDF, kept per Mac (localStorage). */
export interface SavedPos {
  ratio: number;
  scale: number;
  fit: boolean;
  page?: number;
  pages?: number;
  /** last read (ms) */
  at?: number;
}

const key = (path: string) => `prism.pdfpos:${path}`;

export function loadPos(path: string): SavedPos | null {
  try {
    return JSON.parse(localStorage.getItem(key(path)) || "null");
  } catch {
    return null;
  }
}

export function savePos(path: string, pos: SavedPos) {
  try {
    localStorage.setItem(key(path), JSON.stringify(pos));
  } catch {}
}
