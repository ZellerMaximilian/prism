import { useEffect, useRef } from "react";
import { BookOpen, Columns2, FileText, Image as ImageIcon, PanelLeftOpen, PanelRightClose, PanelRightOpen, Workflow, X } from "lucide-react";
import { baseName, fileUrl, stem } from "../lib/api";
import { useIcon } from "../lib/icons";
import { useStore } from "../store";
import { NoteEditor } from "../editor/NoteEditor";
import { PdfView } from "../pdf/PdfView";
import { DragItem, startDrag, useDrag, useDropTarget } from "../lib/pointerDrag";
import type { Tab } from "../store";
import { DiagramView } from "../views/DiagramView";
import { StartView } from "../views/Start";
import { ViewHost, viewMeta } from "../views";
import { tx } from "../lib/i18n";

const OPENABLE = /\.(md|pdf|png|jpe?g|gif|webp|svg|drawio|dio)$/i;

function TabItem({
  tab: t,
  pane,
  active,
  dropBefore,
  accept,
  onDrop,
}: {
  tab: Tab;
  pane: number;
  active: boolean;
  dropBefore: boolean;
  accept(item: DragItem): boolean;
  onDrop(item: DragItem, pane: number, beforeId: string): void;
}) {
  const st = useStore.getState();
  const dragging = useDrag((s) => s.item?.kind === "tab" && s.item.id === t.id);
  useDropTarget(`tab:${pane}:${t.id}`, { accept, drop: (item) => onDrop(item, pane, t.id) });
  const view = t.kind === "view" ? viewMeta(t.path) : null;
  const Icon = view ? view.Icon : t.kind === "pdf" ? BookOpen : t.kind === "image" ? ImageIcon : t.kind === "diagram" ? Workflow : FileText;
  const emoji = useIcon(t.path);
  const label = view ? view.label : t.kind === "note" ? stem(t.path) : baseName(t.path);
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active) el.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <div
      ref={el}
      className={`tab ${active ? "active" : ""} ${dropBefore ? "drop-before" : ""} ${dragging ? "dragged" : ""}`}
      data-drop={`tab:${pane}:${t.id}`}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest(".tab-x")) return;
        startDrag(e, { kind: "tab", pane, id: t.id, path: t.path, label });
      }}
      onMouseDown={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          st.closeTab(pane, t.id);
        } else st.setActive(pane, t.id);
      }}
      title={view ? view.label : t.path}
    >
      {emoji ? <span className="row-emoji">{emoji}</span> : <Icon size={13} className={t.kind === "pdf" ? "text-[var(--pdf)]" : ""} />}
      <span className="truncate">{label}</span>
      <button className="tab-x" aria-label={tx("Tab schließen")} onMouseDown={(e) => e.stopPropagation()} onClick={() => st.closeTab(pane, t.id)}>
        <X size={12} />
      </button>
    </div>
  );
}

export function PaneView({ index }: { index: number }) {
  const pane = useStore((s) => s.panes[index]);
  const focused = useStore((s) => s.focusedPane === index && s.panes.length > 1);
  const isFirst = index === 0;
  const isLast = useStore((s) => s.panes.length - 1 === index);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const rightOpen = useStore((s) => s.rightOpen);
  const split = useStore((s) => s.panes.length > 1);
  const tab = pane.tabs.find((t) => t.id === pane.active) ?? null;
  const st = useStore.getState();
  const bodyRef = useRef<HTMLDivElement>(null);
  const over = useDrag((s) => s.over);
  const dragX = useDrag((s) => (s.over === `pane:${index}` ? s.x : null));
  const dropBefore = over?.startsWith(`tab:${index}:`) ? over.slice(`tab:${index}:`.length) : over === `tabs:${index}` ? null : undefined;
  let zone: "pane" | "split" | null = null;
  if (dragX !== null && bodyRef.current) {
    const r = bodyRef.current.getBoundingClientRect();
    zone = !split && dragX > r.left + r.width * 0.6 ? "split" : "pane";
  }

  /** A tab or a sidebar file dropped onto this pane (optionally before a tab, or as a new split). */
  const drop = (item: DragItem, target: number, beforeId?: string | null) => {
    if (item.kind === "tab") st.moveTab(item.pane, item.id, target, beforeId);
    else if (item.kind === "path" && !item.isDir && OPENABLE.test(item.path)) st.openFile(item.path, { pane: target });
  };
  const accept = (item: DragItem) => item.kind === "tab" || (item.kind === "path" && !item.isDir && OPENABLE.test(item.path));
  useDropTarget(`tabs:${index}`, { accept, drop: (item) => drop(item, index, null) });
  useDropTarget(`pane:${index}`, {
    accept,
    drop: (item, x) => {
      const r = bodyRef.current?.getBoundingClientRect();
      const toSplit = !useStore.getState().panes[1] && r && x > r.left + r.width * 0.6;
      drop(item, toSplit ? 1 : index);
    },
  });

  return (
    <section className={`pane ${focused ? "focused" : ""}`} onMouseDownCapture={() => st.focusPane(index)}>
      <div className="tabbar" data-tauri-drag-region style={{ paddingLeft: isFirst && !sidebarOpen ? 78 : 6 }}>
        {isFirst && !sidebarOpen && (
          <button className="icon-btn" title={tx("Seitenleiste einblenden (⌘⇧S)")} onClick={() => st.set({ sidebarOpen: true })}>
            <PanelLeftOpen size={16} />
          </button>
        )}
        <div className="tabs" data-tauri-drag-region data-drop={`tabs:${index}`}>
          {pane.tabs.map((t) => (
            <TabItem key={t.id} tab={t} pane={index} active={t.id === pane.active} dropBefore={dropBefore === t.id} accept={accept} onDrop={drop} />
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 pr-1">
          {isLast && (
            <>
              <button className={`icon-btn ${split ? "on" : ""}`} title={tx("Geteilte Ansicht (⌘⇧D)")} onClick={() => st.toggleSplit()}>
                <Columns2 size={15} />
              </button>
              <button className="icon-btn" title={tx("Rechtes Panel (⌘⇧R)")} onClick={() => st.set({ rightOpen: !rightOpen })}>
                {rightOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
              </button>
            </>
          )}
        </div>
      </div>
      <div className="pane-body" ref={bodyRef} data-drop={`pane:${index}`}>
        {zone && <div className={`drop-zone ${zone}`}>{zone === "split" ? tx("Rechts daneben öffnen") : tx("Hier öffnen")}</div>}
        {!tab && <StartView />}
        {tab?.kind === "note" && <NoteEditor key={tab.path} path={tab.path} pane={index} />}
        {tab?.kind === "view" && <ViewHost key={tab.path} path={tab.path} />}
        {tab?.kind === "pdf" && <PdfView key={tab.path} path={tab.path} pane={index} />}
        {tab?.kind === "diagram" && <DiagramView key={tab.path} path={tab.path} />}
        {tab?.kind === "image" && (
          <div className="flex h-full items-center justify-center overflow-auto p-8">
            <img src={fileUrl(tab.path)} alt={baseName(tab.path)} className="max-h-full max-w-full rounded-md shadow" />
          </div>
        )}
      </div>
    </section>
  );
}
