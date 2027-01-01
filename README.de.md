<div align="center">

<img src="docs/bilder/de/banner.webp" alt="Prism: Eine Markdown-Datei geht hinein, Notizen, Karteikarten, Aufgaben, PDFs, Python und Training kommen heraus">

<p>
<img src="https://img.shields.io/badge/macOS-App-6d5bd0?style=flat-square&labelColor=1b1a20" alt="macOS-App">
<img src="https://img.shields.io/badge/Speicher-reines_Markdown-5aa2ff?style=flat-square&labelColor=1b1a20" alt="Speicher: reines Markdown">
<img src="https://img.shields.io/badge/Konto-keins-f58bc0?style=flat-square&labelColor=1b1a20" alt="Kein Konto">
<img src="https://img.shields.io/badge/Sprachen-DE_·_EN-9d86ff?style=flat-square&labelColor=1b1a20" alt="Deutsch und Englisch">
<a href="LICENSE"><img src="https://img.shields.io/badge/Lizenz-MIT-a9dcff?style=flat-square&labelColor=1b1a20" alt="MIT-Lizenz"></a>
</p>

**Notizen, PDFs, Karteikarten, ausführbarer Code, Aufgaben und Training in einer Mac-App.**<br>
Alles, was du schreibst, ist eine normale `.md`-Datei in einem normalen Ordner.

[**Im Browser ausprobieren**](https://zellermaximilian.github.io/prism/) · [Herunterladen](#installieren) · [Deine Daten](#deine-daten-gehören-dir) · [English](README.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/de/app-dark.webp">
  <img src="docs/bilder/de/app-light.webp" alt="Eine Notiz mit Formeln und Python neben einem PDF mit Markierungen">
</picture>

## Eine Textdatei. Viele Ansichten.

Die meisten Apps sperren Karteikarten, Aufgaben und Trainingspläne in eigene Datenbanken. In Prism tippst du sie als Text, und die App macht daraus etwas Benutzbares. Links steht, was in der Datei steht, rechts, was Prism daraus macht.

### Am Regler ziehen, dem Plot zusehen

Python läuft in der Notiz. Ein `slider("n", 1, 15)`, und aus der Formel wird etwas zum Ausprobieren.

<img src="docs/bilder/de/python.webp" alt="Ein Python-Block in einer Notiz; der Regler verändert das Taylorpolynom im Plot">

### Eine Zeile ist eine Karteikarte

`Frage :: Antwort`, `Begriff ;; Definition` oder eine Lücke mit `{{…}}`. Prism plant die Wiederholungen mit FSRS, dem Verfahren aus Anki, und verteilt neue Karten so, dass bis zur Klausur alles sitzt.

<img src="docs/bilder/de/karteikarten.webp" alt="Karteikarten als Text in einer Notiz und die Abfrage in der App">

### Aufgaben mitten in der Notiz

Schreib irgendwo `- [ ]`, und es steht in einer gemeinsamen Liste. Tipp „Blatt 5 abgeben bis Freitag 14 Uhr“, und Prism erkennt den Termin und erinnert dich.

<img src="docs/bilder/de/aufgaben.webp" alt="Aufgaben mit Fristen in Markdown und die Aufgabenliste in der App">

### SQL üben, wo du es lernst

Leg oben in der Notiz Tabellen an und frag sie darunter ab. Nichts zu installieren, nichts kaputtzumachen: Jeder Lauf beginnt von vorn.

<img src="docs/bilder/de/sql.webp" alt="Eine SQL-Abfrage in einer Notiz mit Ergebnistabelle">

### Dein Trainingstagebuch ist eine Tabelle

Kraft, Laufen, Schwimmen, Radfahren. Bestleistungen, Wochenvolumen, Tempo und Ziele rechnet Prism aus normalen Markdown-Tabellen aus.

<img src="docs/bilder/de/training.webp" alt="Eine Trainingstabelle in Markdown und die Diagramme in der App">

## Und noch mehr

| | |
|---|---|
| **Lesen** | PDFs markieren, mit Link zurück zur Stelle zitieren, Mitschriften, die sich die Seite merken |
| **iPad** | PDF in OneDrive legen, mit dem Stift darauf schreiben, die Handschrift in der Suche finden |
| **Schreiben** | Live-Vorschau, LaTeX-Kürzel, Blöcke ziehen und einklappen wie in Notion, Slash-Menü, Vorlagen |
| **Verbinden** | `[[Links]]` mit Vorschau und Backlinks, ein Graph nach Ordnern, Tags oder Themen |
| **Zeichnen** | draw.io-Diagramme in der Notiz; Teile eines Bildes abdecken und dich abfragen lassen |
| **Finden** | `⌘K` durchsucht Notizen, PDFs und Handschrift und führt Befehle aus |
| **Aussehen** | Hell, dunkel und warm, sechs Akzentfarben, Oberfläche auf Deutsch und Englisch |

<img src="docs/bilder/de/app-graph.webp" alt="Der Graph aller Notizen, nach Ordnern gruppiert">

## Im Browser ausprobieren

**[Demo öffnen](https://zellermaximilian.github.io/prism/)**. Sie läuft mit erfundenen Notizen, ohne Installation. Schreiben, Karten lernen und den Regler bewegen geht. Sie startet auf Englisch, Deutsch wählst du unter *Settings → Appearance*. Beim Neuladen ist alles wieder wie vorher. Neuen Python- und SQL-Code und das Speichern auf der Festplatte gibt es nur in der App.

## Installieren

**[Prism herunterladen](https://github.com/ZellerMaximilian/prism/releases/latest)**, ab macOS 13.3, für Apple- und Intel-Chips. `Prism.dmg` öffnen und Prism in *Programme* ziehen.

Beim ersten Öffnen hält macOS die App auf, weil sie nicht von Apple geprüft ist. Geh zu *Systemeinstellungen → Datenschutz & Sicherheit* und klick unten auf *Dennoch öffnen*. Das ist nur einmal nötig.

Optional: `python3` für Python-Blöcke. Für draw.io-Diagramme musst du Prism selbst bauen.

### Selbst bauen

Du brauchst [Node](https://nodejs.org) ab Version 22, [Rust](https://rustup.rs) und die Xcode Command Line Tools (`xcode-select --install`). Für Diagramme vorher [draw.io](https://www.drawio.com) installieren.

```bash
git clone https://github.com/ZellerMaximilian/prism.git
cd prism
npm install
npm run tauri build -- --bundles app
```

Die App liegt danach in `src-tauri/target/release/bundle/macos/Prism.app`. `npm run demo` startet die Browser-Demo auf deinem Rechner.

## Deine Daten gehören dir

```
Prism/                          ← dein Ordner, wo du willst
├── Daily/2027-01-04.md
├── Uni/Analysis 2/
│   ├── Taylorreihen.md         ← Notizen, Karten, Aufgaben, Code: alles hier drin
│   └── Skript Taylorreihen.pdf    ← ändert Prism nie
├── Training/Kraft.md
└── .prism/prism.db             ← Markierungen, Lernstand, Suchindex
```

- **Auch ohne Prism lesbar.** Öffne den Ordner in Obsidian, VS Code oder einem Texteditor. Löschst du die App, sind deine Notizen noch da.
- **Was nicht in Markdown steht:** PDF-Markierungen, Lernstand und Klausurtermine liegen in einer kleinen SQLite-Datei neben den Notizen. Prism sichert einmal am Tag alles.
- **Kein Konto, keine Cloud, keine Telemetrie.** Für einen Verlauf oder eine Kopie woanders kannst du die Notizen in Git legen; `.prism` bleibt dabei draußen, weil sich laufende Datenbanken und Dateiabgleich nicht vertragen.

## Unter der Haube

| | |
|---|---|
| Oberfläche | React 19, TypeScript, CodeMirror 6, KaTeX, PDF.js |
| Backend | Tauri 2, Rust, SQLite mit Volltextsuche |
| Python | ein lokaler Prozess, Antworten als JSON-Zeilen |

- [Bedienung](docs/BEDIENUNG.md): alle Funktionen und Tastenkürzel
- [Technik](docs/TECHNIK.md): Architektur, Datenbank, Rezepte, bekannte Grenzen
- [Marke](docs/MARKE.md): Logo, Farben und Bilder
- [Claude-Skill](.claude/skills/prism-notiz/SKILL.md): damit schreibt Claude Notizen im Prism-Format

Tests: `npm test` für die Oberfläche, `cargo test` in `src-tauri` für das Backend.

## Über das Projekt

Prism habe ich für mein eigenes Studium gebaut, weil ich Notion, Obsidian, Anki und einen PDF-Reader in einem Fenster haben wollte, ohne meine Notizen aus der Hand zu geben. Es ist ein persönliches Projekt mit Ecken und Kanten. Ideen und Fehlermeldungen gern als [Issue](https://github.com/ZellerMaximilian/prism/issues).

[MIT](LICENSE). draw.io ist nicht enthalten; sein Zeichencode wird beim Installieren aus der App auf deinem Mac kopiert und hat eigene [Bedingungen](public/drawio/LICENSE).
