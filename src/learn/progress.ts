import { Card } from "../lib/vaultData";
import { retrievability, SrsState } from "./fsrs";
import { examStart } from "./settings";
import type { Exam } from "./settings";

/** How far the cards of an exam are: "ready" = predicted to be remembered on that day with at least 85 %. */
export function examProgress(exam: Exam, cards: Card[], states: Record<string, SrsState>) {
  const at = examStart(exam);
  let ready = 0;
  let unseen = 0;
  for (const c of cards) {
    const s = states[c.id];
    if (!s || s.state === 0) unseen++;
    else if (s.state === 2 && retrievability(Math.max(0, (at - s.last) / 86_400_000), s.s) >= 0.85) ready++;
  }
  return { unseen, percent: cards.length ? Math.round((ready / cards.length) * 100) : 0 };
}
