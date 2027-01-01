import { api, stem } from "./api";
import { stripFrontmatter } from "./frontmatter";
import { blockMd, wireLinks } from "./miniMarkdown";
import { noteText } from "./noteEdit";
import { cellLang } from "../editor/codeBlocks";
import { outputEl, type Out } from "../editor/cells";
import { useStore } from "../store";
import { tx, txErr } from "./i18n";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Lay the note out as a white page and open the print window of macOS, which also saves PDFs. */
export async function printNote(path: string) {
  try {
    const text = stripFrontmatter(await noteText(path));
    document.getElementById("print")?.remove();
    const page = document.createElement("article");
    page.id = "print";
    page.className = "md";
    const title = document.createElement("h1");
    title.textContent = stem(path);
    const body = document.createElement("div");
    // Daily notes start with their date as a heading, which makes a better title than the file name.
    const own = text.match(/^\s*#\s+(.+)\n/);
    if (own) title.textContent = own[1];
    body.innerHTML = blockMd(own ? text.slice(own[0].length) : text, { cloze: "plain", maxLines: Infinity });
    page.append(title, body);
    await addOutputs(path, body);
    // Behind the app until it prints, so pictures load and diagrams are drawn.
    document.body.append(page);
    wireLinks(page);
    const images = [...page.querySelectorAll("img")];
    for (let i = 0; i < 50 && images.some((x) => !(x.src && x.complete) && !(x.alt && x.dataset.diagram)); i++) await pause(60);
    const before = document.title;
    document.title = stem(path);
    window.addEventListener("afterprint", () => (document.title = before), { once: true });
    // The page stays (hidden) until the next time: macOS reads it while its window is open.
    await window.print();
  } catch (e) {
    useStore.getState().notify(tx`Drucken fehlgeschlagen: ${txErr(e)}`);
  }
}

/** Saved results of Python and SQL cells below their code. */
async function addOutputs(path: string, body: HTMLElement) {
  const saved: { lang?: string; outputs?: Out[] }[] = JSON.parse((await api.cellsLoad(path).catch(() => null)) ?? "[]");
  const next: Record<string, number> = { python: 0, sql: 0 };
  body.querySelectorAll<HTMLElement>(".md-code").forEach((pre) => {
    const lang = cellLang(pre.dataset.info ?? "");
    if (!lang) return;
    const cell = saved.filter((x) => (x.lang ?? "python") === lang)[next[lang]++];
    for (const o of [...(cell?.outputs ?? [])].reverse()) pre.after(outputEl(o));
  });
}
