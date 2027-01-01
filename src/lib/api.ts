import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { lang } from "./i18n";

export type EntryKind = "dir" | "note" | "pdf" | "image" | "diagram";
export interface Entry {
  name: string;
  path: string;
  kind: EntryKind;
  children?: Entry[] | null;
  /** PDF that lives in the synced iPad folder */
  ipad?: boolean;
}
export type SqlOutcome =
  | { kind: "rows"; columns: string[]; rows: (string | number | null)[][]; total: number }
  | { kind: "done"; changed: number };
export interface Hit {
  path: string;
  title: string;
  snippet: string;
  /** set for hits inside a PDF */
  page: number | null;
  /** set for handwriting: id of the annotation */
  ann: string | null;
}
export interface Backlink {
  path: string;
  title: string;
  ctx: string;
}
export type AnnKind = "highlight" | "underline" | "note" | "area" | "link";
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Annotation {
  id: string;
  pdf: string;
  page: number;
  kind: AnnKind;
  color: string;
  rects: Rect[];
  text: string;
  comment: string;
  created: number;
}
type RawAnnotation = Omit<Annotation, "rects"> & { rects: string };

const toAnn = (r: RawAnnotation): Annotation => ({ ...r, kind: r.kind as AnnKind, rects: JSON.parse(r.rects || "[]") });

export const api = {
  defaultVaultPath: () => invoke<string>("default_vault_path"),
  getVault: () => invoke<string | null>("get_vault"),
  openVault: (path: string) => invoke<string>("open_vault", { path, lang }),
  reindex: () => invoke<void>("reindex_vault"),
  listTree: () => invoke<Entry[]>("list_tree"),
  readNote: (path: string) => invoke<string>("read_note", { path }),
  writeNote: (path: string, content: string) => invoke<void>("write_note", { path, content }),
  createNote: (dir: string, name?: string, content?: string) =>
    invoke<string>("create_note", { dir, name: name ?? null, content: content ?? null }),
  createFolder: (dir: string, name: string) => invoke<string>("create_folder", { dir, name }),
  /** Use `moveFile` from fileActions, which also takes care of open editors. */
  movePath: (from: string, to: string) =>
    invoke<{ changed: { path: string; before: string; after: string }[]; failed: number }>("move_path", { from, to }),
  deletePath: (path: string) => invoke<void>("delete_path", { path }),
  importFiles: (sources: string[], dir: string) => invoke<string[]>("import_files", { sources, dir }),
  readBinary: async (path: string) => new Uint8Array(await invoke<ArrayBuffer>("read_binary", { path })),
  saveAttachment: (data: Uint8Array, ext: string, stem?: string) =>
    invoke<string>("save_attachment", { data: Array.from(data), ext, stem: stem ?? null }),
  /** Save dialog; false if it was cancelled. */
  exportText: (name: string, content: string) => invoke<boolean>("export_text", { name, content }),
  importText: () => invoke<{ name: string; text: string } | null>("import_text"),
  search: (query: string) => invoke<Hit[]>("search", { query }),
  allNotes: () => invoke<{ path: string; body: string; mtime: number }[]>("all_notes"),
  allLinks: () => invoke<{ src: string; dst: string }[]>("all_links"),
  srsStates: () => invoke<{ id: string; data: string }[]>("srs_states"),
  srsReview: (id: string, data: string, grade: number, ts: number) => invoke<void>("srs_review", { id, data, grade, ts }),
  pyRun: (id: string, note: string, code: string, overrides: Record<string, unknown>) =>
    invoke<void>("py_run", { id, note, code, overrides }),
  pyInterrupt: () => invoke<void>("py_interrupt"),
  pythonInfo: () => invoke<{ path: string | null; chosen: boolean }>("python_info"),
  /** null = find it automatically */
  pythonSet: (path: string | null) => invoke<{ path: string | null; chosen: boolean }>("python_set", { path }),
  pyRestart: () => invoke<void>("py_restart"),
  /** run a SQL cell after the SQL cells above it */
  sqlRun: (before: string[], code: string) => invoke<SqlOutcome[]>("sql_run", { before, code }),
  cellsLoad: (path: string) => invoke<string | null>("cells_load", { path }),
  cellsSave: (path: string, data: string) => invoke<void>("cells_save", { path, data }),
  srsHistory: (id: string) => invoke<{ ts: number; id: string; grade: number }[]>("srs_history", { id }),
  srsPut: (id: string, data: string | null) => invoke<void>("srs_put", { id, data }),
  srsRekey: (pairs: [string, string][]) => invoke<void>("srs_rekey", { pairs }),
  noteVersions: (path: string) => invoke<{ id: number; ts: number; body: string }[]>("note_versions", { path }),
  keepNoteVersion: (path: string) => invoke<void>("keep_note_version", { path }),
  backupInfo: () => invoke<{ home: string; chosen: boolean; names: string[] }>("backup_info"),
  backupSetFolder: (path: string) => invoke<void>("backup_set_folder", { path }),
  backupRun: (force: boolean) => invoke<{ name: string; skipped: string[] } | null>("backup_run", { force }),
  backupRestore: (name: string) => invoke<void>("backup_restore", { name }),
  kvGet: (key: string) => invoke<string | null>("kv_get", { key }),
  kvSet: (key: string, value: string) => invoke<void>("kv_set", { key, value }),
  srsLog: (since: number) => invoke<{ ts: number; id: string; grade: number }[]>("srs_log", { since }),
  pdfsToIndex: () => invoke<string[]>("pdfs_to_index"),
  indexPdf: (path: string, pages: string[]) => invoke<void>("index_pdf", { path, pages }),
  inkList: (pdf: string) => invoke<{ id: string; sig: string; text: string }[]>("ink_list", { pdf }),
  inkRead: (id: string, sig: string, png: Uint8Array) => invoke<string>("ink_read", { id, sig, png: Array.from(png) }),
  ipadFolder: () => invoke<string | null>("ipad_folder"),
  ipadSuggest: () => invoke<string | null>("ipad_suggest"),
  ipadSetFolder: (path: string) => invoke<void>("ipad_set_folder", { path }),
  ipadAdd: (path: string) => invoke<void>("ipad_add", { path }),
  ipadRemove: (path: string) => invoke<void>("ipad_remove", { path }),
  ipadAdopt: () => invoke<string[]>("ipad_adopt"),
  fileStamps: (paths: string[]) => invoke<number[]>("file_stamps", { paths }),
  backlinks: (path: string) => invoke<Backlink[]>("backlinks", { path }),
  listAnnotations: async (pdf: string) => (await invoke<RawAnnotation[]>("list_annotations", { pdf })).map(toAnn),
  recentAnnotations: async (folder: string, limit: number) =>
    (await invoke<RawAnnotation[]>("recent_annotations", { folder, limit })).map(toAnn),
  saveAnnotation: async (ann: Annotation) =>
    toAnn(await invoke<RawAnnotation>("save_annotation", { ann: { ...ann, rects: JSON.stringify(ann.rects) } })),
  deleteAnnotation: (id: string) => invoke<void>("delete_annotation", { id }),
};

let vaultRoot = "";
export const setVaultRoot = (root: string) => (vaultRoot = root.replace(/\/$/, ""));
/** URL for showing a vault file (image) directly in the webview. */
export const fileUrl = (rel: string) => convertFileSrc(`${vaultRoot}/${rel}`);

// ---------- path helpers ----------
export const baseName = (p: string) => p.split("/").pop() ?? p;
export const dirName = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
export const stem = (p: string) => baseName(p).replace(/\.md$/i, "");
export const linkKey = (p: string) => stem(p).toLowerCase();
export const isDiagram = (p: string) => /\.(drawio|dio)$/i.test(p);
export const isImage = (p: string) => /\.(png|jpe?g|gif|webp|svg)$/i.test(p);

export function flatten(entries: Entry[], out: Entry[] = []): Entry[] {
  for (const e of entries) {
    if (e.kind === "dir") flatten(e.children ?? [], out);
    else out.push(e);
  }
  return out;
}
