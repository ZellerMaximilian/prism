import { create } from "zustand";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { api } from "./api";
import { useStore } from "../store";
import { refreshVaultData, useVaultData } from "./vaultData";
import { DEFAULT_REMINDERS, Reminder, ReminderPrefs, reminders } from "./deadlines";
import { useLearnSettings } from "../learn/settings";
import { openAt } from "../views/common";
import { tx } from "./i18n";

interface ReminderState {
  prefs: ReminderPrefs;
  loaded: boolean;
  load(): Promise<void>;
  save(p: ReminderPrefs): Promise<void>;
}

export const useReminderPrefs = create<ReminderState>((set) => ({
  prefs: DEFAULT_REMINDERS,
  loaded: false,
  async load() {
    const raw = await api.kvGet("reminder-prefs").catch(() => null);
    let prefs = DEFAULT_REMINDERS;
    try {
      if (raw) prefs = { ...DEFAULT_REMINDERS, ...JSON.parse(raw) };
    } catch {}
    set({ prefs, loaded: true });
  },
  async save(prefs) {
    set({ prefs });
    await api.kvSet("reminder-prefs", JSON.stringify(prefs));
  },
}));

let sent = new Map<string, number>();
let timer: number | null = null;
/** Reminder keys seen by an earlier check this session; a reminder that is already past when it first appears (task just created or moved) is not sent. */
let seen = new Set<string>();
let firstCheck = true;
/** Reminders older than this when Prism starts are skipped (you were away). */
const STALE = 12 * 3_600_000;

async function notifySystem(title: string, body: string) {
  try {
    let ok = await isPermissionGranted();
    if (!ok) ok = (await requestPermission()) === "granted";
    if (ok) sendNotification({ title, body });
  } catch {
    // not available (e.g. browser preview) – the in-app toast is enough
  }
}

function fire(r: Reminder, prefs: ReminderPrefs) {
  if (prefs.system) void notifySystem(r.title, r.body);
  const task = r.task;
  useStore.getState().notify(`⏰ ${r.title} – ${r.body}`, task ? { label: tx("Öffnen"), run: () => openAt(task.path, task.line) } : { label: tx("Lernen"), run: () => useStore.getState().openFile("prism:lernen") });
}

async function check() {
  const vault = useStore.getState().vault;
  if (!vault) return;
  if (!useVaultData.getState().loaded) await refreshVaultData();
  const prefsState = useReminderPrefs.getState();
  if (!prefsState.loaded) await prefsState.load();
  const learn = useLearnSettings.getState();
  if (!learn.loaded) await learn.load();
  const now = Date.now();
  const list = reminders(useVaultData.getState().tasks, useLearnSettings.getState().exams, useReminderPrefs.getState().prefs);
  let changed = false;
  for (const r of list) {
    const isNew = !seen.has(r.key);
    seen.add(r.key);
    if (r.at > now || sent.has(r.key)) continue;
    sent.set(r.key, now);
    changed = true;
    // On start: catch up on what was missed while Prism was closed. Later: only reminders whose time just came.
    if (now - r.at < STALE && (firstCheck || !isNew)) fire(r, useReminderPrefs.getState().prefs);
  }
  firstCheck = false;
  if (changed) {
    // forget entries older than 60 days
    for (const [k, t] of sent) if (now - t > 60 * 86_400_000) sent.delete(k);
    await api.kvSet("reminders-sent", JSON.stringify([...sent])).catch(() => {});
  }
}

/** Start checking deadlines every 30 s (call once per vault). */
export async function startReminders() {
  if (timer != null) clearInterval(timer);
  seen = new Set();
  firstCheck = true;
  const raw = await api.kvGet("reminders-sent").catch(() => null);
  try {
    sent = new Map(raw ? JSON.parse(raw) : []);
  } catch {
    sent = new Map();
  }
  await check().catch(() => {});
  timer = window.setInterval(() => void check().catch(() => {}), 30_000);
}

/** Send a test notification so macOS asks for permission right away. */
export async function testNotification() {
  await notifySystem("Prism", tx("So sehen Erinnerungen aus. 👋"));
  useStore.getState().notify(tx("Test-Erinnerung gesendet – erscheint sie nicht, erlaube Prism in den Systemeinstellungen → Mitteilungen."));
}
