"""From repo root: python docker/test-browser.py (Playwright and Chrome)."""
import json
import subprocess
from playwright.sync_api import sync_playwright

with subprocess.Popen(
    ["node", "docker/test-webdav.cjs", "--browser"],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
) as server:
    try:
        config = json.loads(server.stdout.readline())
        url = config["base"].replace("127.0.0.1", "nkdb.test")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", args=[
                "--host-resolver-rules=MAP nkdb.test 127.0.0.1", "--no-proxy-server",
            ])
            for action in ["push", "pull"]:
                page = browser.new_page()
                page.set_default_timeout(10000)
                page.goto(url + "/#/tools/projects")
                assert not page.evaluate("isSecureContext")
                page.wait_for_selector("#token", state="attached")
                page.locator("#token").evaluate("e => e.closest('details').open = true")
                page.fill("#token", config["token"])
                if action == "push":
                    page.fill("#room", "office")
                else:
                    page.click('[data-do="davList"]')
                    page.select_option("#davFiles", "office")
                    assert page.input_value("#room") == "office"
                with page.expect_response(url + "/api/projects/office") as response:
                    page.click('[data-do="' + action + '"]')
                assert response.value.ok, response.value.status
                if action == "pull":
                    page.wait_for_function("JSON.parse(localStorage.getItem('deepdb:2:projects') || '[]').length > 1")
                page.close()
            browser.close()
            print("PASS two HTTP browser profiles, upload, list and download")
    finally:
        if server.poll() is None:
            server.stdin.write("done\n")
            server.stdin.close()
        assert server.wait(timeout=10) == 0
