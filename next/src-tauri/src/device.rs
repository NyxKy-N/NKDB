use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager,
};

#[tauri::command]
pub fn device_startup(app: AppHandle, enabled: Option<bool>) -> Result<bool, ()> {
    use tauri_plugin_autostart::ManagerExt;
    if app.config().identifier != "app.nkdb.desktop" {
        return Err(());
    }
    let startup = app.autolaunch();
    match enabled {
        Some(true) => startup.enable().map_err(|_| ())?,
        Some(false) => startup.disable().map_err(|_| ())?,
        None => {}
    }
    startup.is_enabled().map_err(|_| ())
}

#[tauri::command]
pub async fn device_authorize(app: AppHandle, url: String) -> Result<String, ()> {
    if app.config().identifier != "app.nkdb.desktop"
        || url.len() > 4096
        || url.contains(['"', '\n', '\r', '\\'])
    {
        return Err(());
    }
    let parsed = tauri::Url::parse(&url).map_err(|_| ())?;
    if parsed.scheme() != "https"
        || parsed.port().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err(());
    }
    let callback = match (parsed.host_str(), parsed.path()) {
        (Some("accounts.google.com"), "/o/oauth2/v2/auth")
        | (Some("github.com"), "/login/oauth/authorize") => {
            parsed.query_pairs().any(|(key, value)| {
                key == "redirect_uri"
                    && value == "https://vuzfmahubiktqyuswhvu.supabase.co/auth/v1/callback"
            })
        }
        (Some("vuzfmahubiktqyuswhvu.supabase.co"), "/auth/v1/authorize") => {
            if !parsed
                .query_pairs()
                .any(|(k, v)| k == "redirect_to" && v == "http://127.0.0.1:47831/auth/callback")
            {
                return Err(());
            }
            true
        }
        _ => return Err(()),
    };
    if !callback {
        crate::update::open_in_browser(parsed.into())?;
        return Ok(String::new());
    }
    let generation = CALLBACK.fetch_add(1, Ordering::SeqCst) + 1;
    let listener = tauri::async_runtime::spawn_blocking(move || {
        for _ in 0..8 {
            if CALLBACK.load(Ordering::SeqCst) != generation {
                return Err(());
            }
            if let Ok(socket) = std::net::TcpListener::bind("127.0.0.1:47831") {
                return Ok(socket);
            }
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        Err(())
    })
    .await
    .map_err(|_| ())??;
    listener.set_nonblocking(true).map_err(|_| ())?;
    crate::update::open_in_browser(parsed.into())?;
    let result =
        tauri::async_runtime::spawn_blocking(move || receive_callback(listener, generation))
            .await
            .map_err(|_| ())?;
    if CALLBACK.load(Ordering::SeqCst) == generation {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
        }
    }
    result
}

use std::sync::atomic::{AtomicUsize, Ordering};
static CALLBACK: AtomicUsize = AtomicUsize::new(0);
#[tauri::command]
pub fn device_cancel_authorize() {
    CALLBACK.fetch_add(1, Ordering::SeqCst);
}

#[tauri::command]
pub fn device_hide(app: AppHandle, lang: String) -> Result<(), ()> {
    if app.config().identifier != "app.nkdb.desktop" {
        return Err(());
    }
    if app.tray_by_id("device").is_none() {
        let labels = match lang.as_str() {
            "it" => ["Apri NKDB", "Sospendi sincronizzazione", "Esci"],
            "zh" => ["打开 NKDB", "暂停同步", "完全退出"],
            _ => ["Open NKDB", "Pause sync", "Quit"],
        };
        let item = |id: &str, name: &str| {
            MenuItem::with_id(&app, id, name, true, None::<&str>).map_err(|_| ())
        };
        let open = item("nk-show", labels[0])?;
        let pause = item("nk-pause", labels[1])?;
        let quit = item("nk-quit", labels[2])?;
        let menu = Menu::with_items(&app, &[&open, &pause, &quit]).map_err(|_| ())?;
        TrayIconBuilder::with_id("device")
            .tooltip("NKDB")
            .icon(app.default_window_icon().ok_or(())?.clone())
            .menu(&menu)
            .on_menu_event(|app, event| {
                if let Some(win) = app.get_webview_window("main") {
                    match event.id().as_ref() {
                        "nk-show" => {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                        "nk-pause" => {
                            let _ = win.eval("dispatchEvent(new Event('nkdb-device-pause'))");
                        }
                        "nk-quit" => {
                            let _ = win.show();
                            let _ = win.eval("window.nkBackground=false");
                            let _ = win.close();
                        }
                        _ => {}
                    }
                }
            })
            .build(&app)
            .map_err(|_| ())?;
    }
    app.get_webview_window("main")
        .ok_or(())?
        .hide()
        .map_err(|_| ())
}

use std::{
    net::{Ipv4Addr, UdpSocket},
    sync::Mutex,
};
static LAN: Mutex<Option<UdpSocket>> = Mutex::new(None);
const GROUP: Ipv4Addr = Ipv4Addr::new(239, 255, 78, 75);
const PORT: u16 = 47582;

fn discovery(packet: &str) -> std::io::Result<Vec<String>> {
    let mut slot = LAN.lock().map_err(|_| std::io::Error::other("lock"))?;
    if packet == "stop" {
        *slot = None;
        return Ok(vec![]);
    }
    if packet.len() > 16384
        || !packet
            .bytes()
            .all(|v| v.is_ascii_alphanumeric() || v == b'_' || v == b'-')
    {
        return Err(std::io::Error::other("invalid envelope"));
    }
    if slot.is_none() {
        let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, PORT))?;
        socket.set_nonblocking(true)?;
        socket.set_multicast_ttl_v4(1)?;
        socket.join_multicast_v4(&GROUP, &Ipv4Addr::UNSPECIFIED)?;
        *slot = Some(socket);
    }
    let socket = slot.as_ref().unwrap();
    if !packet.is_empty() {
        socket.send_to(packet.as_bytes(), (GROUP, PORT))?;
        return Ok(vec![]);
    }
    let mut out = vec![];
    let mut buf = [0; 16385];
    for _ in 0..32 {
        match socket.recv(&mut buf) {
            Ok(n) if (38..=16384).contains(&n) => {
                if let Ok(s) = std::str::from_utf8(&buf[..n]) {
                    out.push(s.to_string())
                }
            }
            Ok(_) => continue,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => break,
            Err(e) => return Err(e),
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn device_lan(app: AppHandle, packet: String) -> Result<Vec<String>, ()> {
    if app.config().identifier != "app.nkdb.desktop" {
        return Err(());
    }
    discovery(&packet).map_err(|_| ())
}
#[test]
fn discovery_bounds() {
    assert!(discovery(&"a".repeat(16385)).is_err());
    assert!(discovery("bad data!").is_err());
    assert!(discovery("stop").unwrap().is_empty());
}

// Bind before opening the browser. The PKCE verifier never leaves the app.
fn receive_callback(listener: std::net::TcpListener, generation: usize) -> Result<String, ()> {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::time::{Duration, Instant};
    let deadline = Instant::now() + Duration::from_secs(300);
    while Instant::now() < deadline && CALLBACK.load(Ordering::SeqCst) == generation {
        let (mut stream, _) = match listener.accept() {
            Ok(pair) => pair,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(125));
                continue;
            }
            Err(_) => return Err(()),
        };
        stream
            .set_read_timeout(Some(Duration::from_secs(2)))
            .map_err(|_| ())?;
        let mut lines = BufReader::new((&stream).take(8192)).lines();
        let Some(Ok(line)) = lines.next() else {
            continue;
        };
        let Some(path) = line
            .strip_prefix("GET ")
            .and_then(|v| v.split_once(' ').map(|x| x.0))
        else {
            continue;
        };
        if !path.starts_with("/auth/callback?")
            || !lines
                .map_while(Result::ok)
                .take_while(|l| !l.is_empty())
                .any(|l| l.eq_ignore_ascii_case("host: 127.0.0.1:47831"))
        {
            continue;
        }
        let url = tauri::Url::parse(&format!("http://127.0.0.1:47831{path}")).map_err(|_| ())?;
        let codes: Vec<_> = url.query_pairs().filter(|(k, _)| k == "code").collect();
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n<script>history.replaceState(null,'','/');window.close()</script>NKDB | Return to the app / Torna all'app / NKDB");
        if codes.len() != 1 || codes[0].1.is_empty() || codes[0].1.len() > 2048 {
            return Err(());
        }
        return Ok(codes[0].1.to_string());
    }
    Err(())
}
