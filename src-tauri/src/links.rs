//! Keep [[links]] pointing at the same file when something is renamed or moved.

use regex::Captures;
use std::{collections::HashMap, fs};

use crate::{backup, err, link_key, read_tree, resolve, Entry, Vault, LINK_RE, R};

/// Where `path` ends up when `from` (a file or folder) becomes `to`.
pub(crate) fn moved(path: &str, from: &str, to: &str) -> String {
    match path.strip_prefix(from) {
        Some("") => to.to_string(),
        Some(rest) if rest.starts_with('/') => format!("{to}{rest}"),
        _ => path.to_string(),
    }
}

/// The files links can point to. Must agree with `resolveTarget` in store.ts.
pub(crate) struct Targets {
    paths: std::collections::HashSet<String>,
    by_key: HashMap<String, String>,
}

impl Targets {
    pub(crate) fn of(v: &Vault) -> Self {
        fn flat(entries: Vec<Entry>, out: &mut Vec<String>) {
            for e in entries {
                match e.children {
                    Some(c) => flat(c, out),
                    None => out.push(e.path),
                }
            }
        }
        let mut list = Vec::new();
        flat(read_tree(&v.root, &v.root), &mut list);
        Self::from_paths(list)
    }

    fn from_paths(list: Vec<String>) -> Self {
        let mut by_key = HashMap::new();
        for p in &list {
            by_key.entry(link_key(p)).or_insert_with(|| p.clone());
        }
        Targets { paths: list.into_iter().collect(), by_key }
    }

    fn exact(&self, target: &str) -> Option<&String> {
        self.paths.get(target).or_else(|| self.paths.get(&format!("{target}.md")))
    }

    fn find(&self, target: &str) -> Option<&String> {
        self.exact(target).or_else(|| self.by_key.get(&link_key(target)))
    }
}

/// Adjust the links in one note. Returns the new text (None = nothing to do) and how many links
/// could not be written because the new name contains characters that links don't allow.
fn rewrite(text: &str, old: &Targets, new: &Targets, from: &str, to: &str) -> (Option<String>, usize) {
    let mut out = String::with_capacity(text.len());
    let mut fence = false;
    let mut changed = false;
    let mut failed = 0;
    for line in text.split_inclusive('\n') {
        let start = line.trim_start();
        if start.starts_with("```") || start.starts_with("~~~") {
            fence = !fence;
        } else if !fence && line.contains("[[") {
            let new_line = LINK_RE.replace_all(line, |c: &Captures| {
                let all = c[0].to_string();
                let in_code = line[..c.get(0).unwrap().start()].matches('`').count() % 2 == 1;
                // In tables the alias is written \| and the backslash ends up in the target.
                let raw = c[1].trim();
                let target = raw.trim_end_matches('\\');
                let key = target.trim_start_matches('/');
                let Some(was) = old.find(key).filter(|_| !in_code) else { return all };
                let want = moved(was, from, to);
                let by_path = key.contains('/');
                let stale_path = by_path && old.exact(key).is_some() && new.exact(key).is_none();
                if new.find(key) == Some(&want) && !stale_path {
                    return all;
                }
                let full = want.strip_suffix(".md").unwrap_or(&want);
                let short = full.rsplit('/').next().unwrap_or(full);
                let name = if !by_path && new.find(short) == Some(&want) { short } else { full };
                if name.contains(['[', ']', '|', '#']) {
                    failed += 1;
                    return all;
                }
                changed = true;
                let group = |i: usize| c.get(i).map_or("", |m| m.as_str());
                let embed = if all.starts_with('!') { "!" } else { "" };
                format!("{embed}[[{name}{}{}{}]]", &raw[target.len()..], group(2), group(3))
            });
            out.push_str(&new_line);
            continue;
        }
        out.push_str(line);
    }
    (changed.then_some(out), failed)
}

#[derive(serde::Serialize)]
pub(crate) struct Rewritten {
    pub path: String,
    pub before: String,
    pub after: String,
}

/// After `from` was moved to `to` on disk: fix the links in all `sources` (paths before the move).
pub(crate) fn update(v: &Vault, sources: Vec<String>, old: &Targets, from: &str, to: &str) -> R<(Vec<Rewritten>, usize)> {
    let new = Targets::of(v);
    let mut todo = Vec::new();
    let mut failed = 0;
    for src in sources {
        let path = moved(&src, from, to);
        let Ok(before) = fs::read_to_string(resolve(&v.root, &path)?) else { continue };
        let (after, bad) = rewrite(&before, old, &new, from, to);
        failed += bad;
        if let Some(after) = after {
            todo.push(Rewritten { path, before, after });
        }
    }
    let mut done = Vec::new();
    for r in todo {
        let abs = resolve(&v.root, &r.path)?;
        backup::keep_version(v, &r.path, &r.after, true);
        fs::write(&abs, &r.after).map_err(err)?;
        done.push(r);
    }
    Ok((done, failed))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(list: &[&str]) -> Targets {
        Targets::from_paths(list.iter().map(|s| s.to_string()).collect())
    }
    /// Rename within a list of files and rewrite `text`.
    fn run(files: &[&str], from: &str, to: &str, text: &str) -> (String, usize) {
        let after: Vec<String> = files.iter().map(|f| moved(f, from, to)).collect();
        let (out, bad) = rewrite(text, &t(files), &Targets::from_paths(after), from, to);
        (out.unwrap_or_else(|| text.to_string()), bad)
    }

    #[test]
    fn renames_every_form() {
        let f = ["Alt.md", "B.md"];
        let (s, _) = run(&f, "Alt.md", "Neu.md", "[[Alt]] [[alt|x]] ![[Alt#Teil]] [[Alt#a|b]] [[B]] [[Alter]]\r\n| [[Alt\\|x]] |");
        assert_eq!(s, "[[Neu]] [[Neu|x]] ![[Neu#Teil]] [[Neu#a|b]] [[B]] [[Alter]]\r\n| [[Neu\\|x]] |");
    }

    #[test]
    fn leaves_code_alone() {
        let text = "```\n[[Alt]]\n```\n`[[Alt]]` [[Alt]]";
        assert_eq!(run(&["Alt.md"], "Alt.md", "Neu.md", text).0, "```\n[[Alt]]\n```\n`[[Alt]]` [[Neu]]");
    }

    #[test]
    fn folders_and_pdfs() {
        let f = ["Übung/A.md", "Übung/S.pdf", "Übung 2/A2.md"];
        let (s, _) = run(&f, "Übung", "Uni/Übung", "[[A]] [[Übung/A]] [[Übung/S.pdf#ann=1|S]] [[Übung 2/A2]]");
        assert_eq!(s, "[[A]] [[Uni/Übung/A]] [[Uni/Übung/S.pdf#ann=1|S]] [[Übung 2/A2]]");
        assert_eq!(run(&f, "Übung/S.pdf", "Übung/T.pdf", "[[S.pdf#p3]]").0, "[[T.pdf#p3]]");
    }

    #[test]
    fn same_name_elsewhere() {
        // [[X]] means Z/X.md; a file renamed to A/X.md would take the link over.
        assert_eq!(run(&["A/Y.md", "Z/X.md"], "A/Y.md", "A/X.md", "[[X]] [[Y]]").0, "[[Z/X]] [[X]]");
        // Only links to the renamed one of two equal names change.
        assert_eq!(run(&["A/X.md", "Z/X.md"], "Z/X.md", "Z/Q.md", "[[X]] [[Z/X]]").0, "[[X]] [[Z/Q]]");
    }

    #[test]
    fn impossible_names_are_reported() {
        assert_eq!(run(&["Alt.md"], "Alt.md", "C#.md", "[[Alt]]"), ("[[Alt]]".into(), 1));
    }
}
