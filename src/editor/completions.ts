import { Completion, CompletionContext, CompletionResult, snippet } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { insertDiagram } from "./insertDiagram";
import { api, baseName, dirName, stem } from "../lib/api";
import { useStore } from "../store";
import { iconOf } from "../lib/icons";
import { openMacroFile } from "./mathMacros";
import { fillTemplate, listTemplates, templateText } from "../lib/templates";
import { tx, txErr } from "../lib/i18n";

/** Rank a candidate against what was typed: prefix > word start > anywhere > in folder path. */
function rank(label: string, dir: string, q: string): number | null {
  if (!q) return 0;
  const l = label.toLowerCase();
  const query = q.toLowerCase();
  if (l === query) return 100;
  if (l.startsWith(query)) return 80 - l.length / 100;
  if (new RegExp(`(^|[\\s_\\-–(])${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(l)) return 60;
  if (l.includes(query)) return 40;
  // letters in order ("lina" → "Lineare Algebra")
  let i = 0;
  for (const ch of l) if (ch === query[i]) i++;
  if (i === query.length) return 20;
  if ((dir + "/" + label).toLowerCase().includes(query)) return 10;
  return null;
}

const recentPaths = () => {
  const s = useStore.getState();
  const out = new Map<string, number>();
  s.panes.forEach((p) => p.tabs.forEach((t, i) => out.set(t.path, Math.max(out.get(t.path) ?? 0, 5 - Math.min(i, 4)))));
  return out;
};

/** `[[` → notes, PDFs and images; `[[Notiz#` → headings of that note; unknown name → create the note. */
export async function wikiLinkSource(cx: CompletionContext): Promise<CompletionResult | null> {
  const m = cx.matchBefore(/!?\[\[[^\]\n|]*$/);
  if (!m) return null;
  const start = m.from + m.text.indexOf("[[") + 2;
  const typed = cx.state.sliceDoc(start, cx.pos);
  const after = cx.state.doc.sliceString(cx.pos, cx.pos + 2);
  const close = after === "]]" ? "" : "]]";
  const insertAt = (view: EditorView, from: number, to: number, text: string) => {
    const insert = text + close;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length + (close ? 0 : 2) } });
  };
  const files = useStore.getState().files;

  // Headings of the chosen note
  const hash = typed.indexOf("#");
  if (hash >= 0) {
    const name = typed.slice(0, hash);
    const file = files.find((f) => f.kind === "note" && stem(f.path).toLowerCase() === name.toLowerCase());
    if (!file) return null;
    const body = await api.readNote(file.path).catch(() => "");
    const heads = [...body.matchAll(/^(#{1,6})\s+(.+)$/gm)].map((h) => ({ level: h[1].length, text: h[2].replace(/(^|\s)#[\p{L}\d_/-]+/gu, "").trim() })).filter((h) => h.text);
    const from = start + hash + 1;
    return {
      from,
      options: heads.map((h, i) => ({
        label: h.text,
        detail: "#".repeat(h.level),
        type: "heading",
        boost: -i / 1000,
        apply: (view: EditorView, _c: Completion, f: number, t: number) => insertAt(view, f, t, h.text),
      })),
      validFor: /^[^\]\n|]*$/,
    };
  }

  const recent = recentPaths();
  const here = useStore.getState().panes.flatMap((p) => p.tabs).find((t) => t.path.endsWith(".md"))?.path;
  const scored: Completion[] = [];
  for (const f of files) {
    const label = f.kind === "note" ? stem(f.path) : baseName(f.path);
    const r = rank(label, dirName(f.path), typed);
    if (r === null) continue;
    if (f.path === here && !typed) continue;
    const icon = iconOf(f.path);
    scored.push({
      label,
      displayLabel: icon ? `${icon} ${label}` : undefined,
      detail: dirName(f.path) || undefined,
      type: f.kind === "pdf" ? "pdf" : f.kind === "image" || f.kind === "diagram" ? "image" : "note",
      boost: Math.min(99, r + (recent.get(f.path) ?? 0)),
      apply: (view, _c, from, to) => insertAt(view, from, to, label),
    });
  }
  scored.sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0) || a.label.localeCompare(b.label));
  const options = scored.slice(0, 60);
  const exists = files.some((f) => (f.kind === "note" ? stem(f.path) : baseName(f.path)).toLowerCase() === typed.trim().toLowerCase());
  if (typed.trim() && !exists && !/[\\/:*?"<>]/.test(typed)) {
    const name = typed.trim();
    options.push({
      label: tx`Neue Notiz „${name}“`,
      detail: tx("anlegen und verlinken"),
      type: "create",
      boost: -99,
      apply: (view, _c, from, to) => {
        insertAt(view, from, to, name);
        void api
          .createNote("", name, `# ${name}\n\n`)
          .then(() => useStore.getState().refreshTree())
          .then(() => useStore.getState().notify(tx`„${name}“ angelegt`))
          .catch((e) => useStore.getState().notify(txErr(e)));
      },
    });
  }
  // We filter and rank ourselves (fuzzy, recent notes first), so CodeMirror must not re-filter.
  return { from: start, options, filter: false, validFor: undefined };
}

const today = () => new Date().toISOString().slice(0, 10);

interface SlashItem {
  label: string;
  detail: string;
  keys: string;
  tpl: string | (() => string);
  /** run an action instead of inserting text */
  run?: (view: EditorView) => void;
  /** insert this template */
  template?: string;
}

const SLASH: SlashItem[] = [
  { label: tx("Überschrift 1"), detail: "#", keys: tx("h1 heading titel"), tpl: "# ${}" },
  { label: tx("Überschrift 2"), detail: "##", keys: "h2 heading", tpl: "## ${}" },
  { label: tx("Überschrift 3"), detail: "###", keys: "h3 heading", tpl: "### ${}" },
  { label: tx("Aufzählung"), detail: "-", keys: tx("liste bullet list"), tpl: "- ${}" },
  { label: tx("Nummerierte Liste"), detail: "1.", keys: tx("liste numbered ordered"), tpl: "1. ${}" },
  { label: tx("Aufgabe"), detail: "- [ ]", keys: "todo task checkbox", tpl: "- [ ] ${}" },
  { label: tx("Zitat"), detail: ">", keys: "quote blockquote", tpl: "> ${}" },
  { label: tx("Hinweis"), detail: "[!note]", keys: tx("callout kasten box merkkasten info"), tpl: "> [!note] ${}\n> ${}" },
  { label: tx("Tipp"), detail: "[!tip]", keys: tx("callout kasten box merke wichtig"), tpl: "> [!tip] ${}\n> ${}" },
  { label: tx("Achtung"), detail: "[!warning]", keys: tx("callout kasten box warnung"), tpl: "> [!warning] ${}\n> ${}" },
  { label: "Definition", detail: "[!definition]", keys: tx("callout kasten box mathe"), tpl: "> [!definition] ${}\n> ${}" },
  { label: tx("Satz"), detail: "[!theorem]", keys: tx("callout kasten box mathe lemma theorem"), tpl: "> [!theorem] ${}\n> ${}" },
  { label: tx("Beispiel"), detail: "[!example]", keys: tx("callout kasten box"), tpl: "> [!example] ${}\n> ${}" },
  { label: tx("Mathe-Block"), detail: "$$ … $$", keys: tx("math latex formel equation"), tpl: "$$\n${}\n$$" },
  { label: tx("Inline-Mathe"), detail: "$ … $", keys: tx("math latex formel inline"), tpl: "$${}$" },
  { label: tx("Code-Block"), detail: "```", keys: "code", tpl: tx("```${sprache}\n${}\n```") },
  { label: "Python", detail: tx("▶ ausführbar"), keys: tx("python code rechnen plot graph skript py"), tpl: "```python\n${}\n```" },
  { label: tx("Python (nur anzeigen)"), detail: tx("nicht ausführbar"), keys: "python code static", tpl: "```python static\n${}\n```" },
  { label: "SQL", detail: tx("▶ ausführbar"), keys: tx("sql code datenbank abfrage"), tpl: "```sql\n${}\n```" },
  { label: "OCL", detail: "Code", keys: "ocl code uml constraint", tpl: "```ocl\n${}\n```" },
  { label: "HTML", detail: "Code", keys: "html code web", tpl: "```html\n${}\n```" },
  { label: "Java", detail: "Code", keys: "java code", tpl: "```java\n${}\n```" },
  { label: "draw.io-Diagramm", detail: tx("Datei wählen"), keys: tx("drawio diagramm uml er modell einbetten"), tpl: "", run: (view) => void insertDiagram(view) },
  { label: tx("Tabelle"), detail: "| |", keys: "table", tpl: tx("| ${Spalte 1} | Spalte 2 |\n| --- | --- |\n|  |  |") },
  { label: tx("Trennlinie"), detail: "---", keys: "divider hr line", tpl: "---\n${}" },
  { label: tx("Karteikarte"), detail: "::", keys: tx("karte flashcard frage antwort lernen"), tpl: tx("${Frage} :: ${Antwort}") },
  { label: tx("Karteikarte (beidseitig)"), detail: ";;", keys: tx("karte flashcard begriff definition lernen"), tpl: tx("${Begriff} ;; ${Definition}") },
  { label: tx("Lückentext"), detail: "{{ }}", keys: tx("cloze lücke karte lernen"), tpl: "{{${}}}" },
  { label: tx("Aufgabe mit Datum"), detail: "📅", keys: tx("todo task termin frist deadline"), tpl: () => `- [ ] \${} 📅 ${today()}` },
  { label: tx("Verlinkung"), detail: "[[ ]]", keys: tx("link wiki notiz"), tpl: "[[${}]]" },
  { label: tx("Datum heute"), detail: "", keys: tx("date today datum"), tpl: () => today() + "${}" },
  { label: "Matrix", detail: "pmatrix", keys: "math matrix latex", tpl: "$$\n\\begin{pmatrix} ${a} & b \\\\ c & d \\end{pmatrix}\n$$" },
  { label: tx("LaTeX-Makros bearbeiten"), detail: "\\newcommand", keys: tx("math makro macro latex befehl"), tpl: "", run: () => void openMacroFile() },
  { label: tx("Gleichungssystem"), detail: "aligned", keys: "math align latex", tpl: "$$\n\\begin{aligned}\n${} &= \\\\\n &=\n\\end{aligned}\n$$" },
];

/** `/` at line start or after a space → block menu. */
export function slashSource(cx: CompletionContext): CompletionResult | null {
  const m = cx.matchBefore(/(?:^|\s)\/[\wäöüÄÖÜ-]*$/);
  if (!m) return null;
  const slash = m.from + m.text.indexOf("/");
  const query = m.text.slice(m.text.indexOf("/") + 1).toLowerCase();
  const templates: SlashItem[] = (listTemplates()).map((n) => ({
    label: tx`Vorlage: ${n}`,
    detail: "",
    keys: tx`vorlage template ${n.toLowerCase()}`,
    tpl: "",
    template: n,
  }));
  const options: Completion[] = [...SLASH, ...templates].filter(
    (s) => !query || s.label.toLowerCase().includes(query) || s.keys.includes(query),
  ).map((s, i) => ({
    label: s.label,
    detail: s.detail,
    type: "slash",
    boost: -i,
    apply: (view, c, _from, to) => {
      if (s.template) {
        view.dispatch({ changes: { from: slash, to, insert: "" } });
        void templateText(s.template).then((t) => {
          const pos = view.state.selection.main.head;
          const text = fillTemplate(t).trimEnd();
          view.dispatch({ changes: { from: pos, insert: text }, selection: { anchor: pos + text.length } });
        });
        return;
      }
      if (s.run) {
        view.dispatch({ changes: { from: slash, to, insert: "" } });
        return s.run(view);
      }
      snippet(typeof s.tpl === "string" ? s.tpl : s.tpl())(view, c, slash, to);
    },
  }));
  return { from: slash, options, filter: false };
}
