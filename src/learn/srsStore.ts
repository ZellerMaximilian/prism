import { create } from "zustand";
import { api } from "../lib/api";
import { Card } from "../lib/vaultData";
import { Grade, params, schedule, SrsState } from "./fsrs";
import { capFor, daysUntil, Exam, examFor, useLearnSettings } from "./settings";
import { tx } from "../lib/i18n";

interface Srs {
  states: Record<string, SrsState>;
  loaded: boolean;
  load(): Promise<void>;
  review(card: Card, g: Grade): Promise<void>;
  /** overwrite a card's state (null = forget it, the card is new again) */
  put(id: string, s: SrsState | null): Promise<void>;
}

export const useSrs = create<Srs>((set, get) => ({
  states: {},
  loaded: false,
  async load() {
    const [rows] = await Promise.all([api.srsStates(), useLearnSettings.getState().loaded ? null : useLearnSettings.getState().load()]);
    const states: Record<string, SrsState> = {};
    for (const r of rows) {
      try {
        states[r.id] = JSON.parse(r.data);
      } catch {}
    }
    set({ states, loaded: true });
  },
  async review(card, g) {
    const now = Date.now();
    const { exams } = useLearnSettings.getState();
    const next = schedule(get().states[card.id], g, now, capFor(card.path, exams, params().dayStart));
    set({ states: { ...get().states, [card.id]: next } });
    await api.srsReview(card.id, JSON.stringify(next), g, now);
  },
  async put(id, s) {
    const states = { ...get().states };
    if (s) states[id] = s;
    else delete states[id];
    set({ states });
    await api.srsPut(id, s ? JSON.stringify(s) : null);
  },
}));

export const startOfToday = () => {
  const d = new Date();
  const h = params().dayStart;
  if (d.getHours() < h) d.setDate(d.getDate() - 1);
  d.setHours(h, 0, 0, 0);
  return d.getTime();
};

/** A deck is a folder, or a single note: "Uni/Analysis 2" or "Uni/Analysis 2/Skript.md". */
export const inDeck = (card: Card, deck: string | null) => !deck || card.path === deck || card.path.startsWith(deck + "/");

export interface Queue {
  learning: Card[];
  review: Card[];
  fresh: Card[];
  newLeft: number;
}

/**
 * Cards to study now: learning steps due, reviews due today, and new cards.
 * New cards: the daily limit, but cards of an upcoming exam get as many as needed to be through in time.
 */
export function buildQueue(cards: Card[], states: Record<string, SrsState>, deck: string | null, now = Date.now(), exams: Exam[] = useLearnSettings.getState().exams): Queue {
  const today = startOfToday();
  const endOfDay = today + 86_400_000;
  const startedToday = new Set(Object.entries(states).filter(([, s]) => s.first >= today && s.state !== 0).map(([id]) => id));
  const newLeft = Math.max(0, params().newPerDay - startedToday.size);
  const learning: Card[] = [];
  const review: Card[] = [];
  const freshExam: { c: Card; e: Exam }[] = [];
  const freshOther: Card[] = [];
  for (const c of cards) {
    if (!inDeck(c, deck)) continue;
    const s = states[c.id];
    if (s?.susp) continue;
    if (!s || s.state === 0) {
      const e = examFor(c.path, exams);
      if (e) freshExam.push({ c, e });
      else freshOther.push(c);
    } else if (s.state === 2 && s.due < endOfDay) review.push(c);
    else if (s.state !== 2 && s.due <= now + 20 * 60_000) learning.push(c);
  }
  learning.sort((a, b) => states[a.id].due - states[b.id].due);
  review.sort((a, b) => states[a.id].due - states[b.id].due);

  // Exam quota: spread the not-yet-seen cards over the days left (the last day is for reviewing).
  const quota = new Map<string, number>();
  for (const e of exams) {
    const left = daysUntil(e.date);
    if (left < 0) continue;
    const unseen = cards.filter((c) => examFor(c.path, exams) === e && (!states[c.id] || states[c.id].state === 0)).length;
    const doneToday = cards.filter((c) => examFor(c.path, exams) === e && startedToday.has(c.id)).length;
    quota.set(e.id, Math.max(0, Math.ceil((unseen + doneToday) / Math.max(1, left - 1)) - doneToday));
  }
  freshExam.sort((a, b) => a.e.date.localeCompare(b.e.date));
  const fresh: Card[] = [];
  let budget = newLeft;
  for (const { c, e } of freshExam) {
    const q = quota.get(e.id) ?? 0;
    if (q > 0 || budget > 0) {
      fresh.push(c);
      if (q > 0) quota.set(e.id, q - 1);
      else budget--;
    }
  }
  for (const c of freshOther) {
    if (budget <= 0) break;
    fresh.push(c);
    budget--;
  }
  return { learning, review, fresh, newLeft };
}

/** Card status for the browser. */
export type CardStatus = "new" | "learning" | "due" | "review" | "known" | "suspended";
export function statusOf(s: SrsState | undefined, now = Date.now()): CardStatus {
  if (s?.susp) return "suspended";
  if (!s || s.state === 0) return "new";
  if (s.state === 1 || s.state === 3) return "learning";
  if (s.due <= now) return "due";
  return s.s >= 21 ? "known" : "review";
}
export const STATUS_LABEL: Record<CardStatus, string> = {
  new: tx("Neu"),
  learning: tx("Lernphase"),
  due: tx("Fällig"),
  review: tx("Wiederholen"),
  known: tx("Sicher"),
  suspended: tx("Ausgesetzt"),
};
