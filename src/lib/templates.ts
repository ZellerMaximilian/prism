import { api, stem } from "./api";
import { useStore } from "../store";
import { registry } from "../editor/registry";
import { parseFrontmatter, stripFrontmatter } from "./frontmatter";
import { ownFile } from "./ownFiles";
import { isTemplate } from "./vaultData";
import { bothNames, lang, LOCALE, tx } from "./i18n";

/**
 * Templates are normal notes in the folder "Vorlagen" (or "Templates"). Placeholders: {{datum}}, {{zeit}}, {{titel}},
 * {{wochentag}}, {{kw}}, {{morgen}}, in English {{date}}, {{time}}, {{title}}, {{weekday}}, {{week}}, {{tomorrow}}.
 */

const WEEK = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const WEEK_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weekPlan = (head: string, days: string[]) => [head, "| --- | --- | --- | --- |", ...days.map((d) => `| ${d} |  |  |  |`)].join("\n");

const GERMAN: Record<string, string> = {
  Tagesnotiz: "## Heute\n- [ ] \n\n## Uni\n\n\n## Training\n\n\n## Notizen\n",
  Vorlesung:
    "---\ntags: [vorlesung]\ndatum: {{datum}}\n---\n**Fach:** \n**Thema:** \n\n## Zusammenfassung\n\n\n## Notizen\n\n\n## Karteikarten\nFrage :: Antwort\n",
  Workout:
    "## Workout {{datum}}\n| Übung | Sätze | Wdh | Gewicht |\n| --- | --- | --- | --- |\n| Bankdrücken | 3 | 8 | 60 |\n| Kniebeuge | 3 | 8 | 80 |\n| Kreuzheben | 3 | 5 | 100 |\n\nGefühl: /10 #training\n",
  Wochenplan: `# Woche {{kw}}\n\n${weekPlan("| | Uni | Training | Sonstiges |", WEEK)}\n\n## Ziele der Woche\n- [ ] \n`,
};
const ENGLISH: Record<string, string> = {
  "Daily note": "## Today\n- [ ] \n\n## University\n\n\n## Training\n\n\n## Notes\n",
  Lecture:
    "---\ntags: [lecture]\ndate: {{date}}\n---\n**Subject:** \n**Topic:** \n\n## Summary\n\n\n## Notes\n\n\n## Flashcards\nQuestion :: Answer\n",
  Workout:
    "## Workout {{date}}\n| Exercise | Sets | Reps | Weight |\n| --- | --- | --- | --- |\n| Bench press | 3 | 8 | 60 |\n| Squat | 3 | 8 | 80 |\n| Deadlift | 3 | 5 | 100 |\n\nFeeling: /10 #training\n",
  "Weekly plan": `# Week {{week}}\n\n${weekPlan("| | University | Training | Other |", WEEK_EN)}\n\n## Goals this week\n- [ ] \n`,
};
const DEFAULTS = lang === "de" ? GERMAN : ENGLISH;

/** Path of a template, for new daily notes "Tagesnotiz" or "Daily note". */
const templatePath = (name: string) => {
  const found = useStore.getState().files.find((f) => isTemplate(f.path) && stem(f.path) === name);
  return found?.path ?? ownFile((n) => `${n("Vorlagen")}/${name}.md`);
};
export const dailyTemplatePath = () => {
  const names = bothNames("Tagesnotiz");
  const have = new Set(useStore.getState().files.filter((f) => isTemplate(f.path)).map((f) => stem(f.path)));
  return templatePath(names.find((n) => have.has(n)) ?? names[0]);
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const isoWeek = (d: Date) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86_400_000 + 1) / 7);
};

export function fillTemplate(text: string, title = "", now = new Date()) {
  const date = iso(now);
  const time = new Date().toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
  const weekday = now.toLocaleDateString(LOCALE, { weekday: "long" });
  const week = String(isoWeek(now));
  const tomorrow = iso(new Date(now.getTime() + 86_400_000));
  const vars: Record<string, string> = { datum: date, date, zeit: time, time, titel: title, title, wochentag: weekday, weekday, kw: week, week, morgen: tomorrow, tomorrow };
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, k) => vars[k.toLowerCase()] ?? all);
}

/** Make sure the templates folder exists (with useful defaults the first time). */
export async function ensureTemplates() {
  const s = useStore.getState();
  if (s.files.some((f) => isTemplate(f.path))) return;
  for (const [name, body] of Object.entries(DEFAULTS)) await api.createNote(tx("Vorlagen"), name, body);
  await s.refreshTree();
}

/** Names of the templates in the vault, or of those that come with Prism. */
export const listTemplates = () => {
  const own = useStore.getState().files.filter((f) => f.kind === "note" && isTemplate(f.path)).map((f) => stem(f.path));
  return own.length ? own : Object.keys(DEFAULTS);
};

export async function templateText(name: string) {
  await ensureTemplates();
  const path = templatePath(name);
  if (useStore.getState().files.some((f) => f.path === path)) return api.readNote(path);
  return DEFAULTS[name] ?? "";
}

/** Insert a template into the current note (or today's daily note). */
export async function insertTemplate(name: string, opts: { newDaily?: boolean } = {}) {
  if (opts.newDaily) {
    const { openDaily } = await import("../components/Sidebar");
    await openDaily();
  }
  const text = fillTemplate(await templateText(name));
  let tries = 0;
  const go = () => {
    const t = registry.target();
    if (!t || (opts.newDaily && !registry.get(dailyPath()))) {
      if (tries++ < 40) setTimeout(go, 50);
      return;
    }
    const view = opts.newDaily ? registry.get(dailyPath())! : t.view;
    if (opts.newDaily) view.dispatch({ selection: { anchor: view.state.doc.length } });
    registry.insertBlock(view, stripFrontmatter(text).trimEnd());
    view.focus();
  };
  go();
}

const dailyPath = () => `Daily/${iso(new Date())}.md`;

/** Create a new note from a template and focus its title. */
export async function newFromTemplate(name: string, dir = "") {
  const s = useStore.getState();
  const text = fillTemplate(await templateText(name));
  const path = await api.createNote(dir, `${name} ${iso(new Date())}`, text);
  await s.refreshTree();
  s.set({ focusTitle: path });
  s.openFile(path);
}

/** Text for a new daily note: the user's template for it if there is one. */
export async function dailyTemplate(title: string, day = new Date()) {
  const path = dailyTemplatePath();
  const body = useStore.getState().files.some((f) => f.path === path) ? await api.readNote(path) : DEFAULTS[tx("Tagesnotiz")];
  const text = fillTemplate(body, title, day);
  const fm = parseFrontmatter(text);
  return `${fm ? text.slice(0, fm.end) + "\n" : ""}# ${title}\n\n${stripFrontmatter(text)}`;
}
