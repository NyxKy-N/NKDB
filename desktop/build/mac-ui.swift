// Native, process-scoped UI checks for disposable NKDB macOS runners only.
import AppKit
import ApplicationServices
import Vision

func fail(_ reason: String) -> Never {
    FileHandle.standardError.write(Data((reason + "\n").utf8))
    exit(1)
}

func emit(_ object: Any) -> Never {
    guard let data = try? JSONSerialization.data(withJSONObject: object) else { fail("Invalid result") }
    FileHandle.standardOutput.write(data)
    exit(0)
}

let args = Array(CommandLine.arguments.dropFirst())
guard ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted",
      args.count >= 2, let pid = Int32(args[0]), pid > 1
else { fail("Requires a disposable runner and a valid PID") }

// The executable has a PID before Launch Services registers the application.
// Retry only a missing/incomplete registration. Reject any other application.
guard let app = NSRunningApplication(processIdentifier:pid),
      let identifier = app.bundleIdentifier, let bundle = app.bundleURL
else { fail("Waiting for installed window: Launch Services has no registered app yet") }
guard ["app.nkdb.desktop","app.nkdb.exam"].contains(identifier),
      ["NKDB.app", "NKDB Exam.app"].contains(bundle.lastPathComponent)
else { fail("Unexpected bundle for the target PID") }

let command = args[1]
let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String:Any]] ?? []
guard let window = windows.first(where: { item in
    guard item[kCGWindowOwnerPID as String] as? Int == Int(pid),
          item[kCGWindowLayer as String] as? Int == 0,
          let box = item[kCGWindowBounds as String] as? [String:Any],
          let w = box["Width"] as? Double, w >= 600,
          let h = box["Height"] as? Double, h >= 350 else { return false }
    return true
}), let wid = window[kCGWindowNumber as String] as? Int,
    let box = window[kCGWindowBounds as String] as? [String:Any],
    let ox = box["X"] as? Double, let oy = box["Y"] as? Double,
    let width = box["Width"] as? Double, let height = box["Height"] as? Double
else { fail("Waiting for installed window") }

let trusted = AXIsProcessTrusted()
let canPost = CGPreflightPostEventAccess()
if command == "probe" {
    emit(["id":wid,"x":ox,"y":oy,"width":width,"height":height,
          "ax":trusted,"events":canPost,"active":app.isActive] as [String:Any])
}

func field(_ node: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(node, name as CFString, &value) == .success else { return nil }
    return value
}
func stringField(_ node: AXUIElement, _ name: String) -> String {
    (field(node,name) as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
}
var rows = [[String:Any]]()
var visited = 0
func collect(_ node: AXUIElement, _ depth: Int) {
    guard depth < 60 && visited < 3000 else { return }
    visited += 1
    let role = stringField(node, "AXRole")
    if role == "AXMenuBar" || role == "AXSecureTextField" { return }
    let label = ["AXTitle","AXDescription","AXValue","AXHelp"].lazy.map { stringField(node,$0) }.first { !$0.isEmpty }
    if let label = label,
       let location = field(node,"AXPosition"), CFGetTypeID(location) == AXValueGetTypeID(),
       let size = field(node,"AXSize"), CFGetTypeID(size) == AXValueGetTypeID() {
        var p = CGPoint.zero
        var s = CGSize.zero
        if AXValueGetValue(location as! AXValue,.cgPoint,&p),
           AXValueGetValue(size as! AXValue,.cgSize,&s),
           s.width > 0, s.height > 0 {
            let x = p.x + s.width / 2 - ox
            let y = p.y + s.height / 2 - oy
            if x >= 0 && y >= 0 && x < width && y < height {
                rows.append(["text":String(label.prefix(250)),"role":role,"x":x,"y":y,"w":s.width,"h":s.height])
            }
        }
    }
    for child in field(node,"AXChildren") as? [AXUIElement] ?? [] { collect(child,depth+1) }
}
if command == "tree" {
    guard trusted else { emit(rows) }
    let target = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(target, 1)
    for node in field(target,"AXWindows") as? [AXUIElement] ?? [] { collect(node,0) }
    emit(rows)
}
if command == "ocr" {
    let recognizer = VNRecognizeTextRequest()
    recognizer.recognitionLevel = .accurate
    recognizer.usesLanguageCorrection = false
    recognizer.recognitionLanguages = ["en-US", "zh-Hans", "it-IT"]
    do {
        let data = FileHandle.standardInput.readDataToEndOfFile()
        try VNImageRequestHandler(data:data,options:[:]).perform([recognizer])
        for observation in recognizer.results ?? [] {
            guard let candidate = observation.topCandidates(1).first else { continue }
            let r = observation.boundingBox
            rows.append(["text":candidate.string,"role":"OCR","x":r.midX * width,
                         "y":(1-r.midY) * height,"w":r.width * width,"h":r.height * height])
        }
    } catch { fail("Vision could not read the test window") }
    emit(rows)
}

guard canPost else { fail("Runner has no event-posting access") }
if !app.isActive {
    app.activate(options:[])
    for _ in 0..<20 {
        if app.isActive { break }
        Thread.sleep(forTimeInterval:0.05)
    }
}
guard app.isActive else { fail("Installed NKDB window is not active") }
func send(_ event: CGEvent?) {
    guard let event = event, !app.isTerminated else { fail("Event delivery failed") }
    // postToPid can deliver shortcuts but leaves pointer routing to an
    // unspecified AppKit window. Let the active test window hit-test them.
    if [.leftMouseDown,.leftMouseDragged,.leftMouseUp,.mouseMoved,.scrollWheel].contains(event.type) {
        guard app.isActive, NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
            fail("Target lost focus")
        }
        event.post(tap:.cghidEventTap)
    } else {
        event.postToPid(pid)
    }
    Thread.sleep(forTimeInterval:0.012)
}
func point(_ i: Int) -> CGPoint {
    guard args.count > i+1, let x = Double(args[i]), let y = Double(args[i+1]),
          x >= 0, y >= 0, x < width, y < height else { fail("Point outside app") }
    return CGPoint(x:ox+x, y:oy+y)
}
func mouse(_ kind: CGEventType, _ at: CGPoint, _ count: Int64 = 1) {
    let event = CGEvent(mouseEventSource:nil, mouseType:kind,mouseCursorPosition:at,mouseButton:.left)
    event?.setIntegerValueField(.mouseEventClickState,value:count)
    send(event)
}
switch command {
case "scroll":
    let p = point(2)
    guard args.count == 5, let delta = Int32(args[4]), delta >= -1000 && delta <= 1000 else { fail("Bad scroll") }
    mouse(.mouseMoved,p)
    let wheel = CGEvent(scrollWheelEvent2Source:nil,units:.pixel,wheelCount:1,wheel1:delta,wheel2:0,wheel3:0)
    wheel?.location=p
    send(wheel)
case "click":
    guard args.count == 5, let count = Int64(args[4]), (1...3).contains(count) else { fail("Bad click count") }
    let p = point(2)
    mouse(.mouseMoved,p)
    for i in 1...count { mouse(.leftMouseDown,p,i); mouse(.leftMouseUp,p,i) }
case "drag":
    let from = point(2), to = point(4)
    mouse(.mouseMoved,from)
    mouse(.leftMouseDown,from)
    for i in 1...20 {
        let t = CGFloat(i) / 20
        mouse(.leftMouseDragged,CGPoint(x:from.x + (to.x-from.x)*t,y:from.y + (to.y-from.y)*t))
    }
    mouse(.leftMouseUp,to)
case "key":
    guard args.count == 3 else { fail("Bad shortcut") }
    let keys: [String:CGKeyCode] = [
        "a":0,"s":1,"d":2,"f":3,"h":4,"g":5,"z":6,"x":7,"c":8,"v":9,"b":11,"q":12,"w":13,
        "e":14,"r":15,"y":16,"t":17,"1":18,"2":19,"3":20,"4":21,"6":22,"5":23,"=":24,"9":25,
        "7":26,"-":27,"8":28,"0":29,"o":31,"u":32,"i":34,"p":35,"enter":36,"return":36,"l":37,
        "j":38,"k":40,"n":45,"m":46,"tab":48,"space":49,"backspace":51,"escape":53,"esc":53,
        "home":115,"end":119,"delete":117,"left":123,"right":124,"down":125,"up":126]
    let chord = args[2].lowercased().split(separator:"+").map(String.init)
    guard let last = chord.last, let code = keys[last] else { fail("Unknown key") }
    var flags:CGEventFlags = []
    for modifier in chord.dropLast() {
        switch modifier {
        case "cmd","meta","command": flags.insert(.maskCommand)
        case "shift": flags.insert(.maskShift)
        case "ctrl","control": flags.insert(.maskControl)
        case "alt","option": flags.insert(.maskAlternate)
        default: fail("Unknown modifier")
        }
    }
    for down in [true,false] {
        let event = CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:down)
        event?.flags = flags
        send(event)
    }
case "type":
    guard args.count == 3 else { fail("Bad text") }
    for character in args[2] {
        let units = Array(String(character).utf16)
        for down in [true,false] {
            let event = CGEvent(keyboardEventSource:nil,virtualKey:0,keyDown:down)
            event?.keyboardSetUnicodeString(stringLength:units.count,unicodeString:units)
            send(event)
        }
    }
default: fail("Unsupported UI operation")
}
emit(["ok":true])
