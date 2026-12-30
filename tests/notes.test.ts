import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuick } from "../src/lib/deadlines";
import { readIcon } from "../src/lib/frontmatter";
import { parseNote } from "../src/lib/vaultData";
import { schedule } from "../src/learn/fsrs";

const note = `---
icon: 📘
tags: [analysis]
---
## Karten

- Frage eins :: Antwort eins
- Begriff ;; Definition
- In {{Lücke eins}} und {{Lücke zwei}}.
- Mehrzeilig ::
    - erstens
    - zweitens

- [ ] Blatt abgeben 📅 2026-12-18 14:00 #abgabe

\`\`\`text
- keine :: Karte
\`\`\`
`;

test("Karten, Aufgaben und Tags stehen im Markdown", () => {
  const { cards, tasks, tags } = parseNote("Uni/A.md", note);
  assert.deepEqual(cards.map((c) => c.kind), ["basic", "basic", "reverse", "cloze", "cloze", "basic"]);
  assert.match(cards[5].back, /erstens[\s\S]*zweitens/);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].due, "2026-12-18");
  assert.equal(tasks[0].time, "14:00");
  assert.ok(tags.includes("analysis") && tags.includes("abgabe"));
  assert.equal(readIcon(note), "📘");
});

test("Eine Karte behält ihren Lernstand, solange die Frage gleich bleibt", () => {
  const id = (s: string) => parseNote("a.md", s).cards[0].id;
  assert.equal(id("- Frage :: alt"), id("- Frage :: neu"));
  assert.notEqual(id("- Frage :: alt"), id("- Andere Frage :: alt"));
});

test("Vorlagen erzeugen keine Karten", () => {
  assert.equal(parseNote("Vorlagen/V.md", "- Frage :: Antwort").cards.length, 0);
});

test("Fristen in normalem Deutsch", () => {
  const now = new Date(2026, 11, 14, 10); // Montag
  assert.deepEqual(parseQuick("Blatt 5 abgeben bis Freitag 14 Uhr", now), { text: "Blatt 5 abgeben", date: "2026-12-18", time: "14:00" });
  assert.equal(parseQuick("Einkaufen morgen", now).date, "2026-12-15");
  assert.equal(parseQuick("Einkaufen", now).date, null);
});

test("FSRS: Gutes kommt später wieder, Vergessenes bald", () => {
  const t0 = Date.now();
  let s = schedule(undefined, 4, t0);
  assert.equal(s.state, 2);
  const good = schedule(s, 3, s.due);
  assert.ok(good.due - s.due > s.due - t0);
  s = schedule(s, 1, s.due);
  assert.equal(s.state, 3);
  assert.equal(s.lapses, 1);
});
