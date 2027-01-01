import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  CalendarDays,
  CalendarRange,
  Star,
  ChevronRight,
  FilePlus2,
  FileText,
  FileUp,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  PanelLeftClose,
  Search,
  BookOpen,
  Tablet,
  Workflow,
  LibraryBig,
  House,
  ChevronsUpDown, MoreHorizontal } from "lucide-react";
import { api, baseName, dirName, Entry } from "../lib/api";
import { activeTab, useStore } from "../store";
import { CheckSquare, Dumbbell, GraduationCap, Network } from "lucide-react";
import { useDueCount } from "../views/Learn";
import { useTagCounts } from "../views/TagView";
import { DragItem, startDrag, useDrag, useDropTarget } from "../lib/pointerDrag";
import { chooseIpadFolder, toggleIpad } from "../lib/ipad";
import { deletePath, moveFile } from "../lib/fileActions";
import { useFavorites } from "../lib/favorites";
import { useVaultData } from "../lib/vaultData";
import { isoDate } from "../lib/noteEdit";
import { usePrefs } from "../lib/prefs";
import { PrismMark } from "./Logo";
import { EmojiPicker } from "./EmojiPicker";
import { setIcon } from "../lib/icons";
import { ContextMenu, MenuItem } from "./ContextMenu";
import { LOCALE, tx, txErr } from "../lib/i18n";

const loadExpanded = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem("prism.expanded") || "[]"));
  } catch {
    return new Set();
  }
};

export async function newNote(dir = "") {
  const s = useStore.getState();
  const path = await api.createNote(dir, tx("Unbenannt"));
  await s.refreshTree();
  s.set({ focusTitle: path });
  s.openFile(path);
  return path;
}

export async function openDaily(d = new Date()) {
  const s = useStore.getState();
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const path = `Daily/${iso}.md`;
  if (!s.files.some((f) => f.path === path)) {
    const title = d.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const { dailyTemplate } = await import("../lib/templates");
    await api.createNote("Daily", iso, await dailyTemplate(title, d));
    await s.refreshTree();
  }
  s.openFile(path);
}

export async function importPdfs(dir = "") {
  const picked = await open({ multiple: true, filters: [{ name: tx("PDF oder draw.io-Diagramm"), extensions: ["pdf", "drawio", "dio"] }] });
  if (!picked) return;
  const list = Array.isArray(picked) ? picked : [picked];
  const added = await api.importFiles(list, dir);
  await useStore.getState().refreshTree();
  if (added[0]) useStore.getState().openFile(added[0]);
}

export async function switchVault() {
  const picked = await open({ directory: true, title: tx("Vault-Ordner wählen") });
  if (typeof picked !== "string") return;
  try {
    const v = await api.openVault(picked);
    useStore.getState().set({ panes: [{ tabs: [], active: null }], focusedPane: 0, live: {} });
    await useStore.getState().setVault(v);
  } catch (e) {
    useStore.getState().notify(txErr(e));
  }
}

export function Sidebar() {
  const tree = useStore((s) => s.tree);
  const vault = useStore((s) => s.vault);
  const current = useStore((s) => activeTab(s)?.path);
  const [expanded, setExpanded] = useState(loadExpanded);
  const [menu, setMenu] = useState<{ x: number; y: number; entry: Entry | null } | null>(null);
  const icons = useVaultData((s) => s.icons);
  const favorites = useFavorites((s) => s.paths);
  const [picker, setPicker] = useState<{ x: number; y: number; path: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const over = useDrag((s) => (s.item?.kind === "path" ? s.over : null));
  const dropTarget = over === "tree:" ? "" : over?.startsWith("dir:") ? over.slice(4) : null;
  const canMoveInto = (item: DragItem, dir: string) =>
    item.kind === "path" && item.path !== dir && !dir.startsWith(item.path + "/") && dirName(item.path) !== dir;
  useDropTarget("dir:*", {
    accept: (item, key) => canMoveInto(item, key.slice(4)),
    drop: (item, _x, _y, key) => item.kind === "path" && void move(item.path, key.slice(4)),
  });
  useDropTarget("tree:", {
    accept: (item) => canMoveInto(item, ""),
    drop: (item) => item.kind === "path" && void move(item.path, ""),
  });

  useEffect(() => {
    try {
      localStorage.setItem("prism.expanded", JSON.stringify([...expanded]));
    } catch {}
  }, [expanded]);

  // Reveal the active file in the tree.
  useEffect(() => {
    if (!current) return;
    const parts = dirName(current).split("/").filter(Boolean);
    if (!parts.length) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      parts.forEach((_, i) => next.add(parts.slice(0, i + 1).join("/")));
      return next.size === prev.size ? prev : next;
    });
  }, [current]);

  const toggle = (p: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });

  const expand = (p: string) => p && setExpanded((prev) => new Set(prev).add(p));

  const move = async (from: string, toDir: string) => {
    if (from === toDir || toDir.startsWith(from + "/") || dirName(from) === toDir) return;
    const to = (toDir ? toDir + "/" : "") + baseName(from);
    try {
      await moveFile(from, to);
      expand(toDir);
    } catch (e) {
      useStore.getState().notify(txErr(e));
    }
  };

  const rename = async (entry: Entry, name: string) => {
    setRenaming(null);
    name = name.trim().replace(/[/\\:]/g, "-");
    if (!name) return;
    const ext = entry.kind === "note" ? ".md" : "";
    const target = name.endsWith(ext) ? name : name + ext;
    if (target === entry.name) return;
    const to = (dirName(entry.path) ? dirName(entry.path) + "/" : "") + target;
    try {
      await moveFile(entry.path, to);
    } catch (e) {
      useStore.getState().notify(txErr(e));
    }
  };

  const menuItems = (entry: Entry | null): MenuItem[] => {
    const dir = entry ? (entry.kind === "dir" ? entry.path : dirName(entry.path)) : "";
    const items: MenuItem[] = [
      { label: tx("Neue Notiz"), action: () => (expand(dir), void newNote(dir)) },
      {
        label: tx("Neuer Ordner"),
        action: async () => {
          const p = await api.createFolder(dir, tx("Neuer Ordner"));
          await useStore.getState().refreshTree();
          expand(dir);
          setRenaming(p);
        },
      },
      { label: tx("PDF oder Diagramm importieren …"), action: () => (expand(dir), void importPdfs(dir)) },
    ];
    if (entry) {
      items.push({ separator: true });
      if (entry.kind === "dir") items.push({ label: tx("Als Fach öffnen"), action: () => useStore.getState().openFile(`prism:fach/${entry.path}`) });
      else items.push({ label: tx("Daneben öffnen"), action: () => useStore.getState().openFile(entry.path, { pane: "other" }) });
      if (entry.kind !== "dir") items.push({ label: favorites.includes(entry.path) ? tx("Aus Favoriten entfernen") : tx("Zu Favoriten"), action: () => void useFavorites.getState().toggle(entry.path) });
      items.push({ label: tx("Umbenennen"), action: () => (expand(dir), setRenaming(entry.path)) });
      if (entry.kind === "note")
        items.push(
          { label: icons[entry.path] ? tx("Icon ändern") : tx("Icon hinzufügen"), action: () => setPicker({ x: menu?.x ?? 100, y: menu?.y ?? 100, path: entry.path }) },
          { label: tx("Frühere Versionen"), action: () => useStore.getState().openFile(`prism:versionen/${entry.path}`) },
        );
      if (entry.kind === "pdf")
        items.push({ label: entry.ipad ? tx("Vom iPad zurückholen") : tx("Aufs iPad legen"), action: () => void toggleIpad(entry.path, !!entry.ipad) });
      items.push({
        label: tx("In den Papierkorb"),
        danger: true,
        action: () => deletePath(entry.path),
      });
    }
    else items.push({ separator: true }, {
        label: tx("iPad-Ordner wählen …"),
        action: () => void chooseIpadFolder().catch((e) => useStore.getState().notify(txErr(e))),
      }, {
        label: "Backup …",
        action: () => useStore.getState().openFile("prism:backup"),
      });
    return items;
  };

  const renderEntries = (entries: Entry[], depth: number): React.ReactNode =>
    entries.map((e) => {
      const isDir = e.kind === "dir";
      const isOpen = expanded.has(e.path);
      const Icon = isDir ? (isOpen ? FolderOpen : Folder) : e.kind === "pdf" ? BookOpen : e.kind === "image" ? ImageIcon : e.kind === "diagram" ? Workflow : FileText;
      const label = e.kind === "note" ? e.name.replace(/\.md$/, "") : e.name;
      return (
        <div key={e.path}>
          <div
            className={`tree-row ${current === e.path ? "active" : ""} ${dropTarget === e.path ? "drop" : ""}`}
            style={{ paddingLeft: 8 + depth * 14 }}
            data-drop={isDir ? `dir:${e.path}` : undefined}
            onPointerDown={(ev) => renaming !== e.path && startDrag(ev, { kind: "path", path: e.path, isDir, label })}
            onClick={(ev) => (isDir ? toggle(e.path) : useStore.getState().openFile(e.path, ev.metaKey ? { pane: "other" } : {}))}
            onContextMenu={(ev) => {
              ev.preventDefault();
              setMenu({ x: ev.clientX, y: ev.clientY, entry: e });
            }}
          >
            {isDir ? (
              <ChevronRight size={13} className={`chev ${isOpen ? "open" : ""}`} />
            ) : (
              <span className="w-[13px] shrink-0" />
            )}
            {icons[e.path] ? <span className="row-emoji">{icons[e.path]}</span> : <Icon size={15} className={`shrink-0 ${e.kind === "pdf" ? "text-[var(--pdf)]" : "text-[var(--fg-muted)]"}`} />}
            {renaming === e.path ? (
              <RenameInput initial={label} onDone={(v) => (v === null ? setRenaming(null) : void rename(e, v))} />
            ) : (
              <>
                <span className="truncate">{label}</span>
                {e.ipad && <Tablet size={12} className="shrink-0 text-[var(--fg-muted)]" aria-label={tx("Im iPad-Ordner")} />}
                <button
                  className="row-more"
                  title={tx("Mehr (Umbenennen, Löschen …)")}
                  onPointerDown={(ev) => ev.stopPropagation()}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
                    setMenu({ x: r.left, y: r.bottom + 2, entry: e });
                  }}
                >
                  <MoreHorizontal size={14} />
                </button>
              </>
            )}
          </div>
          {isDir && isOpen && renderEntries(e.children ?? [], depth + 1)}
        </div>
      );
    });

  return (
    <aside className="sidebar">
      <div className="sidebar-top" data-tauri-drag-region>
        <button className="icon-btn" title={tx("Seitenleiste ausblenden (⌘⇧S)")} onClick={() => useStore.getState().set({ sidebarOpen: false })}>
          <PanelLeftClose size={16} />
        </button>
      </div>
      <div className="px-2 pb-2">
        <button className="vault-name" title={tx`${vault ?? ""}\nKlicken, um einen anderen Vault zu öffnen`} onClick={() => void switchVault()}>
          <PrismMark />
          <span className="truncate">{vault ? baseName(vault) : "Prism"}</span>
          <ChevronsUpDown size={13} className="ml-auto shrink-0 text-[var(--fg-muted)]" />
        </button>
        <button className="side-action" onClick={() => useStore.getState().set({ paletteOpen: true })}>
          <Search size={15} /> {tx("Suchen")} <kbd>⌘K</kbd>
        </button>
        <button className="side-action" onClick={() => void openDaily()}>
          <CalendarDays size={15} /> {tx("Heute")}
        </button>
        <SideNav />
      </div>
      <FavoriteList onMenu={(x, y, entry) => setMenu({ x, y, entry })} />
      <div className="flex items-center justify-between px-3 pb-1 pt-2">
        <span className="section-label">{tx("Dateien")}</span>
        <div className="flex gap-0.5">
          <button className="icon-btn sm" title={tx("Neue Notiz (⌘N)")} onClick={() => void newNote()}>
            <FilePlus2 size={14} />
          </button>
          <button
            className="icon-btn sm"
            title={tx("Neuer Ordner")}
            onClick={async () => {
              const p = await api.createFolder("", tx("Neuer Ordner"));
              await useStore.getState().refreshTree();
              setRenaming(p);
            }}
          >
            <FolderPlus size={14} />
          </button>
          <button className="icon-btn sm" title={tx("PDF oder Diagramm importieren")} onClick={() => void importPdfs()}>
            <FileUp size={14} />
          </button>
        </div>
      </div>
      <TagList />
      <div
        className={`tree ${dropTarget === "" ? "drop" : ""}`}
        onContextMenu={(ev) => {
          ev.preventDefault();
          setMenu({ x: ev.clientX, y: ev.clientY, entry: null });
        }}
        data-drop="tree:"
      >
        {renderEntries(tree, 0)}
        {!tree.length && <div className="px-4 py-6 text-xs text-[var(--fg-muted)]">{tx("Noch leer. Leg eine Notiz an oder importiere ein PDF.")}</div>}
      </div>
      {picker && (
        <EmojiPicker
          x={picker.x}
          y={picker.y}
          current={icons[picker.path]}
          onPick={(e) => void setIcon(picker.path, e)}
          onClose={() => setPicker(null)}
        />
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.entry)} onClose={() => setMenu(null)} />}
    </aside>
  );
}

/** Views in the sidebar; which ones show up is set in the settings. */
export const NAV = [
  { path: "prism:start", label: "Start", Icon: House },
  { path: "prism:fach", label: tx("Fächer"), Icon: LibraryBig },
  { path: "prism:lernen", label: tx("Lernen"), Icon: GraduationCap },
  { path: "prism:aufgaben", label: tx("Aufgaben"), Icon: CheckSquare },
  { path: "prism:kalender", label: tx("Kalender"), Icon: CalendarRange },
  { path: "prism:training", label: "Training", Icon: Dumbbell },
  { path: "prism:graph", label: "Graph", Icon: Network },
];

function SideNav() {
  const due = useDueCount();
  // Overdue + due today, so deadlines are visible without opening the view.
  const urgent = useVaultData((v) => {
    const today = isoDate(new Date());
    return v.tasks.filter((t) => !t.done && t.due && t.due <= today).length;
  });
  const open = (path: string) => useStore.getState().openFile(path);
  const current = useStore((s) => activeTab(s)?.path ?? "");
  const item = (path: string, Icon: typeof Search, label: string, badge?: number) => (
    <button key={path} className={`side-action ${current.startsWith(path) ? "on" : ""}`} onClick={() => open(path)}>
      <Icon size={15} /> {label}
      {!!badge && <span className="side-badge">{badge}</span>}
    </button>
  );
  const hidden = usePrefs((p) => p.hidden);
  const badges: Record<string, number> = { "prism:lernen": due, "prism:aufgaben": urgent };
  return <>{NAV.filter(({ path }) => !hidden.includes(path)).map(({ path, Icon, label }) => item(path, Icon, label, badges[path]))}</>;
}

function FavoriteList({ onMenu }: { onMenu(x: number, y: number, entry: Entry): void }) {
  const paths = useFavorites((s) => s.paths);
  const files = useStore((s) => s.files);
  const icons = useVaultData((s) => s.icons);
  const current = useStore((s) => activeTab(s)?.path);
  const list = paths.flatMap((p) => files.find((f) => f.path === p) ?? []);
  if (!list.length) return null;
  return (
    <div className="px-1.5 pb-1 pt-1">
      <div className="section-label px-1.5 pb-1">{tx("Favoriten")}</div>
      {list.map((f) => (
        <div
          key={f.path}
          className={`tree-row ${current === f.path ? "active" : ""}`}
          style={{ paddingLeft: 8 }}
          onClick={(e) => useStore.getState().openFile(f.path, e.metaKey ? { pane: "other" } : {})}
          onContextMenu={(e) => {
            e.preventDefault();
            onMenu(e.clientX, e.clientY, f);
          }}
        >
          {icons[f.path] ? <span className="row-emoji">{icons[f.path]}</span> : <Star size={14} className="shrink-0 text-[var(--fg-muted)]" />}
          <span className="truncate">{f.name.replace(/\.md$/, "")}</span>
        </div>
      ))}
    </div>
  );
}

function TagList() {
  const tags = useTagCounts();
  const [open, setOpen] = useState(() => localStorage.getItem("prism.tagsOpen") === "1");
  if (!tags.length) return null;
  return (
    <div className="px-2 pb-1">
      <button
        className="section-label flex w-full items-center gap-1 px-1 py-1"
        onClick={() => {
          localStorage.setItem("prism.tagsOpen", open ? "0" : "1");
          setOpen(!open);
        }}
      >
        <ChevronRight size={12} className={`chev ${open ? "open" : ""}`} /> Tags <span className="font-normal">{tags.length}</span>
      </button>
      {open && (
        <div className="tag-cloud">
          {tags.slice(0, 40).map(([t, n]) => (
            <button key={t} className="tag-chip" onClick={() => useStore.getState().openFile(`prism:tag/${t}`)}>
              #{t} <span>{n}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function RenameInput({ initial, onDone }: { initial: string; onDone(v: string | null): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      ref={ref}
      defaultValue={initial}
      className="rename-input"
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish((e.target as HTMLInputElement).value);
        if (e.key === "Escape") finish(null);
      }}
    />
  );
}
