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
import { LangSwitch } from "../components/LangSwitch";
import { ensureTemplates, dailyTemplatePath } from "../lib/templates";
import { useLearnSettings } from "../learn/settings";
import { openMacroFile } from "../editor/mathMacros";
import { switchVault } from "../components/Sidebar";
import { Theme, useStore } from "../store";
import { ViewHeader } from "./common";
import { SettingsDialog } from "./LearnSettings";
import { ReminderDialog } from "./Tasks";
import { LOCALE, tx, txErr } from "../lib/i18n";

const ACCENTS: [Prefs["accent"], string][] = [
  ["violett", tx("Violett")],
  ["blau", tx("Blau")],
  ["gruen", tx("Grün")],
  ["orange", "Orange"],
  ["rosa", tx("Rosa")],
  ["grau", tx("Grau")],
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
      useStore.getState().notify(txErr(e));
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
      useStore.getState().notify(tx("Python gewechselt, Variablen wurden zurückgesetzt"));
    });
  const pickPython = () =>
    guard(async () => {
      const f = await open({ title: tx("python3 auswählen"), defaultPath: python?.path ?? undefined });
      if (typeof f === "string") await setPy(f);
    });
  const openTemplate = () =>
    guard(async () => {
      await ensureTemplates();
      const path = dailyTemplatePath();
      if (useStore.getState().files.some((f) => f.path === path)) useStore.getState().openFile(path);
      else useStore.getState().notify(tx`„${path}“ gibt es nicht`);
    });

  const times = [
    remind.dayBefore != null && tx`am Vortag ${remind.dayBefore} Uhr`,
    remind.morning != null && tx`am Tag selbst ${remind.morning} Uhr`,
    remind.minutesBefore != null && tx`${remind.minutesBefore} Min. vor Terminen`,
  ].filter(Boolean);
  const looksDefault = (Object.keys(DEFAULT_PREFS) as (keyof Prefs)[]).every((k) => String(p[k]) === String(DEFAULT_PREFS[k])) && theme === "system";

  return (
    <div className="view prefs">
      <ViewHeader title={tx("Einstellungen")} sub={tx("Änderungen gelten sofort")}>
        <input className="view-input" autoCorrect="off" spellCheck={false} placeholder={tx("Einstellung suchen …")} value={q} onChange={(e) => setQ(e.target.value)} />
      </ViewHeader>
      <Query.Provider value={q.trim().toLowerCase()}>

      <Section title={tx("Darstellung")}>
        <Row label={tx("Sprache")} words={tx("sprache language englisch deutsch english german")}>
          <LangSwitch />
        </Row>
        <Row label={tx("Design")}>
          <Seg<Theme>
            label={tx("Design")}
            value={theme}
            options={[["system", "System"], ["light", tx("Hell")], ["dark", tx("Dunkel")]]}
            onChange={(t) => useStore.getState().setTheme(t)}
          />
        </Row>
        <Row label={tx("Farbton")} words={tx("hintergrund papier kontrast mitternacht")}>
          <Seg label={tx("Farbton")} value={p.tone} options={[["neutral", "Neutral"], ["warm", "Warm"], ["kontrast", tx("Kontrastreich")]]} onChange={(tone) => set({ tone })} />
        </Row>
        <Row label={tx("Akzentfarbe")}>
          {ACCENTS.map(([id, name]) => (
            <button key={id} className="swatch" data-accent={id} title={name} aria-label={name} aria-pressed={p.accent === id} onClick={() => set({ accent: id })} />
          ))}
        </Row>
        <Row label={tx("Dichte")} help={tx("Abstände in Seitenleiste und Listen")} words={tx("kompakt luftig platz")}>
          <Seg label={tx("Dichte")} value={p.density} options={[["kompakt", tx("Kompakt")], ["normal", "Normal"], ["luftig", tx("Luftig")]]} onChange={(density) => set({ density })} />
        </Row>
        <Row label={tx("Animationen")} words={tx("bewegung übergänge")}>
          <Switch label={tx("Animationen")} on={p.motion} onChange={(motion) => set({ motion })} />
        </Row>
        <Row label={tx("Beim Start öffnen")}>
          <Seg label={tx("Beim Start öffnen")} value={p.start} options={[["tabs", tx("Letzte Tabs")], ["heute", tx("Tagesnotiz")], ["start", tx("Startseite")]]} onChange={(start) => set({ start })} />
        </Row>
      </Section>

      <Section title={tx("Seitenleiste")}>
        {NAV.map(({ path, label, Icon }) => (
          <Row key={path} label={label} words={tx("seitenleiste ausblenden anzeigen")}>
            <Icon size={15} className="text-[var(--fg-muted)]" />
            <Switch label={tx`${label} anzeigen`} on={!p.hidden.includes(path)} onChange={(on) => set({ hidden: on ? p.hidden.filter((h) => h !== path) : [...p.hidden, path] })} />
          </Row>
        ))}
      </Section>

      <Section title={tx("Schreiben")}>
        <Row label={tx("Schrift")}>
          <Seg label={tx("Schrift")} value={p.font} options={[["system", tx("Standard")], ["serif", "Serif"], ["rund", tx("Rund")], ["mono", "Mono"]]} onChange={(font) => set({ font })} />
        </Row>
        <Row label={tx("Schriftgröße")}>
          <input type="range" aria-label={tx("Schriftgröße")} min={13} max={22} value={p.size} onChange={(e) => set({ size: Number(e.target.value) })} className="w-36 accent-[var(--accent)]" />
          <span className="pref-value">{p.size} px</span>
        </Row>
        <Row label={tx("Textbreite")}>
          <Seg label={tx("Textbreite")} value={p.width} options={[["schmal", tx("Schmal")], ["normal", "Normal"], ["breit", tx("Breit")], ["voll", tx("Voll")]]} onChange={(width) => set({ width })} />
        </Row>
        <Row label={tx("Zeilenabstand")}>
          <Seg label={tx("Zeilenabstand")} value={p.leading} options={[["eng", tx("Eng")], ["normal", "Normal"], ["weit", tx("Weit")]]} onChange={(leading) => set({ leading })} />
        </Row>
        {!q && <p className="pref-sample">{tx("Die Ableitung beschreibt, wie schnell sich eine Funktion an einer Stelle ändert. Anschaulich ist sie die Steigung der Tangente in diesem Punkt.")}</p>}
        <Row label={tx("Rechtschreibprüfung")} help={tx("Unterstreicht Fehler in dem Absatz, in dem du gerade schreibst.")}>
          <Switch label={tx("Rechtschreibprüfung")} on={p.spellcheck} onChange={(spellcheck) => set({ spellcheck })} />
        </Row>
        <Row label={tx("LaTeX-Kürzel")} help={<>{tx("Macht beim Tippen aus")} <code>mk</code> {tx("eine Formel, aus")} <code>RR</code> {tx("ein ℝ, aus")} <code>@a</code> {tx("ein α …")}</>}>
          <Switch label={tx("LaTeX-Kürzel")} on={p.snippets} onChange={(snippets) => set({ snippets })} />
        </Row>
        <Row label={tx("Eigene LaTeX-Befehle")}>
          <button className="btn-ghost" onClick={() => void guard(openMacroFile)}>{tx("Bearbeiten")}</button>
        </Row>
        <Row label={tx("Vorlage für Tagesnotizen")}>
          <button className="btn-ghost" onClick={() => void openTemplate()}>{tx("Bearbeiten")}</button>
        </Row>
      </Section>

      <Section title={tx("Lernen & Erinnerungen")}>
        <Row label={tx("Karteikarten")} help={tx`${Math.round(learn.retention * 100)} % Behaltensquote, ${learn.newPerDay} neue Karten pro Tag`}>
          <button className="btn-ghost" onClick={() => setDialog("learn")}>{tx("Ändern …")}</button>
        </Row>
        <Row label={tx("Erinnerungen")} help={times.length ? times.join(", ") : tx("Aus")}>
          <button className="btn-ghost" onClick={() => setDialog("remind")}>{tx("Ändern …")}</button>
        </Row>
      </Section>

      <Section title={tx("Dateien")}>
        <Row label={tx("Vault")} help={vault && shortPath(vault)}>
          <button className="btn-ghost" onClick={() => void switchVault()}>{tx("Wechseln …")}</button>
        </Row>
        <Row
          label="Backup"
          help={backup && `${shortPath(backup.home)} · ${backup.names[0] ? tx`zuletzt ${backupDate(backup.names[0]).toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short" })}` : tx("noch keins")}`}
        >
          <button className="btn-ghost" onClick={() => useStore.getState().openFile("prism:backup")}>{tx("Öffnen")}</button>
        </Row>
        <Row label={tx("iPad-Ordner")} help={ipad ? shortPath(ipad) : tx("Noch nicht eingerichtet")}>
          <button className="btn-ghost" onClick={() => void guard(async () => (await chooseIpadFolder()) && setIpad(await api.ipadFolder()))}>{tx("Wählen …")}</button>
        </Row>
      </Section>

      <Section title="Python">
        <Row label={tx("Python für Codeblöcke")} help={python && (python.path ? `${shortPath(python.path)}${python.chosen ? "" : tx(" (automatisch gefunden)")}` : tx("Kein Python gefunden"))}>
          {python?.chosen && <button className="btn-ghost" onClick={() => void setPy(null)}>{tx("Automatisch")}</button>}
          <button className="btn-ghost" onClick={() => void pickPython()}>{tx("Wählen …")}</button>
        </Row>
      </Section>

      <Section title={tx("Hilfe")}>
        <Row label={tx("Tipps anzeigen")} help={tx("Kurze Hinweise, wenn du etwas zum ersten Mal öffnest, und der Tipp auf der Startseite")}>
          <Switch label={tx("Tipps anzeigen")} on={p.tips} onChange={(tips) => set({ tips })} />
        </Row>
        <Row label={tx("Hinweise noch einmal zeigen")} words={tx("tipps zurücksetzen")}>
          <button className="btn-ghost" onClick={() => (resetTips(), useStore.getState().notify(tx("Die Hinweise erscheinen wieder")))}>{tx("Zurücksetzen")}</button>
        </Row>
        <Row label={tx("Funktionen und Tastenkürzel")} words={tx("hilfe anleitung shortcuts")}>
          <button className="btn-ghost" onClick={() => useStore.getState().openFile("prism:hilfe")}>{tx("Öffnen")}</button>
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
          {tx("Alles auf dieser Seite auf Standard zurücksetzen, außer Lernen, Dateien und Python")}
        </button>
      )}
      {dialog === "learn" && <SettingsDialog onClose={() => setDialog(null)} />}
      {dialog === "remind" && <ReminderDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
