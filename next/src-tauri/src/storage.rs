use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::Manager;
type Result<T> = std::result::Result<T, String>;
fn dir(app: &tauri::AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage unavailable")?
        .join("projects-v4"))
}
pub(crate) fn file(dir: &Path, id: &str) -> Result<PathBuf> {
    if id.is_empty()
        || id.len() > 128
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
    {
        return Err("invalid project id".into());
    }
    Ok(dir.join(format!("project-{id}.json")))
}
pub(crate) fn validate(payload: &str) -> Result<serde_json::Value> {
    if payload.len() > 128 * 1024 * 1024 {
        return Err("project too large".into());
    }
    let obj: serde_json::Value = serde_json::from_str(payload).map_err(|_| "invalid JSON")?;
    if obj["format"] != "deepDB/2" || !obj["data"].is_object() || !obj["name"].is_string() {
        return Err("invalid project".into());
    }
    Ok(obj)
}
fn save(dir: &Path, id: &str, payload: &str) -> Result<()> {
    let path = file(dir, id)?;
    validate(payload)?;
    fs::create_dir_all(dir).map_err(|_| "storage unavailable")?;
    let _lock = backup_lock(dir)?;
    save_locked(dir, id, payload, &path)
}

// Serialize backup, upgrade capture and replacement across windows and processes.
pub(crate) fn backup_lock(dir: &Path) -> Result<fs::File> {
    let path = dir.join(".backup-lock");
    // try_exists follows a dangling link and would allow create(true) to
    // create an unrelated file outside the backup directory.
    match path.symlink_metadata() {
        Ok(meta) if meta.is_file() => (),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
        _ => return Err("invalid backup lock".into()),
    }
    let lock = fs::File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path)
        .map_err(|_| "backup unavailable")?;
    lock.lock().map_err(|_| "backup busy")?;
    Ok(lock)
}
fn save_locked(dir: &Path, id: &str, payload: &str, path: &Path) -> Result<()> {
    if let Some(db) = catalog(dir, false)? {
        if catalog_row(&db, id)?.is_some() {
            return save_pair(db, id, payload, None);
        }
    }
    let old = match read_valid(path) {
        Ok((old, _)) if old == payload => return Ok(()),
        Ok((old, _)) => Some(old),
        Err(_) if !path.try_exists().map_err(|_| "cannot inspect backup")? => None,
        Err(_) => return Err("unreadable backup preserved".into()),
    };
    let write = || {
        if let Some(old) = &old {
            replace(dir, &path.with_extension("previous"), old)?;
        }
        replace(dir, path, payload)
    };
    match write() {
        Err(err) if err == "cross-device rename" => {
            let db = catalog(dir, true)?.ok_or("backup unavailable")?;
            save_pair(db, id, payload, old)
        }
        other => other,
    }
}

// Some virtual Windows volumes reject even same-directory renames. Never
// truncate a previously verified JSON file. Use the same backup lock and a
// single durable transaction for both versions; other IDs remain file-backed.
use rusqlite::{params, Connection, OptionalExtension};
fn catalog(root: &Path, create: bool) -> Result<Option<Connection>> {
    let file = root.join("backup-pairs.sqlite3");
    if !create && !file.try_exists().map_err(|_| "cannot inspect backups")? {
        return Ok(None);
    }
    let db = Connection::open(file).map_err(|_| "backup unavailable")?;
    db.execute_batch("PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS copies(id TEXT PRIMARY KEY, payload TEXT NOT NULL);")
        .map_err(|_|"backup unavailable")?;
    Ok(Some(db))
}

fn catalog_row(db: &Connection, id: &str) -> Result<Option<String>> {
    db.query_row("SELECT payload FROM copies WHERE id=?1", [id], |r| r.get(0))
        .optional()
        .map_err(|_| "cannot read backup".into())
}

fn save_pair(mut db: Connection, id: &str, payload: &str, old: Option<String>) -> Result<()> {
    validate(payload)?;
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|_| "backup busy")?;
    if let Some(previous) = catalog_row(&tx, id)?.or(old) {
        validate(&previous)?;
        if previous == payload {
            return Ok(());
        }
        tx.execute(
            "INSERT OR REPLACE INTO copies VALUES(?1,?2)",
            params![format!("previous:{id}"), previous],
        )
        .map_err(|_| "backup write failed")?;
    }
    tx.execute(
        "INSERT OR REPLACE INTO copies VALUES(?1,?2)",
        params![id, payload],
    )
    .map_err(|_| "backup write failed")?;
    tx.commit().map_err(|_| "backup commit failed".into())
}
fn backup(root: &Path, id: &str) -> Result<String> {
    let path = source(root, id)?;
    if let Some(db) = catalog(root, false)? {
        if let Some(raw) = catalog_row(&db, id)? {
            validate(&raw)?;
            return Ok(raw);
        }
    }
    read_valid(&path).map(|(raw, _)| raw)
}

fn replace(dir: &Path, path: &Path, payload: &str) -> Result<()> {
    // On Windows a TEMPORARY file can lose the directory's EFS policy
    // and fail during promotion. Stage an ordinary create-new file beside
    // the destination and preserve its inherited attributes on rename.
    #[cfg(windows)]
    let mut tmp = tempfile::Builder::new()
        .prefix(".nkdb-stage-")
        .make_in(dir, |name| {
            fs::File::options().create_new(true).write(true).open(name)
        })
        .map_err(|_| "cannot create backup")?;
    #[cfg(not(windows))]
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "cannot create backup")?;
    tmp.write_all(payload.as_bytes())
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|_| "write failed")?;
    #[cfg(windows)]
    {
        let staged = tmp.into_temp_path();
        fs::rename(&staged, path).map_err(|e| {
            if e.kind() == std::io::ErrorKind::CrossesDevices {
                "cross-device rename"
            } else {
                "commit failed"
            }
        })?;
    }
    #[cfg(not(windows))]
    tmp.persist(path).map_err(|_| "commit failed")?;
    #[cfg(unix)]
    fs::File::open(dir)
        .and_then(|d| d.sync_all())
        .map_err(|_| "directory sync failed")?;
    Ok(())
}

pub(crate) fn read_payload(path: &Path) -> Result<String> {
    use std::io::Read;
    let mut raw = String::new();
    fs::File::open(path)
        .and_then(|f| f.take(128 * 1024 * 1024 + 1).read_to_string(&mut raw))
        .map_err(|_| "no backup")?;
    Ok(raw)
}

fn read_valid(path: &Path) -> Result<(String, serde_json::Value)> {
    let raw = read_payload(path)?;
    let obj = validate(&raw)?;
    Ok((raw, obj))
}

fn source(root: &Path, id: &str) -> Result<PathBuf> {
    match id.strip_prefix("previous:") {
        Some(key) => Ok(file(root, key)?.with_extension("previous")),
        None => file(root, id),
    }
}
#[tauri::command]
pub async fn store_project(app: tauri::AppHandle, id: String, payload: String) -> Result<()> {
    let root = dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::workspace::upgrade::protect_projects(root.parent().ok_or("storage unavailable")?)?;
        save(&root, &id, &payload)
    })
    .await
    .map_err(|_| "write interrupted")?
}
#[tauri::command]
pub async fn read_project(app: tauri::AppHandle, id: String) -> Result<String> {
    let root = dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || backup(&root, &id))
        .await
        .map_err(|_| "read interrupted")?
}
type Rows = Vec<(String, String, String)>;
#[tauri::command]
pub async fn list_projects(app: tauri::AppHandle) -> Result<Rows> {
    let root = dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || list(&root))
        .await
        .map_err(|_| "listing interrupted")?
}
fn list(root: &Path) -> Result<Rows> {
    let mut result = vec![];
    if !root.exists() {
        return Ok(result);
    }
    for entry in fs::read_dir(root)
        .map_err(|_| "cannot list backups")?
        .flatten()
    {
        let name = entry.file_name();
        let Some(stem) = name.to_str().and_then(|n| n.strip_prefix("project-")) else {
            continue;
        };
        let (key, previous) = match stem.rsplit_once('.') {
            Some((key, "json")) => (key, false),
            Some((key, "previous")) => (key, true),
            _ => continue,
        };
        if file(root, key).is_err() {
            continue;
        }
        let id = if previous {
            format!("previous:{key}")
        } else {
            key.to_string()
        };
        if let Ok((_, obj)) = read_valid(&source(root, &id)?) {
            result.push((
                id,
                obj["name"].as_str().unwrap_or("").into(),
                obj["created"].as_str().unwrap_or("").into(),
            ));
        }
    }
    if let Some(db) = catalog(root, false)? {
        let mut stmt = db
            .prepare("SELECT id,payload FROM copies")
            .map_err(|_| "cannot list backups")?;
        let mut rows = stmt.query([]).map_err(|_| "cannot list backups")?;
        while let Some(row) = rows.next().map_err(|_| "cannot list backups")? {
            let id: String = row.get(0).map_err(|_| "invalid backup id")?;
            if source(root, &id).is_err() {
                continue;
            }
            let raw: String = row.get(1).map_err(|_| "invalid backup")?;
            if let Ok(obj) = validate(&raw) {
                result.retain(|(key, _, _)| key != &id);
                result.push((
                    id,
                    obj["name"].as_str().unwrap_or("").into(),
                    obj["created"].as_str().unwrap_or("").into(),
                ));
            }
        }
    }
    result.sort_by(|a, b| b.2.cmp(&a.2));
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transactional_fallback() {
        let tmp = tempfile::tempdir().unwrap();
        let d = tmp.path();
        let old = r#"{"format":"deepDB/2","name":"Earlier","data":{}}"#;
        let new = old.replace("Earlier", "Later");
        let latest = old.replace("Earlier", "Final");
        let original = file(d, "id").unwrap();
        fs::write(&original, old).unwrap();
        save_pair(
            catalog(d, true).unwrap().unwrap(),
            "id",
            &new,
            Some(old.into()),
        )
        .unwrap();
        assert_eq!(backup(d, "previous:id").unwrap(), old);
        save(d, "id", &latest).unwrap();
        save(d, "id", &latest).unwrap();
        assert!(save(d, "id", "{}").is_err());
        assert_eq!(backup(d, "id").unwrap(), latest);
        assert_eq!(backup(d, "previous:id").unwrap(), new);
        assert_eq!(fs::read_to_string(original).unwrap(), old);
        assert_eq!(list(d).unwrap().len(), 2);
    }
    #[test]
    fn atomic_replacement() {
        let tmp = tempfile::tempdir().unwrap();
        let d = tmp.path();
        let raw = r#"{"format":"deepDB/2","name":"模型","data":{"er":{}}}"#;
        save(d, "local", raw).unwrap();
        assert!(save(d, "local", "{}").is_err());
        assert_eq!(fs::read_to_string(file(d, "local").unwrap()).unwrap(), raw);
        let next = raw.replace("模型", "Progetto");
        save(d, "local", &next).unwrap();
        assert_eq!(fs::read_to_string(file(d, "local").unwrap()).unwrap(), next);
        assert!(save(d, "../bad", raw).is_err());
    }

    #[test]
    fn damaged_backup_keeps_previous_copy() {
        let tmp = tempfile::tempdir().unwrap();
        let d = tmp.path();
        let raw = r#"{"format":"deepDB/2","name":"Earlier","data":{}}"#;
        save(d, "sample", raw).unwrap();
        let updated = raw.replace("Earlier", "Later");
        save(d, "sample", &updated).unwrap();
        save(d, "sample", &updated).unwrap();
        assert_eq!(list(d).unwrap().len(), 2);
        fs::write(file(d, "sample").unwrap(), "{").unwrap();
        fs::write(d.join("project-bad id.json"), raw).unwrap();
        assert!(save(d, "sample", &updated).is_err());
        let rows = list(d).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(read_valid(&source(d, &rows[0].0).unwrap()).unwrap().0, raw);
        assert!(source(d, "previous:../bad").is_err());
    }
}
