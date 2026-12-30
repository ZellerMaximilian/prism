import { activeTab, isView, useStore } from "../store";

/** Files opened last, newest first (per Mac). */
const KEY = "prism.recent";
const MAX = 30;

export function recentFiles(): { path: string; at: number }[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

useStore.subscribe((s, prev) => {
  const path = activeTab(s)?.path;
  if (!path || isView(path) || path === activeTab(prev)?.path) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([{ path, at: Date.now() }, ...recentFiles().filter((r) => r.path !== path)].slice(0, MAX)));
  } catch {}
});
