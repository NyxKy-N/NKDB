//! Notification only. Never accept a URL, path or executable from the webview.

fn package(os: &str, arch: &str, id: &str, version: &str) -> Option<String> {
    let edition = match id {
        "app.nkdb.desktop" => "NKDB",
        "app.nkdb.exam" => "NKDB-Exam",
        _ => return None,
    };
    match (os, arch) {
        ("windows", "x86_64") => Some(format!("{edition}-{version}-windows-x64-setup.exe")),
        ("macos", "x86_64" | "aarch64") => Some(format!("NKDB-{version}-macOS-Universal.zip")),
        _ => None,
    }
}

fn asset(app: &tauri::AppHandle, version: &str) -> Option<String> {
    package(
        std::env::consts::OS,
        std::env::consts::ARCH,
        &app.config().identifier,
        version,
    )
}

#[tauri::command]
pub fn desktop_update_info(app: tauri::AppHandle) -> Option<(String, String)> {
    if !app.package_info().version.pre.is_empty() {return None;}
    Some((
        app.package_info().version.to_string(),
        asset(&app, "{version}")?,
    ))
}

fn stable_version(value: &str) -> Option<(u64, u64, u64)> {
    let mut parts = value.split('.');
    let mut number = || {
        let part = parts.next()?;
        if part.len() > 9
            || (part.starts_with('0') && part.len() > 1)
            || !part.bytes().all(|c| c.is_ascii_digit())
        {
            return None;
        }
        part.parse::<u64>().ok()
    };
    let version = (number()?, number()?, number()?);
    parts.next().is_none().then_some(version)
}

#[tauri::command]
pub fn desktop_open_update(app: tauri::AppHandle, version: String) -> Result<(), ()> {
    if !app.package_info().version.pre.is_empty() {return Err(());}
    let next = stable_version(&version).ok_or(())?;
    let installed = &app.package_info().version;
    let current = (installed.major, installed.minor, installed.patch);
    if next < current || (next == current && installed.pre.is_empty()) {
        return Err(());
    }
    let name = asset(&app, &version).ok_or(())?;
    let url = format!("https://github.com/NyxKy-N/NKDB/releases/download/v{version}/{name}");
    open_in_browser(url)
}

#[cfg(any(windows, target_os = "macos"))]
pub(crate) fn open_in_browser(url: String) -> Result<(), ()> {
    #[cfg(windows)]
    let opener =
        std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or(())?).join("explorer.exe");
    #[cfg(target_os = "macos")]
    let opener = "/usr/bin/open";
    let mut child = std::process::Command::new(opener)
        .arg(url)
        .spawn()
        .map_err(|_| ())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(not(any(windows, target_os = "macos")))]
pub(crate) fn open_in_browser(_: String) -> Result<(), ()> {
    Err(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_desktop_packages() {
        let normal = "app.nkdb.desktop";
        let exam = "app.nkdb.exam";
        assert_eq!(
            package("windows", "x86_64", normal, "4.1.0").unwrap(),
            "NKDB-4.1.0-windows-x64-setup.exe"
        );
        assert_eq!(
            package("windows", "x86_64", exam, "4.1.0").unwrap(),
            "NKDB-Exam-4.1.0-windows-x64-setup.exe"
        );
        for arch in ["x86_64", "aarch64"] {
            for id in [normal, exam] {
                assert_eq!(
                    package("macos", arch, id, "4.1.0").unwrap(),
                    "NKDB-4.1.0-macOS-Universal.zip"
                );
            }
        }
        assert!(package("windows", "aarch64", exam, "4.1.0").is_none());
        assert!(package("macos", "x86_64", "unknown", "4.1.0").is_none());
    }

    #[test]
    fn only_numeric_stable_updates() {
        assert_eq!(stable_version("4.10.2"), Some((4, 10, 2)));
        for invalid in [
            "4.1.2/../x",
            "4.1.2?a",
            "4.1",
            "4.0.2-rc.0",
            "4.1.2.3",
            "4.01.2",
            "4.1.2\n",
            "4.1.+2",
            "4.1.1000000000",
        ] {
            assert!(stable_version(invalid).is_none());
        }
    }
}
