//! Python kernel: one long-running `python3` process that executes code cells from notes.
//! Requests go to its stdin as JSON lines; every line it prints is forwarded to the UI as a `py` event.

use std::{
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{err, load_settings, save_settings, AppState, R};

const KERNEL: &str = include_str!("kernel.py");

struct Kernel {
    child: Child,
    stdin: ChildStdin,
}

#[derive(Default)]
pub struct PyState(Mutex<Option<Kernel>>);

/// Find a python3 the way the user's terminal would (apps started from Finder get a minimal PATH).
fn find_python(app: &AppHandle) -> Option<String> {
    if let Some(p) = load_settings(app).python.filter(|p| !p.trim().is_empty()) {
        return Some(p);
    }
    for shell in ["/bin/zsh", "/bin/bash"] {
        if let Ok(out) = Command::new(shell).args(["-lc", "command -v python3"]).output() {
            let p = String::from_utf8_lossy(&out.stdout).lines().last().unwrap_or("").trim().to_string();
            if out.status.success() && p.starts_with('/') {
                return Some(p);
            }
        }
    }
    [
        "/opt/homebrew/bin/python3",
        "/usr/local/bin/python3",
        "/Library/Frameworks/Python.framework/Versions/Current/bin/python3",
        "/usr/bin/python3",
    ]
    .iter()
    .find(|p| std::path::Path::new(p).exists())
    .map(|p| p.to_string())
}

fn start(app: &AppHandle) -> R<Kernel> {
    let python = find_python(app).ok_or("Kein Python gefunden. Installiere Python 3 (z.B. python.org) oder trage den Pfad in den Einstellungen ein.")?;
    let dir: PathBuf = app.path().app_cache_dir().map_err(err)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    let script = dir.join("prism_kernel.py");
    std::fs::write(&script, KERNEL).map_err(err)?;

    let mut child = Command::new(&python)
        .arg("-u")
        .arg(&script)
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("MPLBACKEND", "Agg")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Python ({python}) konnte nicht gestartet werden: {e}"))?;

    let stdout = child.stdout.take().ok_or("kein stdout")?;
    let stderr = child.stderr.take().ok_or("kein stderr")?;
    let stdin = child.stdin.take().ok_or("kein stdin")?;
    let pid = child.id();

    let a = app.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            let _ = a.emit("py", line);
        }
        // The process is gone (crash, os._exit, restart): forget it so the next run starts a fresh one.
        if let Some(st) = a.try_state::<PyState>() {
            if let Ok(mut g) = st.0.lock() {
                if g.as_ref().map(|k| k.child.id()) == Some(pid) {
                    *g = None;
                }
            }
        }
        let _ = a.emit("py", serde_json::json!({ "type": "exit", "pid": pid }).to_string());
    });
    let a = app.clone();
    std::thread::spawn(move || {
        // Low-level output (C extensions, warnings before the kernel is up).
        for line in BufReader::new(stderr).lines() {
            let Ok(line) = line else { break };
            let _ = a.emit("py", serde_json::json!({ "type": "log", "text": line }).to_string());
        }
    });
    Ok(Kernel { child, stdin })
}

fn send(app: &AppHandle, py: &PyState, msg: serde_json::Value) -> R<()> {
    let mut g = py.0.lock().map_err(err)?;
    if g.is_none() {
        *g = Some(start(app)?);
    }
    let k = g.as_mut().unwrap();
    let line = msg.to_string() + "\n";
    if k.stdin.write_all(line.as_bytes()).and_then(|_| k.stdin.flush()).is_err() {
        // Kernel died in the meantime: start over once.
        let _ = k.child.kill();
        *g = Some(start(app)?);
        let k = g.as_mut().unwrap();
        k.stdin.write_all(line.as_bytes()).map_err(err)?;
        k.stdin.flush().map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
pub fn py_run(
    app: AppHandle,
    state: State<AppState>,
    py: State<PyState>,
    id: String,
    note: String,
    code: String,
    overrides: serde_json::Value,
) -> R<()> {
    let cwd = state.with(|v| {
        let p = v.root.join(&note);
        Ok(p.parent().unwrap_or(&v.root).to_string_lossy().to_string())
    })?;
    send(&app, &py, serde_json::json!({ "op": "run", "id": id, "note": note, "code": code, "overrides": overrides, "cwd": cwd }))
}

#[tauri::command]
pub fn py_interrupt(py: State<PyState>) -> R<()> {
    if let Some(k) = py.0.lock().map_err(err)?.as_ref() {
        let _ = Command::new("/bin/kill").args(["-INT", &k.child.id().to_string()]).status();
    }
    Ok(())
}

#[derive(serde::Serialize)]
pub struct PythonInfo {
    path: Option<String>,
    /// picked by the user instead of found automatically
    chosen: bool,
}

#[tauri::command(async)]
pub fn python_info(app: AppHandle) -> PythonInfo {
    let chosen = load_settings(&app).python.is_some_and(|p| !p.trim().is_empty());
    PythonInfo { path: find_python(&app), chosen }
}

/// Use this python3 from now on (None = find it automatically).
#[tauri::command(async)]
pub fn python_set(app: AppHandle, py: State<PyState>, path: Option<String>) -> R<PythonInfo> {
    if let Some(p) = &path {
        let out = Command::new(p).arg("--version").output().map_err(|_| format!("„{p}“ ist kein ausführbares Python"))?;
        let text = [out.stdout, out.stderr].concat();
        if !out.status.success() || !String::from_utf8_lossy(&text).starts_with("Python 3") {
            return Err(format!("„{p}“ ist kein Python 3"));
        }
    }
    let mut s = load_settings(&app);
    s.python = path;
    save_settings(&app, &s)?;
    py_restart(py)?;
    Ok(python_info(app))
}

#[tauri::command]
pub fn py_restart(py: State<PyState>) -> R<()> {
    if let Some(mut k) = py.0.lock().map_err(err)?.take() {
        let _ = k.child.kill();
        let _ = k.child.wait();
    }
    Ok(())
}

impl Drop for PyState {
    fn drop(&mut self) {
        if let Ok(mut g) = self.0.lock() {
            if let Some(mut k) = g.take() {
                let _ = k.child.kill();
            }
        }
    }
}

// ---------- saved cell outputs (so results survive restarts, without touching the markdown) ----------

#[tauri::command]
pub fn cells_load(state: State<AppState>, path: String) -> R<Option<String>> {
    state.with(|v| {
        let mut st = v.db.prepare("SELECT data FROM cells WHERE path = ?1").map_err(err)?;
        let mut rows = st.query(rusqlite::params![path]).map_err(err)?;
        Ok(match rows.next().map_err(err)? {
            Some(r) => Some(r.get(0).map_err(err)?),
            None => None,
        })
    })
}

#[tauri::command]
pub fn cells_save(state: State<AppState>, path: String, data: String) -> R<()> {
    state.with(|v| {
        v.db.execute("INSERT INTO cells(path, data) VALUES(?1, ?2) ON CONFLICT(path) DO UPDATE SET data = excluded.data", rusqlite::params![path, data])
            .map_err(err)?;
        Ok(())
    })
}
