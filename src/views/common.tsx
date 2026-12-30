import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, Annotation } from "../lib/api";
import { resolveTarget } from "../store";
import { pdfSnippet } from "../components/HoverPreview";
import { useStore } from "../store";
import { registry } from "../editor/registry";
import { refreshVaultData, useVaultData } from "../lib/vaultData";
import { blockMd, inlineMd, wireLinks } from "../lib/miniMarkdown";
import { LOCALE, tx } from "../lib/i18n";

/** Open a note and put the cursor on a line (0-based). */
export function openAt(path: string, line: number, opts: { pane?: number | "other" } = {}) {
  useStore.getState().openFile(path, opts);
  let tries = 0;
  const go = () => {
    if (registry.get(path)) registry.scrollToLine(path, line + 1);
    else if (tries++ < 40) setTimeout(go, 50);
  };
  setTimeout(go, 30);
}

/** Load all notes once a view needs them (kept fresh afterwards). */
export function useVault() {
  const data = useVaultData();
  useEffect(() => {
    if (!data.loaded) void refreshVaultData();
  }, [data.loaded]);
  return data;
}

/** "heute", "gestern", "vor 5 Tagen", then the date */
export const ago = (ms: number) => {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const d = Math.round((day(Date.now()) - day(ms)) / 86_400_000);
  return d < 1 ? tx("heute") : d === 1 ? tx("gestern") : d < 30 ? tx`vor ${d} Tagen` : new Date(ms).toLocaleDateString(LOCALE);
};

/** Rendered markdown with clickable links and KaTeX. */
export function Md({ text, block = true, cloze, className }: { text: string; block?: boolean; cloze?: "hide" | "show" | "plain"; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = block ? blockMd(text, { cloze }) : inlineMd(text, { cloze });
  useLayoutEffect(() => {
    if (ref.current) wireLinks(ref.current);
  }, [html]);
  return <div ref={ref} className={`md ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function ViewHeader({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="view-head">
      <div>
        <h1>{title}</h1>
        {sub && <div className="view-sub">{sub}</div>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

/** Images of the PDF passages linked in a text ([[x.pdf#ann=…]]), e.g. on the back of a flashcard. */
export function PdfRefs({ text }: { text: string }) {
  const [imgs, setImgs] = useState<{ src: string; key: string; pdf: string; ann: string }[]>([]);
  useEffect(() => {
    let live = true;
    const refs = [...text.matchAll(/\[\[([^\]|#]+\.pdf)#ann=([\w-]+)/gi)].slice(0, 3);
    void Promise.all(
      refs.map(async ([, name, id]) => {
        const file = resolveTarget(useStore.getState().files, name);
        if (!file) return null;
        const ann = (await api.listAnnotations(file.path)).find((a: Annotation) => a.id === id);
        if (!ann) return null;
        const img = await pdfSnippet(file.path, ann.page, ann);
        return { src: img.src, key: id, pdf: file.path, ann: id };
      }),
    ).then((r) => live && setImgs(r.filter((x): x is NonNullable<typeof x> => !!x)));
    return () => {
      live = false;
    };
  }, [text]);
  return (
    <>
      {imgs.map((i) => (
        <img
          key={i.key}
          className="card-pdf"
          src={i.src}
          alt=""
          title={tx("Im PDF öffnen")}
          onClick={() => useStore.getState().openFile(i.pdf, { pane: "other", jump: { annId: i.ann } })}
        />
      ))}
    </>
  );
}
