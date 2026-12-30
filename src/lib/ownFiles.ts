import { useStore } from "../store";
import { bothNames } from "./i18n";

/**
 * Path of a file that Prism itself creates, for example ownFile((name) => `${name("Aufgaben")}.md`).
 * A file that already exists is used in either language; a new one gets the name in the chosen language.
 */
export function ownFile(path: (name: (de: string) => string) => string): string {
  const [first, second] = [0, 1].map((i) => path((de) => bothNames(de)[i]));
  const files = useStore.getState().files;
  return !files.some((f) => f.path === first) && files.some((f) => f.path === second) ? second : first;
}
