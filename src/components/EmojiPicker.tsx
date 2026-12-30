import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { EMOJI } from "../lib/emoji";
import { tx } from "../lib/i18n";

const RECENT = "prism.recentEmoji";
const loadRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) || "[]");
  } catch {
    return [];
  }
};

const isEmoji = (s: string) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s);
const firstEmoji = (s: string) =>
  [...new Intl.Segmenter("de", { granularity: "grapheme" }).segment(s)].map((x) => x.segment).find(isEmoji) ?? null;

export function EmojiPicker({ x, y, current, onPick, onClose }: { x: number; y: number; current?: string | null; onPick(e: string | null): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [q, setQ] = useState("");
  const [recent] = useState(loadRecent);

  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) });
  }, [x, y]);

  useEffect(() => {
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);

  const pick = (e: string | null) => {
    if (e) localStorage.setItem(RECENT, JSON.stringify([e, ...recent.filter((r) => r !== e)].slice(0, 18)));
    onPick(e);
    onClose();
  };

  const groups = useMemo(() => {
    const typed = firstEmoji(q);
    if (typed) return [{ name: tx("Eingegeben"), list: [typed] }];
    const query = q.trim().toLowerCase();
    if (query) {
      const all = EMOJI.flatMap((g) => g.items.map((i) => ({ ...i, group: g.name.toLowerCase() })));
      return [{ name: tx("Treffer"), list: all.filter((i) => i.keys.includes(query) || i.group.includes(query)).map((i) => i.e) }];
    }
    return [...(recent.length ? [{ name: tx("Zuletzt"), list: recent }] : []), ...EMOJI.map((g) => ({ name: g.name, list: g.items.map((i) => i.e) }))];
  }, [q, recent]);

  const random = () => {
    const all = EMOJI.flatMap((g) => g.items);
    pick(all[Math.floor(Math.random() * all.length)].e);
  };

  return (
    <div ref={ref} className="emoji-picker" style={{ left: pos.x, top: pos.y }} role="dialog" aria-label={tx("Icon wählen")}>
      <div className="emoji-top">
        <input
          className="inp"
          autoFocus
          placeholder={tx("Suchen oder Emoji einfügen …")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && groups[0]?.list[0] && pick(groups[0].list[0])}
        />
        <button className="btn-ghost sm" onClick={random} title={tx("Zufälliges Icon")}>
          🎲
        </button>
        {current && (
          <button className="btn-ghost sm" onClick={() => pick(null)}>
            {tx("Entfernen")}
          </button>
        )}
      </div>
      <div className="emoji-list">
        {groups.map((g) => (
          <div key={g.name}>
            <div className="emoji-group">{g.name}</div>
            <div className="emoji-grid">
              {g.list.map((e) => (
                <button key={e} className={e === current ? "on" : ""} onClick={() => pick(e)}>
                  {e}
                </button>
              ))}
            </div>
            {!g.list.length && <div className="emoji-empty">{tx("Nichts gefunden. Mit ⌃⌘Leertaste öffnest du die Emoji-Auswahl von macOS.")}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
