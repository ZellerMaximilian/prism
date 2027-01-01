import { useEffect, useState } from "react";
import { Lightbulb, X } from "lucide-react";
import { Guide, GUIDES, markTip, tipsSeen } from "../lib/help";
import { inlineMd } from "../lib/miniMarkdown";
import { usePrefs } from "../lib/prefs";
import { activeTab, useStore } from "../store";
import { tx } from "../lib/i18n";

export const GuideText = ({ text }: { text: string }) => <span className="md" dangerouslySetInnerHTML={{ __html: inlineMd(text) }} />;

/** Explains a part of Prism the first time it is open. Every hint comes once. */
export function Hint() {
  const on = usePrefs((p) => p.tips);
  const tab = useStore((s) => activeTab(s));
  const place = tab?.kind === "view" ? tab.path.split("/")[0] : tab?.kind;
  const busy = useStore((s) => !!s.toast);
  const [hint, setHint] = useState<Guide | null>(null);

  useEffect(() => {
    setHint(null);
    const next = on && place ? GUIDES.find((g) => g.when === place && !tipsSeen().includes(g.id)) : undefined;
    if (!next) return;
    // Let the page settle first; someone just passing through is not interrupted.
    const t = setTimeout(() => setHint(next), 2500);
    return () => clearTimeout(t);
  }, [place, on]);

  // One thing at a time: wait until a reminder or message is gone.
  if (!hint || busy) return null;
  const close = () => {
    markTip(hint.id);
    setHint(null);
  };
  return (
    <aside className="hint" aria-label={tx("Tipp")}>
      <Lightbulb size={16} />
      <div>
        <b>{hint.title}</b>
        <p>
          <GuideText text={hint.text} />
        </p>
        <div className="hint-foot">
          <button onClick={close}>{tx("Verstanden")}</button>
          <button onClick={() => (close(), useStore.getState().openFile("prism:hilfe"))}>{tx("Alle Tipps")}</button>
        </div>
      </div>
      <button className="icon-btn sm" aria-label={tx("Schließen")} onClick={close}>
        <X size={13} />
      </button>
    </aside>
  );
}
