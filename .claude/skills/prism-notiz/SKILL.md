---
name: prism-notiz
description: Schreibt Notizen im Format der Mac-App Prism (Markdown mit LaTeX, Karteikarten, ausführbarem Python und SQL, Aufgaben, Links, Diagrammen). Verwenden, wenn eine Zusammenfassung, Lernnotiz, Vorlesungsmitschrift oder Übungsnotiz für Prism oder den Vault ~/Prism entstehen soll, oder wenn eine .md-Datei in einem Prism-Vault geschrieben oder überarbeitet wird.
---

# Notizen für Prism

Prism liest normale Markdown-Dateien in einem Ordner (dem Vault, meist `~/Prism`) und macht aus bestimmten Schreibweisen Karteikarten, Aufgaben, Rechenzellen und Verlinkungen. Was hier nicht steht, zeigt Prism als gewöhnlichen Text.

## Grundregeln

- **Dateiname = Titel.** Kein `# Titel` am Anfang. Gliedern mit `##` und `###`.
- **Ordner = Fach:** z.B. `Uni/Analysis 2/Kettenregel.md`. Im Ordner `Vorlagen/` entstehen keine Karten und Aufgaben.
- **Kopf** (optional, ganz oben):
  ```
  ---
  icon: 📘
  tags: [analysis, klausur]
  ---
  ```
  Tags gehen auch im Text: `#klausur`.
- **Listen** mit `- `, **eingerückt mit genau 4 Leerzeichen**. Eingerückter Text wird nie zu Code.
- Fett, kursiv, `Code`, ~~durchgestrichen~~, Zitate mit `>` und Tabellen wie in GitHub-Markdown. Kein HTML. Merkkästen: `> [!satz] Titel`, darunter Zeilen mit `> ` (Arten: hinweis, tipp, warnung, gefahr, frage, beispiel, definition, satz, beweis); sparsam einsetzen. `<!-- … -->` bleibt unsichtbar.

## Mathe (KaTeX)

- Im Text `$f'(x)$`: ohne Leerzeichen direkt innen an den `$`.
- Als Block: `$$` jeweils allein in einer Zeile.
- Nicht `\(` oder `\[`. Eigene Befehle (`\newcommand`) stehen in der Notiz `LaTeX-Makros.md` und gelten überall.

## Karteikarten

Jede Karte ist eine Zeile, auch in Listen. Gelernt wird mit FSRS über „Lernen“.

| Schreibweise | Karte |
|---|---|
| `- Frage :: Antwort` | normale Karte |
| `- Begriff ;; Definition` | in beide Richtungen |
| `- Die Ableitung von $\sin$ ist {{$\cos$}}.` | Lückentext, eine Karte pro `{{…}}` |
| `- Frage ::` und darunter eingerückte Zeilen | mehrzeilige Antwort; endet an der ersten Leerzeile |

- Vor und nach `::` und `;;` steht ein Leerzeichen. Diese Zeichen und `{{ }}` nur für Karten verwenden.
- Eine Karte fragt eine Sache, ist ohne Kontext verständlich und prüft Verständnis vor Auswendiglernen. Die Überschriften darüber erscheinen als Kontext auf der Karte.
- **Bestehende Fragen nie umformulieren:** Eine Karte wird an ihrer Frage erkannt, eine neue Formulierung setzt den Lernstand zurück.
- Karten unter `## Karteikarten` sammeln und dort mit `### Thema` gliedern. Prism zeigt die Überschriften darüber als Kontext, so steht auf der Karte „Karteikarten › Kettenregel“ statt nur „Karteikarten“.

## Python (ausführbar)

```` ```python ```` läuft in Prism mit `⇧↵`. Alle Blöcke einer Notiz teilen sich die Variablen, also Importe in den ersten Block. Die letzte Zeile wird angezeigt.

- matplotlib-Plots, sympy-Formeln und pandas-Tabellen erscheinen als Bild, Formel und Tabelle. `display(x)` zeigt Zwischenschritte.
- Regler und Felder sind schon eingebaut und brauchen keinen Import:
  - `slider("a", 0, 10)` für ganze Zahlen
  - `slider("a", 0.0, 1)` oder `slider("a", 0, 5, step=0.1)` für Kommazahlen
  - `dropdown("art", ["sin", "cos"])`, `checkbox("gitter")`, `number("n", 5)`
  - Beim Verschieben läuft der Block neu, also schnell rechnen.
- Arbeitsordner ist der Ordner der Notiz. Pakete sind die des lokalen `python3`; sicher vorhanden sind meist numpy, matplotlib, sympy und pandas.
- Nur zeigen, nicht ausführen: ```` ```python static ````.

## SQL (ausführbar)

```` ```sql ```` läuft mit SQLite. Jeder Lauf beginnt mit einer leeren Datenbank und führt zuerst alle SQL-Blöcke weiter oben in der Notiz aus. Deshalb oben `CREATE TABLE` und `INSERT`, darunter die Abfragen. Ergebnisse erscheinen als Tabelle. Nur zeigen: ```` ```sql static ````.

Andere Sprachen werden nur farbig dargestellt: `ocl`, `java`, `html`, `cpp`, `haskell` und viele mehr.

## Links und Einbettungen

- `[[Notiz]]`, `[[Notiz#Überschrift]]`, `[[Notiz|anderer Text]]`. Nicht existierende Ziele werden beim Anklicken angelegt.
- PDF-Seite: `[[Skript.pdf#p12|S. 12]]`.
- Bilder und Diagramme: `![[Bild.png]]`, `![[Modell.drawio]]`, eine Diagrammseite mit `![[Modell.drawio#Seite-2]]`, Breite mit `|400`.
- Nur auf Dateien verlinken, die es gibt oder die gerade mit angelegt werden. Keine Bilder erfinden.

## Aufgaben

`- [ ] Blatt 5 abgeben 📅 2026-12-18 14:00 ⏰ 1d #abgabe`

`📅` mit Datum und optional Uhrzeit ist die Frist. `⏰` erinnert vorher (`1d`, `2h`, `30m`) oder zu einer festen Zeit. Erledigt: `- [x]`.

## Training (falls es um Sport geht)

- Kraft: Tabelle `| Übung | Sätze | Wdh | Gewicht |`.
- Ausdauer: Tabelle `| Sport | Strecke | Dauer |`, beim Schwimmen `Bahnen` statt `Strecke`. Optional `Höhenmeter`, `Puls`, `Intervalle` wie `8 × 100 m: 1:45, 1:43 (Pause 20 s)`.
- In der Tagesnotiz `Daily/JJJJ-MM-TT.md`, darunter mit Leerzeile `Gefühl: 8/10`.

## Vorgehen bei einer Zusammenfassung

1. Quelle lesen, Themen statt Folien gliedern. Definitionen, Sätze und Formeln vollständig, Organisatorisches weglassen. Nichts erfinden; Eigenes mit „(Ergänzung)“ markieren.
2. Wo Ausprobieren hilft, ein bis drei kleine Python-Blöcke (Plot, Regler, Probe), bei Datenbanken SQL.
3. Am Ende `## Karteikarten`, etwa 10 bis 20.
4. Datei in den passenden Fachordner legen. Eine bestehende Notiz gleichen Namens nicht überschreiben, sondern ergänzen oder nachfragen. Prism liest die Änderung, sobald sein Fenster wieder aktiv wird.

## Kurzes Beispiel

````markdown
---
icon: 📈
tags: [analysis]
---
## Kettenregel

- Für $h(x) = f(g(x))$ gilt $h'(x) = f'(g(x)) \cdot g'(x)$.
    - „Äußere Ableitung mal innere Ableitung“
- Beispiel: $(\sin(x^2))' = \cos(x^2) \cdot 2x$

$$
\frac{d}{dx} f(g(x)) = f'(g(x))\, g'(x)
$$

```python
import numpy as np, matplotlib.pyplot as plt
a = slider("a", 0.5, 3.0)
x = np.linspace(-3, 3, 400)
plt.plot(x, np.sin(a * x**2), label="sin(a·x²)")
plt.plot(x, np.cos(a * x**2) * 2 * a * x, label="Ableitung")
plt.legend(); plt.show()
```

Siehe auch [[Produktregel]] und [[Analysis-Skript.pdf#p42|S. 42]].

## Karteikarten

### Kettenregel

- Wie lautet die Kettenregel? :: $(f \circ g)'(x) = f'(g(x)) \cdot g'(x)$
- Die Ableitung von $e^{3x}$ ist {{$3e^{3x}$}}.
- Wann braucht man die Kettenregel? ::
    - wenn eine Funktion in eine andere eingesetzt ist
    - z.B. $\sqrt{1 + x^2}$
````
