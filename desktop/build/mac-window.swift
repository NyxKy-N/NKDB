import CoreGraphics
import Foundation

// Read only the installed test process's visible window ID. Never capture the desktop.
guard CommandLine.arguments.count == 2, let pid = Int(CommandLine.arguments[1]) else { exit(2) }
for _ in 0..<50 {
    let list = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String:Any]] ?? []
    for item in list {
        guard item[kCGWindowOwnerPID as String] as? Int == pid,
              item[kCGWindowLayer as String] as? Int == 0,
              let bounds = item[kCGWindowBounds as String] as? [String:Any],
              let width = bounds["Width"] as? Double, width >= 600,
              let height = bounds["Height"] as? Double, height >= 350,
              let id = item[kCGWindowNumber as String] as? Int else { continue }
        print(id)
        exit(0)
    }
    Thread.sleep(forTimeInterval: 0.2)
}
exit(1)
