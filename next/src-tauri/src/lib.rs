mod storage;
mod workspace;
mod electron;
mod update;
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            storage::store_project,
            storage::read_project,
            storage::list_projects,
            workspace::workspace_load,
            electron::workspace_electron,
            update::desktop_update_info,
            update::desktop_open_update,
            workspace::workspace_patch,
            workspace::workspace_commit
        ])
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
            // After destroy there is no main window and exit proceeds normally.
            if let tauri::RunEvent::ExitRequested { code: None, api, .. } = event {
                if let Some(window) = app.get_webview_window("main") {
                    api.prevent_exit();
                    let _ = window.close();
                }
            }
        });
}
