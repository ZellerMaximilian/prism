//! iPad bridge: PDFs live in a synced folder (OneDrive) and the vault holds a symlink at their old place.
//! So paths, annotations, links and search stay as they are, while the iPad edits the real file.
//! Prism itself never writes into a PDF, which keeps sync conflicts out.

use rusqlite::{params, OptionalExtension};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};
use tauri::State;

use crate::{err, mtime_of, reindex, rel_of, resolve, unique_path, AppState, Vault, R};

const KEY: &str = "ipad-folder";

fn folder_of(v: &Vault) -> R<Option<PathBuf>> {
    let s: Option<String> = v
        .db
        .query_row("SELECT value FROM kv WHERE key = ?1", params![KEY], |r| r.get(0))
        .optional()
        .map_err(err)?;
    Ok(s.map(PathBuf::from))
}

fn is_link(p: &Path) -> bool {
    fs::symlink_metadata(p).map(|m| m.file_type().is_symlink()).unwrap_or(false)
}

fn is_pdf(p: &Path) -> bool {
    p.extension().map(|e| e.eq_ignore_ascii_case("pdf")).unwrap_or(false)
}

/// Straight to the trash instead of through Finder: quick, and no permission prompt.
fn to_trash(p: &Path) -> R<()> {
    use trash::macos::{DeleteMethod, TrashContextExtMacos};
    let mut ctx = trash::TrashContext::new();
    ctx.set_delete_method(DeleteMethod::NsFileManager);
    ctx.delete(p).map_err(err)
}

fn temp_beside(p: &Path) -> PathBuf {
    p.with_file_name(format!(".prism-{}", uuid::Uuid::new_v4().simple()))
}

/// Symlinks at or below `abs`, with their targets.
fn links_below(abs: &Path) -> Vec<(PathBuf, PathBuf)> {
    walkdir::WalkDir::new(abs)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !crate::is_hidden(&e.file_name().to_string_lossy()))
        .flatten()
        .filter(|e| e.path_is_symlink())
        .filter_map(|e| fs::read_link(e.path()).ok().map(|t| (e.path().to_path_buf(), t)))
        .collect()
}

/// Before a vault path is deleted: trash the iPad copies behind its links. True if `abs` itself is such a link.
pub(crate) fn trash_targets(v: &Vault, abs: &Path) -> R<bool> {
    if let Some(folder) = folder_of(v)? {
        for (_, target) in links_below(abs) {
            if target.starts_with(&folder) && target.is_file() {
                to_trash(&target)?;
            }
        }
    }
    Ok(is_link(abs))
}

#[tauri::command]
pub fn ipad_folder(state: State<AppState>) -> R<Option<String>> {
    state.with(|v| Ok(folder_of(v)?.map(|p| p.to_string_lossy().to_string())))
}

/// A sensible place in the user's personal OneDrive, if there is one.
#[tauri::command]
pub fn ipad_suggest() -> Option<String> {
    let cloud = dirs::home_dir()?.join("Library/CloudStorage");
    let mut dirs: Vec<PathBuf> = fs::read_dir(cloud)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir() && p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("OneDrive-Pers")))
        .collect();
    dirs.sort();
    Some(dirs.first()?.join("Prism-iPad").to_string_lossy().to_string())
}

#[tauri::command]
pub fn ipad_set_folder(state: State<AppState>, path: String) -> R<()> {
    state.with(|v| {
        let dir = PathBuf::from(&path);
        fs::create_dir_all(&dir).map_err(err)?;
        let dir = dir.canonicalize().map_err(err)?;
        let root = v.root.canonicalize().map_err(err)?;
        if dir.starts_with(&root) || root.starts_with(&dir) {
            return Err("Der iPad-Ordner muss außerhalb des Vaults liegen".into());
        }
        v.db.execute(
            "INSERT INTO kv(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![KEY, dir.to_string_lossy()],
        )
        .map_err(err)?;
        Ok(())
    })
}

/// Move a PDF into the iPad folder and leave a link in the vault.
#[tauri::command(async)]
pub fn ipad_add(state: State<AppState>, path: String) -> R<()> {
    let (src, folder) = state.with(|v| {
        let folder = folder_of(v)?.ok_or("Es ist noch kein iPad-Ordner gewählt")?;
        Ok((resolve(&v.root, &path)?, folder))
    })?;
    if !is_pdf(&src) || !src.is_file() {
        return Err("Nur PDFs können aufs iPad gelegt werden".into());
    }
    if is_link(&src) {
        return Err("Das PDF liegt schon im iPad-Ordner".into());
    }
    let bytes = fs::read(&src).map_err(err)?;
    state.with(|_| {
    let dir = path.rsplit_once('/').map(|x| x.0).unwrap_or("");
    let stem = src.file_stem().unwrap_or_default().to_string_lossy().to_string();
    let dst = folder.join(unique_path(&folder, dir, &stem, ".pdf")?);
    fs::create_dir_all(dst.parent().unwrap()).map_err(err)?;
    fs::write(&dst, &bytes).map_err(err)?;
    // Only give up the original once the copy is known to be complete.
    if fs::read(&dst).map_err(err)? != bytes {
        return Err("Die Kopie im iPad-Ordner ist unvollständig, das Original bleibt unverändert".into());
    }
    let tmp = temp_beside(&src);
    std::os::unix::fs::symlink(&dst, &tmp).map_err(err)?;
    fs::rename(&tmp, &src).map_err(err)
    })
}

/// Bring a PDF (with everything written on the iPad) back into the vault; the synced copy goes to the trash.
#[tauri::command(async)]
pub fn ipad_remove(state: State<AppState>, path: String) -> R<()> {
    let (link, folder) = state.with(|v| Ok((resolve(&v.root, &path)?, folder_of(v)?)))?;
    let target = fs::read_link(&link).map_err(|_| "Das PDF liegt nicht im iPad-Ordner".to_string())?;
    let bytes = fs::read(&target).map_err(|e| format!("Die Datei im iPad-Ordner ist nicht lesbar: {e}"))?;
    state.with(|_| {
    let tmp = temp_beside(&link);
    fs::write(&tmp, &bytes).map_err(err)?;
    if fs::read(&tmp).map_err(err)? != bytes {
        let _ = fs::remove_file(&tmp);
        return Err("Zurückholen fehlgeschlagen, es wurde nichts verändert".into());
    }
    fs::rename(&tmp, &link).map_err(err)?;
    match &folder {
        Some(f) if target.starts_with(f) => to_trash(&target),
        _ => Ok(()),
    }
    })
}

/// Link PDFs that appeared in the iPad folder (new files from the iPad) into the vault. Returns their vault paths.
#[tauri::command(async)]
pub fn ipad_adopt(state: State<AppState>) -> R<Vec<String>> {
    state.with(|v| {
        let Some(folder) = folder_of(v)?.filter(|f| f.is_dir()) else { return Ok(vec![]) };
        let known: HashSet<PathBuf> = links_below(&v.root)
            .into_iter()
            .map(|(_, t)| t.canonicalize().unwrap_or(t))
            .collect();
        let mut out = Vec::new();
        let files = walkdir::WalkDir::new(&folder)
            .into_iter()
            .filter_entry(|e| e.depth() == 0 || !crate::is_hidden(&e.file_name().to_string_lossy()));
        for e in files.flatten() {
            let p = e.path();
            if !e.file_type().is_file() || !is_pdf(p) || known.contains(&p.canonicalize().unwrap_or(p.to_path_buf())) {
                continue;
            }
            let rel = rel_of(&folder, p);
            let dir = rel.rsplit_once('/').map(|x| x.0).unwrap_or("iPad");
            let stem = p.file_stem().unwrap_or_default().to_string_lossy().to_string();
            let vault_rel = unique_path(&v.root, dir, &stem, ".pdf")?;
            let abs = resolve(&v.root, &vault_rel)?;
            fs::create_dir_all(abs.parent().unwrap()).map_err(err)?;
            std::os::unix::fs::symlink(p, &abs).map_err(err)?;
            out.push(vault_rel);
        }
        if !out.is_empty() {
            reindex(v)?;
        }
        Ok(out)
    })
}

/// Modification times (0 = missing), to notice files changed by other programs.
#[tauri::command]
pub fn file_stamps(state: State<AppState>, paths: Vec<String>) -> R<Vec<i64>> {
    state.with(|v| paths.iter().map(|p| Ok(mtime_of(&resolve(&v.root, p)?))).collect())
}
