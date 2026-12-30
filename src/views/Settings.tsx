import { createContext, useContext, useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { resetTips } from "../lib/help";
import { NAV } from "../components/Sidebar";
import { PrismMark } from "../components/Logo";
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../lib/api";
import { backupDate, shortPath } from "../lib/backup";
import { chooseIpadFolder } from "../lib/ipad";
import { DEFAULT_PREFS, Prefs, usePrefs } from "../lib/prefs";
import { useReminderPrefs } from "../lib/reminderService";
import { ensureTemplates, TEMPLATE_DAILY } from "../lib/templates";
import { useLearnSettings } from "../learn/settings";
import { openMacroFile } from "../editor/mathMacros";
import { switchVault } from "../components/Sidebar";
import { Theme, useStore } from "../store";
import { ViewHeader } from "./common";
import { SettingsDialog } from "./LearnSettings";
import { ReminderDialog } from "./Tasks";

const ACCENTS: [Prefs["accent"], string][] = [
  ["violett", "Violett"],
  ["blau", "Blau"],
  ["gruen", "Grün"],
  ["orange", "Orange"],
  ["rosa", "Rosa"],
  ["grau", "Grau"],
];

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange(v: T): void }) {
  return (
    <div className="seg sm" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} className={value === id ? "on" : ""} aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** What was typed into the search field; rows that do not match disappear, and with them empty sections. */
const Query = createContext("");

function Row({ label, help, words = "", children }: { label: string; help?: React.ReactNode; /** more search words */ words?: string; children: React.ReactNode }) {
  const q = useContext(Query);
  if (q && !`${label} ${words} ${typeof help === "string" ? help : ""}`.toLowerCase().includes(q)) return null;
  return (
    <div className="pref-row">
      <div>
        <div className="pref-label">{label}</div>
        {help && <div className="set-help">{help}</div>}
      </div>
      <div className="pref-control">{children}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="pref-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const Switch = ({ label, on, onChange }: { label: string; on: boolean; onChange(v: boolean): void }) => (
  <button role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)} />
);

/** All settings in one place. Everything applies right away. */
export function SettingsView() {
  const p = usePrefs();
  const set = (c: Partial<Prefs>) => usePrefs.setState(c);
  const theme = useStore((s) => s.theme);
  const vault = useStore((s) => s.vault);
  const learn = useLearnSettings((s) => s.params);
  const remind = useReminderPrefs((s) => s.prefs);
  const [q, setQ] = useState("");
  const [version, setVersion] = useState("");
  const [dialog, setDialog] = useState<"learn" | "remind" | null>(null);
  const [backup, setBackup] = useState<Awaited<ReturnType<typeof api.backupInfo>> | null>(null);
  const [ipad, setIpad] = useState<string | null>(null);
  const [python, setPython] = useState<Awaited<ReturnType<typeof api.pythonInfo>> | null>(null);

  const guard = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      useStore.getState().notify(String(e));
    }
  };
  useEffect(() => {
    void guard(async () => setBackup(await api.backupInfo()));
    void guard(async () => setIpad(await api.ipadFolder()));
    void guard(async () => setPython(await api.pythonInfo()));
    void guard(async () => setVersion(await getVersion()));
    if (!useReminderPrefs.getState().loaded) void useReminderPrefs.getState().load();
  }, [vault]);

  const setPy = (path: string | null) =>
    guard(async () => {
      setPython(await api.pythonSet(path));
      useStore.getState().notify("Python gewechselt, Variablen wurden zurückgesetzt");
    });
  const pickPython = () =>
    guard(async () => {
      const f = await open({ title: "python3 auswählen", defaultPath: python?.path ?? undefined });
      if (typeof f === "string") await setPy(f);
    });
  const openTemplate = () =>
    guard(async () => {
      await ensureTemplates();
      if (useStore.getState().files.some((f) => f.path === TEMPLATE_DAILY)) useStore.getState().openFile(TEMPLATE_DAILY);
      else useStore.getState().notify(`„${TEMPLATE_DAILY}“ gibt es nicht`);
    });

  const times = [
    remind.dayBefore != null && `am Vortag ${remind.dayBefore} Uhr`,
    remind.morning != null && `am Tag selbst ${remind.morning} Uhr`,
    remind.minutesBefore != null && `${remind.minutesBefore} Min. vor Terminen`,
  ].filter(Boolean);
  const looksDefault = (Object.keys(DEFAULT_PREFS) as (keyof Prefs)[]).every((k) => String(p[k]) === String(DEFAULT_PREFS[k])) && theme === "system";

  return (
    <div className="view prefs">
      <ViewHeader title="Einstellungen" sub="Änderungen gelten sofort">
        <input className="view-input" autoCorrect="off" spellCheck={false} placeholder="Einstellung suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
      </ViewHeader>
      <Query.Provider value={q.trim().toLowerCase()}>

      <Section title="Darstellung">
        <Row label="Design">
          <Seg<Theme>
            label="Design"
            value={theme}
            options={[["system", "System"], ["light", "Hell"], ["dark", "Dunkel"]]}
            onChange={(t) => useStore.getState().setTheme(t)}
          />
        </Row>
        <Row label="Farbton" words="hintergrund papier kontrast mitternacht">
          <Seg label="Farbton" value={p.tone} options={[["neutral", "Neutral"], ["warm", "Warm"], ["kontrast", "Kontrastreich"]]} onChange={(tone) => set({ tone })} />
        </Row>
        <Row label="Akzentfarbe">
          {ACCENTS.map(([id, name]) => (
            <button key={id} className="swatch" data-accent={id} title={name} aria-label={name} aria-pressed={p.accent === id} onClick={() => set({ accent: id })} />
          ))}
        </Row>
        <Row label="Dichte" help="Abstände in Seitenleiste und Listen" words="kompakt luftig platz">
          <Seg label="Dichte" value={p.density} options={[["kompakt", "Kompakt"], ["normal", "Normal"], ["luftig", "Luftig"]]} onChange={(density) => set({ density })} />
        </Row>
        <Row label="Animationen" words="bewegung übergänge">
          <Switch label="Animationen" on={p.motion} onChange={(motion) => set({ motion })} />
        </Row>
        <Row label="Beim Start öffnen">
          <Seg label="Beim Start öffnen" value={p.start} options={[["tabs", "Letzte Tabs"], ["heute", "Tagesnotiz"], ["start", "Startseite"]]} onChange={(start) => set({ start })} />
        </Row>
      </Section>

      <Section title="Seitenleiste">
        {NAV.map(({ path, label, Icon }) => (
          <Row key={path} label={label} words="seitenleiste ausblenden anzeigen">
            <Icon size={15} className="text-[var(--fg-muted)]" />
            <Switch label={`${label} anzeigen`} on={!p.hidden.includes(path)} onChange={(on) => set({ hidden: on ? p.hidden.filter((h) => h !== path) : [...p.hidden, path] })} />
          </Row>
        ))}
      </Section>

      <Section title="Schreiben">
        <Row label="Schrift">
          <Seg label="Schrift" value={p.font} options={[["system", "Standard"], ["serif", "Serif"], ["rund", "Rund"], ["mono", "Mono"]]} onChange={(font) => set({ font })} />
        </Row>
        <Row label="Schriftgröße">
          <input type="range" aria-label="Schriftgröße" min={13} max={22} value={p.size} onChange={(e) => set({ size: Number(e.target.value) })} className="w-36 accent-[var(--accent)]" />
          <span className="pref-value">{p.size} px</span>
        </Row>
        <Row label="Textbreite">
          <Seg label="Textbreite" value={p.width} options={[["schmal", "Schmal"], ["normal", "Normal"], ["breit", "Breit"], ["voll", "Voll"]]} onChange={(width) => set({ width })} />
        </Row>
        <Row label="Zeilenabstand">
          <Seg label="Zeilenabstand" value={p.leading} options={[["eng", "Eng"], ["normal", "Normal"], ["weit", "Weit"]]} onChange={(leading) => set({ leading })} />
        </Row>
        {!q && <p className="pref-sample">Die Ableitung beschreibt, wie schnell sich eine Funktion an einer Stelle ändert. Anschaulich ist sie die Steigung der Tangente in diesem Punkt.</p>}
        <Row label="Rechtschreibprüfung" help="Unterstreicht Fehler in dem Absatz, in dem du gerade schreibst.">
          <Switch label="Rechtschreibprüfung" on={p.spellcheck} onChange={(spellcheck) => set({ spellcheck })} />
        </Row>
        <Row label="LaTeX-Kürzel" help={<>Macht beim Tippen aus <code>mk</code> eine Formel, aus <code>RR</code> ein ℝ, aus <code>@a</code> ein α …</>}>
          <Switch label="LaTeX-Kürzel" on={p.snippets} onChange={(snippets) => set({ snippets })} />
        </Row>
        <Row label="Eigene LaTeX-Befehle">
          <button className="btn-ghost" onClick={() => void guard(openMacroFile)}>Bearbeiten</button>
        </Row>
        <Row label="Vorlage für Tagesnotizen">
          <button className="btn-ghost" onClick={() => void openTemplate()}>Bearbeiten</button>
        </Row>
      </Section>

      <Section title="Lernen & Erinnerungen">
        <Row label="Karteikarten" help={`${Math.round(learn.retention * 100)} % Behaltensquote, ${learn.newPerDay} neue Karten pro Tag`}>
          <button className="btn-ghost" onClick={() => setDialog("learn")}>Ändern …</button>
        </Row>
        <Row label="Erinnerungen" help={times.length ? times.join(", ") : "Aus"}>
          <button className="btn-ghost" onClick={() => setDialog("remind")}>Ändern …</button>
        </Row>
      </Section>

      <Section title="Dateien">
        <Row label="Vault" help={vault && shortPath(vault)}>
          <button className="btn-ghost" onClick={() => void switchVault()}>Wechseln …</button>
        </Row>
        <Row
          label="Backup"
          help={backup && `${shortPath(backup.home)} · ${backup.names[0] ? `zuletzt ${backupDate(backup.names[0]).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}` : "noch keins"}`}
        >
          <button className="btn-ghost" onClick={() => useStore.getState().openFile("prism:backup")}>Öffnen</button>
        </Row>
        <Row label="iPad-Ordner" help={ipad ? shortPath(ipad) : "Noch nicht eingerichtet"}>
          <button className="btn-ghost" onClick={() => void guard(async () => (await chooseIpadFolder()) && setIpad(await api.ipadFolder()))}>Wählen …</button>
        </Row>
      </Section>

      <Section title="Python">
        <Row label="Python für Codeblöcke" help={python && (python.path ? `${shortPath(python.path)}${python.chosen ? "" : " (automatisch gefunden)"}` : "Kein Python gefunden")}>
          {python?.chosen && <button className="btn-ghost" onClick={() => void setPy(null)}>Automatisch</button>}
          <button className="btn-ghost" onClick={() => void pickPython()}>Wählen …</button>
        </Row>
      </Section>

      <Section title="Hilfe">
        <Row label="Tipps anzeigen" help="Kurze Hinweise, wenn du etwas zum ersten Mal öffnest, und der Tipp auf der Startseite">
          <Switch label="Tipps anzeigen" on={p.tips} onChange={(tips) => set({ tips })} />
        </Row>
        <Row label="Hinweise noch einmal zeigen" words="tipps zurücksetzen">
          <button className="btn-ghost" onClick={() => (resetTips(), useStore.getState().notify("Die Hinweise erscheinen wieder"))}>Zurücksetzen</button>
        </Row>
        <Row label="Funktionen und Tastenkürzel" words="hilfe anleitung shortcuts">
          <button className="btn-ghost" onClick={() => useStore.getState().openFile("prism:hilfe")}>Öffnen</button>
        </Row>
      </Section>
      </Query.Provider>

      {!q && <div className="about">
        <PrismMark size={34} />
        <div>
          <b>Prism</b>
          <div className="set-help">Version {version}</div>
        </div>
      </div>}

      {!q && !looksDefault && (
        <button
          className="btn-ghost"
          onClick={() => {
            set(DEFAULT_PREFS);
            useStore.getState().setTheme("system");
          }}
        >
          Alles auf dieser Seite auf Standard zurücksetzen, außer Lernen, Dateien und Python
        </button>
      )}
      {dialog === "learn" && <SettingsDialog onClose={() => setDialog(null)} />}
      {dialog === "remind" && <ReminderDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
