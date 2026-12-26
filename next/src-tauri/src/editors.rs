use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

fn destination(project: &str, tool: &str) -> Result<String, String> {
    if !matches!(tool, "er" | "noer" | "translater" | "ra")
        || project.is_empty()
        || project.len() > 512
        || project.chars().any(char::is_control)
    {
        return Err("Invalid editor".into());
    }
    let mut url = tauri::Url::parse("https://localhost/index.html").unwrap();
    url.query_pairs_mut().append_pair("project", project);
    url.set_fragment(Some(&format!("/tools/{tool}")));
    Ok(url.as_str()["https://localhost/".len()..].to_owned())
}

// Create WebView2 outside the synchronous IPC callback on Windows.
#[tauri::command]
pub async fn open_editor_window(
    app: tauri::AppHandle,
    project: String,
    tool: String,
) -> Result<(), String> {
    static NEXT: AtomicUsize = AtomicUsize::new(1);
    let path = destination(&project, &tool)?;
    if app
        .webview_windows()
        .keys()
        .filter(|label| label.starts_with("editor-"))
        .count()
        >= 12
    {
        return Err("Editor window limit reached".into());
    }
    let label = format!("editor-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    WebviewWindowBuilder::new(&app, label, WebviewUrl::App(path.into()))
        .title("NKDB")
        .inner_size(1340., 850.)
        .build()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[test]
fn editor_routes() {
    for tool in ["er", "noer", "translater", "ra"] {
        assert_eq!(
            destination("a&b#c", tool).unwrap(),
            format!("index.html?project=a%26b%23c#/tools/{tool}")
        );
    }
    assert!(destination("", "er").is_err());
    assert!(destination("local", "../account").is_err());
}
