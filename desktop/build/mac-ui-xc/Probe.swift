import AppKit
import XCTest

// Test runner for already-open, unmodified NKDB application bundles. Limit all
// input and screenshots to that application's window in a disposable session.
final class Probe: XCTestCase {
    @MainActor
    func testInstalledWindow() throws {
        continueAfterFailure = false
        let path = try XCTUnwrap(ProcessInfo.processInfo.environment["NKDB_UI_DIR"])
        let dir = URL(fileURLWithPath:path, isDirectory:true)
        let session = try Data(contentsOf:dir.appendingPathComponent("session.json"))
        let setup = try XCTUnwrap(JSONSerialization.jsonObject(with:session) as? [String:Any])
        let target = try XCTUnwrap(setup["bundle"] as? String)
        let pid = try XCTUnwrap(setup["pid"] as? Int32)
        XCTAssertEqual(setup["environment"] as? String, "github-hosted")
        XCTAssertTrue(["app.nkdb.desktop","app.nkdb.exam"].contains(target))
        let process = try XCTUnwrap(NSRunningApplication(processIdentifier:pid))
        XCTAssertEqual(process.bundleIdentifier,target)
        XCTAssertEqual(NSRunningApplication.runningApplications(withBundleIdentifier:target).count,1)
        let app = XCUIApplication(bundleIdentifier:target)
        XCTAssertNotEqual(app.state,.notRunning)
        app.activate()
        XCTAssertTrue(app.wait(for:.runningForeground,timeout:15))
        let window = app.windows.firstMatch
        XCTAssertTrue(window.waitForExistence(timeout:15))
        XCTAssertTrue(window.frame.width >= 600 && window.frame.height >= 350)
        let before = window.screenshot()
        try before.pngRepresentation.write(to:dir.appendingPathComponent("initial.png"),options:.atomic)
        try window.debugDescription.write(to:dir.appendingPathComponent("window.txt"),atomically:true,encoding:.utf8)
        app.typeKey(.tab,modifierFlags:[])
        let after = window.screenshot()
        try after.pngRepresentation.write(to:dir.appendingPathComponent("tab.png"),options:.atomic)
        XCTAssertFalse(process.isTerminated)
        print("PASS native XCTest window, Tab key and screenshot",target,window.frame)
    }
}
