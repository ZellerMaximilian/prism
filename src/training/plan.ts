import { create } from "zustand";
import { api } from "../lib/api";
import { setNoteText } from "../lib/noteEdit";
import { refreshVaultData } from "../lib/vaultData";
import { serializeTable } from "../editor/tableWidget";
import { useStore } from "../store";
import { SPORTS, sportOf } from "./cardio";
import { col, rawTables } from "./tables";
import type { Workout } from "./workouts";
import { ownFile } from "../lib/ownFiles";
import { bothNames, tx } from "../lib/i18n";

/** The weekly plan is a table in this note: Tag | Training | Übungen. */
const PLAN_NOTES = bothNames("Trainingsplan").map((n) => `Training/${n}.md`);
const DAY_KEYS = [["mo"], ["di", "tu"], ["mi", "we"], ["do", "th"], ["fr"], ["sa"], ["so", "su"]];
const DAY_COL = /^(wochen)?tag|^(week)?day/;
export const DAYS = [tx("Montag"), tx("Dienstag"), tx("Mittwoch"), tx("Donnerstag"), tx("Freitag"), tx("Samstag"), tx("Sonntag")];

export interface PlanEntry {
  /** 0 = Monday */
  day: number;
  title: string;
  /** exercises to start with */
  items: string[];
}

/** Monday = 0 for an ISO date */
export const weekday = (iso: string) => (new Date(iso + "T12:00:00").getDay() + 6) % 7;

export function parsePlan(notes: { path: string; body: string }[]): PlanEntry[] {
  const note = PLAN_NOTES.map((p) => notes.find((n) => n.path === p)).find(Boolean);
  for (const t of note ? rawTables(note.body) : []) {
    const day = col(t.head, DAY_COL);
    const title = col(t.head, /training|workout|sport|einheit|session/);
    const items = col(t.head, /übung|uebung|exercise/);
    if (day < 0 || title < 0) continue;
    return t.rows.flatMap(({ cells }) => {
      const d = DAY_KEYS.findIndex((x) => x.includes(cells[day]?.trim().slice(0, 2).toLowerCase() ?? ""));
      const name = cells[title]?.trim();
      return d < 0 || !name ? [] : [{ day: d, title: name, items: (cells[items] ?? "").split(/[,;]/).map((x) => x.trim()).filter(Boolean) }];
    });
  }
  return [];
}

export const isCardioTitle = (title: string) => SPORTS.some((s) => s.match.test(title.toLowerCase())) || /ausdauer|endurance|cardio|yoga|dehn|stretch/i.test(title);

/** Done as soon as a fitting workout is written down for that day. */
export const isDone = (e: PlanEntry, date: string, all: Workout[]) =>
  all.some((w) => {
    if (w.date !== date) return false;
    if (w.kind === "strength") return !isCardioTitle(e.title);
    return /ausdauer|endurance|cardio/i.test(e.title) || w.rows.some((a) => a.sport.id === sportOf(e.title).id);
  });

export async function savePlan(plan: PlanEntry[]) {
  const rows = [...plan].sort((a, b) => a.day - b.day).map((e) => [DAYS[e.day], e.title, e.items.join(", ")]);
  const table = serializeTable({ head: [tx("Tag"), "Training", tx("Übungen")], align: ["", "", ""], rows });
  const s = useStore.getState();
  const path = ownFile((name) => `Training/${name("Trainingsplan")}.md`);
  if (s.files.some((f) => f.path === path)) {
    const text = await api.readNote(path);
    const lines = text.split("\n");
    const old = rawTables(text).find((t) => col(t.head, DAY_COL) >= 0);
    if (old) lines.splice(old.start, old.end - old.start + 1, table);
    else lines.push("", table);
    await setNoteText(path, lines.join("\n"));
  } else {
    await api.writeNote(path, tx`Dein Wochenplan. Prism zeigt ihn unter „Training“, auf der Startseite und bei den Aufgaben.\n\n${table}\n`);
    await s.refreshTree();
    s.bump();
  }
  await refreshVaultData();
}

/** A planned workout to enter now; the training view opens its form with it. */
export const useTrainingStart = create<{ entry: PlanEntry | null }>(() => ({ entry: null }));
export const startPlanned = (entry: PlanEntry) => {
  useTrainingStart.setState({ entry });
  useStore.getState().openFile("prism:training");
};
