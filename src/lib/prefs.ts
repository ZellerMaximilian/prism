import { create } from "zustand";

/** How Prism looks and behaves on this Mac (not part of the vault). Applied immediately, see `applyPrefs`. */
export interface Prefs {
  accent: "violett" | "blau" | "gruen" | "orange" | "rosa" | "grau";
  font: "system" | "serif" | "rund" | "mono";
  /** note text in px */
  size: number;
  width: "schmal" | "normal" | "breit" | "voll";
  spellcheck: boolean;
  /** expand LaTeX shortcuts while typing */
  snippets: boolean;
  start: "tabs" | "heute" | "start";
  /** tint of the surfaces */
  tone: "neutral" | "warm" | "kontrast";
  density: "kompakt" | "normal" | "luftig";
  leading: "eng" | "normal" | "weit";
  /** movement and fades; macOS' own "reduce motion" always applies */
  motion: boolean;
  /** hints while working and the tip on the start page */
  tips: boolean;
  /** entries hidden from the sidebar, see NAV in Sidebar.tsx */
  hidden: string[];
}

export const DEFAULT_PREFS: Prefs = { accent: "violett", font: "system", size: 16, width: "normal", spellcheck: false, snippets: true, start: "tabs", tone: "neutral", density: "normal", leading: "normal", motion: true, tips: true, hidden: [] };

const KEY = "prism.prefs";
const load = (): Prefs => {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
};

export const usePrefs = create<Prefs>(load);
export const prefs = () => usePrefs.getState();

const FONTS: Record<Prefs["font"], string> = {
  system: "",
  serif: 'ui-serif, "New York", Georgia, serif',
  rund: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif',
  mono: "var(--font-mono)",
};
const WIDTHS: Record<Prefs["width"], string> = { schmal: "640px", normal: "", breit: "1000px", voll: "none" };

const LEADING: Record<Prefs["leading"], string> = { eng: "1.5", normal: "", weit: "1.95" };

/** Hand the choices to the stylesheet; an empty value falls back to the default there. */
export function applyPrefs(p: Prefs = prefs()) {
  const root = document.documentElement;
  root.spellcheck = p.spellcheck;
  root.dataset.accent = p.accent;
  root.dataset.tone = p.tone;
  root.dataset.density = p.density;
  root.dataset.motion = p.motion ? "" : "aus";
  root.style.setProperty("--note-leading", LEADING[p.leading]);
  root.style.setProperty("--font-note", FONTS[p.font]);
  root.style.setProperty("--note-size", `${p.size}px`);
  root.style.setProperty("--note-width", WIDTHS[p.width]);
}

usePrefs.subscribe((p) => {
  applyPrefs(p);
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {}
});
