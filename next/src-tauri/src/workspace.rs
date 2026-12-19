use rusqlite::{Connection, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::Manager;
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Entry {
    key: String,
    revision: i64,
    value: Option<String>,
}
fn connect(root: &Path) -> Result<Connection> {
    std::fs::create_dir_all(root).map_err(|_| "storage unavailable")?;
    let db =
        Connection::open(root.join("workspace.sqlite3")).map_err(|_| "cannot open workspace")?;
    db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS records(key TEXT PRIMARY KEY,revision INTEGER NOT NULL,value TEXT);
        CREATE TABLE IF NOT EXISTS migration(key TEXT PRIMARY KEY,value TEXT NOT NULL);")
        .map_err(|_|"cannot initialize workspace")?;
    Ok(db)
}
fn load(db: &Connection) -> Result<Vec<Entry>> {
    let mut stmt = db
        .prepare("SELECT key,revision,value FROM records")
        .map_err(|_| "read failed")?;
    let result = stmt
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
    Ok(result)
}
fn commit(db: &mut Connection, changes: Vec<Entry>, migration: bool) -> Result<()> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|_| "workspace busy")?;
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
    if changes
        .iter()
        .any(|e| e.key == "deepdb:2:electron-import-v1")
        && !migration
    {
        tx.execute_batch("CREATE TABLE IF NOT EXISTS before_electron AS SELECT key,revision,value FROM records WHERE key='deepdb:2:projects' OR key LIKE 'designerdb:v1:index:%';")
            .map_err(|_| "cannot preserve catalog")?;
    }
    for Entry {
        key,
        revision,
        value,
    } in changes
    {
        if key.len() > 1024
            || !(key.starts_with("designerdb:v1:")
                || key == "deepdb:2:projects"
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
        let written = if revision == 0 {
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
    }
    tx.commit().map_err(|_| "commit failed".into())
}
#[tauri::command]
pub async fn workspace_load(app: tauri::AppHandle) -> Result<Vec<Entry>> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage unavailable")?;
    tauri::async_runtime::spawn_blocking(move || load(&connect(&root)?))
        .await
        .map_err(|_| "load interrupted")?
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
    tauri::async_runtime::spawn_blocking(move || commit(&mut connect(&root)?, changes, migration))
        .await
        .map_err(|_| "save interrupted")?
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
        assert!(
            commit(
                &mut db,
                vec![
                    entry("draft:ra", 0, "rollback"),
                    entry("draft:er", 1, "stale")
                ],
                false
            )
            .is_err()
        );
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
}
