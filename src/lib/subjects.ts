import { bothNames } from "./i18n";
import { Task } from "./vaultData";
import { baseName } from "./api";

/** A subject is simply a folder: "Uni/Analysis 2", or "Sport" if the files lie right in there. */

const NOT_A_SUBJECT = new Set(["Daily", "Training", "attachments", "iPad", ...bothNames("Vorlagen")]);

/** Group by the first two folder levels; null for files at the top and for Prism's own folders. */
export function subjectOf(path: string): string | null {
  const parts = path.split("/");
  if (parts.length < 2 || NOT_A_SUBJECT.has(parts[0])) return null;
  return parts.length > 2 ? parts.slice(0, 2).join("/") : parts[0];
}

export const within = (path: string, folder: string) => path.startsWith(folder + "/");

/** Tasks in the notes of the folder, or anywhere else with its name as a tag (#analysis-2). */
export function tasksOf(tasks: Task[], folder: string) {
  const name = baseName(folder).toLowerCase();
  const tags = new Set([name.replace(/\s+/g, "-"), name.replace(/\s+/g, "")]);
  return tasks.filter((t) => within(t.path, folder) || t.tags.some((x) => tags.has(x)));
}
