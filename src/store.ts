import { create } from "zustand";
import { api, baseName, dirName, Entry, flatten, isDiagram, linkKey, setVaultRoot, stem } from "./lib/api";
import { indexPendingPdfs } from "./pdf/pdfCache";
import { bothNames, tx } from "./lib/i18n";

export type TabKind = "note" | "pdf" | "image" | "diagram" | "view";
/** Built-in views open as tabs with a "prism:" path, e.g. "prism:lernen" or "prism:tag/klausur". */
export const isView = (path: string) => path.startsWith("prism:");
const VERSIONS = "prism:versionen/";
export interface Tab {
  id: string;
  kind: TabKind;
  path: string;
}
export interface Pane {
  tabs: Tab[];
  active: string | null;
}
export interface PdfJump {
  annId?: string;
  page?: number;
  /** open the PDF search with this text */
  search?: string;
  nonce: number;
}
export type Theme = "light" | "dark" | "system";

interface OpenOpts {
  /** pane index, or "other" for the split pane (created if needed) */
  pane?: number | "other";
  jump?: Omit<PdfJump, "nonce">;
  /** replace the active tab instead of opening a new one */
  replace?: boolean;
}

interface State {
  vault: string | null;
  tree: Entry[];
  files: Entry[];
  panes: Pane[];
  focusedPane: number;
  theme: Theme;
  sidebarOpen: boolean;
  rightOpen: boolean;
  paletteOpen: boolean;
  jumps: Record<string, PdfJump>;
  /** bumped whenever notes were saved, so backlinks etc. can refresh */
  revision: number;
  /** live text of open notes (for outline) */
  live: Record<string, string>;
  toast: { msg: string; id: number; action?: ToastAction } | null;
  /** a freshly created note whose title should get focus */
  focusTitle: string | null;
  /** width share of the left pane in split view */
  splitRatio: number;
  moveTab(fromPane: number, id: string, toPane: number, beforeId?: string | null): void;

  setVault(v: string): Promise<void>;
  refreshTree(): Promise<void>;
  openFile(path: string, opts?: OpenOpts): void;
  openLink(target: string, opts?: OpenOpts): Promise<void>;
  closeTab(pane: number, id: string): void;
  setActive(pane: number, id: string): void;
  focusPane(pane: number): void;
  toggleSplit(): void;
  pathMoved(from: string, to: string): void;
  pathDeleted(path: string): void;
  setTheme(t: Theme): void;
  set(p: Partial<State>): void;
  bump(): void;
  notify(msg: string, action?: ToastAction): void;
}

export interface ToastAction {
  label: string;
  run(): unknown;
}

const kindOf = (path: string): TabKind =>
  isView(path) ? "view" : /\.pdf$/i.test(path) ? "pdf" : /\.md$/i.test(path) ? "note" : isDiagram(path) ? "diagram" : "image";

const loadTheme = (): Theme => {
  try {
    return (localStorage.getItem("prism.theme") as Theme) || "system";
  } catch {
    return "system";
  }
};

const savedSession = () => {
  try {
    return JSON.parse(localStorage.getItem("prism.session") || "null") as { panes: Pane[]; focusedPane: number } | null;
  } catch {
    return null;
  }
};

/** Find the file a [[link]] target refers to (exact path, else by name, Obsidian-style). */
export function resolveTarget(files: Entry[], target: string): Entry | undefined {
  const t = target.trim().replace(/^\//, "");
  const exact = files.find((f) => f.path === t || f.path === `${t}.md`);
  if (exact) return exact;
  const key = linkKey(t);
  return files.find((f) => (f.kind === "note" ? linkKey(f.path) : baseName(f.path).toLowerCase()) === key);
}

let tabSeq = 0;
const newTab = (path: string): Tab => ({ id: `t${Date.now()}-${tabSeq++}`, kind: kindOf(path), path });

export const useStore = create<State>((set, get) => ({
  vault: null,
  tree: [],
  files: [],
  panes: [{ tabs: [], active: null }],
  focusedPane: 0,
  theme: loadTheme(),
  sidebarOpen: true,
  rightOpen: true,
  paletteOpen: false,
  jumps: {},
  revision: 0,
  live: {},
  toast: null,
  focusTitle: null,
  splitRatio: 0.5,

  async setVault(v) {
    setVaultRoot(v);
    set({ vault: v });
    await get().refreshTree();
    void import("./editor/mathMacros").then((m) => m.loadMacros());
    const s = savedSession();
    const exists = new Set(get().files.map((f) => f.path));
    if (s && s.panes?.length) {
      const panes = s.panes
        .map((p) => {
          const tabs = p.tabs.filter((t) => exists.has(t.path) || isView(t.path));
          return { tabs, active: tabs.find((t) => t.id === p.active)?.id ?? tabs[0]?.id ?? null };
        })
        .filter((p, i) => i === 0 || p.tabs.length);
      set({ panes, focusedPane: Math.min(s.focusedPane, panes.length - 1) });
    }
    if (!get().panes[0].tabs.length) {
      const welcome = get().files.find((f) => bothNames("Willkommen").includes(stem(f.path)));
      if (welcome) get().openFile(welcome.path);
    }
  },

  async refreshTree() {
    const tree = await api.listTree();
    set({ tree, files: flatten(tree) });
    // Make new or changed PDFs searchable (background, never blocks the UI).
    setTimeout(() => void indexPendingPdfs(), 800);
  },

  openFile(path, opts = {}) {
    let { panes, focusedPane } = get();
    panes = panes.map((p) => ({ ...p, tabs: [...p.tabs] }));
    let idx = opts.pane === "other" ? (focusedPane === 0 ? 1 : 0) : opts.pane ?? focusedPane;
    if (idx >= panes.length) {
      panes.push({ tabs: [], active: null });
      idx = panes.length - 1;
    }
    const pane = panes[idx];
    let tab = pane.tabs.find((t) => t.path === path);
    if (!tab) {
      tab = newTab(path);
      const cur = pane.tabs.findIndex((t) => t.id === pane.active);
      if (opts.replace && cur >= 0) pane.tabs[cur] = tab;
      else pane.tabs.splice(cur + 1, 0, tab);
    }
    pane.active = tab.id;
    const jumps = opts.jump ? { ...get().jumps, [path]: { ...opts.jump, nonce: Date.now() } } : get().jumps;
    set({ panes, focusedPane: idx, jumps });
  },

  async openLink(raw, opts = {}) {
    const [target, frag = ""] = raw.split("#");
    let file = resolveTarget(get().files, target);
    if (!file) {
      if (/\.\w{2,4}$/.test(target) && !/\.md$/i.test(target)) {
        get().notify(tx`„${target}“ nicht gefunden`);
        return;
      }
      // Unknown note link → create the note (like Obsidian).
      const path = await api.createNote(dirName(target), baseName(target), `# ${baseName(target)}\n\n`);
      await get().refreshTree();
      file = get().files.find((f) => f.path === path);
      if (!file) return;
    }
    let jump: OpenOpts["jump"];
    const ann = frag.match(/ann=([\w-]+)/);
    const page = frag.match(/(?:page=|p)(\d+)/);
    if (ann) jump = { annId: ann[1] };
    else if (page) jump = { page: Number(page[1]) };
    const pane = opts.pane ?? (file.kind === "pdf" ? "other" : undefined);
    get().openFile(file.path, { ...opts, pane, jump });
  },

  moveTab(fromPane, id, toPane, beforeId) {
    let panes = get().panes.map((p) => ({ ...p, tabs: [...p.tabs] }));
    const src = panes[fromPane];
    const tab = src?.tabs.find((t) => t.id === id);
    if (!tab) return;
    if (toPane >= panes.length) {
      panes.push({ tabs: [], active: null });
      toPane = panes.length - 1;
    }
    src.tabs = src.tabs.filter((t) => t.id !== id);
    if (src.active === id) src.active = src.tabs[0]?.id ?? null;
    const dst = panes[toPane];
    // Same file already open there → just activate it.
    const dup = fromPane !== toPane ? dst.tabs.find((t) => t.path === tab.path) : undefined;
    if (dup) dst.active = dup.id;
    else {
      const at = beforeId ? dst.tabs.findIndex((t) => t.id === beforeId) : -1;
      dst.tabs.splice(at < 0 ? dst.tabs.length : at, 0, tab);
      dst.active = tab.id;
    }
    let focused = toPane;
    if (!panes[fromPane].tabs.length && panes.length > 1) {
      panes = panes.filter((_, j) => j !== fromPane);
      if (fromPane < toPane) focused = toPane - 1;
    }
    set({ panes, focusedPane: Math.min(focused, panes.length - 1) });
  },

  closeTab(paneIdx, id) {
    let panes = get().panes.map((p) => ({ ...p, tabs: [...p.tabs] }));
    const pane = panes[paneIdx];
    const i = pane.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    pane.tabs.splice(i, 1);
    if (pane.active === id) pane.active = pane.tabs[Math.min(i, pane.tabs.length - 1)]?.id ?? null;
    let focused = get().focusedPane;
    if (!pane.tabs.length && panes.length > 1) {
      panes = panes.filter((_, j) => j !== paneIdx);
      focused = 0;
    }
    set({ panes, focusedPane: Math.min(focused, panes.length - 1) });
  },

  setActive(pane, id) {
    set({ panes: get().panes.map((p, i) => (i === pane ? { ...p, active: id } : p)), focusedPane: pane });
  },

  focusPane(pane) {
    if (get().focusedPane !== pane) set({ focusedPane: pane });
  },

  toggleSplit() {
    const { panes, focusedPane } = get();
    if (panes.length > 1) {
      // Merge the second pane's tabs into the first.
      const merged = [...panes[0].tabs, ...panes[1].tabs.filter((t) => !panes[0].tabs.some((x) => x.path === t.path))];
      set({ panes: [{ tabs: merged, active: panes[focusedPane].active ?? panes[0].active }], focusedPane: 0 });
    } else {
      const cur = panes[0].tabs.find((t) => t.id === panes[0].active);
      const tabs = cur ? [newTab(cur.path)] : [];
      set({ panes: [panes[0], { tabs, active: tabs[0]?.id ?? null }], focusedPane: 1 });
    }
  },

  pathMoved(from, to) {
    const map = (p: string): string =>
      p.startsWith(VERSIONS) ? VERSIONS + map(p.slice(VERSIONS.length)) : p === from ? to : p.startsWith(from + "/") ? to + p.slice(from.length) : p;
    set({
      panes: get().panes.map((pane) => ({
        ...pane,
        tabs: pane.tabs.map((t) => ({ ...t, path: map(t.path) })),
      })),
    });
  },

  pathDeleted(path) {
    const gone = (p: string) => p === path || p.startsWith(path + "/");
    get().panes.forEach((pane, i) => pane.tabs.filter((t) => gone(t.path)).forEach((t) => get().closeTab(i, t.id)));
  },

  setTheme(theme) {
    try {
      localStorage.setItem("prism.theme", theme);
    } catch {}
    set({ theme });
  },

  set: (p) => set(p),
  bump: () => set({ revision: get().revision + 1 }),
  notify(msg, action) {
    const id = Date.now();
    set({ toast: { msg, id, action } });
    setTimeout(() => get().toast?.id === id && set({ toast: null }), action ? 6000 : 3200);
  },
}));

// Persist open tabs between launches.
useStore.subscribe((s, prev) => {
  if (s.panes === prev.panes && s.focusedPane === prev.focusedPane) return;
  try {
    localStorage.setItem("prism.session", JSON.stringify({ panes: s.panes, focusedPane: s.focusedPane }));
  } catch {}
});

export const activeTab = (s: State, pane = s.focusedPane) => {
  const p = s.panes[pane];
  return p?.tabs.find((t) => t.id === p.active) ?? null;
};
