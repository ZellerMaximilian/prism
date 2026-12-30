<div align="center">
  <img src="public/prism-mark.svg" width="88" alt="">
  <h1>Prism</h1>
  <p><b>Notizen, PDFs, Karteikarten und Training in einer Mac-App.</b><br>
  Alles liegt als normales Markdown in einem Ordner auf deinem Mac.</p>
</div>

> **In English:** Prism is a personal macOS app that combines Markdown notes with LaTeX, PDF annotation, spaced repetition, runnable Python and SQL cells and a training log. Built with Tauri 2, Rust, React and TypeScript. The interface is in German.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/notiz-pdf-dunkel.png">
  <img src="docs/bilder/notiz-pdf-hell.png" alt="Eine Notiz mit Formeln neben einem PDF mit Markierungen">
</picture>

## Was es kann

- **Schreiben**: Markdown mit Live-Vorschau, LaTeX, Einrücken und Verschieben wie in Notion, `[[Links]]` mit Backlinks und Graph
- **PDFs**: markieren, kommentieren, zitieren, beim Lesen mitschreiben. Der Link in der Notiz führt zurück zur Stelle. Stift-Notizen vom iPad kommen über einen OneDrive-Ordner dazu.
- **Lernen**: `Frage :: Antwort` in der Notiz ist eine Karteikarte. Wiederholt wird mit FSRS, bis zur Klausur verteilt.
- **Rechnen**: Python und SQL laufen direkt in der Notiz, mit Plots, Tabellen und Schiebereglern
- **Alltag**: Aufgaben mit Fristen in normalem Deutsch („bis Freitag 14 Uhr“), Erinnerungen, Tagesnotizen
- **Training**: Kraft und Ausdauer als Tabelle eintragen, Verlauf, Bestleistungen und Wochenziele ansehen

| | |
|---|---|
| ![Python-Block mit Regler und Plot](docs/bilder/python.png) | ![Lernübersicht mit Klausur, Stapeln und Aktivität](docs/bilder/lernen.png) |
| ![Trainingsübersicht mit Wochenplan und Volumen](docs/bilder/training.png) | ![Graph der verlinkten Notizen](docs/bilder/graph.png) |

## Ausprobieren

Im Browser mit erfundenen Daten, nur mit [Node](https://nodejs.org) ab Version 22:

```bash
npm install
npm run demo
```

Dann <http://localhost:1430> öffnen. Python, SQL und das Speichern auf der Festplatte gibt es nur in der App.

## Installieren

Eine fertige App zum Herunterladen gibt es noch nicht. Zum Bauen brauchst du macOS, Node, [Rust](https://rustup.rs) und die Xcode Command Line Tools (`xcode-select --install`).

```bash
npm install
npm run tauri build -- --bundles app
```

Die App liegt danach in `src-tauri/target/release/bundle/macos/Prism.app`.

Optional: `python3` für Python-Blöcke und [draw.io](https://www.drawio.com) für Diagramme. draw.io muss vor `npm install` installiert sein (oder danach `npm run assets` ausführen).

## Deine Daten

- Notizen sind `.md`-Dateien, die auch Obsidian und jeder Texteditor öffnen. PDFs ändert Prism nie.
- Markierungen, Lernstand und Suchindex liegen daneben in `.prism/prism.db`. Ein Backup läuft einmal am Tag.
- Es gibt keine Konten, keine Cloud und keine Telemetrie.

## Aufbau

```
Oberfläche   React 19 · TypeScript · CodeMirror 6 · KaTeX · PDF.js     src/
Backend      Tauri 2 · Rust · SQLite mit Volltextsuche                 src-tauri/
Python       ein lokaler Prozess, Antworten als JSON-Zeilen            src-tauri/src/kernel.py
```

- [Bedienung](docs/BEDIENUNG.md): alle Funktionen und Tastenkürzel
- [Technik](docs/TECHNIK.md): Architektur, Datenbank, Rezepte, bekannte Grenzen
- [Claude-Skill](.claude/skills/prism-notiz/SKILL.md): damit schreibt Claude Zusammenfassungen im Prism-Format

Tests: `npm test` für die Oberfläche, `cargo test` in `src-tauri` für das Backend.

## Lizenz

[MIT](LICENSE). draw.io ist nicht enthalten; sein Zeichencode wird beim Installieren aus der App auf deinem Mac kopiert und hat eigene [Bedingungen](public/drawio/LICENSE).
