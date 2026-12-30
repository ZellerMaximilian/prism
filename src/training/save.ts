import { useStore } from "../store";
import { dailyTemplate } from "../lib/templates";
import { appendBlock, noteText, replaceLines } from "../lib/noteEdit";
import { fmtDate } from "./workouts";
import { LOCALE, tx } from "../lib/i18n";

/** Write a workout table (strength or endurance): over the old one, or into the daily note of `date`. */
export async function saveWorkout(o: {
  old: { path: string; start: number; end: number } | null;
  date: string;
  title: string;
  table: string;
  feel: string;
}) {
  // The blank line matters: text right below a table counts as another row.
  const feelLine = o.feel.trim() ? tx`\n\nGefühl: ${o.feel.trim()}/10 #training` : "";
  const notify = (s: string) => useStore.getState().notify(s);
  if (o.old) {
    // Replace the table (and an existing "Gefühl" line right below it).
    const { path, start, end: tableEnd } = o.old;
    const text = (await noteText(path)).split("\n");
    let end = tableEnd;
    for (let k = tableEnd + 1; k < Math.min(text.length, tableEnd + 3); k++) {
      if (/(gefühl|feeling):/i.test(text[k])) end = k;
      else if (text[k].trim()) break;
    }
    await replaceLines(path, start, end, o.table + feelLine);
    return notify(tx("Workout gespeichert"));
  }
  const path = `Daily/${o.date}.md`;
  const block = `## ${o.title}\n\n${o.table}${feelLine}`;
  if (useStore.getState().files.some((f) => f.path === path)) {
    // Put it under "## Training" if the daily note has that heading and it is still empty.
    const text = (await noteText(path)).split("\n");
    const h = text.findIndex((l) => /^##\s+training\s*$/i.test(l));
    const nextHead = h >= 0 ? text.findIndex((l, k) => k > h && /^#{1,2}\s/.test(l)) : -1;
    const sectionEmpty = h >= 0 && text.slice(h + 1, nextHead < 0 ? text.length : nextHead).every((l) => !l.trim());
    if (sectionEmpty) await replaceLines(path, h + 1, h, `\n${o.table}${feelLine}\n`);
    else await appendBlock(path, block);
  } else {
    const day = new Date(o.date + "T12:00:00").toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    await appendBlock(path, block, (await dailyTemplate(day)).replace(/^##\s+Training\s*\n+/im, ""));
  }
  notify(tx`${o.title} am ${fmtDate(o.date)} eingetragen`);
}
