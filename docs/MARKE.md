# Marke

**Die Idee:** Ein weißer Strahl trifft auf ein Prisma und kommt als viele Farben heraus. Genauso geht eine Markdown-Datei in die App und kommt als Notiz, Karteikarte, Aufgabe oder Diagramm heraus.

**Der Satz:** „Ein Ordner voll Markdown. Alles, was du lernst, planst, trainierst.“ / “One folder of Markdown. Everything you study, plan and train.”

## Logo

| Datei | Wofür |
|---|---|
| `public/prism-mark.svg` | nur das Prisma, auf hellem und dunklem Grund |
| `src-tauri/app-icon.svg` | App-Symbol auf Nachtblau |

Nicht drehen, nicht umfärben, rundherum mindestens ein Viertel der Breite frei lassen.

## Farben

| | Farbe | Wofür |
|---|---|---|
| Nacht | `#2d2857` → `#110e22` | Hintergrund aller Bilder, mit einem Schein aus `#8b78ff` |
| Violett | `#6d5bd0`, dunkel `#9d8cff` | Akzent in der App, Knöpfe |
| Strahlen | `#a9dcff` `#5aa2ff` `#4a6cf0` `#9d86ff` `#b46bf0` `#f58bc0` | Reihenfolge von oben nach unten, je Bereich eine Farbe |
| Papier | `#ffffff`, `#f7f7f5` | App-Ausschnitte in Bildern |

## Schrift

SF Pro für Text, SF Mono für alles, was in einer Datei steht.

## Bilder

- Muster für einzelne Funktionen: links die Markdown-Datei, in der Mitte das kleine Prisma, rechts der echte Ausschnitt aus der App.
- Nur Aufnahmen aus der Demo (`npm run demo`), nie aus dem eigenen Vault.
- Jedes Bild gibt es auf Deutsch (`docs/bilder/de`) und Englisch (`docs/bilder/en`).
- `docs/bilder/social-preview.png` (1280 × 640) ist die Vorschau beim Teilen des Links. Sie wird auf GitHub unter *Settings → General → Social preview* hochgeladen.
