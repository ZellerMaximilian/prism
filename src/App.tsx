import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { CircleHelp, FolderOpen, Moon, Settings, Sun, Monitor } from "lucide-react";
import { api } from "./lib/api";
import { activeTab, useStore } from "./store";
import { LangSwitch } from "./components/LangSwitch";
import { Sidebar, newNote, openDaily } from "./components/Sidebar";
import { PaneView } from "./components/PaneView";
import { RightPanel } from "./components/RightPanel";
import { CommandPalette } from "./components/CommandPalette";
import { Hint } from "./components/Hint";
import { PrismMark } from "./components/Logo";
import { Tooltips } from "./components/Tooltip";
import "./lib/recent";
import { OcclusionDialog } from "./components/OcclusionDialog";
import { HoverPreview } from "./components/HoverPreview";
import { useDrag } from "./lib/pointerDrag";
import { watchIpad } from "./lib/ipad";
import { startAutoBackup } from "./lib/backup";
import { prefs } from "./lib/prefs";
import { findInNote } from "./editor/NoteEditor";
import { printNote } from "./lib/print";
import { startReminders } from "./lib/reminderService";
import { tx, txErr } from "./lib/i18n";

function useTheme() {
  const theme = useStore((s) => s.theme);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      document.documentElement.classList.toggle("dark", dark);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
}

export default function App() {
  const vault = useStore((s) => s.vault);
  const [booting, setBooting] = useState(true);
  useTheme();

  useEffect(() => {
    if (!inTauri) return;
    api
      .getVault()
      .then((v) => (v ? useStore.getState().setVault(v).then(() => (prefs().start === "heute" ? openDaily() : prefs().start === "start" ? useStore.getState().openFile("prism:start") : undefined)) : undefined))
      .catch((e) => useStore.getState().notify(txErr(e)))
      .finally(() => setBooting(false));
  }, []);

  if (!inTauri) return <NotInTauri />;
  if (booting) return <div className="h-full bg-[var(--bg)]" data-tauri-drag-region />;
  return vault ? <Workspace /> : <Welcome />;
}

const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Shown when the dev server URL is opened in a normal browser instead of the app window. */
function NotInTauri() {
  return (
    <div className="welcome">
      <div className="welcome-card">
        <PrismMark size={84} />
        <h1>{tx("Prism läuft als Mac-App")}</h1>
        <p>
          {tx("Diese Seite ist nur der Entwicklungsserver. Notizen, PDFs und Dateien funktionieren nur im")} <b>{tx("Prism-Fenster")}</b>{tx(", das sich mit")} <code>npm run tauri dev</code> {tx("öffnet (eigenes Symbol im Dock).")}
        </p>
      </div>
    </div>
  );
}

function Welcome() {
  const [def, setDef] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.defaultVaultPath().then(setDef);
  }, []);
  const use = async (path: string) => {
    try {
      const v = await api.openVault(path);
      await useStore.getState().setVault(v);
    } catch (e) {
      setErr(txErr(e));
    }
  };
  return (
    <div className="welcome" data-tauri-drag-region>
      <div className="welcome-card">
        <PrismMark size={84} />
        <h1>{tx("Willkommen bei Prism")}</h1>
        <p>
          {tx("Prism speichert alles in einem")} <b>{tx("Vault")}</b>{tx(": einem normalen Ordner mit Markdown-Dateien und PDFs. Er gehört dir und lässt sich mit jedem Editor öffnen.")}
        </p>
        <button className="btn-primary" onClick={() => use(def)}>
          {tx("Vault anlegen unter")} <code>{def.replace(/^\/Users\/[^/]+/, "~")}</code>
        </button>
        <button
          className="btn-secondary"
          onClick={async () => {
            const p = await open({ directory: true, title: tx("Vault-Ordner wählen") });
            if (typeof p === "string") void use(p);
          }}
        >
          <FolderOpen size={15} /> {tx("Anderen Ordner wählen …")}
        </button>
        <LangSwitch />
        {err && <p className="text-sm text-red-500">{err}</p>}
      </div>
    </div>
  );
}

function Workspace() {
  const panes = useStore((s) => s.panes.length);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const rightOpen = useStore((s) => s.rightOpen);
  const palette = useStore((s) => s.paletteOpen);
  const toast = useStore((s) => s.toast);
  const splitRatio = useStore((s) => s.splitRatio);
  const vault = useStore((s) => s.vault);

  // Deadline and exam reminders (macOS notifications + toast).
  useEffect(() => {
    if (vault) void startReminders();
  }, [vault]);

  // Daily backup.
  useEffect(() => (vault ? startAutoBackup() : undefined), [vault]);

  // New PDFs from the iPad folder.
  useEffect(() => (vault ? watchIpad() : undefined), [vault]);

  // Global shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (!e.metaKey) return;
      const k = e.key.toLowerCase();
      const hit = (fn: () => unknown) => {
        e.preventDefault();
        fn();
      };
      if (!e.shiftKey && (k === "f" || k === "p") && activeTab(s)?.kind === "note") {
        const path = activeTab(s)!.path;
        hit(() => (k === "f" ? findInNote(path) : printNote(path)));
      } else if (k === "k" || (k === "p" && !e.shiftKey) || (k === "f" && e.shiftKey)) hit(() => s.set({ paletteOpen: !s.paletteOpen }));
      else if (k === "n" && !e.shiftKey) hit(() => newNote());
      else if (k === "d" && !e.shiftKey) hit(() => openDaily());
      else if (k === ",") hit(() => s.openFile("prism:einstellungen"));
      else if (k === ".") hit(() => s.openFile("prism:hilfe"));
      else if (k === "\\" || (k === "d" && e.shiftKey)) hit(() => s.toggleSplit());
      else if (k === "s" && e.shiftKey) hit(() => s.set({ sidebarOpen: !s.sidebarOpen }));
      else if (k === "r" && e.shiftKey) hit(() => s.set({ rightOpen: !s.rightOpen }));
      else if (k === "s") hit(() => {}); // autosave – swallow the browser's save dialog
      else if (k === "w") {
        const t = activeTab(s);
        hit(() => t && s.closeTab(s.focusedPane, t.id));
      } else if (/^[1-9]$/.test(k) && e.altKey === false) {
        const p = s.panes[s.focusedPane];
        const t = p.tabs[Math.min(Number(k), p.tabs.length) - 1];
        if (t) hit(() => s.setActive(s.focusedPane, t.id));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Pick up files changed outside Prism when the window regains focus.
  useEffect(() => {
    const onFocus = () => {
      void api.reindex().then(() => {
        useStore.getState().bump();
        return useStore.getState().refreshTree();
      });
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // Drop PDFs / notes / images from Finder into the vault.
  useEffect(() => {
    const un = getCurrentWebview().onDragDropEvent(async (ev) => {
      if (ev.payload.type !== "drop") return;
      const paths = ev.payload.paths.filter((p) => /\.(pdf|md|png|jpe?g|gif|webp|svg|drawio|dio)$/i.test(p));
      if (!paths.length) return;
      const added = await api.importFiles(paths, "");
      await useStore.getState().refreshTree();
      const first = added.find((p) => /\.(pdf|md|drawio|dio)$/i.test(p));
      if (first) useStore.getState().openFile(first);
      useStore.getState().notify(tx`${added.length} Datei(en) importiert`);
    });
    return () => {
      void un.then((f) => f());
    };
  }, []);

  return (
    <div className="app">
      {sidebarOpen && <Sidebar />}
      <main className="panes">
        {panes === 1 ? (
          <PaneView index={0} />
        ) : (
          <>
            <div className="pane-slot" style={{ flexBasis: `${splitRatio * 100}%` }}>
              <PaneView index={0} />
            </div>
            <Resizer />
            <div className="pane-slot" style={{ flexBasis: `${(1 - splitRatio) * 100}%` }}>
              <PaneView index={1} />
            </div>
          </>
        )}
      </main>
      {rightOpen && <RightPanel />}
      {palette && <CommandPalette />}
      {toast && (
        <div className="toast" key={toast.id}>
          {toast.msg}
          {toast.action && (
            <button
              className="toast-action"
              onClick={() => {
                const a = toast.action!;
                useStore.getState().set({ toast: null });
                void a.run();
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
      <HoverPreview />
      <OcclusionDialog />
      <Hint />
      <Tooltips />
      <DragGhost />
      <ThemeSwitch />
    </div>
  );
}

/** Drag handle between the two panes. Double-click resets to 50/50. */
function Resizer() {
  return (
    <div
      className="pane-resizer"
      onDoubleClick={() => useStore.getState().set({ splitRatio: 0.5 })}
      onMouseDown={(e) => {
        e.preventDefault();
        const main = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
        document.body.classList.add("resizing");
        const move = (ev: MouseEvent) => {
          const r = (ev.clientX - main.left) / main.width;
          useStore.getState().set({ splitRatio: Math.min(0.8, Math.max(0.2, r)) });
        };
        const up = () => {
          document.body.classList.remove("resizing");
          window.removeEventListener("mousemove", move);
          window.removeEventListener("mouseup", up);
        };
        window.addEventListener("mousemove", move);
        window.addEventListener("mouseup", up);
      }}
    />
  );
}

function ThemeSwitch() {
  const theme = useStore((s) => s.theme);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  if (!sidebarOpen) return null;
  const next = theme === "system" ? "light" : theme === "light" ? "dark" : "system";
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const label = { system: "System", light: tx("Hell"), dark: tx("Dunkel") }[theme];
  return (
    <div className="side-foot">
      <button title={tx("Einstellungen (⌘,)")} onClick={() => useStore.getState().openFile("prism:einstellungen")}>
        <Settings size={14} /> {tx("Einstellungen")}
      </button>
      <button title={tx("Hilfe & Tipps (⌘.)")} aria-label={tx("Hilfe")} onClick={() => useStore.getState().openFile("prism:hilfe")}>
        <CircleHelp size={14} />
      </button>
      <button title={tx`Design: ${label}`} aria-label={tx`Design: ${label}`} onClick={() => useStore.getState().setTheme(next)}>
        <Icon size={14} />
      </button>
    </div>
  );
}

/** Label that follows the pointer while dragging a tab or file. */
function DragGhost() {
  const { item, x, y, over } = useDrag();
  if (!item) return null;
  return (
    <div className={`drag-ghost ${over ? "" : "nowhere"}`} style={{ left: x + 12, top: y + 10 }}>
      {item.label}
    </div>
  );
}
