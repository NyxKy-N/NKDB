//! A private, standalone copy of the pre-upgrade SQLite workspace. No changes
//! to the 4.x tables, version, revision counters or IPC representation.
use super::{Connection, Entry, Path, Result, restore, schema};
use rusqlite::OpenFlags;
use std::{path::PathBuf, sync::Mutex};
use tauri::Manager;
mod projects;
pub(crate) use projects::protect as protect_projects;

const SNAPSHOT: &str = "workspace.pre-v5.sqlite3";
const FAILED: &str = "workspace snapshot failed";
const INVALID: &str = "invalid workspace snapshot";

fn available(path: &Path) -> Result<bool> {
    match path.symlink_metadata() {
        Ok(meta) if meta.is_file() && meta.len() > 0 => Ok(true),
        Ok(_) => Err(INVALID.into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(_) => Err(FAILED.into()),
    }
}

fn verified(path: &Path) -> Result<Connection> {
    if !available(path)? {
        return Err("workspace snapshot missing".into());
    }
    let db =
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| INVALID)?;
    let version = schema(&db)?;
    let check: String = db
        .query_row("PRAGMA integrity_check(1)", [], |r| r.get(0))
        .map_err(|_| INVALID)?;
    if check != "ok" {
        return Err(INVALID.into());
    }
    // Stream one row at a time. Integrity_check alone cannot detect broken
    // draft/history splices or a missing delta_base.
    {
        let mut stmt = db
            .prepare("SELECT key,revision,value FROM records")
            .map_err(|_| INVALID)?;
        let mut rows = stmt.query([]).map_err(|_| INVALID)?;
        let mut found = false;
        while let Some(row) = rows.next().map_err(|_| INVALID)? {
            found = true;
            let mut entry = Entry {
                key: row.get(0).map_err(|_| INVALID)?,
                revision: row.get(1).map_err(|_| INVALID)?,
                value: row.get(2).map_err(|_| INVALID)?,
            };
            if version == 2 {
                restore(&db, &mut entry)?;
            }
        }
        if !found {
            return Err(INVALID.into());
        }
    }
    Ok(db)
}

fn copy(db: &Connection, target: &Path) -> Result<()> {
    copy_sqlite(db, target, verified)
}

fn copy_sqlite(
    db: &Connection,
    target: &Path,
    verify: fn(&Path) -> Result<Connection>,
) -> Result<()> {
    let parent = target.parent().ok_or(FAILED)?;
    // See storage::replace. Keep the directory's encryption policy on Windows.
    #[cfg(windows)]
    let stage = tempfile::Builder::new()
        .prefix(".nkdb-snapshot-")
        .make_in(parent, |p| {
            std::fs::File::options()
                .create_new(true)
                .write(true)
                .open(p)
        })
        .map_err(|_| FAILED)?;
    #[cfg(not(windows))]
    let stage = tempfile::NamedTempFile::new_in(parent).map_err(|_| FAILED)?;
    // SQLite's online backup includes committed WAL pages. Pin the source
    // read snapshot so concurrent writers cannot continually restart copying.
    {
        let tx = db.unchecked_transaction().map_err(|_| FAILED)?;
        let version = schema(&tx)?;
        tx.backup("main", stage.path(), None).map_err(|_| FAILED)?;
        drop(tx);
        let dst = Connection::open(stage.path()).map_err(|_| FAILED)?;
        let mode: String = dst
            .query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))
            .map_err(|_| FAILED)?;
        if mode != "delete" || schema(&dst)? != version {
            return Err(INVALID.into());
        }
    }
    drop(verify(stage.path())?);
    stage.as_file().sync_all().map_err(|_| FAILED)?;
    match stage.persist_noclobber(target) {
        Ok(_) => sync_dir(parent),
        // A second application process may have published its snapshot first.
        Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => verify(target).map(drop),
        Err(_) => Err(FAILED.into()),
    }
}

fn sync_dir(_path: &Path) -> Result<()> {
    #[cfg(unix)]
    std::fs::File::open(_path)
        .and_then(|f| f.sync_all())
        .map_err(|_| FAILED)?;
    Ok(())
}

pub(super) fn protect(root: &Path, db: &Connection) -> Result<()> {
    // The host opens SQLite for every IPC batch. Never scan a large recovery
    // copy on each Ctrl+S. Each process owns one application data directory.
    static READY: Mutex<Option<PathBuf>> = Mutex::new(None);
    let mut ready = READY.lock().map_err(|_| FAILED)?;
    if ready.as_deref() == Some(root) {
        return Ok(());
    }
    schema(db)?;
    projects::protect(root)?;
    let path = root.join(SNAPSHOT);
    if available(&path)? {
        drop(verified(&path)?);
    } else if db.table_exists(None, "records").map_err(|_| FAILED)?
        && db
            .query_row("SELECT EXISTS(SELECT 1 FROM records)", [], |r| {
                r.get::<_, bool>(0)
            })
            .map_err(|_| FAILED)?
    {
        copy(db, &path)?;
    }
    *ready = Some(root.into());
    Ok(())
}

fn recover(root: &Path) -> Result<PathBuf> {
    let path = root.join(SNAPSHOT);
    let directory = tempfile::Builder::new()
        .prefix("recovered-workspace-")
        .tempdir_in(root)
        .map_err(|_| FAILED)?;
    let has_projects = projects::recover(root, directory.path())?;
    if available(&path)? {
        copy(
            &verified(&path)?,
            &directory.path().join("workspace.sqlite3"),
        )?;
    } else if !has_projects {
        return Err("workspace snapshot missing".into());
    }
    sync_dir(root)?;
    Ok(directory.keep())
}

#[tauri::command]
pub async fn workspace_snapshot_available(app: tauri::AppHandle) -> Result<bool> {
    let root = app.path().app_local_data_dir().map_err(|_| FAILED)?;
    Ok(available(&root.join(SNAPSHOT))? || projects::available(&root)?)
}

#[tauri::command]
pub async fn workspace_recover_copy(app: tauri::AppHandle) -> Result<PathBuf> {
    let root = app.path().app_local_data_dir().map_err(|_| FAILED)?;
    tauri::async_runtime::spawn_blocking(move || recover(&root))
        .await
        .map_err(|_| "workspace recovery interrupted")?
}

#[cfg(test)]
mod tests {
    use super::super::{commit, connect, load};
    use super::*;

    fn legacy(root: &Path) -> Connection {
        let mut db = Connection::open(root.join("workspace.sqlite3")).unwrap();
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
            PRAGMA wal_autocheckpoint=0;
            CREATE TABLE records(key TEXT PRIMARY KEY,revision INTEGER NOT NULL,value TEXT);
            CREATE TABLE migration(key TEXT PRIMARY KEY,value TEXT NOT NULL);
            CREATE TABLE delta_base(key TEXT PRIMARY KEY, body BLOB NOT NULL, crc INTEGER NOT NULL);
            PRAGMA user_version=2;",
        )
        .unwrap();
        let draft = |revision, name: &str| Entry {
            key: "designerdb:v1:draft:er".into(),
            revision,
            value: Some(
                serde_json::json!({"data":{"name":name,"fields":"測".repeat(30000)}}).to_string(),
            ),
        };
        commit(&mut db, vec![draft(0, "A")], true).unwrap();
        commit(&mut db, vec![draft(1, "B")], false).unwrap();
        db
    }

    #[test]
    fn snapshot_keeps_committed_wal_and_deltas_without_overwriting_later_edits() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let old = legacy(root);
        assert!(root.join("workspace.sqlite3-wal").is_file());
        let saved = load(&old).unwrap().pop().unwrap();
        old.execute_batch("BEGIN IMMEDIATE; UPDATE records SET value=NULL")
            .unwrap();
        let mut active = connect(root).unwrap();
        old.execute_batch("ROLLBACK").unwrap();
        let changed = Entry {
            value: Some(r#"{"data":{"name":"new"}}"#.into()),
            ..saved.clone()
        };
        commit(&mut active, vec![changed.clone()], false).unwrap();
        // Simulate another publisher arriving after the first snapshot.
        copy(&active, &root.join(SNAPSHOT)).unwrap();
        let first = recover(root).unwrap();
        let second = recover(root).unwrap();
        assert_ne!(first, second);
        for folder in [first, second] {
            let db = verified(&folder.join("workspace.sqlite3")).unwrap();
            let row = load(&db).unwrap().pop().unwrap();
            assert_eq!(row.revision, 2);
            assert_eq!(row.value, saved.value);
            assert_eq!(
                db.query_row("SELECT COUNT(*) FROM migration", [], |r| r
                    .get::<_, usize>(0))
                    .unwrap(),
                1
            );
        }
        assert_eq!(load(&old).unwrap()[0].value, changed.value);
    }

    #[test]
    fn projects_only_preserves_two_generations_and_never_follows_extra_entries() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let src = root.join("projects-v4");
        std::fs::create_dir(&src).unwrap();
        let old = r#"{"format":"deepDB/2","name":"Earlier","data":{}}"#;
        let newer = old.replace("Earlier", "Later");
        std::fs::write(src.join("project-p.previous"), old).unwrap();
        std::fs::write(src.join("project-p.json"), &newer).unwrap();
        std::fs::write(src.join(".nkdb-stage-temp"), old).unwrap();
        std::fs::write(src.join("project- bad.json"), old).unwrap();
        std::fs::write(src.join("project-text.json"), "{}").unwrap();
        std::fs::create_dir(src.join("project-dir.json")).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(src.join("project-p.json"), src.join("project-link.json"))
            .unwrap();
        #[cfg(windows)]
        let _ = std::os::windows::fs::symlink_file(
            src.join("project-p.json"),
            src.join("project-link.json"),
        );
        let catalog = Connection::open(src.join("backup-pairs.sqlite3")).unwrap();
        catalog.execute_batch("PRAGMA journal_mode=WAL;CREATE TABLE copies(id TEXT PRIMARY KEY, payload TEXT NOT NULL)").unwrap();
        catalog
            .execute("INSERT INTO copies VALUES('other',?1)", [old])
            .unwrap();
        connect(root).unwrap();
        std::fs::write(src.join("project-p.previous"), &newer).unwrap();
        catalog.execute("DELETE FROM copies", []).unwrap();
        protect_projects(root).unwrap();
        let folder = recover(root).unwrap().join("projects-v4");
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 3);
        assert_eq!(
            std::fs::read_to_string(folder.join("project-p.previous")).unwrap(),
            old
        );
        assert_eq!(
            std::fs::read_to_string(folder.join("project-p.json")).unwrap(),
            newer
        );
        let restored = Connection::open(folder.join("backup-pairs.sqlite3")).unwrap();
        assert_eq!(
            restored
                .query_row("SELECT payload FROM copies WHERE id='other'", [], |r| {
                    r.get::<_, String>(0)
                })
                .unwrap(),
            old
        );
        std::fs::write(
            root.join("projects-v4.pre-v5/project-p.previous"),
            "damaged",
        )
        .unwrap();
        assert!(recover(root).is_err());
        assert_eq!(
            std::fs::read_to_string(src.join("project-p.previous")).unwrap(),
            newer
        );
    }

    #[test]
    fn broken_delta_is_never_published() {
        let dir = tempfile::tempdir().unwrap();
        let old = legacy(dir.path());
        old.execute_batch("DELETE FROM delta_base").unwrap();
        assert!(connect(dir.path()).is_err());
        assert!(!dir.path().join(SNAPSHOT).exists());
        assert!(recover(dir.path()).is_err());
    }

    #[test]
    fn existing_invalid_target_blocks_writes_without_clobbering_either_file() {
        let dir = tempfile::tempdir().unwrap();
        let old = legacy(dir.path());
        let path = dir.path().join(SNAPSHOT);
        std::fs::write(&path, "unrelated").unwrap();
        assert!(connect(dir.path()).is_err());
        assert!(recover(dir.path()).is_err());
        assert_eq!(load(&old).unwrap()[0].revision, 2);
        assert_eq!(std::fs::read_to_string(path).unwrap(), "unrelated");
    }
}
