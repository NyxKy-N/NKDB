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
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "cannot create backup")?;
    tmp.write_all(payload.as_bytes())
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|_| "write failed")?;
    tmp.persist(path).map_err(|_| "commit failed")?;
    Ok(())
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
    let path = file(&dir(&app)?, &id)?;
    let raw = fs::read_to_string(path).map_err(|_| "no backup")?;
    validate(&raw)?;
    Ok(raw)
}
#[tauri::command]
pub async fn list_projects(app: tauri::AppHandle) -> Result<Vec<(String, String, String)>> {
    let root = dir(&app)?;
    let mut result = vec![];
    if !root.exists() {
        return Ok(result);
    }
    for entry in fs::read_dir(&root)
        .map_err(|_| "cannot list backups")?
        .flatten()
    {
        let name = entry.file_name();
        let Some(id) = name
            .to_str()
            .and_then(|n| n.strip_prefix("project-"))
            .and_then(|n| n.strip_suffix(".json"))
        else {
            continue;
        };
        if let Ok(raw) = fs::read_to_string(file(&root, id)?) {
            if let Ok(obj) = validate(&raw) {
                result.push((
                    id.to_string(),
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
}
