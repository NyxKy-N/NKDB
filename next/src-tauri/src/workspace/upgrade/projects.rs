//! Freeze the separate, rotating native backups before 5.x replaces a pair.
use super::{
    Connection, FAILED, INVALID, Mutex, OpenFlags, Path, PathBuf, Result, copy_sqlite, sync_dir,
};
use crate::storage;
use std::{
    fs,
    io::{Read, Write},
};

const LIVE: &str = "projects-v4";
const FROZEN: &str = "projects-v4.pre-v5";
const PAIRS: &str = "backup-pairs.sqlite3";
const MANIFEST: &str = "index.json";

fn ordinary(path: &Path, directory: bool) -> Result<bool> {
    let m = match path.symlink_metadata() {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(_) => return Err(FAILED.into()),
    };
    #[cfg(windows)]
    if std::os::windows::fs::MetadataExt::file_attributes(&m) & 0x400 != 0 {
        return Ok(false);
    }
    Ok(if directory { m.is_dir() } else { m.is_file() })
}

fn permitted(name: &str) -> bool {
    if name == PAIRS {
        return true;
    }
    let Some((id, ext)) = name
        .strip_prefix("project-")
        .and_then(|n| n.rsplit_once('.'))
    else {
        return false;
    };
    matches!(ext, "json" | "previous") && storage::file(Path::new(""), id).is_ok()
}

fn catalog(path: &Path) -> Result<Connection> {
    let db =
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| INVALID)?;
    let ok: String = db
        .query_row("PRAGMA integrity_check(1)", [], |r| r.get(0))
        .map_err(|_| INVALID)?;
    if ok != "ok" || !db.table_exists(None, "copies").map_err(|_| INVALID)? {
        return Err(INVALID.into());
    }
    Ok(db)
}

fn checksum(path: &Path) -> Result<u32> {
    let mut file = fs::File::open(path).map_err(|_| FAILED)?;
    let mut crc = crc32fast::Hasher::new();
    let mut buf = [0; 32768];
    loop {
        let n = file.read(&mut buf).map_err(|_| FAILED)?;
        if n == 0 {
            return Ok(crc.finalize());
        }
        crc.update(&buf[..n]);
    }
}

fn write(path: &Path, content: &[u8]) -> Result<()> {
    let mut file = fs::File::create_new(path).map_err(|_| FAILED)?;
    file.write_all(content)
        .and_then(|_| file.sync_all())
        .map_err(|_| FAILED.into())
}

pub(super) fn available(root: &Path) -> Result<bool> {
    let dir = root.join(FROZEN);
    Ok(ordinary(&dir, true)? && ordinary(&dir.join(MANIFEST), false)?)
}

pub(crate) fn protect(root: &Path) -> Result<()> {
    static READY: Mutex<Option<PathBuf>> = Mutex::new(None);
    let mut ready = READY.lock().map_err(|_| FAILED)?;
    if ready.as_deref() != Some(root) {
        let src = root.join(LIVE);
        if ordinary(&src, true)? && !available(root)? {
            let _guard = storage::backup_lock(&src)?;
            if !available(root)? {
                capture(root, &src)?;
            }
        }
        *ready = Some(root.into());
    }
    Ok(())
}

fn capture(root: &Path, src: &Path) -> Result<()> {
    let dest = root.join(FROZEN);
    if dest.symlink_metadata().is_ok() {
        return Err(INVALID.into());
    }
    let stage = tempfile::Builder::new()
        .prefix(".nkdb-versions-")
        .tempdir_in(root)
        .map_err(|_| FAILED)?;
    let mut manifest = Vec::new();
    for entry in fs::read_dir(src).map_err(|_| FAILED)? {
        let item = entry.map_err(|_| FAILED)?;
        let Ok(name) = item.file_name().into_string() else {
            continue;
        };
        if !permitted(&name) || !ordinary(&item.path(), false)? {
            continue;
        }
        let target = stage.path().join(&name);
        let crc = if name == PAIRS {
            copy_sqlite(&catalog(&item.path())?, &target, catalog)?;
            checksum(&target)?
        } else {
            // Same eligibility as the native backup browser. A malformed
            // unrelated file must not block opening a valid workspace.
            let raw = storage::read_payload(&item.path())?;
            if storage::validate(&raw).is_err() {
                continue;
            }
            write(&target, raw.as_bytes())?;
            let crc = crc32fast::hash(raw.as_bytes());
            if checksum(&target)? != crc {
                return Err(INVALID.into());
            }
            crc
        };
        manifest.push((name, crc));
    }
    if !manifest.is_empty() {
        write(
            &stage.path().join(MANIFEST),
            &serde_json::to_vec(&manifest).map_err(|_| FAILED)?,
        )?;
        sync_dir(stage.path())?;
        fs::rename(stage.path(), dest).map_err(|_| FAILED)?;
        sync_dir(root)?;
    }
    Ok(())
}

pub(super) fn recover(root: &Path, dest: &Path) -> Result<bool> {
    if !available(root)? {
        return Ok(false);
    }
    let src = root.join(FROZEN);
    let out = dest.join(LIVE);
    let manifest: Vec<(String, u32)> =
        serde_json::from_slice(&fs::read(src.join(MANIFEST)).map_err(|_| FAILED)?)
            .map_err(|_| INVALID)?;
    if manifest.is_empty() {
        return Err(INVALID.into());
    }
    fs::create_dir(&out).map_err(|_| FAILED)?;
    for (name, crc) in manifest {
        if !permitted(&name) || !ordinary(&src.join(&name), false)? {
            return Err(INVALID.into());
        }
        let target = out.join(&name);
        let mut file = fs::File::create_new(&target).map_err(|_| FAILED)?;
        let mut original = fs::File::open(src.join(&name)).map_err(|_| FAILED)?;
        std::io::copy(&mut original, &mut file)
            .and_then(|_| file.sync_all())
            .map_err(|_| FAILED)?;
        if checksum(&target)? != crc {
            return Err(INVALID.into());
        }
    }
    sync_dir(&out)?;
    sync_dir(dest)?;
    Ok(true)
}
