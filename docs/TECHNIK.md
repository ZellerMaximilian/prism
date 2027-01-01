# Prism – Technik

Wie Prism aufgebaut ist und wo was passiert. Wie man es bedient, steht in der [Bedienung](BEDIENUNG.md).

## Überblick

Tauri-2-App für den Mac. Zwei Hälften, die über Befehle (`invoke`) miteinander reden:

```
Oberfläche (src/)                        Backend (src-tauri/src/)
React 19 · TypeScript · Vite             Rust
CodeMirror 6 · KaTeX · PDF.js            rusqlite (SQLite + FTS5)
zustand · Tailwind 4
        │                                        │
        └── src/lib/api.ts ── invoke() ──► lib.rs ├─► Vault-Ordner (.md, .pdf, Bilder)
                                                  ├─► <Vault>/.prism/prism.db
                              python.rs ◄─────────┴─► python3-Prozess (kernel.py)
```

**Grundregel:** Das Backend kann nur Dateien und Datenbank. Alles Inhaltliche (Karten, Aufgaben, Tags, Workouts, Lernplanung, Graph) berechnet die Oberfläche aus dem Text der Notizen.

**Leitregeln**, damit es ein Programm bleibt:

1. Inhalt steht im Markdown. In die Datenbank kommt nur, was berechnet oder klein und unersetzlich ist.
2. Vorhandene Bausteine erweitern statt parallele bauen: Code-Zellen, Karten, Annotationen, Ansichten.
3. Keine versteckten Zustände. Was man sieht, ergibt sich aus dem Text.

## Wo liegt was?

| Was | Wo | Wiederherstellbar? |
|---|---|---|
| Notizen, Aufgaben, Workouts, Kartentexte, Icons | `.md`-Dateien im Vault (`~/Prism`) | Original |
| PDFs | im Vault, Prism ändert sie nie; für das iPad im OneDrive-Ordner (siehe unten) | Original |
| PDF-Markierungen, Lernstand, Klausuren, Einstellungen | `.prism/prism.db` | **nein – gehört ins Backup** |
| Frühere Versionen der Notizen | `.prism/history.db` | nein, nicht im Backup (dort liegen die Notizen selbst) |
| Backups | `Prism-Backups/<Vault>/` neben dem Vault oder gewählter Ordner | – |
| Suchindex, Links | `.prism/prism.db` | ja, aus den Dateien |
| Offene Tabs, Theme, Darstellung (`prism.prefs`), PDF-Position, eingeklappte Blöcke | `localStorage` der App | unwichtig |
| Vault-Pfad, Python-Pfad | `~/Library/Application Support/app.prism.notes/settings.json` | ja |

## Datenbank

Schema: `SCHEMA` in `lib.rs`. Läuft im WAL-Modus, darum liegen `prism.db-wal` und `-shm` daneben.

| Tabelle | Inhalt |
|---|---|
| `notes(path, key, title, mtime)` | eine Zeile pro Notiz; `key` = Dateiname klein, ohne `.md` |
| `links(src, dst, ctx)` | `[[Links]]`; `src` = Pfad, `dst` = `key` des Ziels, `ctx` = Textzeile |
| `fts(path, title, body)` | Volltext der Notizen; `body` ist auch die Quelle für `all_notes` |
| `pdf_index(path, mtime)`, `pdf_fts(path, page, body)` | Volltext der PDFs, seitenweise |
| `ink(id, sig, body)` | erkannte Handschrift je Stiftnotiz, Volltext; `sig` beschreibt die Striche, geänderte werden neu gelesen. Wiederherstellbar |
| `annotations(id, pdf, page, kind, color, rects, text, comment, created)` | PDF-Markierungen; `rects` = JSON, Koordinaten 0–1 relativ zur Seite |
| `srs(id, data)` | Lernstand je Karte (JSON, Typ `SrsState`) |
| `srs_log(ts, id, grade)` | jede einzelne Bewertung |
| `cells(path, data)` | gespeicherte Ausgaben der Python-Zellen |
| `kv(key, value)` | `srs-params`, `exams`, `reminder-prefs`, `reminders-sent`, `ipad-folder`, `backup-folder`, `training-goals`, `favorites` |
| `hist.versions(id, path, ts, saved, body)` | frühere Notiztexte, in der angehängten Datei `history.db`; `ts` = Stand des Textes, `saved` = wann aufgehoben |

**Schlüssel:** Notizen und PDFs werden über ihren **Pfad** erkannt, Karten über einen **Hash der Frage** (`hashId`, bei Lückentext ganze Zeile plus Lückennummer). Wer die Frage ändert, setzt den Lernstand dieser Karte zurück.

## Datenfluss

**Speichern:** Tippen → 500 ms Pause → `write_note` schreibt die Datei und indiziert sie → `store.bump()` erhöht `revision` → `refreshVaultData()` liest alle Notizen neu → alle Ansichten aktualisieren sich.

**Start:** `get_vault` → Datenbank öffnen → `reindex` (nur Dateien mit geänderter `mtime`) → Dateibaum → Tabs wiederherstellen → PDFs im Hintergrund indizieren.

**Notiz aus einer Ansicht heraus ändern** (Aufgabe abhaken, Termin, Icon): Ist sie offen, über den Editor (`editor/registry.ts`), damit Rückgängig geht, sonst direkt in der Datei. Helfer: `lib/noteEdit.ts`.

**Umbenennen/Verschieben:** immer über `moveFile` (`lib/fileActions.ts`), nie `api.movePath` direkt. Ablauf: offene Editoren speichern → `move_path` verschiebt, zieht alles nach Pfad Gespeicherte um und schreibt Links neu (`links.rs`) → Änderungen in offene Editoren übernehmen (`fromFile`) → Karten-IDs und Klausuren nachziehen. `Targets::find` in `links.rs` muss dasselbe finden wie `resolveTarget` in `store.ts`. Eine neue Tabelle mit Pfaden gehört in die Liste in `move_in`.

**Backup:** `backup_run` legt erst einen `.tmp-…`-Ordner an (Datenbank per `VACUUM INTO`, danach `quick_check`) und benennt ihn am Ende um; was einen Datumsnamen hat, ist also vollständig. `backup_restore` sichert zuerst den jetzigen Stand.

## Module

| Ordner/Datei | Aufgabe |
|---|---|
| `src/store.ts` | Zustand: Vault, Dateibaum, Tabs und Hälften, Toasts |
| `src/lib/vaultData.ts` | liest aus allen Notizen Karten, Aufgaben, Tags, Icons (`parseNote`) |
| `src/lib/frontmatter.ts`, `icons.ts` | Icon einer Notiz = `icon: 📘` im Frontmatter |
| `src/lib/i18n.ts`, `en.ts` | Deutsch und Englisch. Gespeichert pro Mac in `prism.lang`, der Wechsel lädt das Fenster neu. Fehlermeldungen aus Rust sind deutsch und werden mit `txErr` übersetzt |
| `src/lib/prefs.ts`, `src/views/Settings.tsx` | Einstellungen; Aussehen geht über CSS-Variablen und `data-accent` (`applyPrefs`) |
| `src/lib/deadlines.ts`, `reminderService.ts` | Datum aus Deutsch oder Englisch lesen (je nach Sprache); alle 30 s Erinnerungen prüfen |
| `src/lib/graphGroups.ts` | Graph-Gruppen: Ordner, Tags, Themen (Modularität) |
| `src/editor/` | `NoteEditor` (Aufbau), `livePreview` (Darstellung), `outline` (Einrücken/Einklappen), `cells` (ausführbares Python und SQL), `codeBlocks` (Sprachleiste, OCL, was ausführbar ist: `cellLang`), `lecture` (Seitenmarken beim Mitschreiben), `completions` (`[[` und `/`), `tableWidget` |
| `src/pdf/` | `PdfView` (Anzeige), `annStore` (Markierungen), `pdfCache` (Indizierung) |
| `src-tauri/src/links.rs` | Links beim Umbenennen anpassen |
| `src-tauri/src/backup.rs`, `src/lib/backup.ts` | frühere Versionen, tägliches Backup |
| `src/lib/ipad.ts`, `src-tauri/src/ipad.rs` | iPad-Anbindung |
| `src/learn/` | `fsrs.ts` (FSRS-5), `srsStore.ts` (Warteschlange), `settings.ts` (Klausuren) |
| `src/lib/callouts.ts` | Merkkästen `> [!art]`: Arten und Namen in beiden Sprachen; gezeichnet in `livePreview` und `miniMarkdown` |
| `src/lib/print.ts` | Notiz als weiße Seite (`#print`) fürs Druckfenster. `@page` steht in `styles.css` außerhalb von `@media print`, sonst setzt WebKit oben auf jeder Seite zusätzlichen Platz |
| `src/lib/anki.ts`, `ankiFiles.ts` | Karten als Anki-Text schreiben und lesen; die Dateidialoge öffnet Rust (`export_text`, `import_text`) |
| `src/lib/favorites.ts`, `src/views/Calendar.tsx` | Favoriten; Monatsansicht ohne eigene Daten |
| `src/lib/occlusion.ts`, `components/OcclusionDialog.tsx` | Abdeck-Karten: Format im Link, Zeichnen |
| `src/lib/lecture.ts` | Vorlesungsmodus: welches PDF, welche Notiz, welche Seite |
| `src/lib/subjects.ts`, `views/Subject.tsx` | Fächer = Ordner; Fach-Seite ohne eigene Daten |
| `src/lib/help.ts` | alle Tipps und Tastenkürzel an einer Stelle: Hilfe-Seite, Tipp des Tages, einmalige Hinweise (`when`) |
| `src/components/Tooltip.tsx` | eigene Tooltips für jedes Element mit `title`; Kürzel in Klammern werden als Taste gezeigt |
| `src/lib/prefs.ts` | Aussehen und Verhalten pro Mac; wirkt über `data-…` und CSS-Variablen an `<html>` |
| `src/training/` | `tables` findet Tabellen (mit Spalte „Datum“: ein Eintrag pro Tag, `dated`), `workouts` liest Kraft, `cardio` Ausdauer, `intervals` Serien, `body` Gewicht und Schlaf, `plan` den Wochenplan, `goals` die Wochenziele. `save` schreibt in die Tagesnotiz, `log` in Jahresnotizen unter `Training/`. Ansichten: `views/Training.tsx`, `views/training/` |
| `src/lib/chart.ts`, `src/components/charts.tsx` | alle Diagramme: Achsen, Tage und Serien rechnen, dann zeichnen (Balken, Kalender, Linie). Balken und gefüllte Flächen beginnen immer bei 0, pro Tag gibt es einen Punkt |
| `demo/` | Demo-Vault (`vault`, englisch `vault-en`) und ein Ersatz fürs Backend im Browser (`npm run demo`) |
| `src/lib/drawio.ts`, `public/drawio/` | `.drawio` als Bild: siehe unten |
| `src/views/` | Ansichten als Tabs mit Pfad `prism:<name>`, Register in `index.tsx` |
| `src-tauri/src/sql.rs` | SQL-Zellen: jeder Lauf mit leerer Datenbank im Speicher, Blöcke darüber zuerst; kein Dateizugriff, Abbruch nach 10 s |
| `src-tauri/src/ocr.rs`, `src/pdf/ink.ts` | Handschrift lesen mit Vision (macOS, offline) |
| `src-tauri/src/python.rs`, `kernel.py` | ein Python-Prozess, JSON-Zeilen über stdin/stdout, Antworten als Event `py` |

## iPad über OneDrive

- „Aufs iPad legen“ (`ipad_add`) kopiert das PDF in den OneDrive-Ordner, prüft die Kopie und ersetzt das Original durch einen **Symlink** dorthin. Der Pfad im Vault bleibt gleich, darum bleiben Markierungen, Links und Suche erhalten.
- „Vom iPad zurückholen“ (`ipad_remove`) macht daraus wieder eine normale Datei; die OneDrive-Kopie kommt in den Papierkorb. Löscht man ein solches PDF in Prism, wird auch die OneDrive-Kopie gelöscht (Papierkorb).
- Alle 20 s verlinkt `ipad_adopt` neue PDFs aus dem OneDrive-Ordner in den Vault (im gleichnamigen Unterordner, sonst unter `iPad/`).
- Ein offenes PDF prüft alle 2 s seine `mtime` und lädt neu, sobald sie sich beruhigt hat. Stift und Textmarker sind normale PDF-Annotationen, pdf.js zeichnet sie mit.
- **Markierungen einlesen** (`src/pdf/ipadAnns.ts`, beim Öffnen und nach jeder Änderung): landen als normale Zeilen in `annotations` mit `id` = `ipad-…`. Die OneDrive-App speichert jeden Strich als `Stamp`/`Line` ohne Textbezug. Darum gilt: flacher Strich auf oder unter einer Textzeile = `highlight`/`underline` mit Text (Zeilen, die innerhalb von 12 s markiert wurden, gehören zusammen), alles andere wird nach Nähe zu Stiftnotizen (`area`) gruppiert. Echte PDF-Highlights anderer Apps werden direkt übernommen.
- Wiedererkannt wird eine Markierung an Seite und Lage, so bleiben `id`, Links und Karten gültig. Auf dem iPad gelöschte verschwinden, außer sie haben einen Kommentar oder sind in einer Notiz verlinkt.
- **Nur das iPad schreibt in PDFs.** Prism-Markierungen stehen in `prism.db` und sind auf dem iPad nicht zu sehen.

## draw.io

- Gezeichnet wird mit dem Originalcode von draw.io. Der Code ist Apache 2.0, Icons und Stencils haben eigene Bedingungen. Darum liegt er nicht im Repository: `scripts/assets.mjs` kopiert drei Dateien aus der installierten App (geprüft mit 32.8.8). Läuft nach `npm install`, nach einem draw.io-Update von Hand mit `npm run assets`. Fehlen die Dateien, sagt Prism das statt eines Diagramms.
- `render.html` läuft in einem iframe mit `sandbox="allow-scripts"` und ohne Netz. Es bekommt XML per `postMessage` und liefert ein SVG, das als `<img>` angezeigt wird. Es startet erst beim ersten Diagramm und wird nach 90 s ohne Arbeit entfernt.
- Angezeigte Diagramme prüfen alle 2,5 s die `mtime` (`watchDiagram`). Formeln (MathJax) und Bilder aus dem Internet werden nicht gezeichnet.

## Rezepte

- **Neuer Text in der Oberfläche:** deutsch in den Code, `tx("Speichern")` oder mit Werten ``tx`Woche ab ${x}` ``, dann die englische Fassung in `lib/en.ts` (Schlüssel `Woche ab {0}`). Zahl mit Wort: `count(n, "Karte", "Karten")`. `npm test` meldet fehlende und überflüssige Einträge.
- **Datum und Zahlen:** `LOCALE` statt `"de-DE"`, `comma()` für Dezimalzahlen.
- **Datei, die Prism selbst anlegt:** Pfad mit `ownFile` bilden. Es nimmt eine vorhandene Datei in beiden Sprachen („Aufgaben.md“ oder „Tasks.md“) und legt sonst eine in der gewählten an.
- **Tabellenspalten:** Prism liest deutsche und englische Köpfe, egal welche Sprache eingestellt ist (`training/`).
- **Neuer Tipp:** Eintrag in `GUIDES` (`lib/help.ts`). Mit `when` erscheint er einmal, wenn die Ansicht zum ersten Mal offen ist.
- **Logo ändern:** `src-tauri/app-icon.svg` (App) und `public/prism-mark.svg` (in der Oberfläche), dann `npx tauri icon src-tauri/app-icon.svg`.
- **Neue Ansicht:** Komponente in `src/views/`, dann in `index.tsx` bei `ViewHost` und `viewMeta` eintragen.
- **Neuer Backend-Befehl:** `#[tauri::command]` in `lib.rs`, in `generate_handler!` eintragen, Wrapper in `api.ts`.
- **Neue Einstellung pro Mac** (Aussehen, Verhalten): Feld in `Prefs` mit Standardwert, Zeile in `Settings.tsx`, lesen mit `usePrefs` oder `prefs()`.
- **Rechtschreibprüfung:** WebKit prüft nur, wenn `WebContinuousSpellCheckingEnabled` und `NSAllowContinuousSpellChecking` an sind. `run()` setzt beide nur für Prism; der Schalter steuert das Attribut `spellcheck`.
- **Neue Einstellung pro Vault:** `kvGet`/`kvSet`, keine neue Tabelle nötig.
- **Tauri-Plugin:** erst `cargo add`, dann die Berechtigung in `capabilities/default.json`. Andersherum bricht der Build ab (Exit 101).

## Entwickeln und testen

```bash
npm test                       # Karten, Aufgaben, Training, Diagramme, Übersetzung (tests/; *.en.test.ts läuft auf Englisch)
(cd src-tauri && cargo test)   # Links, Versionen, Backup, SQL
npm run demo                   # Oberfläche im Browser mit erfundenen Daten
npm run tauri dev
npm run tauri build
```

Testen ohne den echten Vault: eigene Kennung, damit die Test-App nicht mit dem laufenden Prism verwechselt wird, und `PRISM_VAULT`, damit `settings.json` unberührt bleibt.

```bash
npx tauri build --debug --bundles app --config '{"identifier":"app.prism.test","productName":"PrismTest"}'
open --env PRISM_VAULT=/pfad/zum/TestVault src-tauri/target/debug/bundle/macos/PrismTest.app
```

## Bekannte Grenzen

- **Einträge aus Tabellen mit „Datum“** bearbeitet man in der Notiz, nicht im Formular.
- **Handschrift:** Formeln und Skizzen erkennt macOS kaum. Gelesen wird beim Öffnen oder Indizieren des PDFs.
- **Abdeck-Karten** hängen an der Lage des Rechtecks: verschobene Abdeckung = neue Karte.
- **Notizen werden nicht überwacht:** Fremde Änderungen liest Prism, wenn das Fenster wieder aktiv wird (`App.tsx`, `onFocus`). Ist die Notiz gerade offen, kann Prism die fremde Änderung überschreiben.
- **iPad-PDF auf dem iPad umbenannt oder verschoben:** Der alte Eintrag zeigt ins Leere, die Datei taucht als neu auf, ohne Prism-Markierungen.
- **PDF verschieben nur in Prism:** Im Finder verschoben oder umbenannt verliert es seine Markierungen.
- **Im Finder umbenannt:** Links, Versionen und Markierungen ziehen nur beim Umbenennen in Prism mit. Frühere Versionen und Backups enthalten die alten Linknamen.
- **Gleiche Dateinamen** in verschiedenen Ordnern teilen sich Backlinks.
- **`prism.db` nicht in einen Cloud-Ordner legen:** SQLite mit WAL und Dateisync vertragen sich nicht.

## Veröffentlichen

- **Demo:** Jeder Push auf `main` baut `npm run demo:build` und stellt es auf <https://zellermaximilian.github.io/prism/> (`.github/workflows/demo.yml`). Einmal nötig: *Settings → Pages → Source: GitHub Actions*. Nicht vom eigenen Mac hochladen: dort liegt der draw.io-Code in `public/`, der nicht weitergegeben werden soll.
- **Download:** `version` in `src-tauri/tauri.conf.json` (und `package.json`, `Cargo.toml`) erhöhen, committen, dann `git tag v0.2.0` und `git push origin v0.2.0`. `release.yml` baut für Apple- und Intel-Chips und legt einen Entwurf an. Öffentlich wird er erst, wenn du ihn auf GitHub veröffentlichst. Der Text kommt aus `.github/release-notes.md`.
- **Signatur:** nur „ad hoc“ (`signingIdentity: "-"`), ohne Apple-Entwicklerkonto. Darum fragt macOS beim ersten Öffnen nach.
- **Content Security Policy:** steht in `vite.config.ts` und kommt beim Bauen in die `index.html`, damit HTML aus Notizen oder Python keine Skripte starten kann. Lädt etwas nur in der gebauten App nicht, zuerst dort nachsehen.
