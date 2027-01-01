import { create } from "zustand";
import { api } from "./api";
import { useStore } from "../store";

/** Files pinned to the top of the sidebar. Belongs to the vault. */
interface Favorites {
  paths: string[];
  save(paths: string[]): Promise<void>;
  toggle(path: string): Promise<void>;
}

export const useFavorites = create<Favorites>((set, get) => ({
  paths: [],
  async save(paths) {
    set({ paths });
    await api.kvSet("favorites", JSON.stringify(paths));
  },
  toggle: (path) => get().save(get().paths.includes(path) ? get().paths.filter((p) => p !== path) : [...get().paths, path]),
}));

async function load() {
  const raw = await api.kvGet("favorites").catch(() => null);
  let paths: string[] = [];
  try {
    if (raw) paths = JSON.parse(raw);
  } catch {}
  useFavorites.setState({ paths });
}
useStore.subscribe((s, prev) => void (s.vault !== prev.vault && s.vault && load()));
