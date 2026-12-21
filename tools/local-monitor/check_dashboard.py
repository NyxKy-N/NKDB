"""Read-only dashboard acceptance against a running loopback service and its real test ledger."""
import json
import os
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright

URL = "http://127.0.0.1:4176/"
ROOT = Path(os.environ.get("TEMP", "/tmp")) / "nk4-rc28"


def run():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1440, "height": 960}, color_scheme="light",
                                service_workers="block")
        page.set_default_timeout(12000)
        errors, frames = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        cdp = page.context.new_cdp_session(page)
        cdp.send("Network.enable")
        cdp.on("Network.eventSourceMessageReceived", lambda event: frames.append(json.loads(event["data"])))
        with page.expect_response(URL + "events") as stream:
            page.goto(URL, wait_until="domcontentloaded")
        assert stream.value.headers["content-type"].startswith("text/event-stream")
        clock = page.locator("#clock")
        expect(clock).to_contain_text("已连接", timeout=12000)
        expect(page.locator("#canvas article")).to_have_count(12)
        if frames and frames[0].get('suite'):
            suite=frames[0]['suite']
            expect(page.locator('#proofSource')).to_contain_text('suite'+suite['id'])
            expect(page.locator('#devTasks details').first).to_be_visible()
            assert len(suite['rows'])>0
        expect(page.locator("#net article")).to_have_count(6)
        expect(page.locator("#team article").first).to_be_visible()
        # Verify a real completed regression entry and its state, independent of dashboard counters.
        passed = [row.split()[0] for row in (ROOT / "regression.txt").read_text().splitlines()
                  if row.endswith(" 0")]
        assert passed, "No successful run recorded in the local test ledger"
        # Regression history belongs to the full plan, outside the active session.
        page.locator("#session").select_option("all")
        key = passed[0]
        page.locator("#filter").fill(key)
        expect(page.locator("#jobs")).to_contain_text(key)
        expect(page.locator("#jobs")).to_contain_text("已通过")
        page.locator("#filter").fill("__no_such_test__")
        expect(page.locator("#jobs .line")).to_have_count(0)
        page.locator("#filter").fill("")
        expect(page.locator("#jobs .line").first).to_be_visible()
        agent = next(f.stem for f in (ROOT / "activity").glob("*.jsonl") if f.stat().st_size)
        page.locator("#find").fill(agent)
        expect(page.locator("#history")).to_contain_text(agent, timeout=12000)
        page.locator("#find").fill("__no_such_event__")
        expect(page.locator("#history .line")).to_have_count(0)
        page.locator("#find").fill("")
        expect(page.locator("#history .line").first).to_be_visible()
        trends = page.locator("details:has(#trends)")
        if not trends.evaluate("d=>d.open"):
            trends.locator("summary").click()
        expect(page.locator("#trends")).to_be_visible()
        page.locator("#theme").click()
        assert page.evaluate("document.body.classList.contains('dark')")
        page.locator("#pause").click()
        expect(clock).to_have_text("已暂停")
        before = page.locator("#overview").inner_text()
        count = len(frames)
        # Observe delivery independently via CDP while the UI must remain frozen.
        for _ in range(120):
            if len(frames) > count and any("clock" in p for p in frames[count:]):
                break
            page.wait_for_timeout(100)
        assert any("clock" in p and "reg" not in p for p in frames[count:]), "No incremental SSE tick"
        assert before == page.locator("#overview").inner_text()
        expect(clock).to_have_text("已暂停")
        page.locator("#pause").click()
        expect(clock).to_contain_text("已连接", timeout=12000)
        expect(page.locator("#trends")).to_be_visible()
        trends.locator("summary").click()
        expect(page.locator("#trends")).to_be_hidden()
        page.set_viewport_size({"width": 390, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), "Mobile overflow"
        link = page.locator("#changes a").first
        expect(link).to_be_visible()
        link.click()
        page.wait_for_url(URL+"code#*")
        path = unquote(urlsplit(page.url).fragment)
        assert path and (Path(__file__).resolve().parents[2] / path).is_file()
        expect(page.locator("#title")).to_have_text(path, timeout=12000)
        expect(page.locator("#lines .hunk").first).to_be_visible()
        assert not errors, errors
        browser.close()
        print("PASS real SSE deltas, ledger, team events, filters, pause, disclosure, dark theme, mobile, code link")


if __name__ == "__main__":
    run()
