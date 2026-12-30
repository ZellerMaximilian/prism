import { useMemo } from "react";
import { stem, dirName } from "../lib/api";
import { useStore } from "../store";
import { Md, openAt, useVault, ViewHeader } from "./common";
import { count, tx } from "../lib/i18n";

/** All notes with a tag, with the lines that mention it. */
export function TagView({ tag }: { tag: string }) {
  const { notes, loaded } = useVault();
  const hits = useMemo(() => {
    const re = new RegExp(`(^|\\s)#${tag.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}(?![\\p{L}\\d_/-])`, "iu");
    return notes
      .filter((n) => n.tags.includes(tag) || n.tags.some((t) => t.startsWith(tag + "/")))
      .map((n) => ({
        note: n,
        lines: n.body
          .split("\n")
          .map((l, i) => ({ l, i }))
          .filter(({ l }) => re.test(l) && !/^tags:/.test(l))
          .slice(0, 4),
      }));
  }, [notes, tag]);
  if (!loaded) return <div className="view">{tx("Lade …")}</div>;
  return (
    <div className="view">
      <ViewHeader title={`#${tag}`} sub={count(hits.length, "Notiz", "Notizen")} />
      {hits.map(({ note, lines }) => (
        <div key={note.path} className="tag-hit">
          <button className="tag-hit-title" onClick={() => useStore.getState().openFile(note.path)}>
            {stem(note.path)} <span className="text-[var(--fg-muted)]">{dirName(note.path)}</span>
          </button>
          {lines.map(({ l, i }) => (
            <button key={i} className="tag-hit-line" onClick={() => openAt(note.path, i)}>
              <Md block={false} text={l.replace(/^\s*([-*+]|\d+\.)\s+/, "")} />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Tag list with counts, for the sidebar. */
export function useTagCounts() {
  const { notes } = useVault();
  return useMemo(() => {
    const m = new Map<string, number>();
    for (const n of notes) for (const t of n.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [notes]);
}

