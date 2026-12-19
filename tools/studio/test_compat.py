"""Verify an original 2.3.4 draft survives a source upgrade. Only synthetic data."""

import os
import subprocess

from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    p = b.new_page(service_workers="block", viewport={"width": 1480, "height": 920})
    p.set_default_timeout(12000)
    errors = []
    p.on("pageerror", lambda e: errors.append(e.name))

    def baseline(route):
        filename = route.request.url.split("/")[-1]
        if filename in [
            "er.js",
            "board.js",
            "live.js",
            "core.js",
            "workspace.js",
            "app.js",
        ]:
            route.fulfill(
                body=subprocess.check_output(
                    ["git", "show", "v2.3.4:assets/js/" + filename]
                ),
                content_type="application/javascript",
            )
        else:
            route.continue_()

    # 2.3.4 loads board.js in its HTML. The current router loads it on demand.
    p.route(os.environ["TEST_URL"], lambda route: route.fulfill(
        body=subprocess.check_output(["git","show","v2.3.4:index.html"]),
        content_type="text/html; charset=utf-8"), times=2)
    p.route("**/assets/js/*", baseline)
    p.goto(os.environ["TEST_URL"] + "#/tools/er")
    for action in ["add-entity", "add-attr-sel", "add-child", "sel-child"]:
        p.locator("[data-act=" + action + "]:visible").first.click()
        p.wait_for_timeout(240)
    p.locator("[data-act=attr-card]").select_option("multi1")
    p.wait_for_timeout(900)
    old = p.evaluate("WS.pack()")
    assert (
        old["format"] == "deepDB/2"
        and old["data"]["er"]["model"]["entities"][0]["attributes"][0]["children"][0][
            "multi"
        ]
    )
    # Compare both loaders after normalization, including optional defaults.
    p.reload()
    p.wait_for_selector("[data-edit-name]")
    p.wait_for_timeout(800)
    canonical = p.evaluate("WS.pack()")
    p.unroute("**/assets/js/*")
    p.reload()
    p.wait_for_selector("[data-edit-name]")
    p.wait_for_timeout(800)
    new = p.evaluate("WS.pack()")
    assert new["format"] == old["format"]
    assert new["data"]["er"]["model"] == canonical["data"]["er"]["model"]

    def preserved(a, b):
        if isinstance(a, dict):
            return all(k in b and preserved(v, b[k]) for k, v in a.items())
        if isinstance(a, list):
            return len(a) == len(b) and all(
                preserved(x, y) for x, y in zip(a, b, strict=True)
            )
        return a == b

    assert preserved(old["data"]["er"]["model"], new["data"]["er"]["model"])
    assert not errors, errors
    print("PASS 2.3.4 draft including nested attribute and cardinality")
    b.close()
