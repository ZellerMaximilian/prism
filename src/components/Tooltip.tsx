import { useEffect, useLayoutEffect, useRef, useState } from "react";

const DELAY = 420;
/** Moving on to the next button right after a tooltip shows its text at once. */
const WARM = 500;

/** "Suchen (⌘K)" → text and keys */
const split = (s: string): [string, string | null] => {
  const m = s.match(/^([\s\S]*?)\s*\(([^()]*[⌘⇧⌥↵⌫][^()]*|esc|F\d+)\)$/);
  return m ? [m[1], m[2]] : [s, null];
};

/** Replaces the slow system tooltips: every element with a `title` gets this one, with its shortcut as keys. */
export function Tooltips() {
  const [tip, setTip] = useState<{ text: string; rect: DOMRect } | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let target: HTMLElement | null = null;
    let hiddenAt = 0;
    const hide = () => {
      clearTimeout(timer);
      setTip((t) => {
        if (t) hiddenAt = Date.now();
        return null;
      });
    };
    const over = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[title], [data-tip]") ?? null;
      if (el === target) return;
      hide();
      target = el;
      if (!el) return;
      // Take the text over, otherwise the system shows its own as well.
      if (el.title) {
        el.dataset.tip = el.title;
        if (!el.getAttribute("aria-label") && !el.textContent?.trim()) el.setAttribute("aria-label", el.title);
        el.removeAttribute("title");
      }
      if (e.buttons || !el.dataset.tip) return;
      timer = setTimeout(
        () => el.isConnected && el.dataset.tip && setTip({ text: el.dataset.tip, rect: el.getBoundingClientRect() }),
        Date.now() - hiddenAt < WARM ? 60 : DELAY,
      );
    };
    const opts = { capture: true, passive: true } as const;
    document.addEventListener("pointerover", over, opts);
    for (const ev of ["pointerdown", "keydown", "wheel", "blur"]) window.addEventListener(ev, hide, opts);
    return () => {
      hide();
      document.removeEventListener("pointerover", over, opts);
      for (const ev of ["pointerdown", "keydown", "wheel", "blur"]) window.removeEventListener(ev, hide, opts);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !box.current) return setPos(null);
    const { width, height } = box.current.getBoundingClientRect();
    const { rect } = tip;
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
    const below = rect.bottom + 7;
    setPos({ left, top: below + height < window.innerHeight - 6 ? below : rect.top - height - 7 });
  }, [tip]);

  if (!tip) return null;
  const [text, keys] = split(tip.text);
  return (
    <div ref={box} className="tooltip" role="tooltip" style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}>
      <span>{text}</span>
      {keys && <kbd>{keys}</kbd>}
    </div>
  );
}
