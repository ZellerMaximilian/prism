import { useEffect, useRef, useState } from "react";
import { EditorSelection, EditorState, Extension } from "@codemirror/state";
import { EditorView, drawSelection, dropCursor, keymap, placeholder, highlightActiveLine } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { openSearchPanel, search, searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, indentUnit, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { openUrl } from "@tauri-apps/plugin-opener";
import { prismMarkdown, parseWikiLink } from "./markdownExt";
import { livePreview, refreshDecorations } from "./livePreview";
import { slashSource, wikiLinkSource } from "./completions";
import { fromFile, OpenEditor, openEditors, registry } from "./registry";
import { api, baseName, dirName, stem } from "../lib/api";
import { isPdfClip, pdfClipboard } from "../pdf/annStore";
import { mathSnippets } from "./mathSnippets";
import { outline, restoreFolds, saveFolds } from "./outline";
import { bodyStart, frontmatterView } from "./frontmatterView";
import { readIcon } from "../lib/frontmatter";
import { setIcon } from "../lib/icons";
import { useVaultData } from "../lib/vaultData";
import { codeCells } from "./cells";
import { lectureMarks } from "./lecture";
import { codeBlocks, codeLanguages } from "./codeBlocks";
import { foldEffect, unfoldEffect } from "@codemirror/language";
import { loadMacros, macroFile, onMacrosChange } from "./mathMacros";

/** Set by ⌘⇧V so the next paste stays plain text. */
let plainPaste = false;
import { useStore } from "../store";
import { MoreHorizontal, SmilePlus } from "lucide-react";
import { EmojiPicker } from "../components/EmojiPicker";
import { ContextMenu } from "../components/ContextMenu";
import { prefs, usePrefs } from "../lib/prefs";
import { deletePath, moveFile } from "../lib/fileActions";
import { useFavorites } from "../lib/favorites";
import { printNote } from "../lib/print";
import { tx, txErr } from "../lib/i18n";

const codeHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: "var(--hl-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--hl-string)" },
  { tag: [t.number, t.bool, t.atom], color: "var(--hl-number)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--fg-muted)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--hl-func)" },
  { tag: [t.typeName, t.className], color: "var(--hl-type)" },
  { tag: [t.tagName, t.definitionKeyword], color: "var(--hl-keyword)" },
  { tag: [t.attributeName, t.propertyName], color: "var(--hl-func)" },
  { tag: [t.angleBracket, t.meta], color: "var(--fg-muted)" },
  { tag: [t.standard(t.name), t.standard(t.variableName)], color: "var(--hl-type)" },
  { tag: [t.url, t.processingInstruction], color: "var(--fg-muted)" },
]);

const wrap = (mark: string) => (view: EditorView) => {
  const changes = view.state.changeByRange((r) => {
    const text = view.state.sliceDoc(r.from, r.to);
    if (text.startsWith(mark) && text.endsWith(mark) && text.length >= mark.length * 2) {
      const inner = text.slice(mark.length, -mark.length);
      return { changes: { from: r.from, to: r.to, insert: inner }, range: EditorSelection.range(r.from, r.from + inner.length) };
    }
    return {
      changes: [
        { from: r.from, insert: mark },
        { from: r.to, insert: mark },
      ],
      range: EditorSelection.range(r.from + mark.length, r.to + mark.length),
    };
  });
  view.dispatch(view.state.update(changes, { scrollIntoView: true }));
  return true;
};

/** The search bar of CodeMirror in the language of the interface. */
const searchTexts = EditorState.phrases.of({
  Find: tx("Suchen"),
  Replace: tx("Ersetzen durch"),
  next: tx("Weiter"),
  previous: tx("Zurück"),
  "match case": tx("Groß/klein"),
  "by word": tx("Ganzes Wort"),
  replace: tx("Ersetzen"),
  "replace all": tx("Alle ersetzen"),
  close: tx("Schließen"),
});

/** Find and replace in an open note. */
export function findInNote(path: string) {
  const view = registry.get(path);
  if (view) openSearchPanel(view);
  return !!view;
}

const states = new Map<string, EditorState>();

/** Drop the cached editor state, e.g. after the file was rewritten by Prism itself. */
export function forgetEditorState(path: string) {
  states.delete(path);
}

/** Move cached editor state along when a note is renamed. */
export function moveEditorState(from: string, to: string) {
  const s = states.get(from);
  if (s) {
    states.delete(from);
    states.set(to, s);
  }
}

async function pasteImages(view: EditorView, files: File[]) {
  for (const f of files) {
    const ext = f.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
    const rel = await api.saveAttachment(new Uint8Array(await f.arrayBuffer()), ext, tx("Bild"));
    registry.insertBlock(view, `![[${rel}]]`);
  }
  await useStore.getState().refreshTree();
}

function extensions(path: string, onChange: (text: string, saved: boolean) => void): Extension[] {
  return [
    history(),
    drawSelection(),
    dropCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true, scrollToMatch: (range) => EditorView.scrollIntoView(range, { y: "center" }) }),
    searchTexts,
    closeBrackets(),
    indentUnit.of("    "),
    EditorState.tabSize.of(4),
    markdown({ base: markdownLanguage, codeLanguages, extensions: prismMarkdown, addKeymap: true }),
    syntaxHighlighting(codeHighlight),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of(() => ({ spellcheck: String(prefs().spellcheck) })),
    livePreview,
    frontmatterView,
    outline,
    codeBlocks,
    codeCells(path),
    lectureMarks,
    mathSnippets,
    autocompletion({ override: [wikiLinkSource, slashSource], icons: false, closeOnBlur: true, optionClass: (c) => (c.type ? `cm-opt-${c.type}` : "") }),
    placeholder(tx("Schreib los … ( / für Blöcke, [[ für Links )")),
    keymap.of([
      { key: "Mod-b", run: wrap("**") },
      { key: "Mod-i", run: wrap("*") },
      { key: "Mod-e", run: wrap("`") },
      { key: "Mod-m", run: wrap("$") },
      {
        key: "Mod-Shift-v",
        run: () => {
          plainPaste = true;
          setTimeout(() => (plainPaste = false), 300);
          return false; // let the normal paste happen
        },
      },
      ...closeBracketsKeymap,
      ...completionKeymap,
      ...searchKeymap,
      ...historyKeymap,
      indentWithTab,
      ...defaultKeymap,
    ]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) onChange(u.state.doc.toString(), u.transactions.every((tr) => !tr.docChanged || tr.annotation(fromFile)));
      if (u.focusChanged && u.view.hasFocus) registry.focused(path);
      if (u.docChanged || u.transactions.some((tr) => tr.effects.some((e) => e.is(foldEffect) || e.is(unfoldEffect)))) saveFolds(path, u.state);
    }),
    EditorView.domEventHandlers({
      paste(e, view) {
        // Text copied from a PDF → link to that passage, labelled with the text.
        const text = e.clipboardData?.getData("text/plain") ?? "";
        const plain = plainPaste;
        plainPaste = false;
        if (!plain && text && isPdfClip(text) && pdfClipboard.current) {
          e.preventDefault();
          const range = view.state.selection.main;
          void pdfClipboard.current.link.then((link) => {
            const to = Math.min(range.to, view.state.doc.length);
            view.dispatch({
              changes: { from: range.from, to, insert: link },
              selection: { anchor: range.from + link.length },
              scrollIntoView: true,
            });
          });
          return true;
        }
        const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        e.preventDefault();
        void pasteImages(view, files);
        return true;
      },
      drop(e, view) {
        const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        e.preventDefault();
        void pasteImages(view, files);
        return true;
      },
      mousedown(e, view) {
        // Click on a #tag (⌘-click while editing that line) opens the tag view.
        const tag = (e.target as HTMLElement).closest("[data-tag]") as HTMLElement | null;
        if (tag && (e.metaKey || !tag.closest(".cm-activeLine"))) {
          e.preventDefault();
          useStore.getState().openFile(`prism:tag/${tag.dataset.tag}`, e.metaKey ? { pane: "other" } : {});
          return true;
        }
        // ⌘-click opens links even while their source is shown.
        const el = (e.target as HTMLElement).closest("[data-href]") as HTMLElement | null;
        if (el && (e.metaKey || !el.closest(".cm-activeLine"))) {
          const href = el.dataset.href!;
          e.preventDefault();
          if (/^https?:|^mailto:/.test(href)) void openUrl(href);
          else void useStore.getState().openLink(decodeURI(href));
          return true;
        }
        if (!e.metaKey) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos == null) return false;
        let node = syntaxTree(view.state).resolveInner(pos, 1);
        while (node.parent && node.name !== "WikiLink" && node.name !== "Embed") node = node.parent;
        if (node.name !== "WikiLink" && node.name !== "Embed") return false;
        e.preventDefault();
        void useStore.getState().openLink(parseWikiLink(view.state.sliceDoc(node.from, node.to)).full, { pane: "other" });
        return true;
      },
    }),
  ];
}

export function NoteEditor({ path, pane }: { path: string; pane: number }) {
  const host = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [title, setTitle] = useState(stem(path));
  const files = useStore((s) => s.files);
  const icons = useVaultData((s) => s.icons);
  const icon = useStore((s) => readIcon(s.live[path] ?? ""));
  const favorite = useFavorites((s) => s.paths.includes(path));
  const [picker, setPicker] = useState<{ x: number; y: number } | null>(null);
  const openPicker = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPicker({ x: r.left, y: r.bottom + 6 });
  };

  useEffect(() => setTitle(stem(path)), [path]);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: string | null = null;
    const flush = async () => {
      clearTimeout(timer);
      if (pending === null) return;
      const text = pending;
      pending = null;
      try {
        await api.writeNote(self.path, text);
        useStore.getState().bump();
        if (path === macroFile()) void loadMacros();
      } catch (e) {
        useStore.getState().notify(tx`Speichern fehlgeschlagen: ${e}`);
      }
    };
    const onChange = (text: string, saved: boolean) => {
      useStore.setState((s) => ({ live: { ...s.live, [path]: text } }));
      if (saved && pending === null) return;
      pending = text;
      clearTimeout(timer);
      timer = setTimeout(flush, 500);
    };

    // Its path changes when the note is renamed, so late changes never end up at the old place.
    const self: OpenEditor = { path, view: () => viewRef.current, flush };
    openEditors.add(self);

    (async () => {
      let state = states.get(path);
      // The file wins over the remembered state: it may have been changed meanwhile (other view, other app, sync).
      const text = await api.readNote(path).catch(() => null);
      if (!state || (text !== null && text.replace(/\r\n?/g, "\n") !== state.doc.toString())) {
        state = EditorState.create({ doc: text ?? "", selection: { anchor: bodyStart(text ?? "") }, extensions: extensions(path, onChange) });
      } else {
        // Re-attach listeners bound to this mount.
        state = EditorState.create({ doc: state.doc, selection: state.selection, extensions: extensions(path, onChange) });
      }
      if (disposed || !host.current) return;
      const view = new EditorView({ state, parent: host.current });
      viewRef.current = view;
      registry.add(path, view);
      restoreFolds(path, view);
      useStore.setState((s) => ({ live: { ...s.live, [path]: view.state.doc.toString() } }));
      setLoaded(true);
      if (useStore.getState().focusTitle === path) {
        useStore.getState().set({ focusTitle: null });
        titleRef.current?.focus();
        titleRef.current?.select();
      } else if (pane === useStore.getState().focusedPane) view.focus();
    })();

    return () => {
      disposed = true;
      openEditors.delete(self);
      void flush();
      const view = viewRef.current;
      if (view) {
        states.set(path, view.state);
        registry.remove(path, view);
        view.destroy();
        viewRef.current = null;
      }
    };
  }, [path, pane]);

  // Re-render formulas when the user's LaTeX macros change.
  useEffect(() => onMacrosChange(() => viewRef.current?.dispatch({ effects: refreshDecorations.of(null) })), []);

  // Spell checking is read from the settings on every update; font changes need a new measurement.
  useEffect(() => usePrefs.subscribe(() => viewRef.current?.dispatch({ effects: refreshDecorations.of(null) })), []);

  // Re-render link widgets when the file list changes (missing ↔ existing links).
  useEffect(() => {
    viewRef.current?.dispatch({ effects: refreshDecorations.of(null) });
  }, [files, icons]);

  const rename = async () => {
    const name = title.trim().replace(/[/\\:]/g, "-");
    if (!name || name === stem(path)) return setTitle(stem(path));
    const to = (dirName(path) ? dirName(path) + "/" : "") + name + ".md";
    try {
      await moveFile(path, to);
    } catch (e) {
      useStore.getState().notify(txErr(e));
      setTitle(stem(path));
    }
  };

  return (
    <div className="note-scroll" onMouseDown={() => useStore.getState().focusPane(pane)}>
      <div
        className="note-column"
        onMouseDown={(e) => {
          // A click into the empty space below the text continues at its end.
          if (e.target !== e.currentTarget || e.clientY < (host.current?.getBoundingClientRect().bottom ?? 0)) return;
          e.preventDefault();
          registry.focusEnd(path);
        }}
      >
        <div className="note-crumbs">
          <span className="truncate">{dirName(path).split("/").filter(Boolean).join(" / ") || " "}</span>
          {!icon && (
            <button className="note-add-icon" onClick={openPicker}>
              <SmilePlus size={13} /> {tx("Icon hinzufügen")}
            </button>
          )}
          <button
            className="icon-btn sm note-more"
            title={tx("Notiz-Menü")}
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setMenu({ x: r.right - 180, y: r.bottom + 4 });
            }}
          >
            <MoreHorizontal size={15} />
          </button>
        </div>
        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            items={[
              { label: tx("Daneben öffnen"), action: () => useStore.getState().openFile(path, { pane: "other" }) },
              { label: favorite ? tx("Aus Favoriten entfernen") : tx("Zu Favoriten"), action: () => void useFavorites.getState().toggle(path) },
              { label: tx("Suchen und ersetzen"), action: () => setTimeout(() => findInNote(path), 0) },
              { label: tx("Drucken oder als PDF sichern"), action: () => void printNote(path) },
              { label: tx("Umbenennen"), action: () => (titleRef.current?.focus(), titleRef.current?.select()) },
              { label: tx("Frühere Versionen"), action: () => useStore.getState().openFile(`prism:versionen/${path}`) },
              { separator: true },
              { label: tx("In den Papierkorb"), danger: true, action: () => deletePath(path) },
            ]}
          />
        )}
        {icon && (
          <button className="note-icon" title={tx("Icon ändern")} onClick={openPicker}>
            {icon}
          </button>
        )}
        {picker && <EmojiPicker x={picker.x} y={picker.y} current={icon} onPick={(e) => void setIcon(path, e)} onClose={() => setPicker(null)} />}
        <input
          ref={titleRef}
          className="note-title"
          value={title}
          spellCheck={false}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "ArrowDown") {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
              viewRef.current?.focus();
            }
            if (e.key === "Escape") setTitle(stem(path));
          }}
          aria-label={tx`Titel von ${baseName(path)}`}
        />
        <div ref={host} className={`note-editor ${loaded ? "" : "opacity-0"}`} />
      </div>
    </div>
  );
}
