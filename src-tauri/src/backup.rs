//! Safety net: earlier versions of every note, and daily backups outside the vault.
//!
//! Versions live in `.prism/history.db` (attached as `hist`), so backups of `prism.db` stay small.
//! A backup is `<folder>/<vault name>/<date time>/` with `prism.db` and all notes, readable without Prism.
//! PDFs, images and other files are big and rarely change: they are mirrored once into `Dateien/` next to it.

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::State;

use crate::{err, is_hidden, mtime_of, now_ms, reindex, rel_of, resolve, AppState, Vault, R, SCHEMA};

// ---------- versions ----------

/// At most one version per note in this time, so a writing session is not stored letter by letter.
const PAUSE_MS: i64 = 10 * 60 * 1000;

pub(crate) fn attach_history(db: &Connection, dir: &Path) -> R<()> {
    db.execute("ATTACH DATABASE ?1 AS hist", params![dir.join("history.db").to_string_lossy()]).map_err(err)?;
    db.execute_batch(
        "PRAGMA hist.journal_mode=WAL;
         CREATE TABLE IF NOT EXISTS hist.versions(
           id INTEGER PRIMARY KEY, path TEXT NOT NULL, ts INTEGER NOT NULL, saved INTEGER NOT NULL, body TEXT NOT NULL);
         CREATE INDEX IF NOT EXISTS hist.versions_path ON versions(path);",
    )
    .map_err(err)
}

/// Call before a note is overwritten with `next`: keeps the text that is on disk now.
/// Never fails loudly, because saving matters more than the history.
pub(crate) fn keep_version(v: &Vault, path: &str, next: &str, force: bool) {
    if let Err(e) = try_keep(v, path, next, force) {
        eprintln!("Version von {path} nicht gespeichert: {e}");
    }
}

fn try_keep(v: &Vault, path: &str, next: &str, force: bool) -> R<()> {
    let abs = resolve(&v.root, path)?;
    let Ok(body) = fs::read_to_string(&abs) else { return Ok(()) };
    if body == next || body.trim().is_empty() {
        return Ok(());
    }
    let last: Option<(i64, String)> = v
        .db
        .query_row("SELECT saved, body FROM hist.versions WHERE path=?1 ORDER BY id DESC LIMIT 1", params![path], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()
        .map_err(err)?;
    let now = now_ms();
    if let Some((saved, text)) = last {
        let much_deleted = body.len() > 200 && next.len() * 2 < body.len();
        if text == body || !(force || much_deleted || now - saved >= PAUSE_MS) {
            return Ok(());
        }
    }
    v.db.execute(
        "INSERT INTO hist.versions(path, ts, saved, body) VALUES(?1, ?2, ?3, ?4)",
        params![path, mtime_of(&abs), now, body],
    )
    .map_err(err)?;
    // Everything from the last day, then one per day for a month, then one per month.
    v.db.execute(
        "DELETE FROM hist.versions WHERE path=?1 AND ts < ?2 - 86400000 AND id NOT IN (
           SELECT max(id) FROM hist.versions WHERE path=?1
           GROUP BY strftime(CASE WHEN ts > ?2 - 30*86400000 THEN '%Y-%m-%d' ELSE '%Y-%m' END, ts/1000, 'unixepoch', 'localtime'))",
        params![path, now],
    )
    .map_err(err)?;
    Ok(())
}

#[derive(Serialize)]
pub struct Version {
    id: i64,
    /// when this text was last saved
    ts: i64,
    body: String,
}

#[tauri::command]
pub fn note_versions(state: State<AppState>, path: String) -> R<Vec<Version>> {
    state.with(|v| {
        let mut st = v.db.prepare("SELECT id, ts, body FROM hist.versions WHERE path=?1 ORDER BY id DESC").map_err(err)?;
        let rows = st
            .query_map(params![path], |r| Ok(Version { id: r.get(0)?, ts: r.get(1)?, body: r.get(2)? }))
            .map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    })
}

/// Keep the current text even if the last version is recent (before an older one is restored).
#[tauri::command]
pub fn keep_note_version(state: State<AppState>, path: String) -> R<()> {
    state.with(|v| try_keep(v, &path, "", true))
}

// ---------- backups ----------

const KEY: &str = "backup-folder";
static RUNNING: Mutex<()> = Mutex::new(());

fn kv(db: &Connection, key: &str) -> R<Option<String>> {
    db.query_row("SELECT value FROM kv WHERE key=?1", params![key], |r| r.get(0)).optional().map_err(err)
}

fn set_kv(db: &Connection, key: &str, value: &str) -> R<()> {
    db.execute("INSERT INTO kv(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![key, value])
        .map(|_| ())
        .map_err(err)
}

/// Folder for all backups: the chosen one, or "Prism-Backups" beside the vault.
fn folder_of(v: &Vault) -> R<(PathBuf, bool)> {
    Ok(match kv(&v.db, KEY)? {
        Some(p) => (PathBuf::from(p), true),
        None => (v.root.parent().unwrap_or(&v.root).join("Prism-Backups"), false),
    })
}

/// This vault's place in it, so several vaults can share one folder.
fn home_of(v: &Vault) -> R<PathBuf> {
    Ok(folder_of(v)?.0.join(v.root.file_name().unwrap_or_default()))
}

/// "2026-12-12 18-30-05"
fn is_backup_name(n: &str) -> bool {
    n.len() == 19 && n.bytes().enumerate().all(|(i, b)| match i {
        4 | 7 | 13 | 16 => b == b'-',
        10 => b == b' ',
        _ => b.is_ascii_digit(),
    })
}

/// Complete backups, newest first.
fn list(home: &Path) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(home)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| is_backup_name(n) && home.join(n).join("prism.db").is_file())
        .collect();
    out.sort_by(|a, b| b.cmp(a));
    out
}

/// Which of the backups (newest first) to drop: keep all since `all`, one per day since `daily`, then one per month.
fn surplus(names: &[String], all: &str, daily: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    names
        .iter()
        .filter(|n| &n[..10] < all && !seen.insert(if &n[..10] >= daily { &n[..10] } else { &n[..7] }))
        .cloned()
        .collect()
}

fn check_db(path: &Path) -> R<Connection> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
    let ok: String = db.query_row("PRAGMA quick_check", [], |r| r.get(0)).map_err(err)?;
    if ok != "ok" {
        return Err(format!("Die Datenbank im Backup ist beschädigt: {ok}"));
    }
    Ok(db)
}

/// Copy via a temporary file, so an interrupted copy never replaces a good one.
fn copy_into(src: &Path, dst: &Path) -> R<()> {
    let dir = dst.parent().ok_or("Ungültiger Pfad")?;
    fs::create_dir_all(dir).map_err(err)?;
    let tmp = dir.join(format!(".tmp-{}", uuid::Uuid::new_v4().simple()));
    let done = fs::copy(src, &tmp).and_then(|_| fs::rename(&tmp, dst));
    if done.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    done.map_err(err)
}

#[derive(Serialize)]
pub struct BackupResult {
    name: String,
    /// PDFs or images that could not be copied
    skipped: Vec<String>,
}

fn run(state: &AppState, force: bool, tidy: bool) -> R<Option<BackupResult>> {
    let _one = RUNNING.lock().map_err(err)?;
    let (root, home, name, all, daily) = state.with(|v| {
        let (folder, chosen) = folder_of(v)?;
        if chosen && !folder.is_dir() {
            return Err(format!("Der Backup-Ordner „{}“ ist nicht erreichbar", folder.display()));
        }
        let d = v.db.query_row(
            "SELECT strftime('%Y-%m-%d %H-%M-%S','now','localtime'), date('now','localtime','-2 days'), date('now','localtime','-14 days')",
            [],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)),
        );
        let d = d.map_err(err)?;
        Ok((v.root.clone(), home_of(v)?, d.0, d.1, d.2))
    })?;
    if !force && list(&home).iter().any(|n| n[..10] == name[..10]) {
        return Ok(None);
    }
    fs::create_dir_all(&home).map_err(err)?;
    // Leftovers of an interrupted run.
    for e in fs::read_dir(&home).map_err(err)?.flatten() {
        if e.file_name().to_string_lossy().starts_with(".tmp-") {
            let _ = fs::remove_dir_all(e.path());
        }
    }
    let tmp = home.join(format!(".tmp-{}", uuid::Uuid::new_v4().simple()));
    fs::create_dir_all(tmp.join("Notizen")).map_err(err)?;
    let filled = fill(state, &root, &home, &tmp).and_then(|skipped| {
        fs::rename(&tmp, home.join(&name)).map_err(err)?;
        Ok(skipped)
    });
    if filled.is_err() {
        let _ = fs::remove_dir_all(&tmp);
    }
    let skipped = filled?;
    if tidy {
        for old in surplus(&list(&home), &all, &daily) {
            let _ = fs::remove_dir_all(home.join(old));
        }
    }
    Ok(Some(BackupResult { name, skipped }))
}

/// Write everything into `tmp`. Only the database needs the vault lock.
fn fill(state: &AppState, root: &Path, home: &Path, tmp: &Path) -> R<Vec<String>> {
    let db = tmp.join("prism.db");
    state.with(|v| v.db.execute("VACUUM main INTO ?1", params![db.to_string_lossy()]).map_err(err))?;
    check_db(&db)?;
    let mut skipped = Vec::new();
    let walker = walkdir::WalkDir::new(root)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !is_hidden(&e.file_name().to_string_lossy()));
    for entry in walker {
        let entry = entry.map_err(err)?;
        // Links lead to the iPad folder, which is already synced by OneDrive.
        if !entry.file_type().is_file() {
            continue;
        }
        let p = entry.path();
        let rel = rel_of(root, p);
        if p.extension().is_some_and(|e| e == "md") {
            copy_into(p, &tmp.join("Notizen").join(&rel))?;
            continue;
        }
        let dst = home.join("Dateien").join(&rel);
        let size = |p: &Path| fs::metadata(p).map(|m| m.len()).ok();
        if (size(p) != size(&dst) || mtime_of(p) > mtime_of(&dst)) && copy_into(p, &dst).is_err() {
            skipped.push(rel);
        }
    }
    Ok(skipped)
}

#[derive(Serialize)]
pub struct BackupInfo {
    /// absolute path of this vault's backups
    home: String,
    chosen: bool,
    /// newest first
    names: Vec<String>,
}

#[tauri::command]
pub fn backup_info(state: State<AppState>) -> R<BackupInfo> {
    state.with(|v| {
        let home = home_of(v)?;
        Ok(BackupInfo { names: list(&home), home: home.to_string_lossy().to_string(), chosen: folder_of(v)?.1 })
    })
}

#[tauri::command]
pub fn backup_set_folder(state: State<AppState>, path: String) -> R<()> {
    state.with(|v| {
        let dir = PathBuf::from(&path).canonicalize().map_err(err)?;
        if dir.starts_with(v.root.canonicalize().map_err(err)?) {
            return Err("Der Backup-Ordner muss außerhalb des Vaults liegen".into());
        }
        set_kv(&v.db, KEY, &dir.to_string_lossy())
    })
}

/// Without `force` only if there is none from today yet.
#[tauri::command(async)]
pub fn backup_run(state: State<AppState>, force: bool) -> R<Option<BackupResult>> {
    run(&state, force, true)
}

/// Bring back learning state, PDF highlights, exams and settings. Notes are files and stay as they are.
#[tauri::command(async)]
pub fn backup_restore(state: State<AppState>, name: String) -> R<()> {
    restore(&state, &name)
}

fn restore(state: &AppState, name: &str) -> R<()> {
    if !is_backup_name(name) {
        return Err("Unbekanntes Backup".into());
    }
    let src = check_db(&state.with(|v| home_of(v))?.join(name).join("prism.db"))?;
    // The way back, in case this was the wrong one.
    run(state, true, false)?;
    state.with(|v| {
        // Where things are on this Mac is not part of what is being restored.
        let places = [(KEY, kv(&v.db, KEY)?), ("ipad-folder", kv(&v.db, "ipad-folder")?)];
        rusqlite::backup::Backup::new(&src, &mut v.db)
            .and_then(|b| b.run_to_completion(1000, Duration::ZERO, None))
            .map_err(err)?;
        v.db.execute_batch("PRAGMA main.journal_mode=WAL;").map_err(err)?;
        v.db.execute_batch(SCHEMA).map_err(err)?;
        for (key, value) in places {
            match value {
                Some(value) => set_kv(&v.db, key, &value)?,
                None => drop(v.db.execute("DELETE FROM kv WHERE key=?1", params![key]).map_err(err)?),
            }
        }
        reindex(v)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{move_in, open_vault_at, save_note};

    struct Dir(PathBuf);
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn vault() -> (Dir, AppState) {
        let dir = std::env::temp_dir().join(format!("prism-test-{}", uuid::Uuid::new_v4().simple()));
        let v = open_vault_at(dir.join("Vault")).unwrap();
        (Dir(dir), AppState(Mutex::new(Some(v))))
    }
    fn count(v: &Vault, sql: &str) -> i64 {
        v.db.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn versions_are_throttled_and_follow_renames() {
        let (_d, s) = vault();
        s.with(|v| {
            save_note(v, "Ü/A.md", "eins")?;
            save_note(v, "Ü/A.md", "zwei")?; // keeps "eins"
            save_note(v, "Ü/A.md", "drei")?; // too soon
            assert_eq!(count(v, "SELECT count(*) FROM hist.versions"), 1);
            keep_version(v, "Ü/A.md", "", true); // keeps "drei"
            keep_version(v, "Ü/A.md", "", true); // same text, nothing new
            assert_eq!(count(v, "SELECT count(*) FROM hist.versions"), 2);
            move_in(v, "Ü", "Öl")?;
            assert_eq!(count(v, "SELECT count(*) FROM hist.versions WHERE path='Öl/A.md'"), 2);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn old_versions_are_thinned() {
        let (_d, s) = vault();
        s.with(|v| {
            save_note(v, "A.md", "jetzt")?;
            for h in 0..24 * 10 {
                let ts = now_ms() - h * 3_600_000;
                v.db.execute("INSERT INTO hist.versions(id,path,ts,saved,body) VALUES(?1,'A.md',?2,?2,'x')", params![1000 - h, ts]).unwrap();
            }
            keep_version(v, "A.md", "", true);
            let n = count(v, "SELECT count(*) FROM hist.versions");
            assert!((30..=36).contains(&n), "{n}");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn move_updates_links_and_annotations() {
        let (_d, s) = vault();
        s.with(|v| {
            fs::create_dir_all(v.root.join("Übungen")).unwrap();
            fs::write(v.root.join("Übungen/S.pdf"), "pdf").unwrap();
            save_note(v, "A.md", "[[Übungen/S.pdf#ann=1|x]] [[A]]")?;
            v.db.execute("INSERT INTO annotations(id,pdf,page,kind,color,rects,created) VALUES('1','Übungen/S.pdf',1,'h','c','[]',1)", []).unwrap();
            let m = move_in(v, "Übungen", "Blätter")?;
            assert_eq!(m.changed.len(), 1);
            assert_eq!(fs::read_to_string(v.root.join("A.md")).unwrap(), "[[Blätter/S.pdf#ann=1|x]] [[A]]");
            assert_eq!(count(v, "SELECT count(*) FROM annotations WHERE pdf='Blätter/S.pdf'"), 1);
            // a note that links to itself
            move_in(v, "A.md", "B.md")?;
            assert_eq!(fs::read_to_string(v.root.join("B.md")).unwrap(), "[[Blätter/S.pdf#ann=1|x]] [[B]]");
            assert_eq!(count(v, "SELECT count(*) FROM links WHERE src='B.md' AND dst='b'"), 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn backup_and_restore() {
        let (d, s) = vault();
        s.with(|v| {
            save_note(v, "Uni/A.md", "Text")?;
            fs::write(v.root.join("S.pdf"), "pdf").unwrap();
            v.db.execute("INSERT INTO srs VALUES('k','gut')", []).unwrap();
            Ok(())
        })
        .unwrap();
        let b = run(&s, false, true).unwrap().unwrap();
        assert!(b.skipped.is_empty());
        assert!(run(&s, false, true).unwrap().is_none(), "only one per day");
        let home = d.0.join("Prism-Backups/Vault");
        assert_eq!(fs::read_to_string(home.join(&b.name).join("Notizen/Uni/A.md")).unwrap(), "Text");
        assert_eq!(fs::read_to_string(home.join("Dateien/S.pdf")).unwrap(), "pdf");

        s.with(|v| {
            v.db.execute("DELETE FROM srs", []).unwrap();
            save_note(v, "Neu.md", "neu")?;
            set_kv(&v.db, "ipad-folder", "/irgendwo")
        })
        .unwrap();
        std::thread::sleep(Duration::from_millis(1100)); // names have seconds
        restore(&s, &b.name).unwrap();
        s.with(|v| {
            assert_eq!(count(v, "SELECT count(*) FROM srs WHERE data='gut'"), 1);
            assert_eq!(count(v, "SELECT count(*) FROM notes"), 2, "index follows the files");
            assert_eq!(kv(&v.db, "ipad-folder")?.as_deref(), Some("/irgendwo"));
            save_note(v, "Neu.md", "weiter") // still writable
        })
        .unwrap();
        assert_eq!(list(&home).len(), 2, "safety copy before restoring");
        assert!(restore(&s, "../x").is_err());
    }

    #[test]
    fn surplus_keeps_days_then_months() {
        let n: Vec<String> = ["2026-12-12 10-00-00", "2026-12-12 09-00-00", "2026-12-05 10-00-00", "2026-12-05 09-00-00", "2026-11-20 10-00-00", "2026-11-02 10-00-00", "2026-10-02 10-00-00"]
            .map(String::from)
            .to_vec();
        assert_eq!(surplus(&n, "2026-12-10", "2026-11-28"), vec![n[3].clone(), n[5].clone()]);
    }
}
