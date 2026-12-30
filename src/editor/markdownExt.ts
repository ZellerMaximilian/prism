import type { MarkdownConfig } from "@lezer/markdown";
import { tags } from "@lezer/highlight";

const DOLLAR = 36;
const BACKSLASH = 92;
const BRACKET_OPEN = 91;
const BRACKET_CLOSE = 93;
const BANG = 33;
const SPACE = 32;

/** `$…$` and single-line `$$…$$` inline math. */
const inlineMath: MarkdownConfig = {
  defineNodes: [{ name: "InlineMath", style: tags.special(tags.string) }, { name: "MathMark", style: tags.processingInstruction }],
  parseInline: [
    {
      name: "InlineMath",
      parse(cx, next, pos) {
        if (next !== DOLLAR) return -1;
        const display = cx.char(pos + 1) === DOLLAR;
        const open = display ? 2 : 1;
        let end = pos + open;
        if (end >= cx.end || cx.char(end) === SPACE) return -1;
        for (; end < cx.end; end++) {
          const c = cx.char(end);
          if (c === BACKSLASH) {
            end++;
            continue;
          }
          if (c === DOLLAR) {
            if (!display) break;
            if (cx.char(end + 1) === DOLLAR) break;
          }
        }
        if (end >= cx.end || end === pos + open || cx.char(end - 1) === SPACE) return -1;
        return cx.addElement(
          cx.elt("InlineMath", pos, end + open, [cx.elt("MathMark", pos, pos + open), cx.elt("MathMark", end, end + open)]),
        );
      },
      before: "Escape",
    },
  ],
};

/** Multi-line `$$ … $$` blocks. */
const blockMath: MarkdownConfig = {
  defineNodes: [{ name: "BlockMath", block: true, style: tags.special(tags.string) }],
  parseBlock: [
    {
      name: "BlockMath",
      parse(cx, line) {
        const text = line.text.slice(line.pos);
        if (!text.startsWith("$$")) return false;
        const start = cx.lineStart + line.pos;
        const rest = text.slice(2);
        // Single line $$ … $$ is handled inline.
        if (rest.trim().length && /\$\$\s*$/.test(rest)) return false;
        let end = cx.lineStart + line.text.length;
        while (cx.nextLine()) {
          end = cx.lineStart + line.text.length;
          if (/\$\$\s*$/.test(line.text)) {
            cx.nextLine();
            break;
          }
        }
        cx.addElement(cx.elt("BlockMath", start, end));
        return true;
      },
      before: "FencedCode",
    },
  ],
};

/** `[[target#frag|alias]]` and `![[embed]]`. */
const wikiLinks: MarkdownConfig = {
  defineNodes: [
    { name: "WikiLink", style: tags.link },
    { name: "Embed", style: tags.link },
  ],
  parseInline: [
    {
      name: "WikiLink",
      parse(cx, next, pos) {
        let start = pos;
        let embed = false;
        if (next === BANG && cx.char(pos + 1) === BRACKET_OPEN && cx.char(pos + 2) === BRACKET_OPEN) {
          embed = true;
          start = pos + 1;
        } else if (next !== BRACKET_OPEN || cx.char(pos + 1) !== BRACKET_OPEN) return -1;
        for (let i = start + 2; i < cx.end - 1; i++) {
          const c = cx.char(i);
          if (c === 10) return -1;
          if (c === BRACKET_CLOSE && cx.char(i + 1) === BRACKET_CLOSE) {
            if (i === start + 2) return -1;
            return cx.addElement(cx.elt(embed ? "Embed" : "WikiLink", pos, i + 2));
          }
        }
        return -1;
      },
      before: "Link",
    },
  ],
};

/** Indentation means nesting (Notion-style), never an indented code block — use ``` for code. */
const noIndentedCode = { remove: ["IndentedCode"] };

export const prismMarkdown = [blockMath, inlineMath, wikiLinks, noIndentedCode];

/** Split the inside of a wiki link into target, fragment and alias. */
export function parseWikiLink(src: string) {
  const inner = src.replace(/^!?\[\[/, "").replace(/\]\]$/, "");
  const [main, alias] = inner.split("|");
  const [target, frag] = main.split("#");
  return { target: target.trim(), frag: frag?.trim() ?? "", alias: alias?.trim() ?? "", full: main.trim() };
}
