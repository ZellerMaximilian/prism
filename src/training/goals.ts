import { create } from "zustand";
import { api } from "../lib/api";
import { useStore } from "../store";
import { fmtDist, fmtTime, SPORTS, sum } from "./cardio";
import { weekStart, Workout } from "./workouts";
import { tx } from "../lib/i18n";

/** Weekly goals, kept with the vault like the exams. */
export interface Goal {
  id: string;
  /** "all", "strength", "cardio" or the id of a sport */
  what: string;
  unit: "count" | "km" | "min";
  target: number;
}

const KEY = "training-goals";
interface Goals {
  goals: Goal[];
  loaded: boolean;
  load(): Promise<void>;
  save(g: Goal[]): Promise<void>;
}
export const useGoals = create<Goals>((set) => ({
  goals: [],
  loaded: false,
  async load() {
    let goals: Goal[] = [];
    try {
      goals = JSON.parse((await api.kvGet(KEY)) || "[]");
    } catch {}
    set({ goals, loaded: true });
  },
  async save(goals) {
    set({ goals });
    await api.kvSet(KEY, JSON.stringify(goals));
  },
}));
useStore.subscribe((s, prev) => {
  if (s.vault !== prev.vault) void useGoals.getState().load();
});

export const GOAL_WHAT: [string, string][] = [["all", "Workouts"], ["strength", tx("Krafttraining")], ["cardio", tx("Ausdauer")], ...SPORTS.map((s) => [s.id, s.name] as [string, string])];
/** Distance and time only make sense for endurance. */
export const unitsFor = (what: string): Goal["unit"][] => (what === "all" || what === "strength" ? ["count"] : ["count", "km", "min"]);

const sport = (what: string) => SPORTS.find((s) => s.id === what);
export const fmtGoal = (g: Goal, v: number) => (g.unit === "km" ? fmtDist(v, sport(g.what)) : g.unit === "min" ? fmtTime(v) : `${v}`);
export const goalTitle = (g: Goal) => GOAL_WHAT.find(([id]) => id === g.what)?.[1] ?? g.what;

/** Reached in the week of `today`. */
export function goalValue(g: Goal, all: Workout[], today: string): number {
  const week = weekStart(today).getTime();
  const list = all.filter((w) => w.date <= today && weekStart(w.date).getTime() === week);
  const rows = list.flatMap((w) => (w.kind === "cardio" ? w.rows : [])).filter((a) => g.what === "cardio" || a.sport.id === g.what);
  if (g.unit === "km") return sum(rows, (a) => a.km);
  if (g.unit === "min") return sum(rows, (a) => a.min);
  return g.what === "all" ? list.length : g.what === "strength" ? list.filter((w) => w.kind === "strength").length : g.what === "cardio" ? list.filter((w) => w.kind === "cardio").length : rows.length;
}
