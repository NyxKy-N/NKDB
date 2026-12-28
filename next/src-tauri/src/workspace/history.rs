//! A 4.x writer can trim the history or re-encode its shared attachment pool.
//! Keep the last 5.x value alongside the live record, in the same transaction.
//! 4.x increments records.revision but never advances our mirror. Seal the
//! mirror when that happens, without writing anything back into the live row.
use super::{Connection, Entry, PATCH, Result, connect, expand_delta, params, restore, schema};
use rusqlite::{OptionalExtension, Transaction, TransactionBehavior};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use tauri::Manager;

const FAILED: &str = "cannot protect workspace history";
const INVALID: &str = "invalid history backup";

fn init(tx: &Transaction<'_>) -> Result<()> {
    if schema(tx)? != 2 {
        return Err("unsupported workspace schema".into());
    }
    if tx.table_exists(None, "history_v5").map_err(|_| FAILED)? {
        return Ok(());
    }
    // Keep user_version, records and delta_base exactly as 4.x expects them.
    // A separate base allows an incremental save to touch only the small row.
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS history_v5(
            id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, revision INTEGER NOT NULL,
            project TEXT NOT NULL, generation INTEGER, expected INTEGER,
            at INTEGER NOT NULL, active INTEGER NOT NULL, value TEXT NOT NULL, crc INTEGER NOT NULL);
         CREATE UNIQUE INDEX IF NOT EXISTS history_v5_current ON history_v5(key) WHERE active=1;
         CREATE INDEX IF NOT EXISTS history_v5_by_project ON history_v5(project,active);
         CREATE INDEX IF NOT EXISTS history_v5_backup ON history_v5(generation) WHERE active=0;
         CREATE TABLE IF NOT EXISTS history_base_v5(id INTEGER PRIMARY KEY, body BLOB NOT NULL, crc INTEGER NOT NULL);",
    ).map_err(|_| FAILED.to_owned())
}

fn decode(db: &Connection, id: i64, active: bool) -> Result<String> {
    let (value, crc): (String, u32) = db
        .query_row(
            "SELECT value,crc FROM history_v5 WHERE id=?1 AND active=?2",
            params![id, active],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| INVALID)?;
    if crc32fast::hash(value.as_bytes()) != crc {
        return Err(INVALID.into());
    }
    let Some(delta) = value.strip_prefix(PATCH) else {
        return Ok(value);
    };
    let (body, crc): (Vec<u8>, u32) = db
        .query_row(
            "SELECT body,crc FROM history_base_v5 WHERE id=?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| INVALID)?;
    if crc32fast::hash(&body) != crc {
        return Err(INVALID.into());
    }
    expand_delta(delta, &body)
}

fn draft_parts(key: &str) -> Option<(&str, &str)> {
    let path = key.strip_prefix("designerdb:v1:draft:")?;
    Some(path.split_once(':').unwrap_or((path, "local")))
}

fn project(key: &str) -> Option<&str> {
    if let Some((_, pid)) = draft_parts(key) {
        return Some(pid);
    }
    let (pid, name) = key.strip_prefix("file:")?.split_once('/')?;
    matches!(name, "db" | "history").then_some(pid)
}

pub(super) fn mirror(
    tx: &Transaction<'_>,
    key: &str,
    revision: i64,
    value: Option<&str>,
    rebased: bool,
) -> Result<()> {
    let Some(pid) = project(key) else {
        return Ok(());
    };
    let Some(value) = value else {
        tx.execute("DELETE FROM history_base_v5 WHERE id IN (SELECT id FROM history_v5 WHERE key=?1 AND active=1)",[key])
          .map_err(|_|FAILED)?;
        tx.execute("DELETE FROM history_v5 WHERE key=?1 AND active=1", [key])
            .map_err(|_| FAILED)?;
        return Ok(());
    };
    let id: i64 = tx
        .query_row(
            "INSERT INTO history_v5(key,revision,at,active,value,crc,project)
         VALUES(?1,?2,CAST(unixepoch('subsec')*1000 AS INTEGER),1,?3,?4,?5)
         ON CONFLICT(key) WHERE active=1 DO UPDATE SET revision=excluded.revision,
         at=excluded.at,value=excluded.value,crc=excluded.crc RETURNING id",
            params![key, revision, value, crc32fast::hash(value.as_bytes()), pid],
            |r| r.get(0),
        )
        .map_err(|_| FAILED)?;
    if !value.starts_with(PATCH) {
        tx.execute("DELETE FROM history_base_v5 WHERE id=?1", [id])
            .map_err(|_| FAILED)?;
    } else if rebased
        || !tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM history_base_v5 WHERE id=?1)",
                [id],
                |r| r.get::<_, bool>(0),
            )
            .map_err(|_| FAILED)?
    {
        let saved = tx.execute(
            "INSERT OR REPLACE INTO history_base_v5 SELECT ?1,body,crc FROM delta_base WHERE key=?2",
            params![id,key],
        ).map_err(|_| FAILED)?;
        if saved != 1 {
            return Err("missing workspace base".into());
        }
    }
    Ok(())
}

const STALE: &str =
    "SELECT r.key,r.revision,h.id FROM records r LEFT JOIN history_v5 h ON h.key=r.key AND h.active=1
     WHERE (r.key GLOB 'file:*/history' OR r.key GLOB 'file:*/db' OR r.key GLOB 'designerdb:v1:draft:*')
       AND (r.revision<>h.revision OR (h.id IS NULL AND r.value IS NOT NULL))";

fn stored(db: &Connection, key: &str) -> Result<Option<String>> {
    db.query_row("SELECT value FROM records WHERE key=?1", [key], |r| {
        r.get(0)
    })
    .map_err(|_| FAILED.into())
}

// A different revision on any one key freezes the entire previous project,
// even if only its attachment changed and the history itself was empty.
// Never mix a new draft with the previous version's database.
fn sync(tx: &Transaction<'_>) -> Result<()> {
    init(tx)?;
    let changed = tx
        .prepare(STALE)
        .map_err(|_| FAILED)?
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, Option<i64>>(2)?,
            ))
        })
        .map_err(|_| FAILED)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|_| FAILED)?;
    if changed.is_empty() {
        return Ok(());
    }
    let mut refresh = BTreeSet::new();
    for (key, revision, id) in changed {
        let Some(pid) = project(&key) else { continue };
        if refresh.contains(pid) {
            continue;
        }
        if let Some(id) = id {
            let mut current = Entry {
                key: key.clone(),
                revision,
                value: stored(tx, &key)?,
            };
            restore(tx, &mut current)?;
            if current.value.is_some() && current.value == decode(tx, id, true).ok() {
                // A legacy rewrite may have selected a new base for the same JSON.
                mirror(tx, &key, revision, stored(tx, &key)?.as_deref(), true)?;
                continue;
            }
        }
        // Every frozen group owns disjoint, never-reused SQLite row IDs.
        let (generation, count): (Option<i64>, i64) = tx
            .query_row(
                "SELECT max(id),count(*) FROM history_v5 WHERE project=?1 AND active=1",
                [pid],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| FAILED)?;
        if let Some(id) = generation {
            tx.execute(
                "UPDATE history_v5 SET active=0,generation=?2,expected=?3 WHERE project=?1 AND active=1",
                params![pid, id,count],
            )
            .map_err(|_| FAILED)?;
        }
        refresh.insert(pid.to_owned());
    }
    if !refresh.is_empty() {
        let mut stmt = tx
            .prepare(
                "SELECT key,revision FROM records
             WHERE (key GLOB 'file:*' OR key GLOB 'designerdb:v1:draft:*') AND value IS NOT NULL",
            )
            .map_err(|_| FAILED)?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|_| FAILED)?;
        for row in rows {
            let (key, rev) = row.map_err(|_| FAILED)?;
            if project(&key).is_some_and(|p| refresh.contains(p)) {
                mirror(tx, &key, rev, stored(tx, &key)?.as_deref(), true)?;
            }
        }
    }
    Ok(())
}

// Protect against another application writing between load and the current
// batch, including when its edit affected a different key in this project.
pub(super) fn before_batch(tx: &Transaction<'_>, changes: &[Entry]) -> Result<()> {
    let catalog = changes
        .iter()
        .find(|r| r.key == "deepdb:2:projects")
        .and_then(|r| r.value.as_deref());
    if catalog.is_none() && !changes.iter().any(|r| project(&r.key).is_some()) {
        return Ok(());
    }
    sync(tx)?;
    // An empty trashed project may no longer have live keys to clear. Require
    // an explicit transition from trash to absent in the same transaction.
    let Some(catalog) = catalog else {
        return Ok(());
    };
    if !tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM history_v5 WHERE active=0)",
            [],
            |r| r.get::<_, bool>(0),
        )
        .map_err(|_| FAILED)?
    {
        return Ok(());
    }
    let previous: Option<String> = tx
        .query_row(
            "SELECT value FROM records WHERE key='deepdb:2:projects' AND value IS NOT NULL",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| FAILED)?;
    let Some(previous) = previous else {
        return Ok(());
    };
    let old: Vec<serde_json::Value> = serde_json::from_str(&previous).map_err(|_| FAILED)?;
    let mut removed: BTreeSet<_> = old
        .iter()
        .filter(|r| r["deleted"] == true)
        .filter_map(|r| r["id"].as_str())
        .collect();
    if removed.is_empty() {
        return Ok(());
    }
    let rows: Vec<serde_json::Value> = serde_json::from_str(catalog).map_err(|_| FAILED)?;
    for item in rows {
        if let Some(id) = item["id"].as_str() {
            removed.remove(id);
        }
    }
    for pid in removed {
        tx.execute(
            "DELETE FROM history_base_v5 WHERE id IN (SELECT id FROM history_v5 WHERE project=?1)",
            [pid],
        )
        .map_err(|_| FAILED)?;
        tx.execute("DELETE FROM history_v5 WHERE project=?1", [pid])
            .map_err(|_| FAILED)?;
    }
    Ok(())
}

pub(super) fn reconcile(db: &mut Connection) -> Result<()> {
    if db.table_exists(None, "history_v5").map_err(|_| FAILED)?
        && !db
            .query_row(&format!("SELECT EXISTS({STALE})"), [], |r| {
                r.get::<_, bool>(0)
            })
            .map_err(|_| FAILED)?
    {
        return Ok(());
    }
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|_| "workspace busy")?;
    sync(&tx)?;
    tx.commit().map_err(|_| FAILED.into())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    id: String,
    project_id: String,
    at: i64,
}

fn list(db: &Connection) -> Result<Vec<Backup>> {
    db.prepare(
        "SELECT generation,project,max(at) FROM history_v5 WHERE active=0
        GROUP BY generation,project ORDER BY max(at) DESC,generation DESC",
    )
    .map_err(|_| FAILED)?
    .query_map([], |r| {
        Ok(Backup {
            id: r.get::<_, i64>(0)?.to_string(),
            project_id: r.get(1)?,
            at: r.get(2)?,
        })
    })
    .map_err(|_| FAILED)?
    .collect::<rusqlite::Result<Vec<_>>>()
    .map_err(|_| FAILED.into())
}

fn archive(db: &Connection, generation: i64) -> Result<String> {
    let mut stmt = db
        .prepare("SELECT id,key,expected FROM history_v5 WHERE generation=?1 AND active=0")
        .map_err(|_| INVALID)?;
    let rows = stmt
        .query_map([generation], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, usize>(2)?,
            ))
        })
        .map_err(|_| INVALID)?;
    let mut history = None;
    let mut database = None;
    let mut drafts = BTreeMap::new();
    let mut expected = None;
    let mut count = 0;
    for row in rows {
        let (id, key, total) = row.map_err(|_| INVALID)?;
        if *expected.get_or_insert(total) != total {
            return Err(INVALID.into());
        }
        count += 1;
        let data = decode(db, id, false)?;
        if let Some((kind, _)) = draft_parts(&key) {
            drafts.insert(kind.to_owned(), data);
        } else if key.ends_with("/db") {
            database = Some(data);
        } else if key.ends_with("/history") {
            history = Some(data);
        } else {
            return Err(INVALID.into());
        }
    }
    if expected != Some(count) {
        return Err(INVALID.into());
    }
    if drafts.is_empty() && database.is_none() {
        return history.ok_or(INVALID.into());
    }
    // Avoid parsing and re-encoding a potentially large pool of attachments.
    // The value was validated as a history object before the original commit.
    let mut out = history.unwrap_or_else(|| r#"{"pool":[],"rows":[]}"#.to_owned());
    if !out.trim_start().starts_with('{') || !out.trim_end().ends_with('}') {
        return Err(INVALID.into());
    }
    out.truncate(out.trim_end().len() - 1);
    out.push_str(r#","current":{"drafts":"#);
    out.push_str(&serde_json::to_string(&drafts).map_err(|_| INVALID)?);
    out.push_str(r#","database":"#);
    out.push_str(
        &serde_json::to_string(&database.as_deref().unwrap_or_default()).map_err(|_| INVALID)?,
    );
    out.push_str("}}");
    Ok(out)
}

async fn with_db<T: Send + 'static>(
    app: tauri::AppHandle,
    read: impl FnOnce(&Connection) -> Result<T> + Send + 'static,
) -> Result<T> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage unavailable")?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut db = connect(&root)?;
        reconcile(&mut db)?;
        let tx = db.unchecked_transaction().map_err(|_| FAILED)?;
        read(&tx)
    })
    .await
    .map_err(|_| "history recovery interrupted")?
}

#[tauri::command]
pub async fn workspace_history_backups(app: tauri::AppHandle) -> Result<Vec<Backup>> {
    with_db(app, list).await
}

#[tauri::command]
pub async fn workspace_history_backup(app: tauri::AppHandle, id: String) -> Result<String> {
    let id = id.parse::<i64>().map_err(|_| INVALID)?;
    with_db(app, move |db| archive(db, id)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::{commit, load};
    const KEY: &str = "file:local/history";

    fn write(db: &mut Connection, revision: i64, value: Option<&str>) -> Result<()> {
        commit(
            db,
            vec![Entry {
                key: KEY.into(),
                revision,
                value: value.map(str::to_owned),
            }],
            false,
        )
    }

    fn legacy(db: &Connection, revision: i64, value: &str) {
        // Simulate 4.x rebasing to inline storage and deleting the live base.
        assert_eq!(
            db.execute(
                "UPDATE records SET revision=revision+1,value=?3 WHERE key=?1 AND revision=?2",
                params![KEY, revision, value]
            )
            .unwrap(),
            1
        );
        db.execute("DELETE FROM delta_base WHERE key=?1", [KEY])
            .unwrap();
    }

    fn large() -> String {
        serde_json::json!({"pool":["AAH/"],"rows":[{"obj":{"database":{"pool":0,"name":"附件"},"data":{"notes":{"text":"甲".repeat(30000)+"😀"}}}}]}).to_string()
    }

    const SHORT: &str = r#"{"pool":[],"rows":[{"obj":{"data":{"notes":{"text":"4.x"}}}}]}"#;

    #[test]
    fn history_mirror_preserves_delta_after_legacy_rebase_and_purges_atomically() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = connect(dir.path()).unwrap();
        let initial = large();
        let latest = initial.replace("😀", "😃");
        write(&mut db, 0, Some(&initial)).unwrap();
        db.execute_batch("CREATE TRIGGER no_base_rewrite BEFORE INSERT ON history_base_v5 BEGIN SELECT RAISE(ABORT,'unchanged base'); END;").unwrap();
        write(&mut db, 1, Some(&latest)).unwrap();
        db.execute_batch("DROP TRIGGER no_base_rewrite").unwrap();
        assert!(list(&db).unwrap().is_empty());
        legacy(&db, 2, SHORT);
        assert_eq!(
            write(&mut db, 2, Some("stale")).unwrap_err(),
            "revision conflict"
        );
        drop(db);
        let mut db = connect(dir.path()).unwrap();
        reconcile(&mut db).unwrap();
        reconcile(&mut db).unwrap();
        assert_eq!(schema(&db).unwrap(), 2);
        assert_eq!(load(&db).unwrap()[0].value.as_deref(), Some(SHORT));
        let rows = list(&db).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].project_id, "local");
        let id = rows[0].id.parse().unwrap();
        assert_eq!(decode(&db, id, false).unwrap(), latest);
        assert!(decode(&db, id, true).is_err());
        commit(
            &mut db,
            vec![Entry {
                key: "deepdb:2:projects".into(),
                value: Some(r#"[{"id":"local","deleted":true}]"#.into()),
                revision: 0,
            }],
            false,
        )
        .unwrap();
        db.execute_batch("CREATE TRIGGER fail_purge BEFORE DELETE ON history_v5 BEGIN SELECT RAISE(ABORT,'interrupted'); END;").unwrap();
        assert!(write(&mut db, 3, None).is_err());
        assert_eq!(decode(&db, id, false).unwrap(), latest);
        assert_eq!(load(&db).unwrap()[0].value.as_deref(), Some(SHORT));
        db.execute_batch("DROP TRIGGER fail_purge").unwrap();
        commit(
            &mut db,
            vec![
                Entry {
                    key: KEY.into(),
                    value: None,
                    revision: 3,
                },
                Entry {
                    key: "deepdb:2:projects".into(),
                    value: Some("[]".into()),
                    revision: 1,
                },
            ],
            false,
        )
        .unwrap();
        reconcile(&mut db).unwrap();
        assert!(list(&db).unwrap().is_empty());
        assert!(decode(&db, id, false).is_err());
        for table in ["history_base_v5", "history_v5"] {
            assert_eq!(
                db.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r
                    .get::<_, usize>(0))
                    .unwrap(),
                0
            );
        }
    }

    #[test]
    fn historyless_project_freezes_draft_database_and_only_matching_project() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = connect(dir.path()).unwrap();
        let item = |key: &str, raw: &str| Entry {
            key: key.into(),
            value: Some(raw.to_owned()),
            revision: 0,
        };
        let notes = "designerdb:v1:draft:notes:project:q";
        let draft =
            serde_json::json!({"data":{"text":"甲".repeat(30000),"label":"draft"}}).to_string();
        commit(
            &mut db,
            vec![
                item(notes, &draft),
                item("designerdb:v1:draft:notes", &draft),
                item("file:project:q/db", "AH//"),
            ],
            false,
        )
        .unwrap();
        db.execute(
            "UPDATE records SET revision=revision+1,value='AA==' WHERE key='file:project:q/db'",
            [],
        )
        .unwrap();
        reconcile(&mut db).unwrap();
        let rows = list(&db).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].project_id, "project:q");
        let raw = archive(&db, rows[0].id.parse().unwrap()).unwrap();
        let restored: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(
            restored,
            serde_json::json!({"rows":[],"pool":[],
          "current":{"drafts":{"notes":draft},"database":"AH//"}})
        );
        db.execute(
            "UPDATE records SET revision=revision+1,value=NULL WHERE key=?1",
            [notes],
        )
        .unwrap();
        db.execute("DELETE FROM delta_base WHERE key=?1", [notes])
            .unwrap();
        reconcile(&mut db).unwrap();
        let rows = list(&db).unwrap();
        assert_eq!(rows.len(), 2);
        let restored: serde_json::Value =
            serde_json::from_str(&archive(&db, rows[0].id.parse().unwrap()).unwrap()).unwrap();
        assert_eq!(restored["current"]["drafts"]["notes"], draft);
        assert_eq!(restored["current"]["database"], "AA==");
        db.execute("DELETE FROM history_v5 WHERE active=0 AND key=?1", [notes])
            .unwrap();
        assert!(archive(&db, rows[0].id.parse().unwrap()).is_err());
    }

    #[test]
    fn history_mirror_survives_writer_race_without_duplicate_on_noop() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = connect(dir.path()).unwrap();
        write(&mut db, 0, Some(SHORT)).unwrap();
        legacy(&db, 1, SHORT);
        reconcile(&mut db).unwrap();
        assert!(list(&db).unwrap().is_empty());
        let changed = SHORT.replace("4.x", "older");
        legacy(&db, 2, &changed);
        let next = large();
        db.execute_batch("CREATE TRIGGER fail_mirror BEFORE INSERT ON history_base_v5 BEGIN SELECT RAISE(ABORT,'interrupted'); END;").unwrap();
        assert!(write(&mut db, 3, Some(&next)).is_err());
        assert!(list(&db).unwrap().is_empty());
        assert_eq!(load(&db).unwrap()[0].value.as_ref(), Some(&changed));
        db.execute_batch("DROP TRIGGER fail_mirror").unwrap();
        write(&mut db, 3, Some(&next)).unwrap();
        let rows = list(&db).unwrap();
        assert_eq!(rows.len(), 1);
        let id = rows[0].id.parse().unwrap();
        assert_eq!(decode(&db, id, false).unwrap(), SHORT);
        db.execute("UPDATE history_v5 SET value='corrupt' WHERE id=?1", [id])
            .unwrap();
        assert!(decode(&db, id, false).is_err());
        assert_eq!(load(&db).unwrap()[0].value.as_deref(), Some(next.as_str()));
    }
}
