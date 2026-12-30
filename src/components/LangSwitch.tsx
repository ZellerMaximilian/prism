import { flushEditors } from "../editor/registry";
import { lang, Lang, setLang } from "../lib/i18n";

const LANGS: [Lang, string][] = [["de", "Deutsch"], ["en", "English"]];

/** German or English. Notes are saved first, because the window starts again in the new language. */
export function LangSwitch() {
  return (
    <div className="seg sm" role="group" aria-label="Sprache / Language">
      {LANGS.map(([id, name]) => (
        <button key={id} lang={id} className={lang === id ? "on" : ""} aria-pressed={lang === id} onClick={() => lang !== id && void flushEditors().then(() => setLang(id))}>
          {name}
        </button>
      ))}
    </div>
  );
}
