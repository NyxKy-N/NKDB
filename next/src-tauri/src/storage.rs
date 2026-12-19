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
fn file(dir: &Path, id: &str) -> Result<PathBuf> {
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
fn validate(payload: &str) -> Result<serde_json::Value> {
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
    // Serialize the backup and replacement pair across windows and processes.
    let lock = fs::File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(".backup-lock"))
        .map_err(|_| "backup unavailable")?;
    lock.lock().map_err(|_| "backup busy")?;
    match read_valid(&path) {
        Ok((old, _)) if old == payload => return Ok(()),
        Ok((old, _)) => replace(dir, &path.with_extension("previous"), &old)?,
        Err(_) if !path.try_exists().map_err(|_| "cannot inspect backup")? => (),
        Err(_) => return Err("unreadable backup preserved".into()),
    }
    replace(dir, &path, payload)
}

fn replace(dir: &Path, path: &Path, payload: &str) -> Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "cannot create backup")?;
    tmp.write_all(payload.as_bytes())
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|_| "write failed")?;
    tmp.persist(path).map_err(|_| "commit failed")?;
    #[cfg(unix)]
    fs::File::open(dir)
        .and_then(|d| d.sync_all())
        .map_err(|_| "directory sync failed")?;
    Ok(())
}

fn read_valid(path: &Path) -> Result<(String, serde_json::Value)> {
    use std::io::Read;
    let mut raw = String::new();
    fs::File::open(path)
        .and_then(|f| f.take(128 * 1024 * 1024 + 1).read_to_string(&mut raw))
        .map_err(|_| "no backup")?;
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
    tauri::async_runtime::spawn_blocking(move || save(&root, &id, &payload))
        .await
        .map_err(|_| "write interrupted")?
}
#[tauri::command]
pub async fn read_project(app: tauri::AppHandle, id: String) -> Result<String> {
    let path = source(&dir(&app)?, &id)?;
    tauri::async_runtime::spawn_blocking(move || read_valid(&path).map(|(raw, _)| raw))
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
    for entry in fs::read_dir(&root)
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
    result.sort_by(|a, b| b.2.cmp(&a.2));
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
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
