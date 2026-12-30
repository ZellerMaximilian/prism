import { test } from "node:test";
import assert from "node:assert/strict";
import { bothNames, count, tx, txErr } from "../src/lib/i18n";
import { parseQuick } from "../src/lib/deadlines";
import { parseCardio, parseDistance, SPORTS } from "../src/training/cardio";
import { mergeLog } from "../src/training/log";
import { parseBody } from "../src/training/body";
import { parsePlan } from "../src/training/plan";
import { noteTables } from "../src/training/tables";

const NOW = new Date("2026-12-14T10:00:00"); // a Monday
const note = (path: string, body: string) => ({ path, body, mtime: 0 });

test("Texts, numbers and errors", () => {
  assert.equal(tx("Speichern"), "Save");
  assert.equal(tx`Vorlage: ${"Workout"}`, "Template: Workout");
  assert.equal(count(1, "Karte", "Karten") + ", " + count(3, "Karte", "Karten"), "1 card, 3 cards");
  assert.deepEqual(bothNames("Aufgaben"), ["Tasks", "Aufgaben"]);
  assert.equal(txErr("„a.md“ existiert bereits"), "“a.md” already exists");
  assert.equal(txErr("SQL-Block 2 weiter oben: Nach 5 Sekunden abgebrochen"), "SQL block 2 further up: Stopped after 5 seconds");
  assert.equal(txErr("no such table: x"), "no such table: x");
});

test("Deadlines in plain English", () => {
  const q = (s: string) => Object.values(parseQuick(s, NOW));
  assert.deepEqual(q("Hand in sheet 5 by Friday 2 pm"), ["Hand in sheet 5", "2026-12-18", "14:00"]);
  assert.deepEqual(q("do the dishes tomorrow at 9:30"), ["do the dishes", "2026-12-15", "09:30"]);
  assert.deepEqual(q("Dentist on 7 January 12:15 am"), ["Dentist", "2027-01-07", "00:15"]);
  assert.deepEqual(q("Essay due Jan 7th"), ["Essay", "2027-01-07", null]);
  assert.deepEqual(q("Read chapter 2 in 3 days"), ["Read chapter 2", "2026-12-17", null]);
  assert.deepEqual(q("Call mum next week"), ["Call mum", "2026-12-21", null]);
  assert.deepEqual(q("Pay rent 2027-01-01"), ["Pay rent", "2027-01-01", null]);
  assert.deepEqual(q("Read about the sun dial"), ["Read about the sun dial", null, null]);
  assert.deepEqual(q("Gym thurs"), ["Gym", "2026-12-17", null]);
  assert.deepEqual(q("so much to do"), ["so much to do", null, null]);
});

test("Tables with English headings", () => {
  const day = note("Daily/2026-12-14.md", "| Sport | Laps | Pool | Duration | Heart rate |\n| --- | --- | --- | --- | --- |\n| Swimming | 60 | 25 m | 32:10 | 140 |\n\nFeeling: 7/10 #training\n");
  const [s] = parseCardio(noteTables([day]));
  assert.equal(s.rows[0].sport.id, "schwimmen");
  assert.equal(s.rows[0].km, 1.5);
  assert.equal(s.rows[0].pulse, 140);
  assert.equal(s.feel, 7);
  assert.deepEqual(parsePlan([note("Training/Training plan.md", "| Day | Training | Exercises |\n| --- | --- | --- |\n| Thursday | Push | Bench press, Dips |")]), [{ day: 3, title: "Push", items: ["Bench press", "Dips"] }]);
});

test("What is written in one language is read in the other", () => {
  const run = SPORTS.find((s) => s.id === "laufen")!;
  assert.equal(parseDistance("1,500 m", run), 1.5);
  assert.equal(parseDistance("1.500 m", run), 1.5);
  assert.equal(parseDistance("5.2 km", run), 5.2);
  assert.equal(parseDistance("5,2 km", run), 5.2);
  const german = "| Datum | Gewicht | Schlaf |\n| --- | --- | --- |\n| 2026-12-13 | 72,5 kg | 7:30 |\n";
  const text = mergeLog(german, [{ Datum: "2026-12-14", Gewicht: "72.4 kg", Schlaf: "8:00" }]);
  assert.match(text, /\| Datum +\| +Gewicht \| Schlaf \|/);
  assert.deepEqual(parseBody([note("Training/Körper 2026.md", text)]).map((p) => p.kg), [72.5, 72.4]);
  assert.match(mergeLog("", [{ Datum: "2026-12-14", Gewicht: "72.4 kg", Schlaf: "" }]), /\| Date +\| +Weight +\|/);
});
