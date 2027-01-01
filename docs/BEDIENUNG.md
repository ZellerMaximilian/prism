# Bedienung

Alles, was Prism kann, zum Nachschlagen. In der App: `⌘.` öffnet Hilfe und Tipps.

## Tastenkürzel

| Kürzel | Aktion |
|---|---|
| `⌘K` | Schnellsuche (Dateien, Notiz-Volltext, PDF-Text mit Seite) |
| `⌘F` | Suchen und Ersetzen in der Notiz, Suche im geöffneten PDF (↵ / ⇧↵ nächster / vorheriger Treffer) |
| `⌘P` | Notiz drucken oder als PDF sichern |
| `⌘N` | Neue Notiz |
| `⌘D` | Tagesnotiz |
| `⌘⇧D` | Geteilte Ansicht |
| `⌘W` | Tab schließen |
| `⌘⇧S` / `⌘⇧R` | Seitenleiste / rechtes Panel |
| `⌘,` | Einstellungen |
| `⌘.` | Hilfe & Tipps, alle Tastenkürzel |
| `/` | Block-Menü im Editor |
| `[[` | Link auf Notiz oder PDF |
| `⌘B` `⌘I` `⌘E` `⌘M` | fett, kursiv, Code, Mathe |

## Blöcke und Einrücken (wie in Notion)

- `Tab` / `⇧Tab` rückt die Zeile samt Unterpunkten ein oder aus (auch normale Absätze).
- `Enter` in einem leeren eingerückten Punkt rückt aus; `⌫` am Textanfang ebenso.
- `⌥↑` / `⌥↓` verschiebt einen Block mit allen Unterpunkten (Überschriften mit ihrem Abschnitt).
- Beim Überfahren erscheinen links `⋮⋮` (ziehen = verschieben, nach rechts ziehen = als Unterpunkt einhängen, Klick = Block markieren) und ein Dreieck zum Einklappen (`⌘↵`). Eingeklappte Blöcke bleiben eingeklappt.
- In der Datei bleibt es normales Markdown mit 4 Leerzeichen pro Ebene. Eingerückter Text wird nie zu Code; Code gehört in ``` … ```.

## Merkkästen

Ein Zitat, das mit `[!art]` beginnt, wird ein farbiger Kasten, genau wie in Obsidian. Am schnellsten über `/` → „Definition“, „Satz“, „Tipp“ …

```
> [!satz] Restglied nach Lagrange
> Ist $f$ $(n+1)$-mal differenzierbar, …
```

Arten: `hinweis`, `tipp`, `warnung`, `gefahr`, `frage`, `beispiel`, `definition`, `satz`, `beweis` (auch auf Englisch: `note`, `tip`, `theorem` …). Der Titel dahinter ist freiwillig.

## Python in Notizen

Ein Codeblock mit ```` ```python ```` wird ausführbar (Slash-Befehl `/Python`):

- `▶` oder `⇧↵` im Block führt die Zelle aus, `⌘⇧↵` alle Zellen der Notiz. Variablen gelten für alle Zellen einer Notiz.
- Die letzte Zeile wird angezeigt (wie in Jupyter); `print` erscheint live. matplotlib-Plots erscheinen als Bild, sympy-Ausdrücke als Formel, pandas-Tabellen als Tabelle. Mit `display(x)` zeigst du Zwischenergebnisse.
- Interaktiv: `a = slider("a", 0, 10)` erzeugt einen Schieberegler; beim Verschieben läuft die Zelle neu. Außerdem `dropdown("art", ["sin", "cos"])`, `checkbox("gitter")`, `number("n", 5)`.
- Ganze Zahlen oder Kommazahlen beim Schieberegler: `slider("a", 0, 10)` läuft in ganzen Schritten, `slider("a", 0.0, 10)` oder `slider("a", 0, 10, step=0.1)` mit Komma. Die Zahl neben dem Regler lässt sich anklicken und eintippen (`2,5` oder `2.5`), auch Werte zwischen den Schritten. Mit `step=1` bleibt der Wert immer ganzzahlig, z.B. für `range(n)`. Doppelklick auf den Regler stellt den Startwert wieder her.
- Ausgaben werden in `.prism/prism.db` gespeichert, nicht im Markdown. `■` bricht ab, „Neu starten“ setzt Python zurück.
- Prism nutzt das `python3` aus deinem Terminal (Pakete mit `pip3 install …`). Ein anderes Python wählst du in den Einstellungen unter „Python“. Das Arbeitsverzeichnis ist der Ordner der Notiz, CSV-Dateien daneben lassen sich also direkt laden.

## Andere Sprachen

**SQL** ist ausführbar wie Python: ```` ```sql ````, dann `▶` oder `⇧↵`. Jeder Lauf beginnt mit einer leeren SQLite-Datenbank und führt zuerst die SQL-Blöcke weiter oben in der Notiz aus. Leg also oben die Tabellen an und frag sie darunter ab. Nur anzeigen: ```` ```sql static ````.

Alle anderen Sprachen werden farbig angezeigt: ```` ```ocl ````, ```` ```html ````, ```` ```java ```` und viele mehr. Soll Python nur angezeigt werden: ```` ```python static ````. Oben rechts im Block wählst du die Sprache oder kopierst den Code.

## draw.io-Diagramme

`![[Modell.drawio]]` zeigt ein Diagramm in der Notiz, am einfachsten über `/draw.io` einfügen (kopiert die Datei in den Vault). Mit `#Seite-2` zeigst du eine andere Seite, mit `|400` legst du die Breite fest. „Öffnen“ zeigt es groß: Doppelklick vergrößert, Ziehen verschiebt, `⌘`+Scrollen zoomt. Dafür muss draw.io beim Bauen von Prism installiert gewesen sein. Bearbeitet wird in draw.io; nach dem Speichern aktualisiert sich das Bild in Prism von selbst.

## Lernen, Alltag, Überblick

**Karteikarten** stehen direkt in den Notizen und werden mit FSRS geplant (wie in Anki), über „Lernen“ in der Seitenleiste:
- `Frage :: Antwort` – normale Karte; `Begriff ;; Definition` – beide Richtungen
- `Text mit {{Lücke}}` – Lückentext (eine Karte pro Lücke, Formeln gehen auch: `{{$\frac{1}{x}$}}`)
- `Frage ::` am Zeilenende, darunter eingerückte Zeilen – mehrzeilige Antwort
- Im PDF: Markierung anklicken → „Karte“ → Frage eintippen. Landet in „<PDF> – Karteikarten.md“, die Rückseite zeigt die PDF-Stelle.
- Abfrage: Leertaste zeigt die Antwort, 1–4 bewertet (Nochmal/Schwer/Gut/Einfach).
- **Karten-Browser** („Karten“ in Lernen oder ⌘K → „Karteikarten durchsuchen“): alle Karten nach Fach/Ordner, Filter nach Status, Suche. Klick auf eine Karte zeigt ihren Verlauf (jede Bewertung mit Intervall) und erlaubt Aussetzen, Zurücksetzen oder „Jetzt fällig“.
- **Anki** („⋯“ im Karten-Browser): sichert die angezeigten Karten als Textdatei, in Anki über *Datei → Importieren*. Andersherum in Anki *Exportieren → Notizen als Text* (mit Stapelnamen), dann in Prism „Aus Anki importieren“. Jeder Stapel wird eine Notiz im Ordner `Anki/`, schon vorhandene Karten werden übersprungen. Karten mit Bild und der Lernstand werden nicht übertragen.
- **Algorithmus einstellen** (Zahnrad in Lernen): Behaltensquote, neue Karten pro Tag, Lern- und Wiederlern-Schritte, maximales Intervall, Tageswechsel-Uhrzeit, eigene FSRS-Gewichte.
- **Klausuren** („+ Klausur“ in Lernen): Fach/Ordner + Datum. Bis zum Vortag der Klausur werden alle Karten des Ordners eingeplant: neue Karten werden gleichmäßig auf die restlichen Tage verteilt, keine Wiederholung wird hinter die Klausur geschoben. Anzeige: Countdown und wie viel Prozent sicher sitzen.

**Abdeck-Karten**: Fahr in einer Notiz über ein Bild oder draw.io-Diagramm → „Abdecken“, zieh Rechtecke über alles, was du wissen willst. Jedes Rechteck wird eine Karte. In PDFs geht es mit einem markierten Bereich oder einer Stiftnotiz: anklicken → „Abdecken“.

**Fächer** (Seitenleiste): Jeder Ordner wie „Uni/Analysis 2“ ist ein Fach. Die Fach-Seite zeigt Klausur und Lernstand, offene Aufgaben (auch aus anderen Notizen mit dem Fach als Tag, z.B. `#analysis-2`), zuletzt gelesene PDFs mit Seite, letzte Notizen und neueste Markierungen.

**Mitschreiben** (Stift-Symbol oben im PDF): Daneben öffnet sich eine Notiz, und jeder neue Absatz merkt sich die Seite, die du gerade siehst (`S. 12` am Zeilenende, nur wenn sich die Seite geändert hat). Im PDF zeigt das rechte Panel „Notizen zu S. 12“.

**Tabellen** lassen sich direkt bearbeiten: Zelle anklicken, Tab/Enter springen weiter, „+ Zeile“/„+ Spalte“ beim Überfahren. „Markdown“ zeigt den Text.

**Training** für Kraft und Ausdauer. Alles steht als Tabelle in der Tagesnotiz, das Datum kommt aus ihrem Namen. `Gefühl: 8/10` unter der Tabelle wird mitgezählt.
- **„Workout eintragen“**: oben zwischen *Kraft* und *Ausdauer* wechseln. Prism zeigt die Werte vom letzten Mal, bei Ausdauer auch gleich das Tempo.
- *Übersicht*: diese Woche, Wochen in Folge, Kraftvolumen, Ausdauerzeit und Strecke, neue Bestleistungen.
- *Workouts*: jede Einheit im Vergleich zum letzten Mal.
- *Kraftübungen*: Gewicht, geschätztes 1RM oder Volumen im Verlauf.
- *Ausdauer*: pro Sportart Strecke, Tempo und Dauer im Verlauf, weiteste Strecke, bestes Tempo.

- **Wochenziele**: z.B. 3 Workouts, 10 km Laufen oder 90 Minuten Ausdauer, gezählt von Montag bis Sonntag. Der Stand erscheint auch auf der Startseite.
- **Trainingsplan**: feste Tage mit Titel („Push“, „Schwimmen“) und auf Wunsch Übungen. Was heute ansteht, siehst du auf der Startseite und bei den Aufgaben. „Eintragen“ öffnet das Formular mit den Werten vom letzten Mal, und mit dem Eintrag ist der Tag erledigt. Der Plan steht als Tabelle in `Training/Trainingsplan.md`.
- **Intervalle**: im Formular „Intervalle hinzufügen“, z.B. 8 × 100 m mit den Zeiten `1:45, 1:43, 1:44`. Prism zeigt Durchschnitt, beste Zeit und den Vergleich mit der letzten Serie dieser Länge.
- *Körper*: Gewicht und Schlaf mit geglättetem Verlauf über 7 Tage. Eintragen im Reiter oder in einer Tagesnotiz als `Gewicht: 72,5` und `Schlaf: 7:30`.

Tabellen gehen auch von Hand. Kraft braucht „Übung“ und „Gewicht“ oder „Wdh“:

| Übung | Sätze | Wdh | Gewicht |
| --- | --- | --- | --- |
| Bankdrücken | 3 | 8 | 60 |

Ausdauer braucht „Sport“ und „Strecke“, „Bahnen“ oder „Dauer“ (optional Becken, Höhenmeter, Puls, Notiz). Ohne Becken rechnet Prism mit 25 m. `45:30` sind Minuten und Sekunden, `1:05:00` eine Stunde fünf:

| Sport | Bahnen | Becken | Dauer |
| --- | --- | --- | --- |
| Schwimmen | 60 | 25 m | 33:45 |

| Sport | Strecke | Dauer | Puls |
| --- | --- | --- | --- |
| Laufen | 5,2 km | 27:20 | 155 |

Intervalle kommen in eine Spalte „Intervalle“: `8 × 100 m: 1:45, 1:43, 1:44 (Pause 20 s)`, mehrere Serien mit `;` getrennt. Eine Spalte „Datum“ erlaubt viele Tage in einer Tabelle.

**Vorlagen** liegen im Ordner `Vorlagen/` (wird beim ersten Benutzen mit Tagesnotiz, Vorlesung, Workout, Wochenplan angelegt). Platzhalter: `{{datum}}`, `{{zeit}}`, `{{wochentag}}`, `{{kw}}`, `{{morgen}}`. Einfügen über `/Vorlage` oder ⌘K. `Vorlagen/Tagesnotiz.md` wird für neue Tagesnotizen benutzt.

**Aufgaben & Deadlines**: alle `- [ ]` aus allen Notizen, gruppiert nach Überfällig / Heute / Morgen / Diese Woche / Später; Klausuren stehen mit drin.
- Schnell eintragen oben in „Aufgaben“, mit Datum in normalem Deutsch: „Blatt 5 abgeben bis Freitag 14 Uhr“, „morgen“, „in 3 Tagen“, „15.12.“, „nächste Woche“. Landet in `Aufgaben.md`.
- In Notizen: `📅 2026-12-15` oder `📅 2026-12-15 14:00` (auch `@2026-12-15`). Klick auf den Termin-Chip ändert ihn.
- **Erinnerungen** (Glocke): als macOS-Mitteilung und in Prism, standardmäßig am Vorabend 18 Uhr und am Tag selbst 8 Uhr bzw. 1 Std vor Terminen mit Uhrzeit. Eigene: `⏰ 1d`, `⏰ 2h`, `⏰ 30m` oder `⏰ 2026-12-14 18:00`. Erinnerungen kommen, solange Prism läuft.
- Die Seitenleiste zeigt, wie viele Aufgaben heute fällig oder überfällig sind.

**Kalender** (Seitenleiste): ein Monat mit Aufgaben, Klausuren, Trainingsplan und Tagesnotizen. Aufgabe auf einen anderen Tag ziehen ändert ihr Datum in der Notiz. Klick auf einen Tag zeigt alles darin und legt dort neue Aufgaben an, Doppelklick öffnet die Tagesnotiz.

**Favoriten**: „⋯“ in der Notiz oder neben einer Datei → „Zu Favoriten“. Sie stehen dann oben in der Seitenleiste.

**Links**: Beim Tippen von `[[` erscheinen passende Notizen (offene zuerst), `[[Notiz#` zeigt deren Überschriften, ein noch nicht existierender Name kann direkt als neue Notiz angelegt werden.

**Einstellungen** (`⌘,`, ⌘K oder unten in der Seitenleiste), alles gilt sofort:
- **Sprache** (Darstellung): Deutsch oder English. Prism speichert offene Notizen und startet das Fenster neu. Deine Notizen, Vorlagen und Tabellen bleiben, wie sie sind; beide Sprachen werden überall gelesen. Fristen tippst du in der eingestellten Sprache, auf Englisch z.B. „by Friday 2 pm“.
- *Darstellung*: Hell/Dunkel, Farbton (neutral, warm, kontrastreich), Akzentfarbe, Dichte, Animationen, beim Start letzte Tabs, Tagesnotiz oder Startseite
- *Seitenleiste*: welche Ansichten dort stehen
- *Schreiben*: Schrift, Schriftgröße, Textbreite, Zeilenabstand, Rechtschreibprüfung, LaTeX-Kürzel an/aus, eigene LaTeX-Befehle, Tagesnotiz-Vorlage
- *Lernen & Erinnerungen*, *Dateien* (Vault, Backup, iPad-Ordner) und *Python*

**Umbenennen und Verschieben**: Links auf die Datei oder den Ordner werden in allen Notizen angepasst; Lernstand, Klausuren und frühere Versionen ziehen mit. Nur Namen mit `[`, `]`, `|` oder `#` kann ein Link nicht enthalten, dann meldet Prism das.

**Frühere Versionen** („⋯“ in der Notiz oder ⌘K): Prism merkt sich beim Bearbeiten etwa alle 10 Minuten den alten Stand und zeigt den Unterschied zu heute. Aufgehoben wird alles vom letzten Tag, dann ein Stand pro Tag, nach einem Monat einer pro Monat.

**Drucken und PDF** (`⌘P` oder „⋯“ in der Notiz): weiße Seite mit Formeln, Merkkästen, Bildern und den gespeicherten Ausgaben von Python und SQL. Im Druckfenster unten „PDF“ wählen, um eine Datei zu sichern.

**Backup** (⌘K → „Backup“): einmal am Tag automatisch, solange Prism läuft, nach `Prism-Backups` neben dem Vault oder in einen Ordner deiner Wahl (am besten OneDrive oder eine externe Platte).
- Jedes Backup ist ein normaler Ordner mit `Notizen/` und `prism.db`. PDFs und Bilder liegen einmal in `Dateien/`; gelöschte oder umbenannte bleiben dort liegen. PDFs auf dem iPad sind nicht dabei, die liegen schon in OneDrive.
- „Wiederherstellen“ holt Lernstand, PDF-Markierungen, Klausuren und Einstellungen zurück. Einzelne Notizen kopierst du im Finder aus `Notizen/`.
- Aufgehoben werden alle Backups der letzten 2 Tage, dann eins pro Tag, nach 2 Wochen eins pro Monat.

**Löschen**: „⋯“ neben einer Datei in der Seitenleiste oder oben rechts in der Notiz → „In den Papierkorb“. Direkt danach lässt sich das mit „Rückgängig“ zurückholen; die Datei liegt ohnehin im macOS-Papierkorb.

**Tags**: `#tag` im Text oder `tags: [a, b]` im Frontmatter; Liste in der Seitenleiste, Klick zeigt alle Notizen dazu.

**Icons**: Jede Notiz kann ein Emoji bekommen: in der Notiz über dem Titel „Icon hinzufügen“ oder „⋯“ in der Seitenleiste → „Icon hinzufügen“. Es steht als `icon: 📘` am Anfang der Datei und erscheint in Seitenleiste, Tabs, Links, Suche und Graph.

**Graph**: alle Notizen und PDFs als Netz. Ziehen verschiebt, Scrollen zoomt, Klick öffnet, Doppelklick passt alles ein. Gruppieren nach *Ordner* (Unterordner liegen im Oberordner), *Tags* oder *Themen* (was stark verlinkt ist). Klick auf einen Eintrag der Legende zoomt auf die Gruppe.

**Unverlinkte Erwähnungen** (rechtes Panel): Stellen, die den Namen der Notiz nennen, aber nicht verlinken – ein Klick auf „Verlinken“ macht einen Link daraus.

Tabs: Jede geöffnete Datei bekommt einen Tab. Tabs lassen sich umsortieren, in die andere Hälfte ziehen oder nach rechts in den Inhalt ziehen, um die Ansicht zu teilen. Dateien aus der Seitenleiste lassen sich genauso hineinziehen; ⌘-Klick öffnet daneben. Der Teiler zwischen den Hälften ist verschiebbar (Doppelklick = Mitte).

LaTeX-Abkürzungen in Formeln: `RR`→ℝ (auch NN, ZZ, QQ, CC), `->`→→, `=>`, `<=>`, `<=`, `>=`, `!=`, `~~`, `oo`→∞, `xx`→×, `**`→·, `...`, `//`→Bruch, `sr`/`cb`→²/³, `sqrt`, `sum`, `int`, `lim`, `ddx`, `@a`→α (griechisch), `pmat`, `cases`. Außerhalb von Formeln startet `mk` Inline-Mathe und `dm` einen Block. Eigene Befehle (`\newcommand`) gehören in `LaTeX-Makros.md` (anlegen über `/` → „LaTeX-Makros bearbeiten“).

Links: Maus über einen Link zeigt eine Vorschau (Notiz-Anfang oder die PDF-Stelle als Bild).

PDF: merkt sich Seite und Zoom. Der Knopf mit der Liste erzeugt „<PDF> – Markierungen.md“ mit allen Markierungen und Kommentaren, sortiert nach Seite; erneutes Erzeugen ersetzt nur den automatischen Abschnitt. Text markieren → Farbe, Unterstreichen, Kommentar oder **Zitieren** (fügt Zitat mit Rücksprung-Link in die zuletzt benutzte Notiz ein). Werkzeug „Bereich“ schneidet einen Ausschnitt als Bild in die Notiz.

## PDFs auf dem iPad

1. PDF in Prism öffnen und oben auf das Tablet-Symbol klicken (oder Seitenleiste „⋯“ → „Aufs iPad legen“). Beim ersten Mal fragt Prism nach dem OneDrive-Ordner.
2. Auf dem iPad die Datei in der OneDrive-App (oder PDF Expert, Acrobat) öffnen, mit dem Pencil schreiben, speichern.
3. Nach dem Sync erscheint das Geschriebene von selbst in Prism. Neue PDFs, die du auf dem iPad in den Ordner legst, tauchen ebenfalls auf.

4. Im rechten Panel stehen deine iPad-Markierungen: angestrichener oder unterstrichener Text als Text, Handschrift als Bild mit erkanntem Text, den du über `⌘K` findest. Anklicken → kommentieren, zitieren oder Karteikarte machen. Löschen geht nur auf dem iPad.

Im Finder am besten den Ordner auf „Immer auf diesem Gerät behalten“ stellen. Anderen Ordner wählen: Rechtsklick in die freie Fläche der Seitenleiste.
