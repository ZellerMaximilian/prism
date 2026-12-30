/**
 * YAML frontmatter at the top of a note:
 *   ---
 *   icon: 📘
 *   tags: [a, b]
 *   ---
 * Only `icon` and `tags` mean something to Prism; everything else is left alone.
 */
export interface Frontmatter {
  /** raw "key: value" lines */
  lines: string[];
  /** offset of the first content line */
  start: number;
  /** offset of the end of the closing --- (without its newline) */
  end: number;
}

export function parseFrontmatter(body: string): Frontmatter | null {
  const m = body.match(/^---[ \t]*\n([\s\S]*?)(?:^|\n)---[ \t]*(?=\n|$)/);
  if (!m) return null;
  const start = body.indexOf("\n") + 1;
  const lines = body.slice(start, m[0].lastIndexOf("---")).replace(/\n$/, "").split("\n");
  // A note that merely starts with a horizontal rule is not frontmatter.
  if (!lines.every((l) => /^\s*$|^\s*-\s|^[\w-]+\s*:|^\s*#/.test(l)) || !lines.some((l) => /^[\w-]+\s*:/.test(l))) return null;
  return { lines, start, end: m[0].length };
}

export function readIcon(body: string): string | null {
  if (!body.startsWith("---")) return null;
  const l = parseFrontmatter(body)?.lines.find((x) => /^icon\s*:/.test(x));
  return l?.replace(/^icon\s*:\s*/, "").replace(/^["']|["']\s*$/g, "").trim() || null;
}

/** Note text without its frontmatter. */
export function stripFrontmatter(body: string) {
  const fm = parseFrontmatter(body);
  return fm ? body.slice(fm.end).replace(/^\n/, "") : body;
}

/** The smallest text change that sets (or with null removes) the icon of a note. */
export function iconChange(body: string, icon: string | null): { from: number; to: number; insert: string } | null {
  const fm = parseFrontmatter(body);
  if (!fm) return icon ? { from: 0, to: 0, insert: `---\nicon: ${icon}\n---\n` } : null;
  let pos = fm.start;
  for (const l of fm.lines) {
    if (/^icon\s*:/.test(l)) {
      if (icon) return { from: pos, to: pos + l.length, insert: `icon: ${icon}` };
      // The icon was the only property: drop the whole block.
      if (!fm.lines.some((x) => x !== l && x.trim())) return { from: 0, to: Math.min(body.length, fm.end + 1), insert: "" };
      return { from: pos, to: pos + l.length + 1, insert: "" };
    }
    pos += l.length + 1;
  }
  return icon ? { from: fm.start, to: fm.start, insert: `icon: ${icon}\n` } : null;
}
