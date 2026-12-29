import AppKit
import WebKit

// Disposable hosted test account only. Use WebKit's own origin and storage
// implementation even when the previous app has not created a prefs row.
guard ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted",
      ["app.nkdb.desktop", "app.nkdb.exam"].contains(Bundle.main.bundleIdentifier ?? ""),
      CommandLine.arguments.count == 2, ["light", "dark"].contains(CommandLine.arguments[1])
else { exit(2) }

final class Fixture: NSObject, WKURLSchemeHandler, WKNavigationDelegate {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let data = Data("<!doctype html><title>Fixture</title>".utf8)
        let response = URLResponse(url: task.request.url!, mimeType: "text/html",
                                   expectedContentLength: data.count, textEncodingName: "utf-8")
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let dark = CommandLine.arguments[1] == "dark"
        let script = """
        (() => {
          const key='deepdb:2:prefs', v=JSON.stringify({auto:false,dark:\(dark)});
          localStorage.setItem(key,v);
          return localStorage.getItem(key)===v;
        })()
        """
        webView.evaluateJavaScript(script) { result, error in
            guard error == nil, result as? Bool == true else { exit(3) }
            DispatchQueue.main.asyncAfter(deadline: .now()+2) { NSApp.terminate(nil) }
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let fixture = Fixture()
let config = WKWebViewConfiguration()
config.setURLSchemeHandler(fixture, forURLScheme: "tauri")
let view = WKWebView(frame: NSRect(x:0,y:0,width:400,height:300), configuration: config)
view.navigationDelegate = fixture
view.load(URLRequest(url:URL(string:"tauri://localhost/")!))
app.run()
