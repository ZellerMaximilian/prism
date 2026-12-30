import { create } from "zustand";
import { api, stem } from "./api";
import { useStore } from "../store";
import { readIcon } from "./frontmatter";
import { findClozes, mapClozes } from "./miniMarkdown";
import { formatMask, OCCLUSION_RE, parsePictureFrag } from "./occlusion";
import { bothNames } from "./i18n";

/**
 * Everything derived from the text of all notes: flashcards, tasks, tags.
 * Re-read whenever notes are saved (store.revision).
 */

export interface Card {
  id: string;
  path: string;
  line: number;
  kind: "basic" | "reverse" | "cloze" | "image";
  front: string;
  back: string;
  /** heading trail for context, e.g. "Ableitung › Kettenregel" */
  context: string;
}

export interface Task {
  path: string;
  line: number;
  text: string;
  done: boolean;
  /** YYYY-MM-DD */
  due: string | null;
  /** HH:MM, if the deadline has a time */
  time: string | null;
  /** raw reminder after ⏰: "2026-12-14 18:00", "1d", "2h", "30m" */
  remind: string | null;
  tags: string[];
}

export interface NoteInfo {
  path: string;
  body: string;
  mtime: number;
  tags: string[];
}

const TEMPLATE_DIRS = bothNames("Vorlagen");
/** In the folder that holds templates? Its notes never produce cards or tasks. */
export const isTemplate = (path: string) => TEMPLATE_DIRS.some((d) => path.startsWith(d + "/"));

/** FNV-1a → short id, stable as long as the card's question stays the same. */
function hashId(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

const TAG_RE = /(?:^|\s)#([\p{L}\d_][\p{L}\d_/-]*)/gu;
/** 📅 2026-12-15, @2026-12-15, optionally with a time: 📅 2026-12-15 14:00 */
export const DUE_RE = /(?:📅|@)\s?(\d{4}-\d{2}-\d{2})(?:[ T]+(\d{1,2}:\d{2}))?/u;
/** ⏰ 2026-12-14 18:00 · ⏰ 1d · ⏰ 2h · ⏰ 30m */
export const REMIND_RE = /⏰\s?(\d{4}-\d{2}-\d{2}(?:[ T]+\d{1,2}:\d{2})?|\d+\s?(?:m|min|h|std|d|t|tag|tage|w|wo)\b)/iu;

/** Remove `code` and $math$ so they don't produce tags. */
const stripInline = (l: string) => l.replace(/`[^`]*`/g, "").replace(/\$[^$]*\$/g, "").replace(/\[\[[^\]]*\]\]/g, "");

export function parseNote(path: string, body: string) {
  const cards: Card[] = [];
  const tasks: Task[] = [];
  const tags = new Set<string>();
  const lines = body.split("\n");
  const heads: string[] = [];
  let fence = false;
  let mathBlock = false;
  const template = isTemplate(path);

  // YAML frontmatter: tags: [a, b] or tags: a, b
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) {
      for (const l of lines.slice(1, end)) {
        const m = l.match(/^tags:\s*\[?([^\]]*)\]?/);
        if (m) m[1].split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean).forEach((t) => tags.add(t.toLowerCase()));
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*(```|~~~)/.test(l)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    if (/^\s*\$\$/.test(l) && !/^\s*\$\$.*\$\$\s*$/.test(l)) mathBlock = !mathBlock;
    const h = l.match(/^(#{1,6})\s+(.*)/);
    if (h) {
      heads.length = h[1].length - 1;
      heads[h[1].length - 1] = h[2].replace(/(^|\s)#[\p{L}\d_/-]+/gu, "").trim();
    }
    if (!mathBlock) for (const m of stripInline(l).matchAll(TAG_RE)) if (!/^\d+$/.test(m[1])) tags.add(m[1].toLowerCase());
    if (template) continue;

    const task = l.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
    if (task) {
      const due = task[2].match(DUE_RE);
      const ttags = [...stripInline(task[2]).matchAll(TAG_RE)].map((m) => m[1].toLowerCase());
      tasks.push({
        path,
        line: i,
        text: task[2],
        done: task[1] !== " ",
        due: due?.[1] ?? null,
        time: due?.[2] ? due[2].padStart(5, "0") : null,
        remind: task[2].match(REMIND_RE)?.[1] ?? null,
        tags: ttags,
      });
    }

    const context = heads.filter(Boolean).join(" › ");
    const text = l.replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, "").trim();
    const covered = text.match(OCCLUSION_RE);
    if (covered) {
      // One card per covered part; the rest of the line is shown with the picture.
      const [embed, target, frag] = covered;
      const { page, masks } = parsePictureFrag(frag);
      const caption = text.replace(embed, "").trim();
      masks.forEach((m, k) => {
        const side = (state: string) => `${caption}\n![[${target}#${frag}&${state}=${k}]]`.trim();
        cards.push({ id: hashId(`o:${target}#${page}:${formatMask(m)}`), path, line: i, kind: "image", front: side("frage"), back: side("antwort"), context });
      });
      continue;
    }
    const sep = text.match(/\s(::|;;)(?:\s|$)/);
    if (sep && sep.index !== undefined) {
      const front = text.slice(0, sep.index).trim();
      let back = text.slice(sep.index + sep[0].length).trim();
      // Multi-line answer: "Frage ::" followed by indented lines.
      if (!back) {
        const ind = l.match(/^\s*/)![0].length;
        const sub: string[] = [];
        for (let j = i + 1; j < lines.length; j++) {
          const nl = lines[j];
          if (!nl.trim()) break;
          if (nl.match(/^\s*/)![0].length <= ind) break;
          sub.push(nl);
        }
        const cut = Math.min(...sub.map((x) => x.match(/^\s*/)![0].length));
        back = sub.map((x) => x.slice(cut)).join("\n");
      }
      if (front && back) {
        cards.push({ id: hashId("b:" + front), path, line: i, kind: "basic", front, back, context });
        if (sep[1] === ";;") cards.push({ id: hashId("r:" + front), path, line: i, kind: "reverse", front: back, back: front, context });
      }
    } else {
      const clozes = findClozes(text);
      clozes.forEach((c, k) => {
        // One card per gap: this gap hidden, the others shown as plain text.
        const front = mapClozes(text, (inner, j) => (j === k ? `{{${inner}}}` : inner));
        cards.push({ id: hashId(`c:${text}:${k}`), path, line: i, kind: "cloze", front, back: c.inner, context });
      });
    }
  }
  return { cards, tasks, tags: [...tags] };
}

interface VaultData {
  notes: NoteInfo[];
  cards: Card[];
  tasks: Task[];
  /** emoji icon per note path */
  icons: Record<string, string>;
  loaded: boolean;
  revision: number;
}

export const useVaultData = create<VaultData>(() => ({ notes: [], cards: [], tasks: [], icons: {}, loaded: false, revision: -1 }));

let loading: Promise<void> | null = null;
export function refreshVaultData() {
  const rev = useStore.getState().revision;
  loading ??= (async () => {
    try {
      const all = await api.allNotes();
      const notes: NoteInfo[] = [];
      const cards: Card[] = [];
      const tasks: Task[] = [];
      const icons: Record<string, string> = {};
      for (const n of all) {
        const p = parseNote(n.path, n.body);
        notes.push({ ...n, tags: p.tags });
        cards.push(...p.cards);
        tasks.push(...p.tasks);
        const icon = readIcon(n.body);
        if (icon) icons[n.path] = icon;
      }
      notes.sort((a, b) => stem(a.path).localeCompare(stem(b.path)));
      useVaultData.setState({ notes, cards, tasks, icons, loaded: true, revision: rev });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/** Keep vault data fresh while some view needs it. */
let timer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((s, prev) => {
  if (s.revision === prev.revision && s.files === prev.files) return;
  if (!useVaultData.getState().loaded) return;
  clearTimeout(timer);
  timer = setTimeout(() => void refreshVaultData(), 400);
});
