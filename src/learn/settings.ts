import { create } from "zustand";
import { api } from "../lib/api";
import { useStore } from "../store";
import { DEFAULT_PARAMS, setParams, SrsParams } from "./fsrs";

/** An exam: until `date`, all cards of `deck` (folder or note) should be learned. */
export interface Exam {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  /** folder ("Uni/Analysis 2") or note path; "" = all cards */
  deck: string;
  /** optional time, e.g. "10:15" */
  time?: string;
}

interface LearnSettings {
  params: SrsParams;
  exams: Exam[];
  loaded: boolean;
  load(): Promise<void>;
  saveParams(p: SrsParams): Promise<void>;
  saveExams(e: Exam[]): Promise<void>;
}

export const useLearnSettings = create<LearnSettings>((set) => ({
  params: DEFAULT_PARAMS,
  exams: [],
  loaded: false,
  async load() {
    const [p, e] = await Promise.all([api.kvGet("srs-params").catch(() => null), api.kvGet("exams").catch(() => null)]);
    let params = DEFAULT_PARAMS;
    let exams: Exam[] = [];
    try {
      if (p) params = { ...DEFAULT_PARAMS, ...JSON.parse(p) };
    } catch {}
    try {
      if (e) exams = JSON.parse(e);
    } catch {}
    setParams(params);
    set({ params, exams, loaded: true });
  },
  async saveParams(p) {
    setParams(p);
    set({ params: p });
    await api.kvSet("srs-params", JSON.stringify(p));
  },
  async saveExams(exams) {
    exams = [...exams].sort((a, b) => a.date.localeCompare(b.date));
    set({ exams });
    await api.kvSet("exams", JSON.stringify(exams));
  },
}));

// Settings belong to the vault: reload when another vault opens.
useStore.subscribe((s, prev) => {
  if (s.vault !== prev.vault) {
    useLearnSettings.setState({ loaded: false });
    void useLearnSettings.getState().load();
  }
});

const DAY = 86_400_000;

export const examStart = (e: Exam) => {
  const d = new Date(e.date + "T" + (e.time || "08:00") + ":00");
  return d.getTime();
};

/** Whole days until the exam (0 = today). */
export const daysUntil = (date: string) => {
  const a = new Date();
  a.setHours(12, 0, 0, 0);
  const b = new Date(date + "T12:00:00");
  return Math.round((b.getTime() - a.getTime()) / DAY);
};

export const inDeckPath = (path: string, deck: string) => !deck || path === deck || path.startsWith(deck + "/");

/** Upcoming exam a card belongs to (the earliest one). */
export function examFor(path: string, exams: Exam[]): Exam | null {
  let best: Exam | null = null;
  for (const e of exams) {
    if (daysUntil(e.date) < 0 || !inDeckPath(path, e.deck)) continue;
    if (!best || e.date < best.date) best = e;
  }
  return best;
}

/** Latest due date for a card of an exam: the learning day before the exam. */
export function capFor(path: string, exams: Exam[], dayStart: number): number | null {
  const e = examFor(path, exams);
  if (!e) return null;
  const d = new Date(e.date + "T12:00:00");
  d.setDate(d.getDate() - 1);
  d.setHours(dayStart, 0, 0, 0);
  return d.getTime();
}
