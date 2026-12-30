/**
 * Prism in the browser with invented data: `npm run demo`.
 * Stands in for the Rust side (src-tauri), keeps everything in memory and forgets it on reload.
 * Python, SQL and handwriting recognition only show saved results here.
 */
import { clearMocks, mockConvertFileSrc, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { Annotation, Entry } from "../src/lib/api";
import { addDays, dayKey, daysBetween } from "../src/lib/chart";
import { parseNote } from "../src/lib/vaultData";
import savedCells from "./cells.json";

/** The demo vault was written on this day. All dates move along, by whole weeks so that weekdays stay. */
const WRITTEN = "2027-01-04";
const today = dayKey(Date.now());
const shift = Math.floor(daysBetween(WRITTEN, today) / 7) * 7;
const move = (s: string) => s.replace(/\b20\d\d-\d\d-\d\d\b/g, (d) => addDays(d, shift));

const inVault = (files: Record<string, string>) => Object.entries(files).map(([p, v]) => [decodeURIComponent(p).normalize("NFC").replace("./vault/", ""), v] as const);
const notes = new Map(inVault(import.meta.glob("./vault/**/*.md", { query: "?raw", import: "default", eager: true })).map(([p, v]) => [move(p), move(v)]));
const pdfs = new Map(inVault(import.meta.glob("./vault/**/*.pdf", { query: "?url", import: "default", eager: true })));

const NAME = /([^/]+?)(\.md)?$/;
const DAY = 86_400_000;
/** always the same "random" numbers */
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function tree(): Entry[] {
  const root: Entry = { name: "", path: "", kind: "dir", children: [] };
  for (const path of [...notes.keys(), ...pdfs.keys()].sort((a, b) => a.localeCompare(b))) {
    let dir = root;
    const parts = path.split("/");
    parts.forEach((name, i) => {
      const p = parts.slice(0, i + 1).join("/");
      let e = dir.children!.find((x) => x.path === p);
      if (!e) dir.children!.push((e = i < parts.length - 1 ? { name, path: p, kind: "dir", children: [] } : { name, path: p, kind: pdfs.has(p) ? "pdf" : "note" }));
      dir = e;
    });
  }
  const sort = (list: Entry[]) => (list.sort((a, b) => Number(b.kind === "dir") - Number(a.kind === "dir") || a.name.localeCompare(b.name)), list.forEach((e) => e.children && sort(e.children)));
  sort(root.children!);
  return root.children!;
}

const links = () =>
  [...notes].flatMap(([src, body]) =>
    body.split("\n").flatMap((ctx) => [...ctx.matchAll(/\[\[([^\]|#]+)/g)].map((m) => ({ src, dst: m[1].split("/").pop()!.toLowerCase(), title: src.match(NAME)![1], path: src, ctx: ctx.trim() }))),
  );

// Half a year of learning, a little less at weekends.
const cards = [...notes].flatMap(([path, body]) => parseNote(path, body).cards);
const srs = new Map<string, string>();
const srsLog: { ts: number; id: string; grade: number }[] = [];
cards.forEach((c, i) => {
  if (i % 6 === 5) return;
  const s = 4 + random() * 60;
  const due = Date.now() + Math.floor(random() * 15 - 2) * DAY;
  srs.set(c.id, JSON.stringify({ state: 2, s, d: 3 + random() * 4, due, last: due - s * DAY, reps: 6, lapses: i % 4 ? 0 : 1, step: 0, first: Date.now() - 120 * DAY }));
});
for (let d = 180; d >= 0; d--) {
  const date = new Date(Date.now() - d * DAY);
  if (d > 12 && random() < (date.getDay() % 6 ? 0.25 : 0.6)) continue;
  for (let n = Math.ceil(random() * 22); n > 0; n--) srsLog.push({ ts: date.getTime() - n * 40_000, id: cards[n % cards.length].id, grade: random() < 0.1 ? 1 : 3 });
}

const kv = new Map<string, string>([
  ["exams", JSON.stringify([{ id: "e1", name: "Analysis 2", date: addDays(today, 24), deck: "Uni/Analysis 2", time: "09:00" }])],
  ["training-goals", JSON.stringify([{ id: "g1", what: "all", unit: "count", target: 3 }, { id: "g2", what: "laufen", unit: "km", target: 10 }])],
]);
const cells = new Map<string, string>(Object.entries(savedCells).map(([k, v]) => [k, JSON.stringify(v)]));

const ann = (id: string, page: number, color: string, rects: Annotation["rects"], text: string, comment = "") => ({
  id, pdf: "Uni/Analysis 2/Skript Taylorreihen.pdf", page, kind: "highlight", color, rects: JSON.stringify(rects), text, comment, created: Date.now() - DAY,
});
const annotations = new Map(
  [
    ann("a1", 1, "yellow", [{ x: 0.076, y: 0.252, w: 0.77, h: 0.04 }], "Es stimmt dort im Funktionswert und in den ersten n Ableitungen überein."),
    ann("a2", 3, "green", [{ x: 0.076, y: 0.366, w: 0.65, h: 0.04 }], "Damit lässt sich der Fehler der Näherung nach oben abschätzen.", "Kommt in der Klausur dran"),
  ].map((a) => [a.id, a]),
);

type Args = Record<string, any>;
const commands: Record<string, (a: Args) => unknown> = {
  default_vault_path: () => "/Demo",
  get_vault: () => "/Demo",
  open_vault: () => "/Demo",
  list_tree: tree,
  read_note: ({ path }) => notes.get(path) ?? Promise.reject("Die Notiz gibt es nicht"),
  write_note: ({ path, content }) => void notes.set(path, content),
  create_note: ({ dir, name, content }) => {
    const path = `${dir ? dir + "/" : ""}${name ?? "Neue Notiz"}.md`;
    notes.set(path, notes.get(path) ?? content ?? "");
    return path;
  },
  delete_path: ({ path }) => void notes.delete(path),
  read_binary: ({ path }) => fetch(pdfs.get(path)!).then((r) => r.arrayBuffer()),
  all_notes: () => [...notes].map(([path, body], i) => ({ path, body, mtime: Date.now() - i * 7 * 3600_000 })),
  all_links: () => links().map(({ src, dst }) => ({ src, dst })),
  backlinks: ({ path }) => links().filter((l) => l.dst === path.match(NAME)![1].toLowerCase() && l.src !== path),
  search: ({ query }) =>
    [...notes].filter(([p, b]) => (p + b).toLowerCase().includes(query.toLowerCase())).map(([path, body]) => ({ path, title: path.match(NAME)![1], snippet: body.slice(0, 120), page: null, ann: null })),
  srs_states: () => [...srs].map(([id, data]) => ({ id, data })),
  srs_log: ({ since }) => srsLog.filter((l) => l.ts >= since),
  srs_history: ({ id }) => srsLog.filter((l) => l.id === id),
  srs_review: ({ id, data, grade, ts }) => (srs.set(id, data), srsLog.push({ id, grade, ts }), undefined),
  srs_put: ({ id, data }) => void (data ? srs.set(id, data) : srs.delete(id)),
  kv_get: ({ key }) => kv.get(key) ?? null,
  kv_set: ({ key, value }) => void kv.set(key, value),
  cells_load: ({ path }) => cells.get(path) ?? null,
  cells_save: ({ path, data }) => void cells.set(path, data),
  py_run: () => Promise.reject("Python läuft nur in der App"),
  sql_run: () => Promise.reject("SQL läuft nur in der App"),
  python_info: () => ({ path: null, chosen: false }),
  list_annotations: ({ pdf }) => [...annotations.values()].filter((a) => a.pdf === pdf),
  recent_annotations: ({ folder, limit }) => [...annotations.values()].filter((a) => a.pdf.startsWith(folder)).slice(0, limit),
  save_annotation: ({ ann }) => {
    const saved = { ...ann, id: ann.id || crypto.randomUUID(), created: ann.created || Date.now() };
    annotations.set(saved.id, saved);
    return saved;
  },
  delete_annotation: ({ id }) => void annotations.delete(id),
  backup_info: () => ({ home: "/Demo-Backups", chosen: false, names: [] }),
};
/** Answers for everything else: nothing there, nothing to do. */
const EMPTY_LIST = /^(ink_list|pdfs_to_index|note_versions|file_stamps|ipad_adopt)$/;

clearMocks();
mockWindows("main");
mockConvertFileSrc("macos");
mockIPC((cmd, args) => commands[cmd]?.((args ?? {}) as Args) ?? (EMPTY_LIST.test(cmd) ? [] : cmd === "plugin:app|version" ? "Demo" : null), { shouldMockEvents: true });
