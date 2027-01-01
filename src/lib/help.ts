import { TabKind } from "../store";
import { tx } from "./i18n";

/** Everything Prism explains about itself: help page, tip of the day and the hints while working. */

export interface Guide {
  id: string;
  title: string;
  text: string;
  group: string;
  /** view or action that shows it */
  open?: string;
  /** offered once when this is open for the first time */
  when?: TabKind | `prism:${string}`;
}

export const GUIDES: Guide[] = [
  { id: "slash", group: tx("Schreiben"), when: "note", title: tx("Blöcke mit /"), text: tx("Tippe `/` am Zeilenanfang oder nach einem Leerzeichen: Überschriften, Tabellen, Formeln, Code, Vorlagen und mehr.") },
  { id: "link", group: tx("Schreiben"), title: tx("Verlinken mit [["), text: tx("`[[` schlägt Notizen, PDFs und Bilder vor. `[[Notiz#` springt zu einer Überschrift, ein neuer Name legt die Notiz gleich an.") },
  { id: "indent", group: tx("Schreiben"), title: tx("Einrücken und einklappen"), text: tx("`Tab` rückt einen Block samt Unterpunkten ein. Am linken Rand ziehst du Blöcke an `⋮⋮`, `⌘↵` klappt sie ein.") },
  { id: "math", group: tx("Schreiben"), title: tx("Formeln schnell tippen"), text: tx("`mk` wird zur Formel im Text, `dm` zum Formelblock, in Formeln wird `@a` zu α und `RR` zu ℝ. Eigene Befehle legst du in den Einstellungen an.") },
  { id: "callout", group: tx("Schreiben"), title: tx("Merkkästen"), text: tx("`/Definition`, `/Satz`, `/Tipp` oder `/Achtung` legen einen farbigen Kasten an. In der Datei ist es ein Zitat mit `[!tip]`, wie in Obsidian.") },
  { id: "print", group: tx("Schreiben"), title: tx("Notiz als PDF"), text: tx("`⌘P` druckt die Notiz mit Formeln, Bildern und Python-Ergebnissen. Unten im Druckfenster sicherst du sie als PDF.") },
  { id: "icon", group: tx("Schreiben"), title: tx("Notizen mit Icon"), text: tx("Fahr über den Titel und klick „Icon hinzufügen“. Das Emoji erscheint auch in Tabs, Links, Suche und Graph.") },
  { id: "versions", group: tx("Schreiben"), title: tx("Alte Stände zurückholen"), text: tx("Prism merkt sich frühere Versionen jeder Notiz: „⋯“ oben rechts in der Notiz → „Frühere Versionen“.") },
  { id: "quote", group: "PDF & iPad", when: "pdf", title: tx("Aus dem PDF zitieren"), text: tx("Markier Text und klick „Zitieren“: Er landet mit Rücksprung-Link in der Notiz daneben. `⌘C` und `⌘V` geht auch.") },
  { id: "lecture", group: "PDF & iPad", title: tx("In der Vorlesung mitschreiben"), text: tx("Das Stift-Symbol oben im PDF öffnet eine Notiz daneben. Jeder Absatz merkt sich die Seite, die du gerade siehst.") },
  { id: "ipad", group: "PDF & iPad", title: tx("Auf dem iPad schreiben"), text: tx("Das Tablet-Symbol legt ein PDF in OneDrive. Was du dort mit dem Stift schreibst, erscheint hier von selbst und ist durchsuchbar.") },
  { id: "cards", group: tx("Lernen"), open: "prism:lernen", when: "prism:lernen", title: tx("Karten direkt in Notizen"), text: tx("`Frage :: Antwort` ist eine Karte, `Begriff ;; Definition` fragt beide Richtungen ab, `{{…}}` macht eine Lücke.") },
  { id: "cover", group: tx("Lernen"), title: tx("Bilder abdecken"), text: tx("Fahr in einer Notiz über ein Bild oder Diagramm und klick „Abdecken“. Jedes Rechteck wird eine Karteikarte.") },
  { id: "exam", group: tx("Lernen"), open: "prism:lernen", title: tx("Auf Klausuren planen"), text: tx("Trag unter „Lernen“ einen Termin ein. Prism verteilt die neuen Karten so, dass bis dahin alles einmal sitzt.") },
  { id: "subject", group: tx("Organisieren"), open: "prism:fach", when: "prism:fach", title: tx("Alles zu einem Fach"), text: tx("Jeder Ordner ist ein Fach. Seine Seite zeigt Klausur, Karten, Aufgaben, gelesene PDFs und neue Markierungen.") },
  { id: "tasks", group: tx("Organisieren"), open: "prism:aufgaben", when: "prism:aufgaben", title: tx("Aufgaben in normalem Deutsch"), text: tx("„Blatt 5 abgeben bis Freitag 14 Uhr“ reicht, Prism erkennt den Termin und erinnert dich. `- [ ]` in jeder Notiz zählt auch.") },
  { id: "calendar", group: tx("Organisieren"), open: "prism:kalender", when: "prism:kalender", title: tx("Der Monat auf einen Blick"), text: tx("Fristen, Klausuren und Trainingsplan stehen im selben Kalender. Zieh eine Aufgabe auf einen anderen Tag, um sie zu verschieben. Doppelklick öffnet die Tagesnotiz.") },
  { id: "favorites", group: tx("Organisieren"), title: tx("Favoriten"), text: tx("Rechtsklick auf eine Datei → „Zu Favoriten“ hält sie oben in der Seitenleiste.") },
  { id: "search", group: tx("Organisieren"), title: tx("Alles finden"), text: tx("`⌘K` durchsucht Notizen, PDFs und deine Handschrift und führt Befehle aus, zum Beispiel „Backup“ oder „Fach: …“.") },
  { id: "training", group: tx("Organisieren"), open: "prism:training", when: "prism:training", title: tx("Kraft und Ausdauer"), text: tx("Trag Sätze und Gewichte ein, Schwimmen in Bahnen, Laufen und Radfahren mit Strecke und Zeit. Prism rechnet Tempo, Bestleistungen und deine Woche aus.") },
  { id: "plan", group: tx("Organisieren"), open: "prism:training", title: tx("Trainingsplan und Wochenziele"), text: tx("Leg unter „Training“ feste Tage und Ziele fest. Was heute ansteht, siehst du auf der Startseite und bei den Aufgaben. Erledigt ist es, sobald du es einträgst.") },
  { id: "graph", group: tx("Organisieren"), open: "prism:graph", when: "prism:graph", title: tx("Den Graphen gruppieren"), text: tx("Nach Ordnern, Tags oder Themen. Ein Klick in die Legende zoomt auf die Gruppe, Doppelklick zeigt wieder alles.") },
  { id: "split", group: tx("Organisieren"), title: tx("Zwei Dinge nebeneinander"), text: tx("`⌘⇧D` teilt die Ansicht. Tabs und Dateien lassen sich hinüberziehen, `⌘`-Klick öffnet gleich daneben.") },
  { id: "python", group: tx("Code & Diagramme"), title: tx("Python in der Notiz"), text: tx("Ein `python`-Block läuft mit `⇧↵`. Mit `a = slider(\"a\", 0, 10)` bekommst du einen Regler, Plots erscheinen darunter.") },
  { id: "sql", group: tx("Code & Diagramme"), title: tx("SQL üben"), text: tx("Leg oben in der Notiz Tabellen an und frag sie darunter ab. Jeder Lauf beginnt mit einer leeren Datenbank.") },
  { id: "drawio", group: tx("Code & Diagramme"), when: "diagram", title: "draw.io-Diagramme", text: tx("`/draw.io` bettet ein Diagramm ein. Doppelklick vergrößert, Ziehen verschiebt. Änderungen aus draw.io erscheinen von selbst.") },
];

export const SHORTCUTS: { group: string; keys: [string, string][] }[] = [
  {
    group: tx("Überall"),
    keys: [["⌘K", tx("Suchen und Befehle")], ["⌘N", tx("Neue Notiz")], ["⌘D", tx("Tagesnotiz")], ["⌘W", tx("Tab schließen")], ["⌘1 – ⌘9", tx("Zum Tab springen")], ["⌘⇧D", tx("Ansicht teilen")], ["⌘⇧S", tx("Seitenleiste")], ["⌘⇧R", tx("Rechtes Panel")], ["⌘,", tx("Einstellungen")], ["⌘.", tx("Diese Hilfe")]],
  },
  {
    group: tx("Schreiben"),
    keys: [["⌘B", tx("Fett")], ["⌘I", tx("Kursiv")], ["⌘E", "Code"], ["⌘M", tx("Formel")], ["⌘F", tx("Suchen und ersetzen")], ["⌘P", tx("Drucken oder als PDF sichern")], ["⇥ ⇧⇥", tx("Ein- und ausrücken")], ["⌥↑ ⌥↓", tx("Block verschieben")], ["⌘↵", tx("Block einklappen")], ["⇧↵", tx("Zelle ausführen")], ["⌘⇧↵", tx("Alle Zellen ausführen")], ["⌘⇧V", tx("Ohne Link einfügen")]],
  },
  {
    group: "PDF",
    keys: [["⌘F", tx("Im PDF suchen")], ["⌘+ ⌘−", tx("Zoomen")], ["⌘0", tx("An Breite anpassen")], ["⌘C", tx("Als Link kopieren")], ["⌫", tx("Markierung löschen")]],
  },
  { group: tx("Karten lernen"), keys: [[tx("Leertaste"), tx("Antwort zeigen")], ["1 2 3 4", tx("Nochmal, Schwer, Gut, Einfach")]] },
];

const SEEN = "prism.tipsSeen";
export const tipsSeen = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SEEN) || "[]");
  } catch {
    return [];
  }
};
export const markTip = (id: string) => localStorage.setItem(SEEN, JSON.stringify([...new Set([...tipsSeen(), id])]));
export const resetTips = () => localStorage.removeItem(SEEN);

/** One tip per day, in order, so every tip comes up. */
export const tipOfDay = (offset = 0) => GUIDES[(Math.floor(Date.now() / 86_400_000) + offset) % GUIDES.length];
