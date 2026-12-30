import { EN, EN_COUNT, EN_ERRORS } from "./en";

/**
 * The interface in German and English. The German text in the code is the key; English comes from en.ts.
 * The language is fixed while the window is open (switching reloads it), so constants may use `tx` too.
 */
export type Lang = "de" | "en";
const KEY = "prism.lang";

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** The chosen language. Without a choice: German where Prism was used before it spoke English, else the language of the Mac. */
function detect(): Lang {
  const chosen = read(KEY);
  if (chosen === "de" || chosen === "en") return chosen;
  if (read("prism.prefs") || read("prism.session")) return "de";
  return (globalThis.navigator?.language ?? "de").toLowerCase().startsWith("de") ? "de" : "en";
}

export const lang: Lang = detect();
export const LOCALE = lang === "de" ? "de-DE" : "en-GB";
/** Decimal separator */
export const POINT = lang === "de" ? "," : ".";
/** "1.5" as it is written in the chosen language */
export const comma = (s: string) => (lang === "de" ? s.replace(".", ",") : s);

/** Store the choice and show the window in the new language. Open notes have to be saved before. */
export function setLang(l: Lang) {
  localStorage.setItem(KEY, l);
  location.reload();
}

const fill = (s: string, values: unknown[]) => s.replace(/\{(\d+)\}/g, (all, i) => (i in values ? String(values[i]) : all));

/** Translate: tx("Speichern") or tx`Woche ab ${date}` (key: "Woche ab {0}"). Texts without a translation stay as they are. */
export function tx(text: string | TemplateStringsArray, ...values: unknown[]): string {
  if (typeof text === "string") return lang === "en" ? (EN[text] ?? text) : text;
  const key = text.reduce((s, part, i) => `${s}{${i - 1}}${part}`);
  return fill(lang === "en" ? (EN[key] ?? key) : key, values);
}

/** "1 Karte", "5 Karten" */
export function count(n: number, one: string, many: string) {
  const word = n === 1 ? one : many;
  return `${n} ${lang === "en" ? (EN_COUNT[word] ?? word) : word}`;
}

/** The names of things Prism creates in the vault, in both languages: "Aufgaben" → ["Aufgaben", "Tasks"], chosen language first. */
export const bothNames = (de: string) => {
  const names = [de, EN[de] ?? de];
  return lang === "en" ? names.reverse() : names;
};

const patterns = Object.entries(EN_ERRORS).map(([de, en]) => ({
  re: new RegExp(`^${de.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d+\}/g, "([\\s\\S]*)")}$`),
  en,
}));

/** Text of an error. The Rust side speaks German. */
export function txErr(e: unknown): string {
  const msg = String(e);
  if (lang === "de") return msg;
  for (const { re, en } of patterns) {
    const m = msg.match(re);
    if (m) return fill(en, m.slice(1).map(txErr));
  }
  return msg;
}
