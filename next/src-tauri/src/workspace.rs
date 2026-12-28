use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
#[cfg(test)]
use std::collections::HashMap;
#[cfg(test)]
use std::io::Write;
use std::path::Path;
#[cfg(test)]
use std::path::{Component, PathBuf};
use tauri::Manager;
pub(crate) mod upgrade;
pub(crate) mod history;
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Entry {
    key: String,
    revision: i64,
    value: Option<String>,
}
fn connect(root: &Path) -> Result<Connection> {
    std::fs::create_dir_all(root).map_err(|_| "storage unavailable")?;
    let mut db =
        Connection::open(root.join("workspace.sqlite3")).map_err(|_| "cannot open workspace")?;
    db.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| "cannot configure workspace")?;
    // Must run before schema changes and through every native write entry point.
    upgrade::protect(root, &db)?;
    if schema(&db)? == 0 {
        db.execute_batch("PRAGMA journal_mode=WAL;")
            .map_err(|_| "cannot configure journal")?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| "workspace busy")?;
        // A concurrent first launch may have upgraded the database while we waited.
        if schema(&tx)? == 0 {
            tx.execute_batch("CREATE TABLE IF NOT EXISTS records(key TEXT PRIMARY KEY,revision INTEGER NOT NULL,value TEXT);
                CREATE TABLE IF NOT EXISTS migration(key TEXT PRIMARY KEY,value TEXT NOT NULL);
                CREATE TABLE before_schema_v1 AS SELECT key,revision,value FROM records;
                PRAGMA user_version=1;").map_err(|_| "cannot upgrade workspace")?;
            let check: String = tx
                .query_row("PRAGMA quick_check(1)", [], |r| r.get(0))
                .map_err(|_| "workspace check failed")?;
            if check != "ok" {
                return Err("invalid workspace".into());
            }
        }
        tx.commit().map_err(|_| "upgrade interrupted")?;
    }
    if schema(&db)? == 1 {
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| "workspace busy")?;
        if schema(&tx)? == 1 {
            tx.execute_batch("CREATE TABLE delta_base(key TEXT PRIMARY KEY, body BLOB NOT NULL, crc INTEGER NOT NULL);
            PRAGMA user_version=2;").map_err(|_|"cannot create incremental store")?;
        }
        tx.commit().map_err(|_| "upgrade interrupted")?;
    }
    db.execute_batch("PRAGMA synchronous=FULL;")
        .map_err(|_| "cannot configure workspace")?;
    Ok(db)
}
fn schema(db: &Connection) -> Result<i64> {
    match db.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0)) {
        Ok(v @ 0..=2) => Ok(v),
        Ok(_) => Err("unsupported workspace schema".into()),
        Err(_) => Err("cannot read schema".into()),
    }
}
// One byte splice against a stable base, never a chain. UTF-8 is
// checked after concatenation: a common prefix may end inside a scalar.
const PATCH: &str = "!nkdb-delta-v1!";
fn eligible(key: &str) -> bool {
    key.starts_with("designerdb:v1:draft:")
        || (key.starts_with("file:") && key.ends_with("/history"))
}
fn base(db: &Connection, key: &str) -> Result<Option<Vec<u8>>> {
    use rusqlite::OptionalExtension;
    let row: Option<(Vec<u8>, u32)> = db
        .query_row("SELECT body,crc FROM delta_base WHERE key=?1", [key], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()
        .map_err(|_| "base read failed")?;
    match row {
        Some((bytes, crc)) if crc32fast::hash(&bytes) == crc => Ok(Some(bytes)),
        Some(_) => Err("workspace base damaged".into()),
        None => Ok(None),
    }
}
fn restore(db: &Connection, entry: &mut Entry) -> Result<()> {
    if !eligible(&entry.key) {
        return Ok(());
    }
    let Some(text) = entry.value.as_deref().and_then(|s| s.strip_prefix(PATCH)) else {
        return Ok(());
    };
    let old = base(db, &entry.key)?.ok_or("missing workspace base")?;
    entry.value = Some(expand_delta(text, &old)?);
    Ok(())
}
fn expand_delta(text: &str, old: &[u8]) -> Result<String> {
    let (left, right, crc, insert): (usize, usize, u32, Vec<u8>) =
        serde_json::from_str(text).map_err(|_| "invalid workspace delta")?;
    if left > old.len() || right > old.len() - left {
        return Err("invalid workspace splice".into());
    }
    let mut bytes = old[..left].to_vec();
    bytes.extend(insert);
    bytes.extend(&old[old.len() - right..]);
    if crc32fast::hash(&bytes) != crc {
        return Err("workspace delta damaged".into());
    }
    String::from_utf8(bytes).map_err(|_| "invalid workspace text".into())
}
// The flag lets an independent history mirror reuse its own base for small splices.
fn encode(db: &Connection, key: &str, value: Option<&str>) -> Result<(Option<String>, bool)> {
    if !eligible(key) {
        return Ok((None, false));
    }
    let Some(raw) = value.filter(|s| s.len() >= 65536) else {
        db.execute("DELETE FROM delta_base WHERE key=?1", [key])
            .map_err(|_| "write failed")?;
        return Ok((None, false));
    };
    let bytes = raw.as_bytes();
    let crc = crc32fast::hash(bytes);
    if let Some(old) = base(db, key)? {
        let left = old.iter().zip(bytes).take_while(|(a, b)| a == b).count();
        let right = old[left..]
            .iter()
            .rev()
            .zip(bytes[left..].iter().rev())
            .take_while(|(a, b)| a == b)
            .count();
        let insert = &bytes[left..bytes.len() - right];
        if insert.len() <= bytes.len() / 8 && old.len() <= bytes.len() * 2 {
            let delta = serde_json::to_string(&(left, right, crc, insert))
                .map_err(|_| "cannot encode delta")?;
            return Ok((Some(format!("{PATCH}{delta}")), false));
        }
    }
    db.execute(
        "INSERT OR REPLACE INTO delta_base VALUES(?1,?2,?3)",
        params![key, bytes, crc],
    )
    .map_err(|_| "write failed")?;
    Ok((Some(format!("{PATCH}[{},0,{},[]]", bytes.len(), crc)), true))
}
fn load(db: &Connection) -> Result<Vec<Entry>> {
    let tx = db.unchecked_transaction().map_err(|_| "read failed")?;
    let db = &tx;
    let mut stmt = db
        .prepare("SELECT key,revision,value FROM records")
        .map_err(|_| "read failed")?;
    let mut result = stmt
        .query_map([], |r| {
            Ok(Entry {
                key: r.get(0)?,
                revision: r.get(1)?,
                value: r.get(2)?,
            })
        })
        .map_err(|_| "read failed")?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|_| "invalid workspace".to_string())?;
    for row in &mut result {
        restore(db, row)?;
    }
    Ok(result)
}
// A successful transaction must remain readable by disk.ts on restart.
// Check the wire representation before taking SQLite's writer lock.
fn valid_binary(text: &str) -> bool {
    // Match atob: legacy values may omit padding or contain ASCII whitespace.
    let mut digits = 0;
    let mut padding = 0;
    for b in text.bytes() {
        match b {
            b' ' | b'\t' | b'\r' | b'\n' | 12 => (),
            b'=' => padding += 1,
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'+' | b'/' if padding == 0 => digits += 1,
            _ => return false,
        }
    }
    digits % 4 != 1 && padding <= 2 && (padding == 0 || (digits + padding) % 4 == 0)
}

fn valid_history(value: &serde_json::Value) -> bool {
    let (Some(pool), Some(rows)) = (value["pool"].as_array(), value["rows"].as_array()) else {
        return false;
    };
    pool.iter().all(|v| v.as_str().is_some_and(valid_binary))
        && rows.iter().all(|row| {
            if !row.is_object() {
                return false;
            }
            let db = &row["obj"]["database"];
            db.is_null()
                || db.as_str().is_some_and(valid_binary)
                || db["pool"].as_u64().is_some_and(|i| i < pool.len() as u64)
                || (db.get("pool").is_none() && db["value"].as_str().is_some_and(valid_binary))
        })
}

fn validate_changes(changes: &[Entry]) -> Result<()> {
    let mut seen = std::collections::HashSet::new();
    for entry in changes {
        let key = entry.key.as_str();
        if !seen.insert(key) || !(0..9_007_199_254_740_991).contains(&entry.revision) {
            return Err("invalid workspace revision".into());
        }
        if key == "deepdb:2:electron-import-v1"
            && (entry.revision != 0 || entry.value.as_deref() != Some("1"))
        {
            return Err("invalid import marker".into());
        }
        if let Some(path) = key.strip_prefix("file:") {
            if !matches!(path.split_once('/'),Some((id,"db"|"history")) if !id.is_empty()) {
                return Err("invalid workspace file".into());
            }
        }
        let Some(raw) = entry.value.as_deref() else {
            continue;
        };
        if key.starts_with("file:") && key.ends_with("/db") {
            if !valid_binary(raw) {
                return Err("invalid database".into());
            }
            continue;
        }
        let value: serde_json::Value =
            serde_json::from_str(raw).map_err(|_| "invalid workspace JSON")?;
        let valid = if key.starts_with("file:") {
            valid_history(&value)
        } else if key == "deepdb:2:projects" {
            let mut ids = std::collections::HashSet::new();
            value.as_array().is_some_and(|rows| {
                rows.iter().all(|p| {
                    p["id"]
                        .as_str()
                        .is_some_and(|id| !id.is_empty() && ids.insert(id))
                })
            })
        } else if key.starts_with("designerdb:v1:draft:") {
            value["data"].is_object() || value["data"].is_array()
        } else if key.starts_with("designerdb:v1:index:") {
            value
                .as_array()
                .is_some_and(|rows| rows.iter().all(|p| p["name"].is_string()))
        } else {
            true
        };
        if !valid {
            return Err("invalid workspace data".into());
        }
    }
    Ok(())
}

fn commit(db: &mut Connection, changes: Vec<Entry>, migration: bool) -> Result<()> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|_| "workspace busy")?;
    if schema(&tx)? != 2 {
        return Err("unsupported workspace schema".into());
    }
    if migration
        && tx
            .query_row("SELECT EXISTS(SELECT 1 FROM records)", [], |r| {
                r.get::<_, bool>(0)
            })
            .map_err(|_| "read failed")?
    {
        return Err("workspace already migrated".into());
    }
    // When importing into an existing installation, keep previous versions
    // of the catalog and indexes in the same transaction as the import.
    let importing = changes
        .iter()
        .any(|e| e.key == "deepdb:2:electron-import-v1");
    if importing && !migration {
        tx.execute_batch("CREATE TABLE IF NOT EXISTS before_electron AS SELECT key,revision,value FROM records WHERE key='deepdb:2:projects' OR key LIKE 'designerdb:v1:index:%';")
            .map_err(|_| "cannot preserve catalog")?;
    }
    history::before_batch(&tx, &changes)?;
    for Entry {
        key,
        revision,
        value,
    } in &changes
    {
        if key.len() > 1024
            || !(key.starts_with("designerdb:v1:")
                || matches!(key.as_str(), "deepdb:2:projects" | "deepdb:2:spaces" | "deepdb:2:moves")
                || key == "deepdb:2:electron-import-v1"
                || (key.starts_with("file:")
                    && (key.ends_with("/history") || key.ends_with("/db"))))
        {
            return Err("invalid workspace key".into());
        }
        if migration {
            tx.execute("INSERT INTO migration VALUES(?1,?2)", params![key, value])
                .map_err(|_| "migration failed")?;
        }
        let (patch, rebased) = encode(&tx, key, value.as_deref())?;
        let value = patch.as_deref().or(value.as_deref());
        let written = if *revision == 0 {
            tx.execute(
                "INSERT OR IGNORE INTO records VALUES(?1,1,?2)",
                params![key, value],
            )
        } else {
            tx.execute(
                "UPDATE records SET revision=revision+1,value=?2 WHERE key=?1 AND revision=?3",
                params![key, value, revision],
            )
        }
        .map_err(|_| "write failed")?;
        if written != 1 {
            return Err("revision conflict".into());
        }
        history::mirror(&tx, key, revision + 1, value, rebased)?;
    }
    history::purge(&tx, &changes)?;
    // A later insert (including the marker) may have affected earlier rows.
    // Verify the final state inside the same transaction before publishing it.
    if migration || importing {
        for Entry {
            key,
            revision,
            value,
        } in &changes
        {
            let actual: (i64, Option<String>) = tx
                .query_row(
                    "SELECT revision,value FROM records WHERE key=?1",
                    [&key],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .map_err(|_| "cannot verify import")?;
            let mut row = Entry {
                key: key.clone(),
                revision: actual.0,
                value: actual.1,
            };
            restore(&tx, &mut row)?;
            if actual.0 != revision + 1 || row.value != *value {
                return Err("migration mismatch".into());
            }
        }
    }
    tx.commit().map_err(|_| "commit failed".into())
}
#[tauri::command]
pub async fn workspace_load(app: tauri::AppHandle) -> Result<Vec<Entry>> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage unavailable")?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut db = connect(&root)?;
        history::reconcile(&mut db)?;
        load(&db)
    })
        .await
        .map_err(|_| "load interrupted")?
}
#[derive(Deserialize)]
pub struct Splice {
    key: String,
    revision: i64,
    left: usize,
    right: usize,
    middle: String,
    checksum: u32,
}

fn checksum(text: &str) -> u32 {
    text.encode_utf16()
        .fold(2166136261, |h, c| (h ^ u32::from(c)).wrapping_mul(16777619))
}

fn patch_batch(db: &mut Connection, mut changes: Vec<Entry>, patches: Vec<Splice>) -> Result<()> {
    // commit checks every revision again in its write transaction.
    let tx = db.unchecked_transaction().map_err(|_| "read failed")?;
    for p in patches {
        if !eligible(&p.key) || p.revision <= 0 {
            return Err("invalid patch target".into());
        }
        let value = tx
            .query_row(
                "SELECT value FROM records WHERE key=?1 AND revision=?2",
                params![p.key, p.revision],
                |r| r.get(0),
            )
            .map_err(|_| "revision conflict")?;
        let mut row = Entry {
            key: p.key,
            revision: p.revision,
            value,
        };
        restore(&tx, &mut row)?;
        let old = row.value.take().ok_or("missing patch base")?;
        let mut units: Vec<u16> = old.encode_utf16().collect();
        if p.left > units.len() || p.right > units.len() - p.left {
            return Err("invalid patch bounds".into());
        }
        units.splice(p.left..units.len() - p.right, p.middle.encode_utf16());
        let next = String::from_utf16(&units).map_err(|_| "invalid patch text")?;
        if checksum(&next) != p.checksum {
            return Err("workspace patch mismatch".into());
        }
        row.value = Some(next);
        changes.push(row);
    }
    tx.commit().map_err(|_| "read interrupted")?;
    validate_changes(&changes)?;
    commit(db, changes, false)
}

#[tauri::command]
pub async fn workspace_patch(
    app: tauri::AppHandle,
    changes: Vec<Entry>,
    patches: Vec<Splice>,
) -> Result<()> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage unavailable")?;
    tauri::async_runtime::spawn_blocking(move || {
        patch_batch(&mut connect(&root)?, changes, patches)
    })
    .await
    .map_err(|_| "save interrupted")?
}
#[tauri::command]
pub async fn workspace_commit(
    app: tauri::AppHandle,
    changes: Vec<Entry>,
    migration: bool,
) -> Result<()> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage unavailable")?;
    tauri::async_runtime::spawn_blocking(move || {
        validate_changes(&changes)?;
        commit(&mut connect(&root)?, changes, migration)
    })
    .await
    .map_err(|_| "save interrupted")?
}

#[cfg(test)]
const MAX_PROJECT_FILES: usize = 256;
#[cfg(test)]
const MAX_PROJECT_FILE_BYTES: usize = 16 * 1024 * 1024;
#[cfg(test)]
const MAX_PROJECT_TOTAL_BYTES: usize = 64 * 1024 * 1024;
#[cfg(test)]
const MAX_PROJECT_WALK_DEPTH: usize = 4;

#[cfg(test)]
fn is_allowed_project_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| matches!(ext.to_ascii_lowercase().as_str(), "json" | "sql" | "md"))
}

#[cfg(test)]
fn is_windows_reserved_name(seg: &str) -> bool {
    let stem = seg.split('.').next().unwrap_or("");
    matches!(
        stem.to_ascii_uppercase().as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

#[cfg(test)]
fn validate_project_rel_path(raw: &str) -> Result<PathBuf> {
    if raw.is_empty()
        || raw.len() > 240
        || raw.contains('\0')
        || raw.contains('\\')
        || raw.starts_with('/')
        || raw.contains(':')
    {
        return Err("invalid project file path".into());
    }
    let mut out = PathBuf::new();
    let mut seg_count = 0usize;
    for seg in raw.split('/') {
        if seg.is_empty()
            || seg == "."
            || seg == ".."
            || seg.starts_with('.')
            || seg.ends_with(' ')
            || seg.ends_with('.')
            || is_windows_reserved_name(seg)
            || seg.chars().any(|c| c.is_control())
        {
            return Err("unsafe path segment".into());
        }
        seg_count += 1;
        if seg_count > MAX_PROJECT_WALK_DEPTH + 1 {
            return Err("path nesting too deep".into());
        }
        out.push(seg);
    }
    if out.is_absolute()
        || out
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err("path must be relative".into());
    }
    if !is_allowed_project_ext(&out) {
        return Err("disallowed file extension".into());
    }
    Ok(out)
}

#[cfg(test)]
fn ensure_no_symlink_ancestors(path: &Path) -> Result<()> {
    let mut cur = PathBuf::new();
    for comp in path.components() {
        cur.push(comp);
        if matches!(comp, Component::Prefix(_) | Component::RootDir) {
            continue;
        }
        match std::fs::symlink_metadata(&cur) {
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    return Err("symlinks are not allowed".into());
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => break,
            Err(_) => return Err("cannot inspect target path".into()),
        }
    }
    Ok(())
}

#[cfg(test)]
fn ensure_no_symlink_in_chain(root: &Path, rel: &Path) -> Result<()> {
    let mut cur = root.to_path_buf();
    for comp in rel.components() {
        cur.push(comp);
        match std::fs::symlink_metadata(&cur) {
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    return Err("symlinks are not allowed".into());
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => break,
            Err(_) => return Err("cannot inspect target path".into()),
        }
    }
    Ok(())
}

#[cfg(test)]
fn export_folder_to_disk(dir: &Path, files: &HashMap<String, String>) -> Result<usize> {
    if dir.as_os_str().is_empty() {
        return Err("target directory is required".into());
    }
    if files.len() > MAX_PROJECT_FILES {
        return Err("too many project files".into());
    }
    ensure_no_symlink_ancestors(dir)?;
    if let Ok(meta) = std::fs::symlink_metadata(dir) {
        if meta.file_type().is_symlink() {
            return Err("symlinks are not allowed".into());
        }
        if !meta.is_dir() {
            return Err("target path is not a directory".into());
        }
    } else {
        std::fs::create_dir_all(dir).map_err(|_| "cannot create export directory")?;
    }
    let canonical_root =
        std::fs::canonicalize(dir).map_err(|_| "cannot resolve export directory")?;

    let mut total_bytes: usize = 0;
    let mut validated: Vec<(PathBuf, &str)> = Vec::with_capacity(files.len());
    for (rel_str, content) in files {
        let rel = validate_project_rel_path(rel_str)?;
        let len = content.len();
        if len > MAX_PROJECT_FILE_BYTES {
            return Err("project file exceeds size limit".into());
        }
        total_bytes = total_bytes
            .checked_add(len)
            .ok_or("project bundle exceeds size limit")?;
        if total_bytes > MAX_PROJECT_TOTAL_BYTES {
            return Err("project bundle exceeds size limit".into());
        }
        ensure_no_symlink_in_chain(&canonical_root, &rel)?;
        validated.push((rel, content.as_str()));
    }

    for (rel, content) in &validated {
        ensure_no_symlink_in_chain(&canonical_root, rel)?;
        let target = canonical_root.join(rel);
        let parent = target.parent().ok_or("invalid file parent")?;
        let file_name = rel.file_name().ok_or("invalid file name")?;
        std::fs::create_dir_all(parent).map_err(|_| "cannot create subdirectory")?;
        let canonical_parent =
            std::fs::canonicalize(parent).map_err(|_| "cannot resolve subdirectory")?;
        if !canonical_parent.starts_with(&canonical_root) {
            return Err("path escapes target directory".into());
        }
        let safe_target = canonical_parent.join(file_name);
        if let Ok(meta) = std::fs::symlink_metadata(&safe_target) {
            if meta.file_type().is_symlink() || meta.is_dir() {
                return Err("cannot overwrite symlink or directory".into());
            }
        }
        let mut tmp = tempfile::NamedTempFile::new_in(&canonical_parent)
            .map_err(|_| "cannot create temporary file")?;
        tmp.write_all(content.as_bytes())
            .map_err(|_| "cannot write file")?;
        tmp.as_file()
            .sync_all()
            .map_err(|_| "cannot flush file")?;
        if let Ok(meta) = std::fs::symlink_metadata(&safe_target) {
            if meta.file_type().is_symlink() || meta.is_dir() {
                return Err("cannot overwrite symlink or directory".into());
            }
        }
        tmp.persist(&safe_target).map_err(|_| "cannot finalize file")?;
    }
    Ok(validated.len())
}

#[cfg(test)]
fn walk_import_dir(
    canonical_root: &Path,
    current_dir: &Path,
    rel_prefix: &str,
    depth: usize,
    total_bytes: &mut usize,
    out: &mut HashMap<String, String>,
) -> Result<()> {
    use std::io::Read;
    if depth > MAX_PROJECT_WALK_DEPTH {
        return Ok(());
    }
    let entries = std::fs::read_dir(current_dir).map_err(|_| "cannot read directory")?;
    for entry in entries {
        let entry = entry.map_err(|_| "cannot read directory entry")?;
        let file_name = entry.file_name();
        let Some(name_str) = file_name.to_str() else {
            continue;
        };
        if name_str.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let meta = std::fs::symlink_metadata(&path).map_err(|_| "cannot inspect file")?;
        if meta.file_type().is_symlink() {
            continue;
        }
        let rel = if rel_prefix.is_empty() {
            name_str.to_string()
        } else {
            format!("{rel_prefix}/{name_str}")
        };
        if meta.is_dir() {
            walk_import_dir(canonical_root, &path, &rel, depth + 1, total_bytes, out)?;
        } else if meta.is_file() {
            if !is_allowed_project_ext(&path) {
                continue;
            }
            if out.len() >= MAX_PROJECT_FILES {
                return Err("too many project files".into());
            }
            let size = usize::try_from(meta.len()).map_err(|_| "file too large")?;
            if size > MAX_PROJECT_FILE_BYTES {
                return Err("project file exceeds size limit".into());
            }
            let canonical_file = std::fs::canonicalize(&path).map_err(|_| "cannot resolve file")?;
            if !canonical_file.starts_with(canonical_root) {
                return Err("file escapes project directory".into());
            }
            let file = std::fs::File::open(&canonical_file).map_err(|_| "cannot open file")?;
            let mut buf = Vec::with_capacity(size.min(64 * 1024));
            file.take((MAX_PROJECT_FILE_BYTES + 1) as u64)
                .read_to_end(&mut buf)
                .map_err(|_| "cannot read file")?;
            if buf.len() > MAX_PROJECT_FILE_BYTES {
                return Err("project file exceeds size limit".into());
            }
            *total_bytes = total_bytes
                .checked_add(buf.len())
                .ok_or("project folder exceeds size limit")?;
            if *total_bytes > MAX_PROJECT_TOTAL_BYTES {
                return Err("project folder exceeds size limit".into());
            }
            let content =
                String::from_utf8(buf).map_err(|_| "project file must be valid UTF-8")?;
            out.insert(rel, content);
        }
    }
    Ok(())
}

#[cfg(test)]
fn import_folder_from_disk(dir: &Path) -> Result<HashMap<String, String>> {
    if dir.as_os_str().is_empty() {
        return Err("source directory is required".into());
    }
    ensure_no_symlink_ancestors(dir)?;
    let meta = std::fs::symlink_metadata(dir).map_err(|_| "directory not found")?;
    if meta.file_type().is_symlink() {
        return Err("symlinks are not allowed".into());
    }
    if !meta.is_dir() {
        return Err("source path is not a directory".into());
    }
    let canonical_root =
        std::fs::canonicalize(dir).map_err(|_| "cannot resolve source directory")?;
    let mut total_bytes: usize = 0;
    let mut files = HashMap::new();
    walk_import_dir(
        &canonical_root,
        &canonical_root,
        "",
        0,
        &mut total_bytes,
        &mut files,
    )?;
    Ok(files)
}

#[derive(Serialize)]
struct IntegrityCounts {
    records: i64,
    drafts: i64,
    histories: i64,
    delta_bases: i64,
    migrations: i64,
    backup_tables: i64,
}

#[derive(Serialize)]
struct IntegrityReport {
    ok: bool,
    integrity: Vec<String>,
    schema_version: i64,
    counts: IntegrityCounts,
}

fn verify_integrity_at(root: &Path) -> Result<String> {
    let db = connect(root)?;
    let mut stmt = db
        .prepare("PRAGMA integrity_check")
        .map_err(|_| "integrity check failed")?;
    let integrity = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|_| "integrity check failed")?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|_| "integrity check failed")?;
    let ok = integrity.len() == 1 && integrity[0] == "ok";
    let schema_version = schema(&db)?;
    let count_sql = |sql: &str| -> Result<i64> {
        db.query_row(sql, [], |r| r.get::<_, i64>(0))
            .map_err(|_| "count query failed".into())
    };
    let counts = IntegrityCounts {
        records: count_sql("SELECT COUNT(*) FROM records")?,
        drafts: count_sql("SELECT COUNT(*) FROM records WHERE key LIKE 'designerdb:v1:draft:%'")?,
        histories: count_sql("SELECT COUNT(*) FROM records WHERE key LIKE 'file:%/history'")?,
        delta_bases: count_sql("SELECT COUNT(*) FROM delta_base")?,
        migrations: count_sql("SELECT COUNT(*) FROM migration")?,
        backup_tables: count_sql(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name LIKE 'before_%'",
        )?,
    };
    let report = IntegrityReport {
        ok,
        integrity,
        schema_version,
        counts,
    };
    serde_json::to_string(&report).map_err(|_| "cannot serialize integrity report".into())
}

#[tauri::command]
pub async fn verify_workspace_integrity(app: tauri::AppHandle) -> Result<String> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage unavailable")?;
    tauri::async_runtime::spawn_blocking(move || verify_integrity_at(&root))
        .await
        .map_err(|_| "integrity check interrupted")?
}
#[cfg(test)]
mod tests {
    use super::*;
    fn entry(name: &str, rev: i64, data: &str) -> Entry {
        Entry {
            key: format!("designerdb:v1:{name}"),
            revision: rev,
            value: Some(data.into()),
        }
    }
    #[test]
    fn reject_invalid_native_batches() {
        let draft = entry("draft:er", 0, r#"{"data":{"model":{}}}"#);
        let history = Entry {
            key: "file:local/history".into(),
            revision: 0,
            value: Some(r#"{"pool":["AH//"],"rows":[{"obj":{"database":{"pool":0}}}]}"#.into()),
        };
        validate_changes(&[draft.clone(), history.clone()]).unwrap();
        for bad in [
            r#"{"pool":[],"rows":[{"obj":{"database":{"pool":0}}}]}"#,
            r#"{"pool":["AH//"],"rows":[{"obj":{"database":{"pool":-1}}}]}"#,
            r#"{"pool":["bad="],"rows":[null]}"#,
            r#"{"pool":[false],"rows":[]}"#,
            r#"{"pool":[],"rows":[{"obj":{"database":"not:base64"}}]}"#,
            "[]",
        ] {
            assert!(validate_changes(&[Entry {
                value: Some(bad.into()),
                ..history.clone()
            }])
            .is_err());
        }
        assert!(validate_changes(&[
            draft.clone(),
            Entry {
                revision: 1,
                ..draft.clone()
            }
        ])
        .is_err());
        assert!(validate_changes(&[Entry {
            revision: i64::MAX,
            ..draft.clone()
        }])
        .is_err());
        assert!(validate_changes(&[entry("draft:er", 0, "{}")]).is_err());
        assert!(validate_changes(&[Entry {
            key: "file:a/b/db".into(),
            ..draft.clone()
        }])
        .is_err());
        assert!(validate_changes(&[Entry {
            key: "deepdb:2:electron-import-v1".into(),
            value: None,
            ..draft
        }])
        .is_err());
    }
    #[test]
    fn later_import_write_cannot_invalidate_earlier_rows() {
        let temp = tempfile::tempdir().unwrap();
        let mut db = connect(temp.path()).unwrap();
        db.execute_batch("CREATE TRIGGER mismatch AFTER INSERT ON records WHEN NEW.key='deepdb:2:electron-import-v1'
         BEGIN UPDATE records SET value=NULL WHERE key='designerdb:v1:draft:er'; END;").unwrap();
        let draft = entry("draft:er", 0, r#"{"data":{"model":{}}}"#);
        let marker = Entry {
            key: "deepdb:2:electron-import-v1".into(),
            revision: 0,
            value: Some("1".into()),
        };
        assert_eq!(
            commit(&mut db, vec![draft, marker], true).unwrap_err(),
            "migration mismatch"
        );
        assert!(load(&db).unwrap().is_empty());
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM migration", [], |row| row
                .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn history_rebase_and_clear() {
        let d = tempfile::tempdir().unwrap();
        let mut db = connect(d.path()).unwrap();
        let history = |revision, text: String| Entry {
            key: "file:p/history".into(),
            revision,
            value: Some(serde_json::json!({"rows":[{"name":text}],"pool":[]}).to_string()),
        };
        for (i, s) in [
            "a".repeat(70000),
            "a".repeat(70001),
            "b".repeat(71000),
            "small".to_string(),
        ]
        .into_iter()
        .enumerate()
        {
            let row = history(i as i64, s);
            validate_changes(std::slice::from_ref(&row)).unwrap();
            commit(&mut db, vec![row.clone()], false).unwrap();
            assert_eq!(load(&db).unwrap()[0].value, row.value);
        }
        assert_eq!(
            db.query_row("SELECT count(*) FROM delta_base", [], |row| row
                .get::<_, usize>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn mixed_ipc_delta_is_atomic() {
        let d = tempfile::tempdir().unwrap();
        let mut db = connect(d.path()).unwrap();
        let old = serde_json::json!({"data":{"name":"甲".repeat(24000)+"😀"}}).to_string();
        let next = old.replace("😀", "测试🟢");
        commit(&mut db, vec![entry("draft:er", 0, &old)], true).unwrap();
        let left = old.split('😀').next().unwrap().encode_utf16().count();
        let patch = |sum| Splice {
            key: "designerdb:v1:draft:er".into(),
            revision: 1,
            left,
            right: old.encode_utf16().count() - left - 2,
            middle: "测试🟢".into(),
            checksum: sum,
        };
        let full = entry("draft:ra", 0, &old);
        assert!(patch_batch(&mut db, vec![full.clone()], vec![patch(0)]).is_err());
        assert_eq!(load(&db).unwrap().len(), 1);
        patch_batch(&mut db, vec![full], vec![patch(checksum(&next))]).unwrap();
        assert!(patch_batch(&mut db, vec![], vec![patch(checksum(&next))]).is_err());
        let rows = load(&db).unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows
            .iter()
            .any(|r| r.revision == 2 && r.value.as_ref() == Some(&next)));
    }
    #[test]
    fn delta_roundtrip() {
        let d = tempfile::tempdir().unwrap();
        let mut db = connect(d.path()).unwrap();
        let initial = serde_json::json!({"data":{"name":"甲".repeat(24000)}}).to_string();
        let changed = initial.replacen("甲", "由", 1);
        commit(&mut db, vec![entry("draft:er", 0, &initial)], true).unwrap();
        let count = db.total_changes();
        commit(&mut db, vec![entry("draft:er", 1, &changed)], false).unwrap();
        // One live splice and one protected mirror. Neither base is rewritten.
        assert_eq!(db.total_changes() - count, 2);
        assert!(
            db.query_row("SELECT length(value) FROM records", [], |r| r
                .get::<_, usize>(0))
                .unwrap()
                < 100
        );
        assert!(commit(&mut db, vec![entry("draft:er", 1, "stale")], false).is_err());
        drop(db);
        let db = connect(d.path()).unwrap();
        assert_eq!(load(&db).unwrap()[0].value.as_ref(), Some(&changed));
        db.execute_batch("UPDATE delta_base SET body=x'00'")
            .unwrap();
        assert!(load(&db).is_err());
    }
    #[test]
    fn upgrade_once_and_reject_future_schema() {
        let d = tempfile::tempdir().unwrap();
        let db = Connection::open(d.path().join("workspace.sqlite3")).unwrap();
        db.execute_batch(
            "CREATE TABLE records(key TEXT PRIMARY KEY,revision INTEGER NOT NULL,value TEXT);
            INSERT INTO records VALUES('designerdb:v1:draft:er',1,'旧模型');",
        )
        .unwrap();
        drop(db);
        let mut first = connect(d.path()).unwrap();
        let mut second = connect(d.path()).unwrap();
        commit(&mut first, vec![entry("draft:er", 1, "new")], false).unwrap();
        assert_eq!(
            commit(&mut second, vec![entry("draft:er", 1, "stale")], false).unwrap_err(),
            "revision conflict"
        );
        assert_eq!(
            second
                .query_row("SELECT value FROM before_schema_v1", [], |r| r
                    .get::<_, String>(0))
                .unwrap(),
            "旧模型"
        );
        second.execute_batch("PRAGMA user_version=3").unwrap();
        assert!(connect(d.path()).is_err());
        assert_eq!(load(&first).unwrap()[0].value.as_deref(), Some("new"));
    }
    #[test]
    fn verify_before_committing_import() {
        let d = tempfile::tempdir().unwrap();
        let mut db = connect(d.path()).unwrap();
        db.execute_batch("CREATE TRIGGER mismatch AFTER INSERT ON records BEGIN UPDATE records SET value=NULL; END;").unwrap();
        assert_eq!(
            commit(&mut db, vec![entry("draft:er", 0, "old")], true).unwrap_err(),
            "migration mismatch"
        );
        assert!(load(&db).unwrap().is_empty());
        db.execute_batch("DROP TRIGGER mismatch").unwrap();
        commit(&mut db, vec![entry("draft:er", 0, "old")], true).unwrap();
    }
    #[test]
    fn import_is_atomic() {
        let tmp = tempfile::tempdir().unwrap();
        let mut db = connect(tmp.path()).unwrap();
        let mut item = entry("index:er", 0, "old");
        let done = Entry {
            key: "deepdb:2:electron-import-v1".into(),
            value: Some("1".into()),
            revision: 0,
        };
        commit(&mut db, vec![item.clone()], false).unwrap();
        item.value = Some("merged".into());
        assert!(commit(&mut db, vec![done.clone(), item.clone()], false).is_err());
        assert_eq!(load(&db).unwrap().len(), 1);
        item.revision = 1;
        commit(&mut db, vec![done.clone(), item.clone()], false).unwrap();
        assert_eq!(
            db.query_row("SELECT value FROM before_electron", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "old"
        );
        assert!(commit(&mut db, vec![done], false).is_err());
    }
    #[test]
    fn restart_and_conflict() {
        let d = tempfile::tempdir().unwrap();
        let mut db = connect(d.path()).unwrap();
        commit(&mut db, vec![entry("draft:er", 0, "模型")], true).unwrap();
        assert!(commit(&mut db, vec![entry("draft:er", 0, "bad")], true).is_err());
        commit(&mut db, vec![entry("draft:er", 1, "aggiornato")], false).unwrap();
        assert!(commit(
            &mut db,
            vec![
                entry("draft:ra", 0, "rollback"),
                entry("draft:er", 1, "stale")
            ],
            false
        )
        .is_err());
        drop(db);
        let db = connect(d.path()).unwrap();
        let rows = load(&db).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].value.as_deref(), Some("aggiornato"));
        assert_eq!(
            db.query_row("SELECT value FROM migration", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "模型"
        );
    }

    #[test]
    fn full_volume_rolls_back_drafts_and_history() {
        // Limit this temporary SQLite database only, never the host volume.
        let temp = tempfile::tempdir().unwrap();
        let mut db = connect(temp.path()).unwrap();
        let draft = entry("draft:er", 0, "safe");
        let history = Entry {
            key: "file:local/history".into(),
            revision: 0,
            value: Some("[]".into()),
        };
        commit(&mut db, vec![draft.clone(), history.clone()], false).unwrap();
        let pages: i64 = db.query_row("PRAGMA page_count", [], |r| r.get(0)).unwrap();
        let cap: i64 = db
            .query_row(&format!("PRAGMA max_page_count={pages}"), [], |r| r.get(0))
            .unwrap();
        assert_eq!(cap, pages);
        let full = Entry {
            revision: 1,
            value: Some("x".repeat(1024 * 1024)),
            ..history.clone()
        };
        assert_eq!(
            commit(&mut db, vec![entry("draft:er", 1, "partial"), full], false).unwrap_err(),
            "write failed"
        );
        drop(db);
        let mut reopened = connect(temp.path()).unwrap();
        let rows = load(&reopened).unwrap();
        assert_eq!(rows.len(), 2);
        for expected in [draft, history] {
            let item = rows.iter().find(|r| r.key == expected.key).unwrap();
            assert_eq!(item.revision, 1);
            assert_eq!(item.value, expected.value);
        }
        commit(&mut reopened, vec![entry("draft:er", 1, "retry")], false).unwrap();
    }

    #[test]
    fn simultaneous_windows_commit_only_one_full_batch() {
        let temp = tempfile::tempdir().unwrap();
        let mut db = connect(temp.path()).unwrap();
        commit(&mut db, vec![entry("draft:er", 0, "safe")], false).unwrap();
        let barrier = std::sync::Barrier::new(2);
        let writer = |name: &str| {
            let mut other = connect(temp.path()).unwrap();
            barrier.wait();
            commit(
                &mut other,
                vec![entry(name, 0, name), entry("draft:er", 1, name)],
                false,
            )
        };
        let (one, two) = std::thread::scope(|s| {
            let a = s.spawn(|| writer("draft:a"));
            let b = s.spawn(|| writer("draft:b"));
            (a.join().unwrap(), b.join().unwrap())
        });
        let winner = match (one, two) {
            (Ok(()), Err(e)) if e == "revision conflict" => "draft:a",
            (Err(e), Ok(())) if e == "revision conflict" => "draft:b",
            other => panic!("unexpected results: {other:?}"),
        };
        let rows = load(&db).unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().all(|e| e.value.as_deref() == Some(winner)));
    }

    #[test]
    fn interrupted_writer() {
        const MARKER: &str = "NKDB_TEST_WAL_CHILD";
        if let Some(root) = std::env::var_os(MARKER) {
            let mut db = connect(Path::new(&root)).unwrap();
            commit(&mut db, vec![entry("draft:er", 0, "safe")], false).unwrap();
            db.execute_batch("BEGIN IMMEDIATE; UPDATE records SET value='partial';")
                .unwrap();
            db.cache_flush().unwrap();
            std::process::exit(42);
        }
        let d = tempfile::tempdir().unwrap();
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "workspace::tests::interrupted_writer"])
            .env(MARKER, d.path())
            .status()
            .unwrap();
        assert_eq!(status.code(), Some(42));
        let mut db = connect(d.path()).unwrap();
        assert_eq!(load(&db).unwrap()[0].value.as_deref(), Some("safe"));
        commit(&mut db, vec![entry("draft:er", 1, "resumed")], false).unwrap();
    }
    #[test]
    fn reject_upgrade_during_open_session() {
        let d = tempfile::tempdir().unwrap();
        let mut db = connect(d.path()).unwrap();
        connect(d.path())
            .unwrap()
            .execute_batch("PRAGMA user_version=3")
            .unwrap();
        assert!(commit(&mut db, vec![entry("draft:er", 0, "bad")], false).is_err());
        assert!(load(&db).unwrap().is_empty());
    }

    #[test]
    fn project_folder_export_import_and_path_guards() {
        let d = tempfile::tempdir().unwrap();
        let mut files = HashMap::new();
        files.insert("project.json".into(), r#"{"format":"deepDB/2","name":"Demo"}"#.into());
        files.insert("er/model.json".into(), r#"{"entities":[]}"#.into());
        files.insert("translater/tables.sql".into(), "CREATE TABLE t(id INT);".into());
        files.insert("README.md".into(), "# Demo\n".into());

        let count = export_folder_to_disk(d.path(), &files).unwrap();
        assert_eq!(count, 4);
        let imported = import_folder_from_disk(d.path()).unwrap();
        assert_eq!(imported, files);

        // Path traversal, absolute paths, and non-allowlisted extensions must be rejected
        for bad_path in [
            "../escape.json",
            "er/../../escape.json",
            "/abs/path.json",
            "C:/windows.json",
            "er\\back.json",
            ".hidden.json",
            "CON.json",
            "nul.sql",
            "LPT1.md",
            "er/aux.json",
            "model.json ",
            "er /model.json",
            "er./model.json",
            "script.sh",
            "payload.exe",
            "notes.txt",
        ] {
            let mut bad = HashMap::new();
            bad.insert(bad_path.into(), "{}".into());
            assert!(
                export_folder_to_disk(d.path(), &bad).is_err(),
                "expected rejection for {bad_path}"
            );
        }
    }

    #[test]
    fn workspace_integrity_check_reports_counts() {
        let d = tempfile::tempdir().unwrap();
        let mut db = connect(d.path()).unwrap();
        let draft = entry("draft:er", 0, r#"{"data":{"model":{}}}"#);
        let history = Entry {
            key: "file:local/history".into(),
            revision: 0,
            value: Some(r#"{"pool":[],"rows":[]}"#.into()),
        };
        commit(&mut db, vec![draft, history], false).unwrap();
        drop(db);

        let raw = verify_integrity_at(d.path()).unwrap();
        let report: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(report["ok"], true);
        assert_eq!(report["schema_version"], 2);
        assert_eq!(report["counts"]["records"], 2);
        assert_eq!(report["counts"]["drafts"], 1);
        assert_eq!(report["counts"]["histories"], 1);
        assert!(report["counts"]["backup_tables"].as_i64().unwrap() >= 1);
    }
}
