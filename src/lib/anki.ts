import { Card } from "./vaultData";
import { findClozes, mapClozes } from "./miniMarkdown";

/**
 * Cards to and from Anki as its plain text format ("Notes in Plain Text").
 * Out: question and answer in HTML, so any note type with two fields fits; the card id keeps a second import from doubling them.
 * In: the same format, with or without the `#…` lines Anki writes at the top.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Markdown of a card → HTML with MathJax, as Anki shows it. */
export function toAnkiHtml(md: string): string {
  const kept: string[] = [];
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`;
  const s = md
    .replace(/`([^`]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`))
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => keep(`\\[${esc(m.trim())}\\]`))
    .replace(/\$([^$\n]+)\$/g, (_, m) => keep(`\\(${esc(m)}\\)`))
    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, "$1");
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    .replace(/==([^=]+)==/g, "<mark>$1</mark>")
    .replace(/^(\s*)[-*+]\s+/gm, "$1• ")
    .replace(/\n/g, "<br>")
    .replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
}

const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** Text file for Anki's "Import". Cards with pictures are left out: the format carries no files. */
export function exportAnki(cards: Card[]): { text: string; count: number; skipped: number } {
  const rows = cards
    .filter((c) => c.kind !== "image" && !/!\[/.test(c.front + c.back))
    .map((c) => {
      const deck = ["Prism", ...c.path.replace(/\.md$/i, "").split("/")].join("::");
      const front = c.kind === "cloze" ? mapClozes(c.front, () => "[…]") : c.front;
      const back = c.kind === "cloze" ? mapClozes(c.front, (x) => x) : c.back;
      return [`prism-${c.id}`, deck, toAnkiHtml(front), toAnkiHtml(back)].map(quote).join("\t");
    });
  return { text: ["#separator:tab", "#html:true", "#guid column:1", "#deck column:2", ...rows, ""].join("\n"), count: rows.length, skipped: cards.length - rows.length };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });

/** HTML of an Anki field → Markdown lines. Pictures and sounds fall away. */
export function fromAnkiHtml(html: string): string {
  const maths: string[] = [];
  const keep = (m: string, d: string) => `\u0000${maths.push(d + decode(m.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim() + d) - 1}\u0000`;
  const s = html
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, m) => keep(m, "$$"))
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, m) => keep(m, "$"))
    .replace(/\[\$\$\]([\s\S]*?)\[\/\$\$\]/g, (_, m) => keep(m, "$$"))
    .replace(/\[\$\]([\s\S]*?)\[\/\$\]/g, (_, m) => keep(m, "$"))
    .replace(/\[sound:[^\]]*\]/g, "")
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(b|strong)(?:\s[^>]*)?>\s*([\s\S]*?)\s*<\/\1>/gi, (_, _t, x) => (x ? `**${x}**` : ""))
    .replace(/<(i|em)(?:\s[^>]*)?>\s*([\s\S]*?)\s*<\/\1>/gi, (_, _t, x) => (x ? `*${x}*` : ""))
    .replace(/<code(?:\s[^>]*)?>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<li(?:\s[^>]*)?>/gi, "\n- ")
    .replace(/<br\s*\/?>|<\/?(?:div|p|ul|ol|tr|h\d|pre|blockquote)(?:\s[^>]*)?>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, "");
  return decode(s)
    .replace(/\u0000(\d+)\u0000/g, (_, i) => maths[Number(i)])
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Rows of a separated file; quoted fields may contain line breaks. */
function rowsOf(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) row.push(cell), (cell = "");
    else if (c === "\n") rows.push([...row, cell]), (row = []), (cell = "");
    else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((x) => x.trim()));
}

const SEPARATORS: Record<string, string> = { tab: "\t", comma: ",", semicolon: ";", space: " ", pipe: "|", colon: ":" };

export interface ImportedCard {
  /** "Uni::Analysis", if the file says so */
  deck: string;
  /** lines for the note */
  md: string;
}

/** ` :: `, ` ;; ` and `{{` mean something in Prism. */
const plain = (s: string) => s.replace(/\s(::|;;)(?=\s|$)/g, " –").replace(/\{\{(?!\{)/g, "{ {");

export function parseAnki(file: string): { cards: ImportedCard[]; skipped: number } {
  const lines = file.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const head: Record<string, string> = {};
  while (lines[0]?.startsWith("#")) {
    const m = lines.shift()!.match(/^#([^:]+):(.*)$/);
    if (m) head[m[1].trim().toLowerCase()] = m[2];
  }
  const body = lines.join("\n");
  const name = head.separator?.trim().toLowerCase();
  const sep = name ? (SEPARATORS[name] ?? head.separator) : ["\t", ";", ","].find((x) => lines[0]?.includes(x)) ?? "\t";
  const column = (what: string) => Number(head[`${what} column`] ?? 0) - 1;
  const deckCol = column("deck");
  const special = new Set(["deck", "notetype", "guid", "tags"].map(column));
  const html = head.html?.trim() !== "false";

  const cards: ImportedCard[] = [];
  let skipped = 0;
  for (const row of rowsOf(body, sep)) {
    const clean = (s: string) => (html ? fromAnkiHtml(s) : s.trim());
    const [front = "", back = ""] = row.filter((_, i) => !special.has(i)).map(clean);
    const deck = (row[deckCol] ?? head.deck ?? "").trim();
    const one = front.replace(/\n(?:- )?/g, " ");
    if (/\{\{c\d+::/.test(one)) {
      // The part after a second :: is only a hint.
      const md = one.replace(/\{\{c\d+::/g, "{{");
      const text = mapClozes(md, (x) => `{{${x.replace(/::[^:]*$/, "")}}}`).replace(/\s(::|;;)(?=\s|$)/g, " –");
      if (findClozes(text).length) cards.push({ deck, md: `- ${text}` });
      else skipped++;
    } else if (one && back) {
      const answer = plain(back).split("\n");
      cards.push({ deck, md: answer.length === 1 ? `- ${plain(one)} :: ${answer[0].replace(/^- /, "")}` : [`- ${plain(one)} ::`, ...answer.map((l) => `    - ${l.replace(/^- /, "")}`)].join("\n") });
    } else skipped++;
  }
  return { cards, skipped };
}
