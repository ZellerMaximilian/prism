import { useEffect, useState } from "react";
import { api } from "./api";
import { resolveTarget, useStore } from "../store";
import { tx, txErr } from "./i18n";

/**
 * Shows .drawio files as pictures. draw.io's own code does the drawing, in a sandboxed iframe
 * (public/drawio/render.html) that is started when needed and dropped when idle. That code is not
 * part of this repository: scripts/assets.mjs copies it from the installed draw.io app.
 */

export interface Diagram {
  src: string;
  w: number;
  h: number;
  pages: string[];
  page: number;
}

const IDLE = 90_000;
const TIMEOUT = 30_000;

let frame: HTMLIFrameElement | null = null;
let ready: Promise<Window> | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let seq = 0;
const waiting = new Map<number, { resolve(d: Diagram): void; reject(e: Error): void }>();

function stop() {
  frame?.remove();
  frame = null;
  ready = null;
}

function start(): Promise<Window> {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    const f = document.createElement("iframe");
    frame = f;
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("aria-hidden", "true");
    f.tabIndex = -1;
    f.style.cssText = "position:fixed;left:-3000px;top:0;width:1200px;height:900px;border:0;visibility:hidden;pointer-events:none";
    const failed = setTimeout(() => {
      stop();
      reject(new Error(tx("Der Diagramm-Zeichner startet nicht")));
    }, TIMEOUT);
    const onReady = (e: MessageEvent) => {
      if (e.source !== f.contentWindow || !e.data?.ready) return;
      window.removeEventListener("message", onReady);
      clearTimeout(failed);
      if (e.data.missing) {
        stop();
        return reject(new Error(tx("Prism wurde ohne draw.io gebaut. draw.io installieren, dann „npm run assets“ ausführen und Prism neu bauen.")));
      }
      resolve(f.contentWindow!);
    };
    window.addEventListener("message", onReady);
    f.src = `${import.meta.env.BASE_URL}drawio/render.html`;
    document.body.appendChild(f);
  });
  return ready;
}

window.addEventListener("message", (e) => {
  if (!frame || e.source !== frame.contentWindow) return;
  if (e.data?.fail) return console.warn("draw.io:", e.data.fail);
  const w = waiting.get(e.data?.id);
  if (!w) return;
  waiting.delete(e.data.id);
  if (e.data.error) w.reject(new Error(e.data.error));
  else
    w.resolve({
      // As an <img> the drawing can neither run scripts nor load anything.
      src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(e.data.svg),
      w: e.data.w,
      h: e.data.h,
      pages: e.data.pages,
      page: e.data.page,
    });
});

async function render(xml: string, page: number | string): Promise<Diagram> {
  clearTimeout(idle);
  const win = await start();
  const id = ++seq;
  try {
    return await new Promise<Diagram>((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      setTimeout(() => waiting.delete(id) && reject(new Error(tx("Zeitüberschreitung beim Zeichnen"))), TIMEOUT);
      win.postMessage({ id, xml, page }, "*");
    });
  } finally {
    clearTimeout(idle);
    idle = setTimeout(() => !waiting.size && stop(), IDLE);
  }
}

const cache = new Map<string, Promise<Diagram>>();

/** Page: name or index. The result is kept until the file changes. */
export function loadDiagram(path: string, page: number | string, stamp: number): Promise<Diagram> {
  const key = `${useStore.getState().vault}|${path}|${page}|${stamp}`;
  let p = cache.get(key);
  if (!p) {
    p = api.readBinary(path).then((b) => render(new TextDecoder().decode(b), page));
    p.catch(() => cache.delete(key));
    cache.set(key, p);
    if (cache.size > 40) cache.delete(cache.keys().next().value!);
  }
  return p;
}

/** Keep calling back with the current drawing while the file changes. Returns a stop function. */
export function watchDiagram(path: string, page: number | string, show: (d: Diagram | null, error?: string) => void) {
  let live = true;
  let shown = -1;
  let busy = false;
  const check = async () => {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const [stamp] = await api.fileStamps([path]);
      if (live && stamp !== shown) {
        shown = stamp;
        if (!stamp) show(null, tx("Datei nicht gefunden"));
        else {
          const d = await loadDiagram(path, page, stamp);
          if (live) show(d);
        }
      }
    } catch (e) {
      if (live) show(null, e instanceof Error ? e.message : txErr(e));
    }
    busy = false;
  };
  void check();
  const t = setInterval(() => void check(), 2500);
  return () => {
    live = false;
    clearInterval(t);
  };
}

export function useDiagram(path: string, page: number | string) {
  const [state, setState] = useState<{ d: Diagram | null; error?: string }>({ d: null });
  useEffect(() => watchDiagram(path, page, (d, error) => setState({ d, error })), [path, page]);
  return state;
}

/** Fill the placeholders left by miniMarkdown (cards, tables, previews). */
export function wireDiagrams(root: HTMLElement) {
  root.querySelectorAll<HTMLImageElement>("img[data-diagram]").forEach((img) => {
    const file = resolveTarget(useStore.getState().files, img.dataset.diagram!);
    if (!file || img.src) return;
    void api
      .fileStamps([file.path])
      .then(([s]) => loadDiagram(file.path, img.dataset.page || 0, s))
      .then((d) => {
        img.width = Math.round(d.w);
        img.src = d.src;
      })
      .catch((e) => (img.alt = String(e)));
  });
}
