import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Mask, useOcclusionDialog } from "../lib/occlusion";
import { useStore } from "../store";
import { count, tx, txErr } from "../lib/i18n";

/** Smaller than this (thousandths) is a click, not a cover. */
const MIN = 8;

/** Draw rectangles over a picture; every rectangle becomes a flashcard. */
export function OcclusionDialog() {
  const editing = useOcclusionDialog((s) => s.editing);
  return editing ? <Editor key={editing.src} {...editing} /> : null;
}

function Editor({ src, masks: initial, save }: { src: string; masks: Mask[]; save(m: Mask[]): unknown }) {
  const [masks, setMasks] = useState(initial);
  const [draft, setDraft] = useState<Mask | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const close = () => useOcclusionDialog.setState({ editing: null });
  const done = async () => {
    close();
    try {
      await save(masks);
    } catch (e) {
      useStore.getState().notify(txErr(e));
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") close();
      if (e.key === "Enter") void done();
      if (e.key === "Backspace" || (e.metaKey && e.key === "z")) {
        e.preventDefault();
        setMasks((m) => m.slice(0, -1));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const draw = (e: React.MouseEvent) => {
    if (e.button !== 0 || !area.current) return;
    e.preventDefault();
    const box = area.current.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => ({
      x: Math.min(1000, Math.max(0, ((ev.clientX - box.left) / box.width) * 1000)),
      y: Math.min(1000, Math.max(0, ((ev.clientY - box.top) / box.height) * 1000)),
    });
    const a = at(e);
    let cur: Mask | null = null;
    const move = (ev: MouseEvent) => {
      const b = at(ev);
      cur = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
      setDraft(cur);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      setDraft(null);
      const m = cur;
      if (m && m.w > MIN && m.h > MIN) setMasks((list) => [...list, { x: Math.round(m.x), y: Math.round(m.y), w: Math.round(m.w), h: Math.round(m.h) }]);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const pos = (m: Mask) => ({ left: `${m.x / 10}%`, top: `${m.y / 10}%`, width: `${m.w / 10}%`, height: `${m.h / 10}%` });
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal occ-modal">
        <div className="modal-head">
          <h2>{tx("Abdeck-Karten")}</h2>
          <button className="icon-btn" onClick={close} aria-label={tx("Schließen")}>
            <X size={16} />
          </button>
        </div>
        <p className="set-help">{tx("Zieh Rechtecke über alles, was du abfragen willst. Jedes Rechteck wird eine Karteikarte.")}</p>
        <div className="occ-stage">
          <div ref={area} className="occ drawing" onMouseDown={draw}>
            <img src={src} alt="" draggable={false} />
            {masks.map((m, i) => (
              <div key={i} className="occ-box cover" style={pos(m)}>
                {i + 1}
                <button title={tx("Abdeckung entfernen")} onMouseDown={(e) => e.stopPropagation()} onClick={() => setMasks(masks.filter((_, k) => k !== i))}>
                  <X size={11} />
                </button>
              </div>
            ))}
            {draft && <div className="occ-box ask" style={pos(draft)} />}
          </div>
        </div>
        <div className="modal-foot">
          <span />
          <button className="btn-ghost" onClick={close}>
            {tx("Abbrechen")}
          </button>
          <button className="btn" onClick={() => void done()}>
            {tx`${count(masks.length, "Karte", "Karten")} speichern`}
          </button>
        </div>
      </div>
    </div>
  );
}
