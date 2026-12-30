import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { GuideText } from "../components/Hint";
import { GUIDES, SHORTCUTS } from "../lib/help";
import { useStore } from "../store";
import { ViewHeader } from "./common";
import { tx } from "../lib/i18n";

const GROUPS = [...new Set(GUIDES.map((g) => g.group))];

export function HelpView() {
  const [q, setQ] = useState("");
  const hit = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const guides = GUIDES.filter((g) => hit(g.title + g.text + g.group));
  const shortcuts = SHORTCUTS.map((s) => ({ ...s, keys: s.keys.filter(([k, what]) => hit(k + what)) })).filter((s) => s.keys.length);
  return (
    <div className="view">
      <ViewHeader title={tx("Hilfe & Tipps")} sub={tx("Was Prism kann und wie es schneller geht")}>
        <input className="view-input" autoCorrect="off" spellCheck={false} placeholder={tx("Suchen …")} value={q} onChange={(e) => setQ(e.target.value)} />
      </ViewHeader>
      {GROUPS.map((group) => {
        const list = guides.filter((g) => g.group === group);
        if (!list.length) return null;
        return (
          <section key={group}>
            <h3 className="view-h">{group}</h3>
            <div className="guide-grid">
              {list.map((g) => (
                <article key={g.id} className="guide">
                  <h4>{g.title}</h4>
                  <p>
                    <GuideText text={g.text} />
                  </p>
                  {g.open && (
                    <button className="link-btn" onClick={() => useStore.getState().openFile(g.open!)}>
                      {tx("Öffnen")} <ArrowRight size={12} />
                    </button>
                  )}
                </article>
              ))}
            </div>
          </section>
        );
      })}
      {!!shortcuts.length && <h3 className="view-h">{tx("Tastenkürzel")}</h3>}
      <div className="shortcut-cols">
        {shortcuts.map((s) => (
          <section key={s.group}>
            <h4>{s.group}</h4>
            {s.keys.map(([keys, what]) => (
              <div key={what} className="shortcut">
                <span>{what}</span>
                <span>
                  {keys.split(" ").map((k, i) => (k === "–" ? " – " : <kbd key={i}>{k}</kbd>))}
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>
      {!guides.length && !shortcuts.length && <p className="rp-empty">{tx("Dazu gibt es noch keinen Tipp.")}</p>}
    </div>
  );
}
