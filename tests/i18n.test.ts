import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { parseAst } from "vite";
import { count, tx } from "../src/lib/i18n";
import { EN, EN_COUNT, EN_ERRORS } from "../src/lib/en";

/** Every text handed to tx, count or bothNames in the source. */
function usedTexts() {
  const texts: [string, string][] = [];
  const words: [string, string][] = [];
  for (const file of readdirSync("src", { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(file) || /lib\/(i18n|en)\.ts$/.test(file)) continue;
    const walk = (x: any) => {
      if (!x || typeof x !== "object") return;
      if (Array.isArray(x)) return x.forEach(walk);
      if (x.type === "TaggedTemplateExpression" && x.tag.name === "tx") {
        const q = x.quasi.quasis;
        texts.push([q.map((p: any, i: number) => p.value.cooked + (i < q.length - 1 ? `{${i}}` : "")).join(""), file]);
      }
      if (x.type === "CallExpression" && ["tx", "bothNames", "name", "own", "n"].includes(x.callee.name) && typeof x.arguments[0]?.value === "string") texts.push([x.arguments[0].value, file]);
      if (x.type === "CallExpression" && x.callee.name === "count") x.arguments.slice(1).forEach((a: any) => words.push([a.value, file]));
      Object.values(x).forEach(walk);
    };
    walk(parseAst(readFileSync(`src/${file}`, "utf8"), { lang: file.endsWith("x") ? "tsx" : "ts" } as any));
  }
  return { texts, words };
}

test("Jeder Text der Oberfläche hat eine englische Fassung", () => {
  const { texts, words } = usedTexts();
  assert.ok(texts.length > 1000);
  assert.deepEqual(texts.filter(([t]) => !(t in EN)), []);
  assert.deepEqual(words.filter(([w]) => !(w in EN_COUNT)), []);
});

test("Im Wörterbuch steht nichts, was niemand mehr benutzt", () => {
  const { texts, words } = usedTexts();
  const used = new Set([...texts, ...words].map(([t]) => t));
  const emoji = readFileSync("src/lib/emoji.ts", "utf8");
  assert.deepEqual(Object.keys(EN).filter((k) => !used.has(k) && !emoji.includes(`"${k}"`)), []);
  assert.deepEqual(Object.keys(EN_COUNT).filter((k) => !used.has(k)), []);
});

test("Beide Fassungen haben dieselben Platzhalter", () => {
  const holes = (s: string) => [...new Set(s.match(/\{\d+\}/g))].sort().join();
  for (const [de, en] of [...Object.entries(EN), ...Object.entries(EN_ERRORS)]) assert.equal(holes(en), holes(de), de);
});

test("Auf Deutsch bleibt der Text, wie er im Code steht", () => {
  assert.equal(tx("Speichern"), "Speichern");
  assert.equal(tx`Vorlage: ${"Workout"}`, "Vorlage: Workout");
  assert.equal(count(1, "Karte", "Karten"), "1 Karte");
});
