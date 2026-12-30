import { prefs } from "../lib/prefs";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { snippet } from "@codemirror/autocomplete";
import { tx } from "../lib/i18n";

/**
 * Auto-expanding shortcuts while typing math (inspired by Obsidian's "LaTeX Suite").
 * `${}` marks where the cursor goes; Tab jumps to the next field.
 */
interface Snip {
  key: string;
  tpl: string;
  /** may follow a letter (e.g. `xsr` → `x^{2}`); word-like keys otherwise need a non-letter before them */
  anywhere?: boolean;
}

const GREEK: Record<string, string> = {
  a: "alpha", b: "beta", g: "gamma", d: "delta", e: "varepsilon", z: "zeta", h: "eta", t: "theta",
  i: "iota", k: "kappa", l: "lambda", m: "mu", n: "nu", x: "xi", p: "pi", r: "rho", s: "sigma",
  u: "upsilon", f: "varphi", c: "chi", y: "psi", o: "omega",
  G: "Gamma", D: "Delta", T: "Theta", L: "Lambda", X: "Xi", P: "Pi", S: "Sigma", F: "Phi", Y: "Psi", O: "Omega",
};

const MATH_SNIPPETS: Snip[] = [
  // number sets
  { key: "RR", tpl: "\\mathbb{R}" },
  { key: "NN", tpl: "\\mathbb{N}" },
  { key: "ZZ", tpl: "\\mathbb{Z}" },
  { key: "QQ", tpl: "\\mathbb{Q}" },
  { key: "CC", tpl: "\\mathbb{C}" },
  // relations & arrows
  { key: "\\leq>", tpl: "\\iff", anywhere: true },
  { key: "<=", tpl: "\\leq", anywhere: true },
  { key: ">=", tpl: "\\geq", anywhere: true },
  { key: "!=", tpl: "\\neq", anywhere: true },
  { key: "~~", tpl: "\\approx", anywhere: true },
  { key: "=>", tpl: "\\implies", anywhere: true },
  { key: "->", tpl: "\\to", anywhere: true },
  { key: "<-", tpl: "\\leftarrow", anywhere: true },
  { key: "|->", tpl: "\\mapsto", anywhere: true },
  { key: "+-", tpl: "\\pm", anywhere: true },
  { key: "...", tpl: "\\dots", anywhere: true },
  { key: "**", tpl: "\\cdot", anywhere: true },
  { key: "xx", tpl: "\\times" },
  { key: "oo", tpl: "\\infty" },
  { key: "AA", tpl: "\\forall" },
  { key: "EE", tpl: "\\exists" },
  { key: "pd", tpl: "\\partial" },
  // structures
  { key: "//", tpl: "\\frac{${}}{${}}", anywhere: true },
  { key: "sr", tpl: "^{2}", anywhere: true },
  { key: "cb", tpl: "^{3}", anywhere: true },
  { key: "inv", tpl: "^{-1}", anywhere: true },
  { key: "sqrt", tpl: "\\sqrt{${}}" },
  { key: "sum", tpl: "\\sum_{${i=1}}^{${n}} " },
  { key: "prod", tpl: "\\prod_{${i=1}}^{${n}} " },
  { key: "int", tpl: "\\int_{${a}}^{${b}} ${} \\, d${x}" },
  { key: "lim", tpl: "\\lim_{${n} \\to ${\\infty}} " },
  { key: "ddx", tpl: "\\frac{d}{dx} " },
  { key: "norm", tpl: "\\lVert ${} \\rVert" },
  { key: "abs", tpl: "\\lvert ${} \\rvert" },
  { key: "vec", tpl: "\\vec{${}}" },
  { key: "bar", tpl: "\\overline{${}}" },
  { key: "hat", tpl: "\\hat{${}}" },
  { key: "pmat", tpl: "\\begin{pmatrix} ${} \\end{pmatrix}" },
  { key: "cases", tpl: tx("\\begin{cases} ${} & \\text{falls } ${} \\\\ ${} & \\text{sonst} \\end{cases}") },
  ...Object.entries(GREEK).map(([k, v]) => ({ key: "@" + k, tpl: "\\" + v + " ", anywhere: true })),
].sort((a, b) => b.key.length - a.key.length);

/** Outside math: quick ways to start math. */
const TEXT_SNIPPETS: Snip[] = [
  { key: "mk", tpl: "$${}$" },
  { key: "dm", tpl: "$$\n${}\n$$" },
];

const isLetter = (c: string) => /[\p{L}\\]/u.test(c);

/** Is `pos` inside $…$ / $$…$$ (also while the closing $ is not typed yet)? */
function inMath(state: EditorState, pos: number): boolean {
  for (let n: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
    if (n.name === "InlineMath") return pos > n.from && pos < n.to;
    if (n.name === "BlockMath") {
      const first = state.doc.lineAt(n.from);
      return pos > first.to || pos > n.from + 2;
    }
    if (n.name === "InlineCode" || n.name === "FencedCode") return false;
  }
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from).replace(/\\\$/g, "");
  return (before.match(/\$/g)?.length ?? 0) % 2 === 1;
}

function expand(view: EditorView, from: number, to: number, text: string, list: Snip[]) {
  const line = view.state.doc.lineAt(from);
  const before = view.state.doc.sliceString(Math.max(line.from, from - 12), from) + text;
  for (const s of list) {
    if (!before.endsWith(s.key)) continue;
    const prev = before.slice(0, before.length - s.key.length).slice(-1);
    if (!s.anywhere && /^[\p{L}]/u.test(s.key) && prev && isLetter(prev)) continue;
    const start = from - (s.key.length - text.length);
    const tpl = s.tpl.includes("${") ? s.tpl : s.tpl + "${}";
    snippet(tpl)(view, { label: s.key }, start, to);
    return true;
  }
  return false;
}

export const mathSnippets = EditorView.inputHandler.of((view, from, to, text) => {
  if (!prefs().snippets) return false;
  if (text.length !== 1 || view.state.selection.ranges.length > 1 || view.composing) return false;
  if (inMath(view.state, from)) return expand(view, from, to, text, MATH_SNIPPETS);
  for (let n: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(view.state).resolveInner(from, -1); n; n = n.parent)
    if (n.name === "InlineCode" || n.name === "FencedCode" || n.name === "WikiLink") return false;
  const line = view.state.doc.lineAt(from);
  const prev = view.state.doc.sliceString(Math.max(line.from, from - 2), from - 1);
  if (prev && !/\s|\(/.test(prev)) return false; // only at the start of a word
  return expand(view, from, to, text, TEXT_SNIPPETS);
});
