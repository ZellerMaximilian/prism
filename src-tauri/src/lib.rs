//! Prism backend: vault file access, SQLite index (links, full-text search) and PDF annotations.

use regex::Regex;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Component, Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;

mod backup;
mod ipad;
mod links;
mod ocr;
mod python;
mod sql;

pub(crate) type R<T> = Result<T, String>;

pub(crate) fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub(crate) struct Vault {
    pub(crate) root: PathBuf,
    pub(crate) db: Connection,
}

#[derive(Default)]
pub(crate) struct AppState(Mutex<Option<Vault>>);

impl AppState {
    pub(crate) fn with<T>(&self, f: impl FnOnce(&mut Vault) -> R<T>) -> R<T> {
        let mut guard = self.0.lock().map_err(err)?;
        let v = guard.as_mut().ok_or("Kein Vault geöffnet")?;
        f(v)
    }
}

// ---------- paths ----------

/// Resolve a vault-relative path, rejecting anything that escapes the vault.
pub(crate) fn resolve(root: &Path, rel: &str) -> R<PathBuf> {
    let p = Path::new(rel);
    for c in p.components() {
        match c {
            Component::Normal(_) | Component::CurDir => {}
            _ => return Err(format!("Ungültiger Pfad: {rel}")),
        }
    }
    Ok(root.join(p))
}

pub(crate) fn rel_of(root: &Path, abs: &Path) -> String {
    abs.strip_prefix(root)
        .unwrap_or(abs)
        .to_string_lossy()
        .replace('\\', "/")
}

fn join_rel(dir: &str, name: &str) -> String {
    if dir.is_empty() {
        name.to_string()
    } else {
        format!("{}/{}", dir.trim_end_matches('/'), name)
    }
}

pub(crate) fn is_hidden(name: &str) -> bool {
    name.starts_with('.')
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Lowercased link key of a file: note stem for .md, full file name otherwise.
fn link_key(rel: &str) -> String {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    let name = name.strip_suffix(".md").unwrap_or(name);
    name.to_lowercase()
}

/// Make `dir/name` unique by appending " 2", " 3", …
pub(crate) fn unique_path(root: &Path, dir: &str, stem: &str, ext: &str) -> R<String> {
    let mut i = 1;
    loop {
        let name = if i == 1 {
            format!("{stem}{ext}")
        } else {
            format!("{stem} {i}{ext}")
        };
        let rel = join_rel(dir, &name);
        if !resolve(root, &rel)?.exists() {
            return Ok(rel);
        }
        i += 1;
    }
}

// ---------- settings ----------

#[derive(Serialize, Deserialize, Default)]
pub(crate) struct Settings {
    vault: Option<String>,
    /// Path to the python3 used for code cells (optional; found automatically otherwise).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) python: Option<String>,
}

fn settings_path(app: &tauri::AppHandle) -> R<PathBuf> {
    let dir = app.path().app_config_dir().map_err(err)?;
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join("settings.json"))
}

pub(crate) fn load_settings(app: &tauri::AppHandle) -> Settings {
    settings_path(app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub(crate) fn save_settings(app: &tauri::AppHandle, s: &Settings) -> R<()> {
    fs::write(settings_path(app)?, serde_json::to_string_pretty(s).map_err(err)?).map_err(err)
}

// ---------- index ----------

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS notes(path TEXT PRIMARY KEY, key TEXT, title TEXT, mtime INTEGER);
CREATE TABLE IF NOT EXISTS links(src TEXT, dst TEXT, ctx TEXT);
CREATE INDEX IF NOT EXISTS links_dst ON links(dst);
CREATE INDEX IF NOT EXISTS links_src ON links(src);
CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(path UNINDEXED, title, body, tokenize='unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS annotations(
  id TEXT PRIMARY KEY, pdf TEXT NOT NULL, page INTEGER NOT NULL, kind TEXT NOT NULL,
  color TEXT NOT NULL, rects TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ann_pdf ON annotations(pdf);
CREATE TABLE IF NOT EXISTS pdf_index(path TEXT PRIMARY KEY, mtime INTEGER);
CREATE TABLE IF NOT EXISTS srs(id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cells(path TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS srs_log(ts INTEGER NOT NULL, id TEXT NOT NULL, grade INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS srs_log_ts ON srs_log(ts);
CREATE VIRTUAL TABLE IF NOT EXISTS ink USING fts5(id UNINDEXED, sig UNINDEXED, body, tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE IF NOT EXISTS pdf_fts USING fts5(path UNINDEXED, page UNINDEXED, body, tokenize='unicode61 remove_diacritics 2');
";

static LINK_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"!?\[\[([^\]\|#\n]+)(#[^\]\|\n]*)?(\|[^\]\n]*)?\]\]").unwrap());
static H1_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^#\s+(.+?)\s*$").unwrap());

fn note_title(rel: &str, content: &str) -> String {
    // The file name is the title (Obsidian-style); fall back to the first H1 for untitled files.
    let stem = rel
        .rsplit('/')
        .next()
        .unwrap_or(rel)
        .trim_end_matches(".md")
        .to_string();
    if stem.starts_with("Unbenannt") || stem.starts_with("Untitled") {
        if let Some(c) = H1_RE.captures(content) {
            return c[1].to_string();
        }
    }
    stem
}

fn index_note(db: &Connection, rel: &str, content: &str, mtime: i64) -> R<()> {
    unindex_note(db, rel)?;
    let title = note_title(rel, content);
    db.execute(
        "INSERT INTO notes(path,key,title,mtime) VALUES(?1,?2,?3,?4)",
        params![rel, link_key(rel), title, mtime],
    )
    .map_err(err)?;
    db.execute(
        "INSERT INTO fts(path,title,body) VALUES(?1,?2,?3)",
        params![rel, title, content],
    )
    .map_err(err)?;
    let mut stmt = db
        .prepare_cached("INSERT INTO links(src,dst,ctx) VALUES(?1,?2,?3)")
        .map_err(err)?;
    for line in content.lines() {
        for c in LINK_RE.captures_iter(line) {
            let target = c[1].trim();
            let dst = link_key(target);
            let ctx: String = line.trim().chars().take(240).collect();
            stmt.execute(params![rel, dst, ctx]).map_err(err)?;
        }
    }
    Ok(())
}

fn unindex_note(db: &Connection, rel: &str) -> R<()> {
    db.execute("DELETE FROM notes WHERE path=?1", params![rel]).map_err(err)?;
    db.execute("DELETE FROM links WHERE src=?1", params![rel]).map_err(err)?;
    db.execute("DELETE FROM fts WHERE path=?1", params![rel]).map_err(err)?;
    Ok(())
}

pub(crate) fn mtime_of(p: &Path) -> i64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Bring the index in line with the files on disk (only re-reads changed notes).
pub(crate) fn reindex(v: &mut Vault) -> R<()> {
    let tx = v.db.transaction().map_err(err)?;
    let mut known: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    {
        let mut stmt = tx.prepare("SELECT path, mtime FROM notes").map_err(err)?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(err)?;
        for row in rows.flatten() {
            known.insert(row.0, row.1);
        }
    }
    let walker = walkdir::WalkDir::new(&v.root)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !is_hidden(&e.file_name().to_string_lossy()));
    for entry in walker.flatten() {
        let p = entry.path();
        if !entry.file_type().is_file() || p.extension().and_then(|e| e.to_str()) != Some("md") {
            continue;
        }
        let rel = rel_of(&v.root, p);
        let mt = mtime_of(p);
        if known.remove(&rel) == Some(mt) {
            continue;
        }
        if let Ok(content) = fs::read_to_string(p) {
            index_note(&tx, &rel, &content, mt)?;
        }
    }
    for gone in known.keys() {
        unindex_note(&tx, gone)?;
    }
    tx.commit().map_err(err)
}

fn open_vault_at(root: PathBuf) -> R<Vault> {
    fs::create_dir_all(root.join(".prism")).map_err(err)?;
    let db = Connection::open(root.join(".prism").join("prism.db")).map_err(err)?;
    db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
        .map_err(err)?;
    db.execute_batch(SCHEMA).map_err(err)?;
    backup::attach_history(&db, &root.join(".prism"))?;
    let mut v = Vault { root, db };
    reindex(&mut v)?;
    Ok(v)
}

/// Let the webview load images from the vault, wherever it lives.
fn allow_assets(app: &tauri::AppHandle, root: &Path) {
    let _ = app.asset_protocol_scope().allow_directory(root, true);
}

// ---------- vault commands ----------

#[tauri::command]
fn default_vault_path() -> String {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("/"))
        .join("Prism")
        .to_string_lossy()
        .to_string()
}

/// Returns the open vault, opening the last used one if needed.
#[tauri::command]
fn get_vault(app: tauri::AppHandle, state: State<AppState>) -> R<Option<String>> {
    let mut guard = state.0.lock().map_err(err)?;
    if let Some(v) = guard.as_ref() {
        return Ok(Some(v.root.to_string_lossy().to_string()));
    }
    let forced = std::env::var("PRISM_VAULT").ok().filter(|p| !p.is_empty());
    if let Some(path) = forced.or_else(|| load_settings(&app).vault) {
        let root = PathBuf::from(&path);
        if root.is_dir() {
            allow_assets(&app, &root);
            *guard = Some(open_vault_at(root)?);
            return Ok(Some(path));
        }
    }
    Ok(None)
}

#[tauri::command]
fn open_vault(app: tauri::AppHandle, state: State<AppState>, path: String, lang: Option<String>) -> R<String> {
    let root = PathBuf::from(&path);
    let fresh = !root.exists();
    fs::create_dir_all(&root).map_err(err)?;
    if fresh {
        let (name, text) = match lang.as_deref() {
            Some("en") => ("Welcome.md", include_str!("welcome.en.md")),
            _ => ("Willkommen.md", include_str!("welcome.md")),
        };
        fs::write(root.join(name), text).map_err(err)?;
    }
    allow_assets(&app, &root);
    let v = open_vault_at(root)?;
    *state.0.lock().map_err(err)? = Some(v);
    let mut s = load_settings(&app);
    s.vault = Some(path.clone());
    save_settings(&app, &s)?;
    Ok(path)
}

#[tauri::command]
fn reindex_vault(state: State<AppState>) -> R<()> {
    state.with(reindex)
}

#[derive(Serialize)]
struct Entry {
    name: String,
    path: String,
    kind: &'static str,
    children: Option<Vec<Entry>>,
    /// lives in the synced iPad folder, see ipad.rs
    ipad: bool,
}

fn read_tree(root: &Path, dir: &Path) -> Vec<Entry> {
    let mut out = Vec::new();
    let Ok(rd) = fs::read_dir(dir) else { return out };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if is_hidden(&name) {
            continue;
        }
        let p = e.path();
        let rel = rel_of(root, &p);
        if p.is_dir() {
            out.push(Entry {
                children: Some(read_tree(root, &p)),
                name,
                path: rel,
                kind: "dir",
                ipad: false,
            });
        } else {
            let lower = name.to_lowercase();
            let kind = if lower.ends_with(".md") {
                "note"
            } else if lower.ends_with(".pdf") {
                "pdf"
            } else if [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]
                .iter()
                .any(|x| lower.ends_with(x))
            {
                "image"
            } else if lower.ends_with(".drawio") || lower.ends_with(".dio") {
                "diagram"
            } else {
                continue;
            };
            let ipad = kind == "pdf" && e.file_type().is_ok_and(|t| t.is_symlink());
            out.push(Entry { name, path: rel, kind, children: None, ipad });
        }
    }
    out.sort_by(|a, b| {
        (a.kind != "dir")
            .cmp(&(b.kind != "dir"))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    out
}

#[tauri::command]
fn list_tree(state: State<AppState>) -> R<Vec<Entry>> {
    state.with(|v| Ok(read_tree(&v.root, &v.root)))
}

#[tauri::command]
fn read_note(state: State<AppState>, path: String) -> R<String> {
    state.with(|v| fs::read_to_string(resolve(&v.root, &path)?).map_err(err))
}

fn save_note(v: &Vault, path: &str, content: &str) -> R<()> {
    let abs = resolve(&v.root, path)?;
    if let Some(parent) = abs.parent() {
        fs::create_dir_all(parent).map_err(err)?;
    }
    backup::keep_version(v, path, content, false);
    fs::write(&abs, content).map_err(err)?;
    index_note(&v.db, path, content, mtime_of(&abs))
}

#[tauri::command]
fn write_note(state: State<AppState>, path: String, content: String) -> R<()> {
    state.with(|v| save_note(v, &path, &content))
}

#[tauri::command]
fn create_note(state: State<AppState>, dir: String, name: Option<String>, content: Option<String>) -> R<String> {
    state.with(|v| {
        let stem = name.unwrap_or_else(|| "Unbenannt".into());
        let stem = stem.trim().trim_end_matches(".md").replace('/', "-");
        let rel = unique_path(&v.root, &dir, &stem, ".md")?;
        let abs = resolve(&v.root, &rel)?;
        if let Some(parent) = abs.parent() {
            fs::create_dir_all(parent).map_err(err)?;
        }
        let content = content.unwrap_or_default();
        fs::write(&abs, &content).map_err(err)?;
        index_note(&v.db, &rel, &content, mtime_of(&abs))?;
        Ok(rel)
    })
}

#[tauri::command]
fn create_folder(state: State<AppState>, dir: String, name: String) -> R<String> {
    state.with(|v| {
        let rel = unique_path(&v.root, &dir, name.trim(), "")?;
        fs::create_dir_all(resolve(&v.root, &rel)?).map_err(err)?;
        Ok(rel)
    })
}

#[derive(Serialize)]
struct Moved {
    /// notes whose links were adjusted
    changed: Vec<links::Rewritten>,
    /// links that cannot express the new name (it contains [ ] | or #)
    failed: usize,
}

/// Rename or move a file/folder. `to` is the new vault-relative path. Links to it are adjusted.
#[tauri::command]
fn move_path(state: State<AppState>, from: String, to: String) -> R<Moved> {
    state.with(|v| move_in(v, &from, &to))
}

fn move_in(v: &mut Vault, from: &str, to: &str) -> R<Moved> {
    let src = resolve(&v.root, from)?;
    let dst = resolve(&v.root, to)?;
    if src == dst {
        return Ok(Moved { changed: vec![], failed: 0 });
    }
    if dst.exists() {
        return Err(format!("„{to}“ existiert bereits"));
    }
    reindex(v)?;
    let targets = links::Targets::of(v);
    let sources: Vec<String> = {
        let mut stmt = v.db.prepare("SELECT DISTINCT src FROM links").map_err(err)?;
        let rows = stmt.query_map([], |r| r.get(0)).map_err(err)?;
        rows.flatten().collect()
    };
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(err)?;
    }
    fs::rename(&src, &dst).map_err(err)?;
    // Everything stored by path moves along.
    for (table, col) in [("annotations", "pdf"), ("cells", "path"), ("hist.versions", "path")] {
        v.db.execute(
            &format!(
                "UPDATE OR REPLACE {table} SET {col} = ?2 || substr({col}, length(?1) + 1)
                 WHERE {col} = ?1 OR substr({col}, 1, length(?1) + 1) = ?1 || '/'"
            ),
            params![from, to],
        )
        .map_err(err)?;
    }
    let done = links::update(v, sources, &targets, from, to);
    reindex(v)?;
    let (changed, failed) = done?;
    Ok(Moved { changed, failed })
}

#[tauri::command]
fn delete_path(state: State<AppState>, path: String) -> R<()> {
    state.with(|v| {
        let abs = resolve(&v.root, &path)?;
        if path.is_empty() {
            return Err("Der Vault selbst kann nicht gelöscht werden".into());
        }
        if ipad::trash_targets(v, &abs)? {
            fs::remove_file(&abs).map_err(err)?;
        } else {
            trash::delete(&abs).map_err(err)?;
        }
        reindex(v)
    })
}

#[tauri::command]
fn import_files(state: State<AppState>, sources: Vec<String>, dir: String) -> R<Vec<String>> {
    state.with(|v| {
        let mut out = Vec::new();
        for s in sources {
            let src = PathBuf::from(&s);
            let stem = src.file_stem().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
            let ext = src
                .extension()
                .map(|x| format!(".{}", x.to_string_lossy()))
                .unwrap_or_default();
            let rel = unique_path(&v.root, &dir, &stem, &ext)?;
            fs::copy(&src, resolve(&v.root, &rel)?).map_err(err)?;
            out.push(rel);
        }
        reindex(v)?;
        Ok(out)
    })
}

/// The path comes from the dialog and never from the page, so the page cannot write or read just anywhere.
/// Dialogs block, hence not on the main thread.
#[tauri::command(async)]
fn export_text(app: tauri::AppHandle, name: String, content: String) -> R<bool> {
    let Some(path) = app.dialog().file().set_file_name(name).blocking_save_file() else { return Ok(false) };
    fs::write(path.into_path().map_err(err)?, content).map_err(err)?;
    Ok(true)
}

#[derive(Serialize)]
struct TextFile {
    name: String,
    text: String,
}

#[tauri::command(async)]
fn import_text(app: tauri::AppHandle) -> R<Option<TextFile>> {
    let Some(path) = app.dialog().file().add_filter("Text", &["txt", "csv", "tsv"]).blocking_pick_file() else { return Ok(None) };
    let path = path.into_path().map_err(err)?;
    let text = String::from_utf8_lossy(&fs::read(&path).map_err(err)?).into_owned();
    Ok(Some(TextFile { name: path.file_name().unwrap_or_default().to_string_lossy().into_owned(), text }))
}

/// Off the main thread and outside the vault lock: a cloud file may have to be downloaded first.
#[tauri::command(async)]
fn read_binary(state: State<AppState>, path: String) -> R<tauri::ipc::Response> {
    let abs = state.with(|v| resolve(&v.root, &path))?;
    Ok(tauri::ipc::Response::new(fs::read(abs).map_err(err)?))
}

#[tauri::command]
fn save_attachment(state: State<AppState>, data: Vec<u8>, ext: String, stem: Option<String>) -> R<String> {
    state.with(|v| {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let stem = stem.unwrap_or_else(|| "Bild".into());
        let rel = unique_path(&v.root, "attachments", &format!("{stem}-{}", &id[..6]), &format!(".{ext}"))?;
        let abs = resolve(&v.root, &rel)?;
        fs::create_dir_all(abs.parent().unwrap()).map_err(err)?;
        fs::write(&abs, data).map_err(err)?;
        Ok(rel)
    })
}

// ---------- search & links ----------

#[derive(Serialize)]
struct Hit {
    path: String,
    title: String,
    snippet: String,
    /// set for hits inside a PDF
    page: Option<i64>,
    /// set for handwriting: the annotation it belongs to
    ann: Option<String>,
}

#[tauri::command]
fn search(state: State<AppState>, query: String) -> R<Vec<Hit>> {
    state.with(|v| {
        let terms: Vec<String> = query
            .split_whitespace()
            .map(|t| t.replace('"', ""))
            .filter(|t| !t.is_empty())
            .map(|t| format!("\"{t}\"*"))
            .collect();
        if terms.is_empty() {
            return Ok(vec![]);
        }
        let q = terms.join(" ");
        let mut out: Vec<Hit> = Vec::new();
        // \u{1} / \u{2} mark matches; the UI turns them into <mark> without parsing HTML.
        let mut stmt = v
            .db
            .prepare(
                "SELECT path, title, snippet(fts, 2, char(1), char(2), '…', 14)
                 FROM fts WHERE fts MATCH ?1 ORDER BY bm25(fts, 0, 5, 1) LIMIT 40",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![q], |r| {
                Ok(Hit { path: r.get(0)?, title: r.get(1)?, snippet: r.get(2)?, page: None, ann: None })
            })
            .map_err(err)?;
        out.extend(rows.flatten());
        let mut stmt = v
            .db
            .prepare(
                "SELECT path, page, snippet(pdf_fts, 2, char(1), char(2), '…', 14)
                 FROM pdf_fts WHERE pdf_fts MATCH ?1 ORDER BY bm25(pdf_fts) LIMIT 30",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![q], |r| {
                let path: String = r.get(0)?;
                Ok(Hit {
                    title: path.rsplit('/').next().unwrap_or(&path).to_string(),
                    path,
                    page: Some(r.get(1)?),
                    snippet: r.get(2)?,
                    ann: None,
                })
            })
            .map_err(err)?;
        out.extend(rows.flatten());
        let mut stmt = v
            .db
            .prepare(
                "SELECT a.pdf, a.page, snippet(ink, 2, char(1), char(2), '…', 14), a.id
                 FROM ink JOIN annotations a ON a.id = ink.id WHERE ink MATCH ?1 ORDER BY bm25(ink) LIMIT 20",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![q], |r| {
                let path: String = r.get(0)?;
                Ok(Hit {
                    title: path.rsplit('/').next().unwrap_or(&path).to_string(),
                    path,
                    page: Some(r.get(1)?),
                    snippet: r.get(2)?,
                    ann: Some(r.get(3)?),
                })
            })
            .map_err(err)?;
        out.extend(rows.flatten());
        Ok(out)
    })
}

/// PDFs whose text is not (or no longer) in the search index. Drops entries of deleted PDFs.
#[tauri::command]
fn pdfs_to_index(state: State<AppState>) -> R<Vec<String>> {
    state.with(|v| {
        let mut known: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
        {
            let mut stmt = v.db.prepare("SELECT path, mtime FROM pdf_index").map_err(err)?;
            let rows = stmt
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
                .map_err(err)?;
            for row in rows.flatten() {
                known.insert(row.0, row.1);
            }
        }
        let mut todo = Vec::new();
        let walker = walkdir::WalkDir::new(&v.root)
            .into_iter()
            .filter_entry(|e| e.depth() == 0 || !is_hidden(&e.file_name().to_string_lossy()));
        for entry in walker.flatten() {
            let p = entry.path();
            let is_pdf = p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("pdf")) == Some(true);
            if !p.is_file() || !is_pdf {
                continue;
            }
            let rel = rel_of(&v.root, p);
            if known.remove(&rel) != Some(mtime_of(p)) {
                todo.push(rel);
            }
        }
        for gone in known.keys() {
            v.db.execute("DELETE FROM pdf_index WHERE path=?1", params![gone]).map_err(err)?;
            v.db.execute("DELETE FROM pdf_fts WHERE path=?1", params![gone]).map_err(err)?;
        }
        Ok(todo)
    })
}

/// Store the text of each page of a PDF (extracted by pdf.js in the UI).
#[tauri::command]
fn index_pdf(state: State<AppState>, path: String, pages: Vec<String>) -> R<()> {
    state.with(|v| {
        let mt = mtime_of(&resolve(&v.root, &path)?);
        let tx = v.db.transaction().map_err(err)?;
        tx.execute("DELETE FROM pdf_fts WHERE path=?1", params![path]).map_err(err)?;
        for (i, text) in pages.iter().enumerate() {
            if !text.trim().is_empty() {
                tx.execute(
                    "INSERT INTO pdf_fts(path, page, body) VALUES(?1, ?2, ?3)",
                    params![path, i as i64 + 1, text],
                )
                .map_err(err)?;
            }
        }
        tx.execute(
            "INSERT INTO pdf_index(path, mtime) VALUES(?1, ?2) ON CONFLICT(path) DO UPDATE SET mtime=excluded.mtime",
            params![path, mt],
        )
        .map_err(err)?;
        tx.commit().map_err(err)
    })
}

#[derive(Serialize)]
struct Backlink {
    path: String,
    title: String,
    ctx: String,
}

#[tauri::command]
fn backlinks(state: State<AppState>, path: String) -> R<Vec<Backlink>> {
    state.with(|v| {
        let mut stmt = v
            .db
            .prepare(
                "SELECT l.src, n.title, l.ctx FROM links l JOIN notes n ON n.path = l.src
                 WHERE l.dst = ?1 AND l.src != ?2 ORDER BY n.title",
            )
            .map_err(err)?;
        let rows = stmt
            .query_map(params![link_key(&path), path], |r| {
                Ok(Backlink { path: r.get(0)?, title: r.get(1)?, ctx: r.get(2)? })
            })
            .map_err(err)?;
        Ok(rows.flatten().collect())
    })
}

// ---------- whole-vault data (cards, tasks, tags, graph are derived in the UI) ----------

#[derive(Serialize)]
struct NoteBody {
    path: String,
    body: String,
    mtime: i64,
}

/// Text of every note, as indexed.
#[tauri::command]
fn all_notes(state: State<AppState>) -> R<Vec<NoteBody>> {
    state.with(|v| {
        let mut stmt = v
            .db
            .prepare("SELECT f.path, f.body, n.mtime FROM fts f JOIN notes n ON n.path = f.path")
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| Ok(NoteBody { path: r.get(0)?, body: r.get(1)?, mtime: r.get(2)? }))
            .map_err(err)?;
        Ok(rows.flatten().collect())
    })
}

#[derive(Serialize)]
struct LinkEdge {
    src: String,
    dst: String,
}

/// Every link in the vault (dst is the link key, see link_key()).
#[tauri::command]
fn all_links(state: State<AppState>) -> R<Vec<LinkEdge>> {
    state.with(|v| {
        let mut stmt = v.db.prepare("SELECT DISTINCT src, dst FROM links").map_err(err)?;
        let rows = stmt
            .query_map([], |r| Ok(LinkEdge { src: r.get(0)?, dst: r.get(1)? }))
            .map_err(err)?;
        Ok(rows.flatten().collect())
    })
}

#[derive(Serialize)]
struct SrsRow {
    id: String,
    data: String,
}

/// Learning state of every flashcard (JSON blobs, scheduled in the UI).
#[tauri::command]
fn srs_states(state: State<AppState>) -> R<Vec<SrsRow>> {
    state.with(|v| {
        let mut stmt = v.db.prepare("SELECT id, data FROM srs").map_err(err)?;
        let rows = stmt
            .query_map([], |r| Ok(SrsRow { id: r.get(0)?, data: r.get(1)? }))
            .map_err(err)?;
        Ok(rows.flatten().collect())
    })
}

/// Save a card's new state after a review and log the review.
#[tauri::command]
fn srs_review(state: State<AppState>, id: String, data: String, grade: i64, ts: i64) -> R<()> {
    state.with(|v| {
        v.db.execute(
            "INSERT INTO srs(id, data) VALUES(?1, ?2) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
            params![id, data],
        )
        .map_err(err)?;
        v.db.execute("INSERT INTO srs_log(ts, id, grade) VALUES(?1, ?2, ?3)", params![ts, id, grade])
            .map_err(err)?;
        Ok(())
    })
}

#[derive(Serialize)]
struct SrsLogRow {
    ts: i64,
    id: String,
    grade: i64,
}

/// All reviews of one card, oldest first (card history).
#[tauri::command]
fn srs_history(state: State<AppState>, id: String) -> R<Vec<SrsLogRow>> {
    state.with(|v| {
        let mut stmt = v.db.prepare("SELECT ts, id, grade FROM srs_log WHERE id = ?1 ORDER BY ts").map_err(err)?;
        let rows = stmt
            .query_map(params![id], |r| Ok(SrsLogRow { ts: r.get(0)?, id: r.get(1)?, grade: r.get(2)? }))
            .map_err(err)?;
        Ok(rows.flatten().collect())
    })
}

/// Overwrite (or with `data = None` forget) a card's learning state, e.g. "reset" or "suspend".
#[tauri::command]
fn srs_put(state: State<AppState>, id: String, data: Option<String>) -> R<()> {
    state.with(|v| {
        match data {
            Some(d) => v.db.execute(
                "INSERT INTO srs(id, data) VALUES(?1, ?2) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
                params![id, d],
            ),
            None => v.db.execute("DELETE FROM srs WHERE id = ?1", params![id]),
        }
        .map_err(err)?;
        Ok(())
    })
}

/// Cards are known by a hash of their question. When only a link in it changed, the learning state moves along.
#[tauri::command]
fn srs_rekey(state: State<AppState>, pairs: Vec<(String, String)>) -> R<()> {
    state.with(|v| {
        let tx = v.db.transaction().map_err(err)?;
        for (old, new) in &pairs {
            tx.execute("UPDATE OR REPLACE srs SET id=?2 WHERE id=?1", params![old, new]).map_err(err)?;
            tx.execute("UPDATE srs_log SET id=?2 WHERE id=?1", params![old, new]).map_err(err)?;
        }
        tx.commit().map_err(err)
    })
}

/// Small per-vault settings and lists (exams, scheduler options, sent reminders), stored as JSON strings.
#[tauri::command]
fn kv_get(state: State<AppState>, key: String) -> R<Option<String>> {
    state.with(|v| {
        let mut st = v.db.prepare("SELECT value FROM kv WHERE key = ?1").map_err(err)?;
        let mut rows = st.query(params![key]).map_err(err)?;
        Ok(match rows.next().map_err(err)? {
            Some(r) => Some(r.get(0).map_err(err)?),
            None => None,
        })
    })
}

#[tauri::command]
fn kv_set(state: State<AppState>, key: String, value: String) -> R<()> {
    state.with(|v| {
        v.db.execute("INSERT INTO kv(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![key, value])
            .map_err(err)?;
        Ok(())
    })
}

/// Reviews since `since` (ms timestamp), for statistics.
#[tauri::command]
fn srs_log(state: State<AppState>, since: i64) -> R<Vec<SrsLogRow>> {
    state.with(|v| {
        let mut stmt = v.db.prepare("SELECT ts, id, grade FROM srs_log WHERE ts >= ?1 ORDER BY ts").map_err(err)?;
        let rows = stmt
            .query_map(params![since], |r| Ok(SrsLogRow { ts: r.get(0)?, id: r.get(1)?, grade: r.get(2)? }))
            .map_err(err)?;
        Ok(rows.flatten().collect())
    })
}

// ---------- annotations ----------

#[derive(Serialize, Deserialize)]
struct Annotation {
    id: String,
    pdf: String,
    page: i64,
    kind: String,
    color: String,
    rects: String,
    text: String,
    comment: String,
    created: i64,
}

fn annotations(v: &Vault, rest: &str, params: impl rusqlite::Params) -> R<Vec<Annotation>> {
    let sql = format!("SELECT id,pdf,page,kind,color,rects,text,comment,created FROM annotations {rest}");
    let mut stmt = v.db.prepare(&sql).map_err(err)?;
    let rows = stmt
        .query_map(params, |r| {
            Ok(Annotation {
                id: r.get(0)?,
                pdf: r.get(1)?,
                page: r.get(2)?,
                kind: r.get(3)?,
                color: r.get(4)?,
                rects: r.get(5)?,
                text: r.get(6)?,
                comment: r.get(7)?,
                created: r.get(8)?,
            })
        })
        .map_err(err)?;
    Ok(rows.flatten().collect())
}

#[tauri::command]
fn list_annotations(state: State<AppState>, pdf: String) -> R<Vec<Annotation>> {
    state.with(|v| annotations(v, "WHERE pdf=?1 ORDER BY page, created", params![pdf]))
}

/// Newest marks in all PDFs below a folder (without plain link anchors).
#[tauri::command]
fn recent_annotations(state: State<AppState>, folder: String, limit: i64) -> R<Vec<Annotation>> {
    state.with(|v| {
        let rest = "WHERE kind != 'link' AND substr(pdf, 1, length(?1) + 1) = ?1 || '/' ORDER BY created DESC, page LIMIT ?2";
        annotations(v, rest, params![folder, limit])
    })
}

#[tauri::command]
fn save_annotation(state: State<AppState>, mut ann: Annotation) -> R<Annotation> {
    state.with(|v| {
        if ann.id.is_empty() {
            ann.id = uuid::Uuid::new_v4().simple().to_string()[..10].to_string();
        }
        if ann.created == 0 {
            ann.created = now_ms();
        }
        v.db.execute(
            "INSERT INTO annotations(id,pdf,page,kind,color,rects,text,comment,created)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)
             ON CONFLICT(id) DO UPDATE SET color=excluded.color, rects=excluded.rects,
               text=excluded.text, comment=excluded.comment, kind=excluded.kind",
            params![ann.id, ann.pdf, ann.page, ann.kind, ann.color, ann.rects, ann.text, ann.comment, ann.created],
        )
        .map_err(err)?;
        Ok(ann)
    })
}

#[tauri::command]
fn delete_annotation(state: State<AppState>, id: String) -> R<()> {
    state.with(|v| {
        v.db.execute("DELETE FROM annotations WHERE id=?1", params![id])
            .map(|_| ())
            .map_err(err)
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Web views only check spelling if both are on. The second is also a system-wide setting; this
    // overrides it for Prism alone. Whether text is checked is decided in the UI via `spellcheck`.
    let defaults = objc2_foundation::NSUserDefaults::standardUserDefaults();
    defaults.setBool_forKey(true, objc2_foundation::ns_string!("WebContinuousSpellCheckingEnabled"));
    defaults.setBool_forKey(true, objc2_foundation::ns_string!("NSAllowContinuousSpellChecking"));
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(AppState::default())
        .manage(python::PyState::default())
        .invoke_handler(tauri::generate_handler![
            default_vault_path,
            get_vault,
            open_vault,
            reindex_vault,
            list_tree,
            read_note,
            write_note,
            create_note,
            create_folder,
            move_path,
            delete_path,
            import_files,
            read_binary,
            save_attachment,
            export_text,
            import_text,
            search,
            pdfs_to_index,
            index_pdf,
            backlinks,
            list_annotations,
            recent_annotations,
            save_annotation,
            delete_annotation,
            all_notes,
            all_links,
            srs_states,
            srs_history,
            srs_put,
            srs_rekey,
            kv_get,
            kv_set,
            python::py_run,
            python::py_interrupt,
            python::py_restart,
            python::python_info,
            python::python_set,
            python::cells_load,
            python::cells_save,
            ocr::ink_list,
            ocr::ink_read,
            sql::sql_run,
            srs_review,
            srs_log,
            backup::note_versions,
            backup::keep_note_version,
            backup::backup_info,
            backup::backup_set_folder,
            backup::backup_run,
            backup::backup_restore,
            ipad::ipad_folder,
            ipad::ipad_suggest,
            ipad::ipad_set_folder,
            ipad::ipad_add,
            ipad::ipad_remove,
            ipad::ipad_adopt,
            ipad::file_stamps,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Prism");
}
