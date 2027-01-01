<div align="center">

<img src="docs/bilder/en/banner.webp" alt="Prism: one Markdown file goes in, notes, flashcards, tasks, PDFs, Python and training come out">

<p>
<img src="https://img.shields.io/badge/macOS-app-6d5bd0?style=flat-square&labelColor=1b1a20" alt="macOS app">
<img src="https://img.shields.io/badge/storage-plain_Markdown-5aa2ff?style=flat-square&labelColor=1b1a20" alt="Storage: plain Markdown">
<img src="https://img.shields.io/badge/account-none-f58bc0?style=flat-square&labelColor=1b1a20" alt="No account">
<img src="https://img.shields.io/badge/languages-EN_·_DE-9d86ff?style=flat-square&labelColor=1b1a20" alt="English and German">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-a9dcff?style=flat-square&labelColor=1b1a20" alt="MIT licence"></a>
</p>

**Notes, PDFs, flashcards, runnable code, tasks and workouts in one Mac app.**<br>
Everything you write is a normal `.md` file in a normal folder.

[**Try it in your browser**](https://zellermaximilian.github.io/prism/) · [Download](#install) · [Your data](#your-data-stays-yours) · [Deutsch](README.de.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/en/app-dark.webp">
  <img src="docs/bilder/en/app-light.webp" alt="A note with formulas and Python beside a highlighted PDF">
</picture>

## One text file. Many views.

Most apps lock flashcards, to-dos and training logs in databases of their own. In Prism you type them as text, and the app turns that text into something you can use. On the left is what is in the file, on the right what Prism makes of it.

### Drag a slider, watch the plot

Python runs inside the note. One `slider("n", 1, 15)` and your formula becomes something to play with.

<img src="docs/bilder/en/python.webp" alt="A Python block in a note; moving the slider changes the Taylor polynomial in the plot">

### One line is a flashcard

`Question :: Answer`, `Term ;; Definition` or a gap with `{{…}}`. Prism schedules the reviews with FSRS, the method Anki uses, and spreads new cards so that you are ready by the exam.

<img src="docs/bilder/en/karteikarten.webp" alt="Flashcards as text in a note and the review in the app">

### To-dos in the middle of your notes

Write `- [ ]` anywhere and it shows up in one list. Type “Hand in sheet 5 by Friday 2 pm” and Prism finds the date and reminds you.

<img src="docs/bilder/en/aufgaben.webp" alt="Tasks with dates in Markdown and the task list in the app">

### Query a database while you learn SQL

Create tables at the top of the note and query them below. Nothing to install, nothing to break: every run starts fresh.

<img src="docs/bilder/en/sql.webp" alt="An SQL query in a note with the result table">

### Your training log is a table

Strength, running, swimming, cycling. Records, weekly volume, pace and goals are worked out from plain Markdown tables.

<img src="docs/bilder/en/training.webp" alt="A workout table in Markdown and the charts in the app">

## And there is more

| | |
|---|---|
| **Read** | Highlight PDFs, quote them with a link back to the exact spot, take lecture notes that remember the page |
| **iPad** | Put a PDF into OneDrive, write on it with the pencil, find your handwriting in the search |
| **Write** | Live preview, LaTeX shortcuts, drag and fold blocks as in Notion, slash menu, templates |
| **Connect** | `[[Links]]` with preview and backlinks, a graph grouped by folder, tag or topic |
| **Draw** | draw.io diagrams in the note; cover parts of any image and quiz yourself |
| **Find** | `⌘K` searches notes, PDFs and handwriting, and runs commands |
| **Look** | Light, dark and warm themes, six accent colours, interface in English and German |

<img src="docs/bilder/en/app-graph.webp" alt="The graph of all notes, grouped by folder">

## Try it in your browser

**[Open the demo](https://zellermaximilian.github.io/prism/)**. It runs with made-up notes, nothing to install. You can write, review cards and move the slider; the language is in *Settings → Appearance*. Everything is forgotten on reload. New Python and SQL code and saving to disk need the app.

## Install

**[Download Prism](https://github.com/ZellerMaximilian/prism/releases/latest)** for macOS 13.3 or newer, Apple and Intel chips. Open `Prism.dmg` and drag Prism into *Applications*.

macOS stops the app the first time, because it is not notarised by Apple. Go to *System Settings → Privacy & Security*, scroll down and click *Open Anyway*. This is only needed once.

Optional: `python3` for Python blocks. For draw.io diagrams you have to build Prism yourself.

### Build it yourself

You need [Node](https://nodejs.org) 22 or newer, [Rust](https://rustup.rs) and the Xcode Command Line Tools (`xcode-select --install`). For diagrams, install [draw.io](https://www.drawio.com) first.

```bash
git clone https://github.com/ZellerMaximilian/prism.git
cd prism
npm install
npm run tauri build -- --bundles app
```

The app is then in `src-tauri/target/release/bundle/macos/Prism.app`. `npm run demo` starts the browser demo on your own machine.

## Your data stays yours

```
Prism/                          ← your folder, wherever you like
├── Daily/2027-01-04.md
├── University/Calculus 2/
│   ├── Taylor series.md        ← notes, cards, tasks, code: all in here
│   └── Taylor series script.pdf   ← never changed by Prism
├── Training/Strength.md
└── .prism/prism.db             ← highlights, review history, search index
```

- **Readable without Prism.** Open the folder in Obsidian, VS Code or any text editor. Delete the app and your notes are still there.
- **What is not Markdown:** PDF highlights, your review history and exam dates are kept in a small SQLite file next to the notes. Prism backs up everything once a day.
- **No account, no cloud, no telemetry.** To keep a history or a copy elsewhere, put the notes under Git; leave `.prism` out, a live database and file sync do not get along.

## Under the hood

| | |
|---|---|
| Interface | React 19, TypeScript, CodeMirror 6, KaTeX, PDF.js |
| Backend | Tauri 2, Rust, SQLite with full-text search |
| Python | one local process that answers in JSON lines |

The guides are in German: [user guide](docs/BEDIENUNG.md), [architecture](docs/TECHNIK.md), [visual identity](docs/MARKE.md). There is also a [Claude skill](.claude/skills/prism-notiz/SKILL.md) that writes notes in Prism's format.

Tests: `npm test` for the interface, `cargo test` in `src-tauri` for the backend.

## About

I built Prism for my own studies because I wanted Notion, Obsidian, Anki and a PDF reader in one window, without giving my notes away. It is a personal project, so expect rough edges. Ideas and bug reports are welcome in the [issues](https://github.com/ZellerMaximilian/prism/issues).

[MIT](LICENSE). draw.io is not included; its drawing code is copied from the app on your Mac during installation and has [terms of its own](public/drawio/LICENSE).
