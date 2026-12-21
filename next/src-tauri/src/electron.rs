use super::workspace::Entry;
use std::{fs, path::Path, process::Command};

// Hold existing LevelDB locks while copying, never create files in the original profile.
fn copy_tree(from: &Path, to: &Path, locks: &mut Vec<fs::File>) -> std::io::Result<()> {
    if from.symlink_metadata()?.file_type().is_symlink() {
        return Err(std::io::ErrorKind::InvalidInput.into());
    }
    let modified = from.metadata()?.modified()?;
    let lock = from.join("LOCK");
    if lock.try_exists()? {
        if !lock.symlink_metadata()?.is_file() {
            return Err(std::io::ErrorKind::InvalidInput.into());
        }
        let file = fs::File::open(lock)?;
        file.try_lock_shared()
            .map_err(|_| std::io::ErrorKind::WouldBlock)?;
        locks.push(file);
    }
    fs::create_dir_all(to)?;
    for item in fs::read_dir(from)? {
        let item = item?;
        let dst = to.join(item.file_name());
        if item.file_type()?.is_dir() {
            copy_tree(&item.path(), &dst, locks)?
        } else if item.file_type()?.is_file() {
            if item.file_name() != "LOCK" {
                let before = item.metadata()?;
                let count = fs::copy(item.path(), dst)?;
                let after = item.path().metadata()?;
                if count != before.len()
                    || count != after.len()
                    || before.modified()? != after.modified()?
                {
                    return Err(std::io::ErrorKind::WouldBlock.into());
                }
            }
        } else {
            return Err(std::io::ErrorKind::InvalidInput.into());
        }
    }
    if modified != from.metadata()?.modified()? {
        return Err(std::io::ErrorKind::WouldBlock.into());
    }
    Ok(())
}
fn extract(source: &Path, exe: &Path, script: &Path, exam: bool) -> std::io::Result<Vec<Vec<Entry>>> {
    // Chromium on macOS uses a dangling SingletonLock symlink while open.
    // exists() follows its nonexistent target and would miss the lock.
    #[cfg(target_os = "macos")]
    match source.join("SingletonLock").symlink_metadata() {
        Ok(_) => return Err(std::io::ErrorKind::WouldBlock.into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
        Err(e) => return Err(e),
    }
    // On Windows an EFS-protected profile may not be copyable to %TEMP%.
    // Create a sibling with the parent's inherited ACL and EFS policy. Never
    // change attributes or create scratch files inside the original profile.
    #[cfg(windows)]
    let tmp = tempfile::Builder::new()
        .prefix("nkdb-import-")
        .tempdir_in(source.parent().ok_or(std::io::ErrorKind::InvalidInput)?)?;
    #[cfg(not(windows))]
    let tmp = tempfile::Builder::new().prefix("nkdb-import-").tempdir()?;
    let mut locks = Vec::new();
    for name in ["Local Storage", "IndexedDB"] {
        let dir = source.join(name);
        if dir.try_exists()? {
            copy_tree(&dir, &tmp.path().join(name), &mut locks)?;
        }
    }
    drop(locks);
    let mut reader = Command::new(exe);
    reader.arg(script);
    if exam {
        reader.arg("--nkdb-exam");
    }
    let status = reader
        .arg(tmp.path())
        .env_remove("ELECTRON_RUN_AS_NODE")
        .status()?;
    if !status.success() {
        #[cfg(debug_assertions)]
        eprintln!("Reader exited with {:?}",status.code());
        return Err(std::io::ErrorKind::InvalidData.into());
    }
    Ok(serde_json::from_slice(&fs::read(
        tmp.path().join("snapshot.json"),
    )?)?)
}
fn is_exam(id: &str) -> bool {
    id.split('.').any(|part| part == "exam")
}
fn profiles(id: &str) -> [&'static str; 2] {
    if is_exam(id) {
        ["NKDB Exam", "deepDB Clean"]
    } else {
        ["NKDB", "deepDB"]
    }
}
#[test]
fn isolated() {
    assert_eq!(profiles("app.nkdb.exam"), ["NKDB Exam", "deepDB Clean"]);
    assert_eq!(profiles("app.nkdb.desktop"), ["NKDB", "deepDB"]);
    assert_eq!(
        profiles("app.nkdb.exam.preview"),
        ["NKDB Exam", "deepDB Clean"]
    );
    assert_eq!(profiles("app.nkdb.preview"), ["NKDB", "deepDB"]);
}
pub fn reader_binary() -> &'static str {
    if cfg!(target_os = "windows") {
        "electron.exe"
    } else if cfg!(target_os = "macos") {
        "Electron.app/Contents/MacOS/Electron"
    } else {
        "electron"
    }
}
#[tauri::command]
pub async fn workspace_electron(app: tauri::AppHandle) -> Result<Vec<Vec<Entry>>, String> {
    use tauri::Manager;
    let id = &app.config().identifier;
    let exam = is_exam(id);
    let sources = if id.starts_with("app.nkdb.smoke.") {
        let root = app
            .path()
            .app_local_data_dir()
            .map_err(|_| "isolated path")?;
        [root.join("nkdb-import-test"), root.join("nkdb-import-old")]
    } else {
        #[cfg(target_os = "macos")]
        let base = app
            .path()
            .home_dir()
            .map_err(|_| "missing home")?
            .join("Library/Application Support");
        #[cfg(not(target_os = "macos"))]
        let base = app
            .path()
            .data_dir()
            .map_err(|_| "missing application data")?;
        profiles(id).map(|name| base.join(name))
    };
    let bin = reader_binary();
    let helper = if cfg!(debug_assertions) {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../desktop/node_modules/electron/dist")
    } else {
        app.path()
            .resource_dir()
            .map_err(|_| "missing reader")?
            .join("reader")
    };
    let exe = helper.join(bin);
    tauri::async_runtime::spawn_blocking(move || {
        let script = tempfile::Builder::new()
            .suffix(".cjs")
            .tempfile()
            .map_err(|_| "reader unavailable")?;
        fs::write(script.path(), include_bytes!("../../electron-reader.cjs"))
            .map_err(|_| "reader unavailable")?;
        let mut results = Vec::new();
        for source in sources {
            if !source.try_exists().map_err(|_| "profile inaccessible")? {
                continue;
            }
            if !source
                .symlink_metadata()
                .map_err(|_| "profile inaccessible")?
                .is_dir()
            {
                return Err(String::from("invalid profile"));
            }
            let rows = extract(&source, &exe, script.path(), exam).map_err(|_e| {
                #[cfg(debug_assertions)]
                eprintln!("Migration read failure: {:?} {:?}",_e.kind(),_e.raw_os_error());
                "legacy import failed"
            })?;
            results.extend(rows);
        }
        Ok(results)
    })
    .await
    .map_err(|_| "reader interrupted")?
}
#[test]
#[cfg(any(windows, target_os = "macos"))]
fn import_copy() {
    check_import_copy(false);
    check_import_copy(true);
}
#[cfg(all(test, any(windows, target_os = "macos")))]
fn check_import_copy(exam: bool) {
    let base = Path::new(env!("CARGO_MANIFEST_DIR"));
    let exe = base
        .join("../../desktop/node_modules/electron/dist")
        .join(reader_binary());
    let script = base.join("../electron-reader.cjs");
    let tmp = tempfile::Builder::new()
        .prefix("nkdb-import-")
        .tempdir()
        .unwrap();
    let mut fixture = Command::new(&exe);
    fixture.arg(&script).arg("--fixture");
    if exam {
        fixture.arg("--nkdb-exam");
    }
    assert!(
        fixture
            .arg(tmp.path())
            .status()
            .unwrap()
            .success()
    );
    let lock = fs::File::open(tmp.path().join("Local Storage/leveldb/LOCK")).unwrap();
    lock.try_lock().unwrap();
    assert!(extract(tmp.path(), &exe, &script, exam).is_err());
    drop(lock);
    let expected = fs::read(tmp.path().join("snapshot.json")).unwrap();
    assert!(extract(tmp.path(), &exe, &script, !exam).unwrap().is_empty());
    let rows = extract(tmp.path(), &exe, &script, exam).unwrap();
    assert_eq!(rows.len(), 2);
    assert!(rows.iter().all(|r| r.len() == 3));
    for source in &rows {
        let entries = serde_json::to_value(source).unwrap();
        let history = entries.as_array().unwrap().iter()
            .find(|row| row["key"] == "file:local/history").unwrap();
        let payload: serde_json::Value =
            serde_json::from_str(history["value"].as_str().unwrap()).unwrap();
        assert_eq!(payload["pool"], serde_json::json!(["AH//"]));
        let first = &payload["rows"][0];
        assert_eq!(first["unconfirmed"], true);
        assert!(first.get("outgoing").is_none());
        assert_eq!(first["obj"]["database"]["name"], "Legacy DB");
        assert_eq!(payload["rows"][1]["obj"]["database"]["name"], "Previous DB");
    }
    assert_eq!(
        serde_json::to_value(rows).unwrap(),
        serde_json::from_slice::<serde_json::Value>(&expected).unwrap()
    );
}
