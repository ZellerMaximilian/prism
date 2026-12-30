import { LanguageDescription, LanguageSupport, StreamLanguage, syntaxTree } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { EditorState, Range, StateField } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { useStore } from "../store";
import { tx } from "../lib/i18n";

/**
 * Code blocks: ```python and ```sql run (see cells.ts), every other language is only coloured,
 * and so are ```python static and ```sql static. A small bar on the first line shows the language and copies the code.
 */

export type CellLang = "python" | "sql";
/** Language of a runnable cell, null if the block is only shown. */
export const cellLang = (info: string): CellLang | null => {
  const [lang, ...flags] = info.trim().toLowerCase().split(/\s+/);
  if (flags.includes("static")) return null;
  return /^(python|py|python3)$/.test(lang) ? "python" : /^(sql|sqlite)$/.test(lang) ? "sql" : null;
};

// ---------------------------------------------------------------- OCL (not part of CodeMirror)

const OCL_KEYWORDS = new Set(
  "and attr body context def derive else endif endpackage if implies in init inv invalid let not oper or package post pre self static then xor result".split(" "),
);
const OCL_ATOMS = new Set(["true", "false", "null", "invalid"]);

const ocl = StreamLanguage.define<{ comment: boolean; call: boolean }>({
  name: "ocl",
  startState: () => ({ comment: false, call: false }),
  token(s, st) {
    if (st.comment) {
      if (s.skipTo("*/")) {
        s.match("*/");
        st.comment = false;
      } else s.skipToEnd();
      return "comment";
    }
    if (s.eatSpace()) return null;
    if (s.match("--")) {
      s.skipToEnd();
      return "comment";
    }
    if (s.match("/*")) {
      st.comment = true;
      return "comment";
    }
    if (s.match(/^'(?:[^'\\]|\\.)*'?/)) return "string";
    if (s.match(/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/)) return "number";
    if (s.match(/^@pre\b/)) return "keyword";
    if (s.match("->") || s.match(/^\.(?!\.)/)) {
      st.call = true;
      return "operator";
    }
    const call = st.call;
    st.call = false;
    const m = s.match(/^[\p{L}_][\p{L}\p{N}_]*/u) as RegExpMatchArray | null;
    if (m) {
      const w = m[0];
      if (s.match(/^\s*\(/, false) && !OCL_KEYWORDS.has(w)) return "variableName.function";
      if (call) return "propertyName";
      if (OCL_ATOMS.has(w)) return "atom";
      if (OCL_KEYWORDS.has(w)) return "keyword";
      return /^\p{Lu}/u.test(w) ? "typeName" : "variableName";
    }
    s.next();
    return "operator";
  },
  languageData: { commentTokens: { line: "--", block: { open: "/*", close: "*/" } } },
});

export const codeLanguages = [LanguageDescription.of({ name: "OCL", alias: ["ocl"], support: new LanguageSupport(ocl) }), ...languages];

// ---------------------------------------------------------------- language bar

/** What the menu offers: [written after ```, shown]. Any other language CodeMirror knows works when typed. */
const MENU: [string, string][] = [
  ["python", tx("Python ▶ ausführbar")],
  ["python static", tx("Python (nur anzeigen)")],
  ["sql", tx("SQL ▶ ausführbar")],
  ["sql static", tx("SQL (nur anzeigen)")],
  ["ocl", "OCL"],
  ["html", "HTML"],
  ["css", "CSS"],
  ["javascript", "JavaScript"],
  ["typescript", "TypeScript"],
  ["java", "Java"],
  ["kotlin", "Kotlin"],
  ["c", "C"],
  ["cpp", "C++"],
  ["csharp", "C#"],
  ["r", "R"],
  ["haskell", "Haskell"],
  ["bash", "Shell"],
  ["json", "JSON"],
  ["xml", "XML"],
  ["yaml", "YAML"],
  ["latex", "LaTeX"],
  ["", tx("Nur Text")],
];

const canonical = (info: string) => {
  const t = info.trim().toLowerCase();
  const runs = cellLang(t);
  if (runs) return runs;
  const shown = cellLang(t.replace(/\sstatic\b/, ""));
  if (shown) return `${shown} static`;
  const word = t.split(/\s+/)[0];
  if (MENU.some(([v]) => v === word)) return word;
  const lang = word && LanguageDescription.matchLanguageName(codeLanguages, word, false);
  return (lang && MENU.find(([, l]) => l === lang.name)?.[0]) || word;
};

class CodeBar extends WidgetType {
  constructor(readonly info: string) {
    super();
  }
  eq(o: CodeBar) {
    return o.info === this.info;
  }
  toDOM(view: EditorView) {
    const bar = document.createElement("span");
    bar.className = "cm-code-bar";
    const block = () => {
      const pos = view.posAtDOM(bar);
      let n: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(view.state).resolveInner(view.state.doc.lineAt(pos).to, -1);
      while (n && n.name !== "FencedCode") n = n.parent;
      return n;
    };
    const sel = document.createElement("select");
    sel.title = tx("Sprache wählen");
    const cur = canonical(this.info);
    const menu = MENU.some(([v]) => v === cur)
      ? MENU
      : [[cur, LanguageDescription.matchLanguageName(codeLanguages, cur, false)?.name ?? cur] as [string, string], ...MENU];
    for (const [value, label] of menu) sel.add(new Option(label, value, false, value === cur));
    sel.addEventListener("change", () => {
      const line = view.state.doc.lineAt(view.posAtDOM(bar));
      const fence = line.text.match(/^\s*(?:`{3,}|~{3,})/)?.[0].length;
      if (fence !== undefined) view.dispatch({ changes: { from: line.from + fence, to: line.to, insert: sel.value } });
      view.focus();
    });
    const copy = document.createElement("button");
    copy.textContent = tx("Kopieren");
    copy.title = tx("Code kopieren");
    copy.addEventListener("click", (e) => {
      e.preventDefault();
      const n = block();
      if (!n) return;
      const doc = view.state.doc;
      const first = doc.lineAt(n.from);
      const last = doc.lineAt(n.to);
      const closed = last.number > first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text);
      const to = closed ? last.from - 1 : last.to;
      void navigator.clipboard.writeText(first.to + 1 <= to ? doc.sliceString(first.to + 1, to) : "");
      useStore.getState().notify(tx("Code kopiert"));
    });
    bar.append(sel, copy);
    return bar;
  }
  ignoreEvent() {
    return true;
  }
}

function build(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(n) {
      if (n.name !== "FencedCode") return;
      const info = n.node.getChild("CodeInfo");
      const first = state.doc.lineAt(n.from);
      out.push(Decoration.widget({ widget: new CodeBar(info ? state.sliceDoc(info.from, info.to) : ""), side: 1 }).range(first.to));
      return false;
    },
  });
  return Decoration.set(out, true);
}

export const codeBlocks = StateField.define<DecorationSet>({
  create: build,
  update: (v, tr) => (tr.docChanged || syntaxTree(tr.state) !== syntaxTree(tr.startState) ? build(tr.state) : v),
  provide: (f) => EditorView.decorations.from(f),
});
