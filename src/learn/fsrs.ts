import { comma, tx } from "../lib/i18n";


/**
 * FSRS-5 spaced repetition (the scheduler modern Anki uses), with Anki-style learning steps.
 * Grades: 1 = Nochmal, 2 = Schwer, 3 = Gut, 4 = Einfach.
 * All knobs live in `SrsParams` and can be changed in the learning settings.
 */
export type Grade = 1 | 2 | 3 | 4;

export interface SrsState {
  /** 0 new · 1 learning · 2 review · 3 relearning */
  state: 0 | 1 | 2 | 3;
  /** stability in days */
  s: number;
  /** difficulty 1..10 */
  d: number;
  due: number;
  last: number;
  reps: number;
  lapses: number;
  step: number;
  /** first review (ms), for the "new cards per day" limit */
  first: number;
  /** suspended: never shown in reviews */
  susp?: boolean;
}

export interface SrsParams {
  /** target probability to still know a card when it comes back (0.7 – 0.97) */
  retention: number;
  /** longest interval in days */
  maxIvl: number;
  newPerDay: number;
  /** learning steps for new cards, minutes */
  steps: number[];
  /** steps after forgetting a card, minutes */
  relearn: number[];
  /** hour at which a new learning day starts */
  dayStart: number;
  /** 19 FSRS weights; null = defaults */
  weights: number[] | null;
}

export const DEFAULT_W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605,
  2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];

export const DEFAULT_PARAMS: SrsParams = {
  retention: 0.9,
  maxIvl: 3650,
  newPerDay: 20,
  steps: [1, 10],
  relearn: [10],
  dayStart: 4,
  weights: null,
};

let P: SrsParams = DEFAULT_PARAMS;
export const params = () => P;
export const setParams = (p: SrsParams) => {
  P = p;
};

const DECAY = -0.5;
const FACTOR = 19 / 81;
const MIN = 60_000;
const DAY = 86_400_000;

const w = () => (P.weights && P.weights.length === 19 ? P.weights : DEFAULT_W);
const clampD = (d: number) => Math.min(10, Math.max(1, d));
const initS = (g: Grade) => Math.max(0.1, w()[g - 1]);
const initD = (g: Grade) => clampD(w()[4] - Math.exp(w()[5] * (g - 1)) + 1);
const nextD = (d: number, g: Grade) => {
  const W = w();
  const d2 = d - W[6] * (g - 3) * ((10 - d) / 9);
  return clampD(W[7] * initD(4) + (1 - W[7]) * d2);
};
export const retrievability = (elapsedDays: number, s: number) => Math.pow(1 + (FACTOR * elapsedDays) / s, DECAY);
const recallS = (d: number, s: number, r: number, g: Grade) => {
  const W = w();
  return (
    s *
    (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1))
  );
};
const forgetS = (d: number, s: number, r: number) => {
  const W = w();
  return Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
};
const shortS = (s: number, g: Grade) => s * Math.exp(w()[17] * (g - 3 + w()[18]));

/** Interval in days for a stability, at the target retention. */
export const interval = (s: number) => {
  const ivl = (s / FACTOR) * (Math.pow(P.retention, 1 / DECAY) - 1);
  return Math.min(P.maxIvl, Math.max(1, Math.round(ivl)));
};

/** Reviews are due at the start of a learning day (4 am by default), like Anki. */
const dueInDays = (now: number, days: number) => {
  const d = new Date(now + days * DAY);
  d.setHours(P.dayStart, 0, 0, 0);
  return d.getTime() < now ? now + days * DAY : d.getTime();
};

/**
 * Next state after grading a card.
 * `cap`: latest due date (e.g. the day before an exam), so cards come back before it.
 */
export function schedule(prev: SrsState | undefined, g: Grade, now = Date.now(), cap?: number | null): SrsState {
  const c: SrsState = prev
    ? { ...prev }
    : { state: 0, s: 0, d: 0, due: now, last: now, reps: 0, lapses: 0, step: 0, first: now };
  const elapsed = c.state === 0 ? 0 : Math.max(0, (now - c.last) / DAY);
  c.reps++;

  if (c.state === 0) {
    c.s = initS(g);
    c.d = initD(g);
    c.first = now;
  } else if (elapsed < 1) {
    c.s = shortS(c.s, g);
    c.d = nextD(c.d, g);
  } else {
    const r = retrievability(elapsed, c.s);
    c.d = nextD(c.d, g);
    c.s = g === 1 ? forgetS(c.d, c.s, r) : recallS(c.d, c.s, r, g);
  }
  c.last = now;

  const graduate = () => {
    c.state = 2;
    c.step = 0;
    c.due = dueInDays(now, interval(c.s));
    if (cap && cap > now + DAY / 2 && c.due > cap) c.due = cap;
  };
  const inLearning = c.state === 0 || c.state === 1;
  const inRelearning = c.state === 3;

  if (g === 1) {
    if (c.state === 2) c.lapses++;
    const steps = c.state === 2 || inRelearning ? P.relearn : P.steps;
    if (!steps.length) return graduate(), c;
    c.state = c.state === 2 || inRelearning ? 3 : 1;
    c.step = 0;
    c.due = now + steps[0] * MIN;
  } else if (inLearning || inRelearning) {
    const steps = inRelearning ? P.relearn : P.steps;
    const step = c.state === 0 ? 0 : c.step;
    if (g === 4 || !steps.length) graduate();
    else if (g === 2) {
      // "Schwer" repeats the current step (first step: halfway to the next one).
      c.state = inRelearning ? 3 : 1;
      c.step = step;
      const cur = steps[step] ?? steps[steps.length - 1];
      c.due = now + (step === 0 && steps.length > 1 ? (steps[0] + steps[1]) / 2 : cur) * MIN;
    } else if (step + 1 < steps.length) {
      c.state = inRelearning ? 3 : 1;
      c.step = step + 1;
      c.due = now + steps[step + 1] * MIN;
    } else graduate();
  } else graduate();
  return c;
}

/** "10 Min", "3 T", "2 Mon" … for the grade buttons. */
export function formatIvl(ms: number) {
  const m = ms / MIN;
  if (m < 60) return tx`${Math.max(1, Math.round(m))} Min`;
  const h = m / 60;
  if (h < 20) return tx`${Math.round(h)} Std`;
  const d = ms / DAY;
  if (d < 30) return tx`${Math.max(1, Math.round(d))} T`;
  if (d < 365) return tx`${Math.round(d / 30)} Mon`;
  return tx`${comma((d / 365).toFixed(1))} J`;
}

/** What pressing "Gut" every time does to a new card: the first few intervals. */
export function previewGood(n = 6): string[] {
  let s: SrsState | undefined;
  let now = Date.now();
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    s = schedule(s, 3, now);
    out.push(formatIvl(s.due - now));
    now = s.due;
  }
  return out;
}
