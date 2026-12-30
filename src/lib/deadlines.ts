import { DUE_RE, REMIND_RE, Task } from "./vaultData";
import { appendBlock, isoDate, noteText, replaceLines } from "./noteEdit";
import { Exam } from "../learn/settings";

const DAY = 86_400_000;
const WEEKDAYS = ["sonntag", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag"];
const SHORT = ["so", "mo", "di", "mi", "do", "fr", "sa"];

/**
 * German quick-entry: "Übungsblatt 5 abgeben bis Freitag 14 Uhr" → text + date + time.
 * Understands heute, morgen, übermorgen, Wochentage (nächster), "in 3 Tagen/Wochen",
 * 15.12. / 15.12.2026 / 2026-12-15, "14 Uhr", "14:30", "nächste Woche".
 */
export function parseQuick(input: string, now = new Date()): { text: string; date: string | null; time: string | null } {
  let text = ` ${input} `;
  let date: Date | null = null;
  let time: string | null = null;
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = text.match(re);
    if (m) {
      fn(m);
      text = text.replace(m[0], " ");
    }
  };
  const base = new Date(now);
  base.setHours(12, 0, 0, 0);
  const plus = (n: number) => new Date(base.getTime() + n * DAY);

  take(/\s(?:um\s)?(\d{1,2})[:.](\d{2})(?:\s?uhr)?(?=\s)/i, (m) => (time = `${m[1].padStart(2, "0")}:${m[2]}`));
  if (!time) take(/\s(?:um\s)?(\d{1,2})\s?uhr(?=\s)/i, (m) => (time = `${m[1].padStart(2, "0")}:00`));
  take(/\s(\d{4})-(\d{2})-(\d{2})(?=\s)/, (m) => (date = new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00`)));
  if (!date)
    take(/\s(?:am\s|bis\s)?(\d{1,2})\.(\d{1,2})\.(\d{2,4})?(?=\s)/, (m) => {
      let y = m[3] ? Number(m[3].length === 2 ? "20" + m[3] : m[3]) : base.getFullYear();
      let d = new Date(y, Number(m[2]) - 1, Number(m[1]), 12);
      if (!m[3] && d.getTime() < base.getTime() - DAY) d = new Date(++y, Number(m[2]) - 1, Number(m[1]), 12);
      date = d;
    });
  if (!date) take(/\s(?:bis\s)?übermorgen(?=\s)/i, () => (date = plus(2)));
  if (!date) take(/\s(?:bis\s)?morgen(?=\s)/i, () => (date = plus(1)));
  if (!date) take(/\s(?:bis\s)?heute(?=\s)/i, () => (date = plus(0)));
  if (!date) take(/\sin\s(\d+)\s(tag|tagen|woche|wochen)(?=\s)/i, (m) => (date = plus(Number(m[1]) * (/^w/i.test(m[2]) ? 7 : 1))));
  if (!date) take(/\s(?:bis\s)?nächste\swoche(?=\s)/i, () => (date = plus(7 - ((base.getDay() + 6) % 7))));
  if (!date)
    take(new RegExp(`\\s(?:bis\\s|am\\s|nächsten\\s|kommenden\\s)*(${WEEKDAYS.join("|")}|${SHORT.join("|")})\\.?(?=\\s)`, "i"), (m) => {
      const k = m[1].toLowerCase();
      const wd = WEEKDAYS.indexOf(k) >= 0 ? WEEKDAYS.indexOf(k) : SHORT.indexOf(k);
      let diff = (wd - base.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      date = plus(diff);
    });
  if (time && !date) date = plus(0);
  text = text.replace(/\s+bis\s*$/i, " ").replace(/\s{2,}/g, " ").trim();
  return { text, date: date ? isoDate(date) : null, time };
}

/** Moment of a deadline; date-only deadlines count as the end of that day. */
export function dueAt(date: string, time: string | null) {
  return new Date(`${date}T${time ?? "23:59"}:00`).getTime();
}

export interface ReminderPrefs {
  /** for deadlines without time: evening before at this hour (null = off) */
  dayBefore: number | null;
  /** morning of the deadline day at this hour (null = off) */
  morning: number | null;
  /** for deadlines with a time: minutes before (null = off) */
  minutesBefore: number | null;
  /** macOS notifications (else only inside Prism) */
  system: boolean;
}
export const DEFAULT_REMINDERS: ReminderPrefs = { dayBefore: 18, morning: 8, minutesBefore: 60, system: true };

export interface Reminder {
  key: string;
  at: number;
  title: string;
  body: string;
  task?: Task;
  exam?: Exam;
}

const at = (date: string, hour: number, minute = 0) => {
  const d = new Date(`${date}T12:00:00`);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
};

const relMs = (s: string) => {
  const m = s.match(/^(\d+)\s?([a-zA-Z]+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const u = m[2].toLowerCase();
  if (u.startsWith("m")) return n * 60_000;
  if (u.startsWith("h") || u.startsWith("s")) return n * 3_600_000;
  if (u.startsWith("w")) return n * 7 * DAY;
  return n * DAY;
};

/** Clean text of a task for display (without date, reminder and the checkbox). */
export const taskLabel = (t: Task) =>
  t.text.replace(new RegExp(DUE_RE.source, "u"), "").replace(new RegExp(REMIND_RE.source, "iu"), "").replace(/\s{2,}/g, " ").trim();

const fmtWhen = (date: string, time: string | null) => {
  const d = new Date(`${date}T12:00:00`);
  const diff = Math.round((d.getTime() - new Date(new Date().setHours(12, 0, 0, 0)).getTime()) / DAY);
  const day = diff === 0 ? "heute" : diff === 1 ? "morgen" : d.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
  return time ? `${day} um ${time}` : day;
};

/** All reminders of open tasks and upcoming exams. */
export function reminders(tasks: Task[], exams: Exam[], prefs: ReminderPrefs): Reminder[] {
  const out: Reminder[] = [];
  for (const t of tasks) {
    if (t.done || !t.due) continue;
    const label = taskLabel(t).replace(/#[\p{L}\d_/-]+/gu, "").trim() || "Aufgabe";
    const id = `${t.path}|${label}|${t.due}|${t.time ?? ""}`;
    const body = `Fällig ${fmtWhen(t.due, t.time)}`;
    if (t.remind) {
      const abs = t.remind.match(/^(\d{4}-\d{2}-\d{2})(?:[ T]+(\d{1,2}:\d{2}))?$/);
      const when = abs ? new Date(`${abs[1]}T${(abs[2] ?? "09:00").padStart(5, "0")}:00`).getTime() : (() => {
        const ms = relMs(t.remind!);
        return ms == null ? null : new Date(`${t.due}T${t.time ?? "09:00"}:00`).getTime() - ms;
      })();
      if (when) out.push({ key: `${id}|r|${t.remind}`, at: when, title: label, body, task: t });
      continue;
    }
    if (t.time) {
      if (prefs.minutesBefore != null) out.push({ key: `${id}|m${prefs.minutesBefore}`, at: dueAt(t.due, t.time) - prefs.minutesBefore * 60_000, title: label, body, task: t });
      if (prefs.dayBefore != null) out.push({ key: `${id}|vortag`, at: dueAt(t.due, t.time) - DAY, title: label, body: `Morgen um ${t.time} fällig`, task: t });
    } else {
      if (prefs.dayBefore != null) out.push({ key: `${id}|vortag`, at: at(t.due, prefs.dayBefore) - DAY, title: label, body: "Morgen fällig", task: t });
      if (prefs.morning != null) out.push({ key: `${id}|morgens`, at: at(t.due, prefs.morning), title: label, body: "Heute fällig", task: t });
    }
  }
  for (const e of exams) {
    const id = `exam|${e.id}|${e.date}`;
    if (prefs.dayBefore != null) out.push({ key: `${id}|vortag`, at: at(e.date, prefs.dayBefore) - DAY, title: `🎓 ${e.name}`, body: `Klausur morgen${e.time ? ` um ${e.time}` : ""} – viel Erfolg beim letzten Wiederholen!`, exam: e });
    if (prefs.morning != null) out.push({ key: `${id}|morgens`, at: e.time ? Math.min(at(e.date, prefs.morning), new Date(`${e.date}T${e.time}:00`).getTime() - 3_600_000) : at(e.date, prefs.morning), title: `🎓 ${e.name}`, body: `Heute${e.time ? ` um ${e.time}` : ""}. Du schaffst das!`, exam: e });
  }
  return out;
}

/** Rewrite the deadline of a task line (null = remove). */
export async function setDue(t: Task, date: string | null, time: string | null) {
  const lines = (await noteText(t.path)).split("\n");
  let line = lines[t.line] ?? "";
  line = line.replace(new RegExp(`\\s*${DUE_RE.source}`, "u"), "");
  if (date) line = line.replace(/\s*$/, "") + ` 📅 ${date}${time ? " " + time : ""}`;
  await replaceLines(t.path, t.line, t.line, line);
}

/** Inbox for quick-added tasks. */
export const INBOX = "Aufgaben.md";

export async function addTask(text: string, date: string | null, time: string | null, tag: string | null) {
  const line = `- [ ] ${text.trim()}${tag ? ` #${tag}` : ""}${date ? ` 📅 ${date}${time ? " " + time : ""}` : ""}`;
  await appendBlock(INBOX, line, "# Aufgaben\n\nNeue Aufgaben aus der Aufgaben-Ansicht landen hier.");
}
