import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, axis, CLOCK_STEPS, dateTicks, dayKey, daysBetween, perDay, segments, streak } from "../src/lib/chart";

test("Tage bleiben Tage, auch über Zeitumstellung und Jahreswechsel", () => {
  assert.equal(addDays("2026-03-28", 2), "2026-03-30");
  assert.equal(addDays("2026-10-24", 2), "2026-10-26");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(daysBetween("2026-03-01", "2026-04-01"), 31);
});

test("Ein Lerntag beginnt erst zur eingestellten Stunde", () => {
  assert.equal(dayKey(new Date(2026, 4, 2, 3, 30), 4), "2026-05-01");
  assert.equal(dayKey(new Date(2026, 4, 2, 4, 0), 4), "2026-05-02");
});

test("Achse: runde Werte, die alle Daten einschließen", () => {
  assert.deepEqual(axis([72.4, 74.9]), [72, 73, 74, 75]);
  assert.deepEqual(axis([5.2, 9.5], { zero: true }), [0, 5, 10]);
  assert.deepEqual(axis([0, 0], { zero: true }), [0, 0.5]);
  assert.deepEqual(axis([0.1, 0.3]), [0.1, 0.2, 0.3]);
  for (const list of [[60], [60, 60], [0.31, 0.72], [1234, 9876]]) {
    const t = axis(list);
    assert.ok(t.length >= 2 && t.length <= 6 && t[0] <= Math.min(...list) && t[t.length - 1] >= Math.max(...list), String(t));
  }
});

test("Achse für Zeiten: Schritte wie auf der Uhr", () => {
  assert.deepEqual(axis([5.4, 6.4], { steps: CLOCK_STEPS }).map((m) => Math.round(m * 60)), [300, 330, 360, 390]);
});

test("Mehrere Werte an einem Tag werden ein Punkt", () => {
  const p = [{ date: "2026-05-02", v: 3 }, { date: "2026-05-01", v: 5 }, { date: "2026-05-02", v: 4 }];
  assert.deepEqual(perDay(p, "sum"), [{ date: "2026-05-01", v: 5 }, { date: "2026-05-02", v: 7 }]);
  assert.equal(perDay(p, "max")[1].v, 4);
  assert.equal(perDay(p, "min")[1].v, 3);
});

test("Datumsbeschriftung ohne Doppelte", () => {
  assert.deepEqual(dateTicks("2026-05-01", "2026-05-01", 5), ["2026-05-01"]);
  assert.deepEqual(dateTicks("2026-05-01", "2026-05-02", 5), ["2026-05-01", "2026-05-02"]);
  assert.deepEqual(dateTicks("2026-05-01", "2026-05-11", 3), ["2026-05-01", "2026-05-06", "2026-05-11"]);
});

test("Serie: der laufende Tag darf noch fehlen", () => {
  assert.equal(streak((i) => i > 0 && i < 4), 3);
  assert.equal(streak((i) => i < 4), 4);
  assert.equal(streak((i) => i === 2), 0);
});

test("Lange Pausen trennen die Linie", () => {
  const p = ["2026-05-01", "2026-05-03", "2026-05-20"].map((date) => ({ date }));
  assert.deepEqual(segments(p, 7).map((s) => s.length), [2, 1]);
});
