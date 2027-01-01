import { useEffect, useRef } from "react";
import { create } from "zustand";
import type { Task } from "./vaultData";

/**
 * Drag & drop inside the app, built on pointer events.
 * (HTML5 drag & drop does not reach the page in Tauri on macOS, because the
 * window's own file-drop handler takes those events.)
 *
 * Drop targets are elements with `data-drop="<key>"`; components register a
 * handler for their key with `useDropTarget`. The innermost target under the
 * pointer wins.
 */
export type DragItem =
  | { kind: "tab"; pane: number; id: string; path: string; label: string }
  | { kind: "path"; path: string; isDir: boolean; label: string }
  | { kind: "task"; task: Task; label: string };

interface DragState {
  item: DragItem | null;
  x: number;
  y: number;
  /** data-drop key under the pointer that accepts the item */
  over: string | null;
}
export const useDrag = create<DragState>(() => ({ item: null, x: 0, y: 0, over: null }));

interface Handler {
  accept?(item: DragItem, key: string): boolean;
  drop(item: DragItem, x: number, y: number, key: string): void;
}
const handlers = new Map<string, { current: Handler }>();
/** Exact key, or a wildcard handler registered as "<prefix>:*" (e.g. "dir:*" for every folder row). */
const handlerFor = (key: string) => handlers.get(key) ?? handlers.get(key.slice(0, key.indexOf(":") + 1) + "*");

export function useDropTarget(key: string, handler: Handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    handlers.set(key, ref);
    return () => {
      if (handlers.get(key) === ref) handlers.delete(key);
    };
  }, [key]);
}

function targetAt(item: DragItem, x: number, y: number): string | null {
  for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
    const key = (el as HTMLElement).dataset?.drop;
    if (!key) continue;
    const h = handlerFor(key)?.current;
    if (h && (h.accept?.(item, key) ?? true)) return key;
  }
  return null;
}

/** Call from onPointerDown. The drag starts once the pointer moved a few pixels, so clicks keep working. */
export function startDrag(e: React.PointerEvent, item: DragItem) {
  if (e.button !== 0) return;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let active = false;
  const move = (ev: PointerEvent) => {
    if (!active) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      active = true;
      document.body.classList.add("dragging");
      window.getSelection()?.removeAllRanges();
    }
    ev.preventDefault();
    useDrag.setState({ item, x: ev.clientX, y: ev.clientY, over: targetAt(item, ev.clientX, ev.clientY) });
  };
  const end = (ev: PointerEvent) => {
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("keydown", cancel, true);
    if (!active) return;
    document.body.classList.remove("dragging");
    const over = targetAt(item, ev.clientX, ev.clientY);
    useDrag.setState({ item: null, over: null });
    // Swallow the click that follows the drag (it comes right after pointerup).
    window.addEventListener("click", swallow, true);
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    if (over) handlerFor(over)?.current.drop(item, ev.clientX, ev.clientY, over);
  };
  const swallow = (c: MouseEvent) => c.stopPropagation();
  const cancel = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("keydown", cancel, true);
    active = false;
    document.body.classList.remove("dragging");
    useDrag.setState({ item: null, over: null });
  };
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", end, true);
  window.addEventListener("keydown", cancel, true);
}
