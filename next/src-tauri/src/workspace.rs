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
    let mut db =
        Connection::open(root.join("workspace.sqlite3")).map_err(|_| "cannot open workspace")?;
    db.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| "cannot configure workspace")?;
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
    db.execute_batch("PRAGMA synchronous=FULL;")
        .map_err(|_| "cannot configure workspace")?;
    Ok(db)
}
fn schema(db: &Connection) -> Result<i64> {
    match db.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0)) {
        Ok(v @ 0..=1) => Ok(v),
        Ok(_) => Err("unsupported workspace schema".into()),
        Err(_) => Err("cannot read schema".into()),
    }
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
    schema(&tx)?;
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
        // A failed import must never leave the completed marker behind.
        if migration || importing {
            let actual: (i64, Option<String>) = tx
                .query_row(
                    "SELECT revision,value FROM records WHERE key=?1",
                    [&key],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .map_err(|_| "cannot verify import")?;
            if actual.0 != revision + 1 || actual.1 != value {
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
        second.execute_batch("PRAGMA user_version=2").unwrap();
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
            .execute_batch("PRAGMA user_version=2")
            .unwrap();
        assert!(commit(&mut db, vec![entry("draft:er", 0, "bad")], false).is_err());
        assert!(load(&db).unwrap().is_empty());
    }
}
