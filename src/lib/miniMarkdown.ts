import katex from "katex";
import { getMacros } from "../editor/mathMacros";
import { masksHtml, parsePictureFrag } from "./occlusion";
import { wireDiagrams } from "./drawio";
import { fileUrl, isDiagram, isImage } from "./api";
import { resolveTarget, useStore } from "../store";
import { parseCallout } from "./callouts";

/** Cloze gaps `{{…}}`, allowing braces inside (e.g. {{$\frac{1}{x}$}}). */
export function findClozes(text: string): { start: number; end: number; inner: string }[] {
  const out: { start: number; end: number; inner: string }[] = [];
  for (let i = text.indexOf("{{"); i >= 0; i = text.indexOf("{{", i)) {
    let depth = 0;
    let j = i + 2;
    for (; j < text.length; j++) {
      const ch = text[j];
      if (ch === "\\") j++;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        if (depth > 0) depth--;
        else if (text[j + 1] === "}") break;
        else {
          j = text.length;
          break;
        }
      }
    }
    if (j >= text.length || j === i + 2) {
      i += 2;
      continue;
    }
    out.push({ start: i, end: j + 2, inner: text.slice(i + 2, j) });
    i = j + 2;
  }
  return out;
}

/** Replace each cloze via fn(inner, index). */
export function mapClozes(text: string, fn: (inner: string, k: number) => string) {
  let out = "";
  let last = 0;
  findClozes(text).forEach((c, k) => {
    out += text.slice(last, c.start) + fn(c.inner, k);
    last = c.end;
  });
  return out + text.slice(last);
}

/** Small, read-only markdown → HTML renderer for previews, cards and tables (not the editor). */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const math = (src: string, display: boolean) =>
  katex.renderToString(src, { throwOnError: false, displayMode: display, macros: getMacros(), strict: "ignore" });

export function inlineMd(s: string, opts: { cloze?: "hide" | "show" | "plain" } = {}) {
  const parts: string[] = [];
  const keep = (html: string) => {
    parts.push(html);
    return `\u0000${parts.length - 1}\u0000`;
  };
  const code = () => (s = s.replace(/`([^`]+)`/g, (_, m) => keep(`<code>${esc(m)}</code>`)));
  if (opts.cloze === undefined) code(); // `{{…}}` in code is no gap
  if (opts.cloze !== undefined || s.includes("{{"))
    s = mapClozes(s, (c) =>
      keep(
        opts.cloze === "hide"
          ? '<span class="cloze">[…]</span>'
          : opts.cloze === "show"
            ? `<span class="cloze shown">${inlineMd(c)}</span>`
            : inlineMd(c),
      ),
    );
  s = s.replace(/\$\$([^$]+)\$\$/g, (_, m) => keep(math(m, true)));
  s = s.replace(/\$([^$\n]+)\$/g, (_, m) => keep(math(m, false)));
  code();
  // Embedded images
  s = s.replace(/!\[\[([^\]|#]+)(?:#([^\]|]*))?(?:\|[^\]]*)?\]\]/g, (all, target, frag = "") => {
    const f = resolveTarget(useStore.getState().files, target);
    if (!f || (!isDiagram(f.path) && !isImage(f.path))) return all;
    const p = parsePictureFrag(frag);
    const img = isDiagram(f.path)
      ? `<img class="md-img md-diagram" data-diagram="${esc(f.path)}" data-page="${esc(p.page)}" alt="">`
      : `<img class="md-img" src="${esc(fileUrl(f.path))}" alt="">`;
    return keep(p.masks.length ? `<span class="occ">${img}${masksHtml(p)}</span>` : img);
  });
  s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (_, t, label) => keep(`<a class="md-link" data-link="${esc(t)}">${esc(label)}</a>`));
  s = s.replace(/\[\[([^\]#|]+)(#[^\]|]*)?\]\]/g, (_, t, frag) => keep(`<a class="md-link" data-link="${esc(t + (frag ?? ""))}">${esc(t)}</a>`));
  s = esc(s)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    .replace(/~~([^~]+)~~/g, "<s>$1</s>")
    .replace(/==([^=]+)==/g, "<mark>$1</mark>")
    .replace(/(^|\s)#([\p{L}\d_/-]+)/gu, '$1<span class="md-tag">#$2</span>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => parts[Number(i)]);
}

/** Block-level rendering of a few lines (headings, lists, quotes, math blocks, tables). */
export function blockMd(md: string, opts: { cloze?: "hide" | "show" | "plain"; maxLines?: number } = {}) {
  const lines = md.split("\n").slice(0, opts.maxLines ?? 400);
  const html: string[] = [];
  let mathBuf: string[] | null = null;
  let table: string[][] = [];
  let quote: string[] = [];
  let code: { mark: string; info: string; text: string[] } | null = null;
  const flushQuote = () => {
    if (!quote.length) return;
    const box = parseCallout(quote[0]);
    const inner = blockMd((box ? quote.slice(1) : quote).join("\n"), { ...opts, maxLines: undefined });
    html.push(box ? `<div class="md-callout co-${box.kind}"><div class="md-callout-head"><span class="callout-label">${box.label}</span>${inlineMd(box.title, opts)}</div>${inner}</div>` : `<div class="md-quote">${inner}</div>`);
    quote = [];
  };
  const flushCode = () => {
    if (code) html.push(`<pre class="md-code" data-info="${esc(code.info)}">${esc(code.text.join("\n"))}</pre>`);
    code = null;
  };
  const flushTable = () => {
    if (!table.length) return;
    const [head, ...rows] = table;
    html.push(
      `<table class="md-table"><thead><tr>${head.map((c) => `<th>${inlineMd(c, opts)}</th>`).join("")}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c, opts)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`,
    );
    table = [];
  };
  for (const l of lines) {
    if (code) {
      if (l.trim().startsWith(code.mark)) flushCode();
      else code.text.push(l);
      continue;
    }
    const quoted = !mathBuf && l.match(/^>\s?(.*)$/);
    if (quoted) {
      flushTable();
      quote.push(quoted[1]);
      continue;
    }
    flushQuote();
    const fence = !mathBuf && l.match(/^\s*(```|~~~)(.*)$/);
    if (fence) {
      flushTable();
      code = { mark: fence[1], info: fence[2].trim(), text: [] };
      continue;
    }
    if (mathBuf) {
      if (/\$\$\s*$/.test(l)) {
        mathBuf.push(l.replace(/\$\$\s*$/, ""));
        html.push(math(mathBuf.join("\n"), true));
        mathBuf = null;
      } else mathBuf.push(l);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(l)) continue;
      table.push(splitRow(l));
      continue;
    }
    flushTable();
    if (/^\s*\$\$/.test(l) && !/^\s*\$\$.*\$\$\s*$/.test(l)) {
      mathBuf = [l.replace(/^\s*\$\$/, "")];
      continue;
    }
    if (/^<!--|^---\s*$/.test(l)) continue;
    const h = l.match(/^(#{1,6})\s+(.*)/);
    const indent = (l.match(/^\s*/)?.[0].length ?? 0) * 6;
    if (h) html.push(`<div class="md-h md-h${h[1].length}">${inlineMd(h[2], opts)}</div>`);
    else if (/^\s*[-*+]\s+\[[ xX]\]/.test(l))
      html.push(`<div class="md-li" style="padding-left:${indent}px">${/\[[xX]\]/.test(l) ? "☑" : "☐"} ${inlineMd(l.replace(/^\s*[-*+]\s+\[[ xX]\]\s*/, ""), opts)}</div>`);
    else if (/^\s*([-*+]|\d+\.)\s+/.test(l))
      html.push(`<div class="md-li" style="padding-left:${indent}px">${l.match(/^\s*(\d+\.)/)?.[1] ?? "•"} ${inlineMd(l.replace(/^\s*([-*+]|\d+\.)\s+/, ""), opts)}</div>`);
    else if (/^\s*\$\$.*\$\$\s*$/.test(l)) html.push(math(l.trim().slice(2, -2), true));
    else if (l.trim()) html.push(`<p>${inlineMd(l, opts)}</p>`);
  }
  flushTable();
  flushQuote();
  flushCode();
  return html.join("");
}

/** Split a markdown table row into cells (respecting escaped pipes). */
export function splitRow(line: string): string[] {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "\\" && t[i + 1] === "|") {
      cur += "\\|";
      i++;
    } else if (t[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else cur += t[i];
  }
  cells.push(cur.trim());
  return cells;
}

/** Make `[[links]]` inside rendered HTML clickable. */
export function wireLinks(root: HTMLElement) {
  wireDiagrams(root);
  root.querySelectorAll<HTMLElement>("a.md-link").forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      void useStore.getState().openLink(a.dataset.link!, e.metaKey ? { pane: "other" } : {});
    };
  });
}
