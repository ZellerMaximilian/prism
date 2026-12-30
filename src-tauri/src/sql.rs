//! SQL cells. Every run starts with an empty in-memory SQLite database and first executes the SQL cells
//! above, so the result depends only on the text of the note. Nothing touches the disk.

use rusqlite::{limits::Limit, types::ValueRef, Batch, Connection};
use serde::Serialize;
use std::{sync::mpsc, time::Duration};

use crate::{err, R};

const MAX_ROWS: usize = 200;
const TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Outcome {
    /// result of a query; `total` counts all rows, `rows` holds the first MAX_ROWS
    Rows { columns: Vec<String>, rows: Vec<Vec<Cell>>, total: usize },
    /// statements without a result: changed rows
    Done { changed: usize },
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(untagged)]
pub enum Cell {
    Null,
    Int(i64),
    Real(f64),
    Text(String),
}

fn cell(v: ValueRef) -> Cell {
    match v {
        ValueRef::Null => Cell::Null,
        ValueRef::Integer(i) => Cell::Int(i),
        ValueRef::Real(f) => Cell::Real(f),
        ValueRef::Text(t) => Cell::Text(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => Cell::Text(format!("({} Bytes)", b.len())),
    }
}

fn run_script(db: &Connection, code: &str) -> Result<Vec<Outcome>, rusqlite::Error> {
    let mut out = Vec::new();
    let mut batch = Batch::new(db, code);
    while let Some(mut stmt) = batch.next()? {
        if stmt.column_count() == 0 {
            let before = db.total_changes();
            stmt.raw_execute()?;
            out.push(Outcome::Done { changed: (db.total_changes() - before) as usize });
            continue;
        }
        let columns: Vec<String> = stmt.column_names().into_iter().map(String::from).collect();
        let mut found = stmt.raw_query();
        let (mut rows, mut total) = (Vec::new(), 0);
        while let Some(r) = found.next()? {
            total += 1;
            if rows.len() < MAX_ROWS {
                rows.push((0..columns.len()).map(|i| r.get_ref(i).map(cell)).collect::<Result<Vec<_>, _>>()?);
            }
        }
        out.push(Outcome::Rows { columns, rows, total });
    }
    Ok(out)
}

fn explain(e: rusqlite::Error) -> String {
    match &e {
        rusqlite::Error::SqliteFailure(f, _) if f.code == rusqlite::ErrorCode::OperationInterrupted => {
            format!("Nach {} Sekunden abgebrochen", TIMEOUT.as_secs())
        }
        rusqlite::Error::SqliteFailure(_, Some(m)) => m.clone(),
        rusqlite::Error::SqlInputError { msg, .. } => msg.clone(),
        _ => e.to_string(),
    }
}

fn run(before: &[String], code: &str) -> R<Vec<Outcome>> {
    let db = Connection::open_in_memory().map_err(err)?;
    // No ATTACH and no VACUUM INTO: a note must not be able to touch files.
    db.set_limit(Limit::SQLITE_LIMIT_ATTACHED, 0);
    db.execute_batch("PRAGMA foreign_keys=ON").map_err(err)?;
    let stop = db.get_interrupt_handle();
    let (done, wait) = mpsc::channel::<()>();
    std::thread::spawn(move || {
        if wait.recv_timeout(TIMEOUT) == Err(mpsc::RecvTimeoutError::Timeout) {
            stop.interrupt();
        }
    });
    let mut result = Ok(vec![]);
    for (i, part) in before.iter().enumerate() {
        if let Err(e) = run_script(&db, part) {
            result = Err(format!("SQL-Block {} weiter oben: {}", i + 1, explain(e)));
            break;
        }
    }
    if result.is_ok() {
        result = run_script(&db, code).map_err(explain);
    }
    let _ = done.send(());
    result
}

#[tauri::command(async)]
pub fn sql_run(before: Vec<String>, code: String) -> R<Vec<Outcome>> {
    run(&before, &code)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SETUP: &str = "CREATE TABLE a(id INTEGER PRIMARY KEY, name TEXT); INSERT INTO a(name) VALUES('Ada'),('Bob'); -- zwei";

    #[test]
    fn earlier_blocks_run_first_every_time() {
        for _ in 0..2 {
            let r = run(&[SETUP.into()], "SELECT name, id * 1.5 AS x FROM a ORDER BY id; DELETE FROM a WHERE id = 1;").unwrap();
            assert_eq!(
                r,
                vec![
                    Outcome::Rows {
                        columns: vec!["name".into(), "x".into()],
                        rows: vec![vec![Cell::Text("Ada".into()), Cell::Real(1.5)], vec![Cell::Text("Bob".into()), Cell::Real(3.0)]],
                        total: 2
                    },
                    Outcome::Done { changed: 1 }
                ]
            );
        }
    }

    #[test]
    fn errors_say_where() {
        assert!(run(&["SELEC 1".into()], "SELECT 1").unwrap_err().starts_with("SQL-Block 1"));
        assert_eq!(run(&[], "SELECT * FROM fehlt").unwrap_err(), "no such table: fehlt");
    }

    #[test]
    fn no_access_to_files() {
        let f = std::env::temp_dir().join("prism-sql-test.db");
        let _ = std::fs::remove_file(&f);
        assert!(run(&[], &format!("ATTACH '{}' AS x", f.display())).is_err());
        assert!(run(&[SETUP.into()], &format!("VACUUM INTO '{}'", f.display())).is_err());
        assert!(!f.exists());
    }

    #[test]
    fn long_results_are_cut() {
        let r = run(&[], "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500) SELECT i FROM n").unwrap();
        assert!(matches!(&r[0], Outcome::Rows { rows, total: 500, .. } if rows.len() == MAX_ROWS));
    }
}
