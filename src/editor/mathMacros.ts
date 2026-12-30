import { api } from "../lib/api";
import { useStore } from "../store";

/** Vault file with your own LaTeX commands, e.g. \newcommand{\R}{\mathbb{R}}. */
export const MACRO_FILE = "LaTeX-Makros.md";

let macros: Record<string, string> = {};
let version = 0;
const listeners = new Set<() => void>();

export const getMacros = () => ({ ...macros }); // KaTeX may add to the object, so hand out a copy
export const macrosVersion = () => version;
export const onMacrosChange = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Read `{…}` with nested braces starting at s[i] === "{"; returns [content, indexAfter]. */
function group(s: string, i: number): [string, number] | null {
  if (s[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "\\") {
      j++;
      continue;
    }
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return [s.slice(i + 1, j), j + 1];
  }
  return null;
}

/** Parse \newcommand, \renewcommand, \DeclareMathOperator and \def lines. */
function parseMacros(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /\\(?:re)?newcommand\*?\s*|\\DeclareMathOperator\*?\s*|\\def\s*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let i = m.index + m[0].length;
    const op = m[0].startsWith("\\DeclareMathOperator");
    let name: string;
    if (text[i] === "{") {
      const g = group(text, i);
      if (!g) continue;
      [name, i] = g;
    } else {
      const n = text.slice(i).match(/^\\[A-Za-z]+/);
      if (!n) continue;
      name = n[0];
      i += name.length;
    }
    i += text.slice(i).match(/^\s*(\[\d\])?\s*/)![0].length; // optional [n] argument count
    const body = group(text, i);
    if (!body || !name.startsWith("\\")) continue;
    out[name.trim()] = op ? `\\operatorname{${body[0]}}` : body[0];
  }
  return out;
}

export async function loadMacros() {
  const exists = useStore.getState().files.some((f) => f.path === MACRO_FILE);
  const text = exists ? await api.readNote(MACRO_FILE).catch(() => "") : "";
  macros = parseMacros(text);
  version++;
  listeners.forEach((fn) => fn());
}

const MACRO_TEMPLATE = `# LaTeX-Makros

Eigene Befehle für alle Formeln in Prism. Änderungen gelten sofort nach dem Speichern.

$$
\\newcommand{\\R}{\\mathbb{R}}
\\newcommand{\\N}{\\mathbb{N}}
\\newcommand{\\abs}[1]{\\left\\lvert #1 \\right\\rvert}
\\newcommand{\\norm}[1]{\\left\\lVert #1 \\right\\rVert}
\\DeclareMathOperator{\\Kern}{Kern}
\\DeclareMathOperator{\\Bild}{Bild}
$$

Test: $\\abs{x} \\leq \\norm{v}$ für $x \\in \\R$ und $\\Kern(A)$.
`;

/** Open the macro file, creating it with examples the first time. */
export async function openMacroFile() {
  const st = useStore.getState();
  if (!st.files.some((f) => f.path === MACRO_FILE)) {
    await api.createNote("", "LaTeX-Makros", MACRO_TEMPLATE);
    await st.refreshTree();
    await loadMacros();
  }
  st.openFile(MACRO_FILE);
}
