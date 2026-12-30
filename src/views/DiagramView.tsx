import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { baseName } from "../lib/api";
import { useDiagram } from "../lib/drawio";
import { tx } from "../lib/i18n";

/** A .drawio file in its own tab: look, zoom, switch pages. Editing happens in draw.io. */
export function DiagramView({ path }: { path: string }) {
  const [page, setPage] = useState(0);
  /** null = fit the window */
  const [zoom, setZoom] = useState<number | null>(null);
  const { d, error } = useDiagram(path, page);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = d ? Math.min(1.5, (size.w - 48) / d.w, (size.h - 48) / d.h) : 1;
  const scale = zoom ?? fit;
  /** Zoom, keeping the given point of the window where it is (default: the middle). */
  const zoomAt = (z: number, cx?: number, cy?: number) => {
    const el = box.current;
    if (!el) return;
    const next = Math.min(8, Math.max(0.05, z));
    const r = el.getBoundingClientRect();
    const x = cx === undefined ? r.width / 2 : cx - r.left;
    const y = cy === undefined ? r.height / 2 : cy - r.top;
    const img = el.querySelector("img")?.getBoundingClientRect();
    const px = img ? (x + r.left - img.left) / scale : 0;
    const py = img ? (y + r.top - img.top) / scale : 0;
    setZoom(next);
    requestAnimationFrame(() => {
      const now = el.querySelector("img")?.getBoundingClientRect();
      if (now) el.scrollBy(now.left + px * next - (r.left + x), now.top + py * next - (r.top + y));
    });
  };
  const pan = (e: React.MouseEvent) => {
    const el = box.current;
    if (e.button !== 0 || !el) return;
    e.preventDefault();
    let { clientX: x, clientY: y } = e;
    el.classList.add("panning");
    const move = (ev: MouseEvent) => {
      el.scrollBy(x - ev.clientX, y - ev.clientY);
      x = ev.clientX;
      y = ev.clientY;
    };
    const up = () => {
      el.classList.remove("panning");
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomAt(scale * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scale]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pdf-toolbar">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto text-xs">
          {d && d.pages.length > 1
            ? d.pages.map((p, i) => (
                <button key={i} className={`diagram-page ${i === d.page ? "on" : ""}`} onClick={() => setPage(i)}>
                  {p}
                </button>
              ))
            : <span className="truncate text-[var(--fg-muted)]">{baseName(path)}</span>}
        </div>
        <div className="flex items-center gap-1 text-xs text-[var(--fg-muted)]">
          <button className="icon-btn" title={tx("Verkleinern")} onClick={() => zoomAt(scale / 1.4)}>
            <Minus size={14} />
          </button>
          <button className="w-12 rounded px-1 py-0.5 tabular-nums hover:bg-[var(--hover)]" title={tx("Alles zeigen")} onClick={() => setZoom(null)}>
            {Math.round(scale * 100)}%
          </button>
          <button className="icon-btn" title={tx("Vergrößern")} onClick={() => zoomAt(scale * 1.4)}>
            <Plus size={14} />
          </button>
        </div>
      </div>
      <div ref={box} className="diagram-scroll" onMouseDown={pan} title={zoom === null ? tx("Doppelklick vergrößert") : undefined}
        onDoubleClick={(e) => (zoom === null ? zoomAt(Math.max(1, fit * 2), e.clientX, e.clientY) : setZoom(null))}>
        {error && <div className="p-8 text-sm text-red-500">{tx("Diagramm kann nicht angezeigt werden:")} {error}</div>}
        {!d && !error && <div className="p-8 text-sm text-[var(--fg-muted)]">{tx("Zeichne Diagramm …")}</div>}
        {d && <img src={d.src} alt={baseName(path)} draggable={false} style={{ width: d.w * scale, height: d.h * scale }} />}
      </div>
    </div>
  );
}
