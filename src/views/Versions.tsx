import { useEffect, useMemo, useState } from "react";
import { api, stem } from "../lib/api";
import { lineDiff } from "../lib/lineDiff";
import { noteText, setNoteText } from "../lib/noteEdit";
import { useStore } from "../store";
import { ViewHeader } from "./common";
import { LOCALE, tx, txErr } from "../lib/i18n";

type Version = Awaited<ReturnType<typeof api.noteVersions>>[number];

/** Earlier versions of a note, compared with the current text. */
export function VersionsView({ path }: { path: string }) {
  const revision = useStore((s) => s.revision);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [current, setCurrent] = useState("");
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([api.noteVersions(path), noteText(path)]).then(([v, text]) => {
      if (!live) return;
      setCurrent(text);
      setVersions(v.filter((x, i) => i > 0 || x.body !== text));
    });
    return () => {
      live = false;
    };
  }, [path, revision]);

  const version = versions?.find((v) => v.id === picked) ?? versions?.[0];
  const diff = useMemo(() => (version ? lineDiff(version.body.replace(/\r\n?/g, "\n"), current.replace(/\r\n?/g, "\n")) : []), [version, current]);

  const restore = async (v: Version) => {
    const s = useStore.getState();
    try {
      const before = await noteText(path);
      await setNoteText(path, v.body);
      s.openFile(path);
      s.notify(tx("Version wiederhergestellt"), { label: tx("Rückgängig"), run: () => setNoteText(path, before) });
    } catch (e) {
      s.notify(txErr(e));
    }
  };

  if (!versions) return <div className="view">{tx("Lade …")}</div>;
  return (
    <div className="view">
      <ViewHeader title={tx("Frühere Versionen")} sub={stem(path)}>
        <button className="btn-ghost" onClick={() => useStore.getState().openFile(path)}>
          {tx("Zur Notiz")}
        </button>
        {version && (
          <button className="btn" onClick={() => void restore(version)}>
            {tx("Diese Version wiederherstellen")}
          </button>
        )}
      </ViewHeader>
      {!version ? (
        <p className="backup-hint">{tx("Noch keine früheren Versionen. Prism merkt sich beim Bearbeiten etwa alle 10 Minuten den alten Stand.")}</p>
      ) : (
        <div className="versions">
          <div className="version-list">
            {versions.map((v) => (
              <button key={v.id} className={v === version ? "on" : ""} onClick={() => setPicked(v.id)}>
                {new Date(v.ts).toLocaleString(LOCALE, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
              </button>
            ))}
          </div>
          <div>
            <div className="version-key">
              <span className="del">{tx("nur in dieser Version")}</span>
              <span className="add">{tx("später dazugekommen")}</span>
            </div>
            <pre className="version-text">
              {diff.map((l, i) => (
                <div key={i} className={l.kind}>
                  {l.text || " "}
                </div>
              ))}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
