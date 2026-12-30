import assert from "node:assert/strict";
import { test } from "node:test";
import { meanUntil, parseBody, parseSleep } from "../src/training/body";
import { fmtPace, pace, parseDistance, parseDuration, sportOf } from "../src/training/cardio";
import { parseIntervals } from "../src/training/intervals";
import { mergeLog } from "../src/training/log";
import { exercises, parseWorkouts, sessionVolume } from "../src/training/workouts";

const file = (path: string, body: string) => ({ path, body, mtime: 0 });

test("Kraft aus der Tagesnotiz", () => {
  const { strength } = parseWorkouts([file("Daily/2026-12-01.md", "| Übung | Sätze | Wdh | Gewicht |\n| --- | --- | --- | --- |\n| Bankdrücken | 3 | 8 | 60 kg |\n\nGefühl: 8/10")]);
  assert.equal(strength[0].date, "2026-12-01");
  assert.equal(strength[0].feel, 8);
  assert.equal(sessionVolume(strength[0]), 1440);
  assert.equal(exercises(strength)[0].best, 60);
});

test("Viele Tage in einer Tabelle mit Datum", () => {
  const { cardio } = parseWorkouts([file("Training/A.md", "| Datum | Sport | Strecke | Bahnen | Dauer |\n| --- | --- | --- | --- | --- |\n| 2026-12-01 | Laufen | 5 km | | 25:00 |\n| 02.12.2026 | Schwimmen | | 40 | 20:00 |")]);
  assert.deepEqual(cardio.map((c) => [c.date, c.rows[0].km]), [["2026-12-01", 5], ["2026-12-02", 1]]);
});

test("Zeiten und Strecken", () => {
  assert.equal(parseDuration("45:30"), 45.5);
  assert.equal(parseDuration("1:05:00"), 65);
  assert.equal(parseDuration("1 h 20 min"), 80);
  assert.equal(parseDistance("5,2 km", sportOf("Laufen")), 5.2);
  assert.equal(parseDistance("1.500 m", sportOf("Schwimmen")), 1.5);
  const run = { sport: sportOf("Laufen"), km: 5, min: 25 };
  assert.match(fmtPace(pace(run)!, run.sport), /^5:00/);
});

test("Intervalle", () => {
  const [s] = parseIntervals("8 × 100 m: 1:45, 1:43 (Pause 20 s)");
  assert.equal(s.n, 8);
  assert.equal(s.times.length, 2);
  assert.match(s.rest ?? "", /20 s/);
});

test("Gewicht und Schlaf: Tagesnotiz geht vor, Mittel über 7 Tage", () => {
  assert.equal(parseSleep("7:30"), 7.5);
  assert.equal(parseSleep("7,5 h"), 7.5);
  const points = parseBody([file("Training/K.md", "| Datum | Gewicht |\n| --- | --- |\n| 2026-12-01 | 70 kg |\n| 2026-12-02 | 72 kg |"), file("Daily/2026-12-02.md", "Gewicht: 71")]);
  assert.deepEqual(points.map((p) => p.kg), [70, 71]);
  assert.equal(meanUntil(points, (p) => p.kg, "2026-12-03", 7), 70.5);
  assert.equal(meanUntil(points, (p) => p.kg, "2026-12-20", 7), null);
});

test("Eintragen ergänzt den Tag und ordnet nach Datum", () => {
  const one = mergeLog("Text\n", [{ Datum: "2026-12-02", Gewicht: "72 kg" }]);
  const two = mergeLog(one, [{ Datum: "2026-12-01", Gewicht: "71 kg" }, { Datum: "2026-12-02", Gewicht: "73 kg", Schlaf: "7:30" }]);
  assert.deepEqual(parseBody([file("K.md", two)]).map((p) => [p.date, p.kg, p.sleep]), [["2026-12-01", 71, null], ["2026-12-02", 73, 7.5]]);
  assert.ok(two.startsWith("Text"));
});
