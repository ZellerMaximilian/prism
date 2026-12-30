import { api, stem } from "./api";
import { useStore } from "../store";
import { registry } from "../editor/registry";
import { parseFrontmatter, stripFrontmatter } from "./frontmatter";
import { TEMPLATE_DIR } from "./vaultData";

/** Templates are normal notes in the "Vorlagen" folder. Placeholders: {{datum}}, {{zeit}}, {{titel}}, {{wochentag}}, {{kw}}, {{morgen}}. */
const DEFAULTS: Record<string, string> = {
  Tagesnotiz: `## Heute
- [ ]

## Uni


## Training


## Notizen
`,
  Vorlesung: `---
tags: [vorlesung]
datum: {{datum}}
---
**Fach:**
**Thema:**

## Zusammenfassung


## Notizen


## Karteikarten
Frage :: Antwort
`,
  Workout: `## Workout {{datum}}
| Übung | Sätze | Wdh | Gewicht |
| --- | --- | --- | --- |
| Bankdrücken | 3 | 8 | 60 |
| Kniebeuge | 3 | 8 | 80 |
| Kreuzheben | 3 | 5 | 100 |

Gefühl: /10 #training
`,
  Wochenplan: `# Woche {{kw}}

| | Uni | Training | Sonstiges |
| --- | --- | --- | --- |
| Mo |  |  |  |
| Di |  |  |  |
| Mi |  |  |  |
| Do |  |  |  |
| Fr |  |  |  |
| Sa |  |  |  |
| So |  |  |  |

## Ziele der Woche
- [ ]
`,
};

/** Used for new daily notes. */
export const TEMPLATE_DAILY = `${TEMPLATE_DIR}/Tagesnotiz.md`;

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const isoWeek = (d: Date) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86_400_000 + 1) / 7);
};

export function fillTemplate(text: string, title = "") {
  const now = new Date();
  const vars: Record<string, string> = {
    datum: iso(now),
    zeit: now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }),
    titel: title,
    wochentag: now.toLocaleDateString("de-DE", { weekday: "long" }),
    kw: String(isoWeek(now)),
    morgen: iso(new Date(now.getTime() + 86_400_000)),
  };
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, k) => vars[k.toLowerCase()] ?? all);
}

/** Make sure the templates folder exists (with useful defaults the first time). */
export async function ensureTemplates() {
  const s = useStore.getState();
  if (s.files.some((f) => f.path.startsWith(TEMPLATE_DIR + "/"))) return;
  for (const [name, body] of Object.entries(DEFAULTS)) await api.createNote(TEMPLATE_DIR, name, body);
  await s.refreshTree();
}

export const listTemplates = () =>
  useStore
    .getState()
    .files.filter((f) => f.kind === "note" && f.path.startsWith(TEMPLATE_DIR + "/"))
    .map((f) => stem(f.path));

export async function templateText(name: string) {
  await ensureTemplates();
  const path = `${TEMPLATE_DIR}/${name}.md`;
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

/** Text for a new daily note: the user's "Tagesnotiz" template if there is one. */
export async function dailyTemplate(title: string) {
  const body = useStore.getState().files.some((f) => f.path === TEMPLATE_DAILY) ? await api.readNote(TEMPLATE_DAILY) : DEFAULTS.Tagesnotiz;
  const text = fillTemplate(body, title);
  const fm = parseFrontmatter(text);
  return `${fm ? text.slice(0, fm.end) + "\n" : ""}# ${title}\n\n${stripFrontmatter(text)}`;
}
