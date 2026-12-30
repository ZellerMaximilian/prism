import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { tx } from "../../lib/i18n";

export function Modal({ title, narrow, onClose, onSave, children, foot }: { title: string; narrow?: boolean; onClose(): void; onSave?(): void; children: React.ReactNode; foot: React.ReactNode }) {
  // Straight into the body: inside an animated view it would only cover that view.
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className={`modal ${narrow ? "narrow" : ""}`}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && (e.metaKey || (e.target as HTMLElement).tagName === "INPUT")) onSave?.();
        }}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={tx("Schließen")}>
            <X size={16} />
          </button>
        </div>
        {children}
        <div className="modal-foot">{foot}</div>
      </div>
    </div>,
    document.body,
  );
}
