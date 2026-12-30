import { TabKind } from "../store";

/** Everything Prism explains about itself: help page, tip of the day and the hints while working. */

export interface Guide {
  id: string;
  title: string;
  text: string;
  group: "Schreiben" | "PDF & iPad" | "Lernen" | "Organisieren" | "Code & Diagramme";
  /** view or action that shows it */
  open?: string;
  /** offered once when this is open for the first time */
  when?: TabKind | `prism:${string}`;
}

export const GUIDES: Guide[] = [
  { id: "slash", group: "Schreiben", when: "note", title: "Blöcke mit /", text: "Tippe `/` am Zeilenanfang oder nach einem Leerzeichen: Überschriften, Tabellen, Formeln, Code, Vorlagen und mehr." },
  { id: "link", group: "Schreiben", title: "Verlinken mit [[", text: "`[[` schlägt Notizen, PDFs und Bilder vor. `[[Notiz#` springt zu einer Überschrift, ein neuer Name legt die Notiz gleich an." },
  { id: "indent", group: "Schreiben", title: "Einrücken und einklappen", text: "`Tab` rückt einen Block samt Unterpunkten ein. Am linken Rand ziehst du Blöcke an `⋮⋮`, `⌘↵` klappt sie ein." },
  { id: "math", group: "Schreiben", title: "Formeln schnell tippen", text: "`mk` wird zur Formel im Text, `dm` zum Formelblock, in Formeln wird `@a` zu α und `RR` zu ℝ. Eigene Befehle legst du in den Einstellungen an." },
  { id: "icon", group: "Schreiben", title: "Notizen mit Icon", text: "Fahr über den Titel und klick „Icon hinzufügen“. Das Emoji erscheint auch in Tabs, Links, Suche und Graph." },
  { id: "versions", group: "Schreiben", title: "Alte Stände zurückholen", text: "Prism merkt sich frühere Versionen jeder Notiz: „⋯“ oben rechts in der Notiz → „Frühere Versionen“." },
  { id: "quote", group: "PDF & iPad", when: "pdf", title: "Aus dem PDF zitieren", text: "Markier Text und klick „Zitieren“: Er landet mit Rücksprung-Link in der Notiz daneben. `⌘C` und `⌘V` geht auch." },
  { id: "lecture", group: "PDF & iPad", title: "In der Vorlesung mitschreiben", text: "Das Stift-Symbol oben im PDF öffnet eine Notiz daneben. Jeder Absatz merkt sich die Seite, die du gerade siehst." },
  { id: "ipad", group: "PDF & iPad", title: "Auf dem iPad schreiben", text: "Das Tablet-Symbol legt ein PDF in OneDrive. Was du dort mit dem Stift schreibst, erscheint hier von selbst und ist durchsuchbar." },
  { id: "cards", group: "Lernen", open: "prism:lernen", when: "prism:lernen", title: "Karten direkt in Notizen", text: "`Frage :: Antwort` ist eine Karte, `Begriff ;; Definition` fragt beide Richtungen ab, `{{…}}` macht eine Lücke." },
  { id: "cover", group: "Lernen", title: "Bilder abdecken", text: "Fahr in einer Notiz über ein Bild oder Diagramm und klick „Abdecken“. Jedes Rechteck wird eine Karteikarte." },
  { id: "exam", group: "Lernen", open: "prism:lernen", title: "Auf Klausuren planen", text: "Trag unter „Lernen“ einen Termin ein. Prism verteilt die neuen Karten so, dass bis dahin alles einmal sitzt." },
  { id: "subject", group: "Organisieren", open: "prism:fach", when: "prism:fach", title: "Alles zu einem Fach", text: "Jeder Ordner ist ein Fach. Seine Seite zeigt Klausur, Karten, Aufgaben, gelesene PDFs und neue Markierungen." },
  { id: "tasks", group: "Organisieren", open: "prism:aufgaben", when: "prism:aufgaben", title: "Aufgaben in normalem Deutsch", text: "„Blatt 5 abgeben bis Freitag 14 Uhr“ reicht, Prism erkennt den Termin und erinnert dich. `- [ ]` in jeder Notiz zählt auch." },
  { id: "search", group: "Organisieren", title: "Alles finden", text: "`⌘K` durchsucht Notizen, PDFs und deine Handschrift und führt Befehle aus, zum Beispiel „Backup“ oder „Fach: …“." },
  { id: "training", group: "Organisieren", open: "prism:training", when: "prism:training", title: "Kraft und Ausdauer", text: "Trag Sätze und Gewichte ein, Schwimmen in Bahnen, Laufen und Radfahren mit Strecke und Zeit. Prism rechnet Tempo, Bestleistungen und deine Woche aus." },
  { id: "plan", group: "Organisieren", open: "prism:training", title: "Trainingsplan und Wochenziele", text: "Leg unter „Training“ feste Tage und Ziele fest. Was heute ansteht, siehst du auf der Startseite und bei den Aufgaben. Erledigt ist es, sobald du es einträgst." },
  { id: "graph", group: "Organisieren", open: "prism:graph", when: "prism:graph", title: "Den Graphen gruppieren", text: "Nach Ordnern, Tags oder Themen. Ein Klick in die Legende zoomt auf die Gruppe, Doppelklick zeigt wieder alles." },
  { id: "split", group: "Organisieren", title: "Zwei Dinge nebeneinander", text: "`⌘⇧D` teilt die Ansicht. Tabs und Dateien lassen sich hinüberziehen, `⌘`-Klick öffnet gleich daneben." },
  { id: "python", group: "Code & Diagramme", title: "Python in der Notiz", text: "Ein `python`-Block läuft mit `⇧↵`. Mit `a = slider(\"a\", 0, 10)` bekommst du einen Regler, Plots erscheinen darunter." },
  { id: "sql", group: "Code & Diagramme", title: "SQL üben", text: "Leg oben in der Notiz Tabellen an und frag sie darunter ab. Jeder Lauf beginnt mit einer leeren Datenbank." },
  { id: "drawio", group: "Code & Diagramme", when: "diagram", title: "draw.io-Diagramme", text: "`/draw.io` bettet ein Diagramm ein. Doppelklick vergrößert, Ziehen verschiebt. Änderungen aus draw.io erscheinen von selbst." },
];

export const SHORTCUTS: { group: string; keys: [string, string][] }[] = [
  {
    group: "Überall",
    keys: [["⌘K", "Suchen und Befehle"], ["⌘N", "Neue Notiz"], ["⌘D", "Tagesnotiz"], ["⌘W", "Tab schließen"], ["⌘1 – ⌘9", "Zum Tab springen"], ["⌘⇧D", "Ansicht teilen"], ["⌘⇧S", "Seitenleiste"], ["⌘⇧R", "Rechtes Panel"], ["⌘,", "Einstellungen"], ["⌘.", "Diese Hilfe"]],
  },
  {
    group: "Schreiben",
    keys: [["⌘B", "Fett"], ["⌘I", "Kursiv"], ["⌘E", "Code"], ["⌘M", "Formel"], ["⇥ ⇧⇥", "Ein- und ausrücken"], ["⌥↑ ⌥↓", "Block verschieben"], ["⌘↵", "Block einklappen"], ["⇧↵", "Zelle ausführen"], ["⌘⇧↵", "Alle Zellen ausführen"], ["⌘⇧V", "Ohne Link einfügen"]],
  },
  {
    group: "PDF",
    keys: [["⌘F", "Im PDF suchen"], ["⌘+ ⌘−", "Zoomen"], ["⌘0", "An Breite anpassen"], ["⌘C", "Als Link kopieren"], ["⌫", "Markierung löschen"]],
  },
  { group: "Karten lernen", keys: [["Leertaste", "Antwort zeigen"], ["1 2 3 4", "Nochmal, Schwer, Gut, Einfach"]] },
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
