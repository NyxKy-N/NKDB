mod geometry;
mod storage;
mod workspace;
mod electron;
mod update;
#[cfg(nk_standard)]
mod device;
#[cfg(nk_standard)]
mod editors;
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    macro_rules! commands {
        ($($extra:path),*) => { tauri::generate_handler![
            $($extra,)*
            geometry::layout_batch,
            storage::store_project,
            storage::read_project,
            storage::list_projects,
            workspace::workspace_load,
            workspace::history::workspace_history_backups,
            workspace::history::workspace_history_backup,
            workspace::upgrade::workspace_snapshot_available,
            workspace::upgrade::workspace_recover_copy,
            electron::workspace_electron,
            update::desktop_update_info,
            update::desktop_open_update,
            workspace::workspace_patch,
            workspace::workspace_commit,
            workspace::verify_workspace_integrity
        ] };
    }
    #[cfg(nk_standard)]
    let builder=tauri::Builder::default().plugin(tauri_plugin_autostart::Builder::new().build()).invoke_handler(commands!(editors::open_editor_window,device::device_startup,device::device_lan,device::device_authorize,device::device_cancel_authorize,device::device_hide));
    #[cfg(not(nk_standard))]
    let builder=tauri::Builder::default().invoke_handler(commands!());
    builder
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            use tauri::Manager;
            // System Quit can arrive without a prior window close (notably
            // Command-Q). Route it through the same asynchronous save dialog.
            // Editors may outlive main. Each must run its own save guard.
            if let tauri::RunEvent::ExitRequested { code: None, api, .. } = event {
                for (label, window) in app.webview_windows() {
                    if label != "main" && !label.starts_with("editor-") { continue; }
                    api.prevent_exit();
                    let _ = window.close();
                }
            }
        });
}
