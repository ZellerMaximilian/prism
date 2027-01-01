import { tx } from "./i18n";

/** Boxes written as in Obsidian and GitHub: a quote whose first line is `> [!tip] Title`. */
export type CalloutKind = "note" | "tip" | "warning" | "danger" | "question" | "example" | "definition" | "theorem" | "proof";

const LABEL: Record<CalloutKind, string> = {
  note: tx("Hinweis"),
  tip: tx("Tipp"),
  warning: tx("Achtung"),
  danger: tx("Gefahr"),
  question: tx("Offene Frage"),
  example: tx("Beispiel"),
  definition: "Definition",
  theorem: tx("Satz"),
  proof: tx("Beweis"),
};

/** Other names in use, German ones included. Anything unknown becomes a note. */
const ALIAS: Record<string, CalloutKind> = {
  info: "note", abstract: "note", summary: "note", todo: "note", hinweis: "note", notiz: "note",
  hint: "tip", important: "tip", success: "tip", tipp: "tip", wichtig: "tip", merke: "tip",
  caution: "warning", attention: "warning", achtung: "warning", warnung: "warning",
  error: "danger", bug: "danger", failure: "danger", gefahr: "danger", fehler: "danger",
  faq: "question", help: "question", frage: "question",
  beispiel: "example", quote: "note", satz: "theorem", lemma: "theorem", beweis: "proof", def: "definition",
};

export interface Callout {
  kind: CalloutKind;
  label: string;
  title: string;
  /** length of `[!tip] ` */
  length: number;
}

/** `text`: first line of a quote without its `>`. */
export function parseCallout(text: string): Callout | null {
  const m = text.match(/^\[!([\p{L}-]+)\][+-]?(?:\s+|$)/u);
  if (!m) return null;
  const name = m[1].toLowerCase();
  const kind = name in LABEL ? (name as CalloutKind) : (ALIAS[name] ?? "note");
  return { kind, label: LABEL[kind], title: text.slice(m[0].length).trim(), length: m[0].length };
}
