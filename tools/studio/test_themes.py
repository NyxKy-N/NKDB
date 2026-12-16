import os
from pathlib import Path
from xml.etree import ElementTree

from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    errors = []
    for width, lang in [(1366, "it"), (390, "zh"), (1024, "en")]:
        p = b.new_page(
            viewport={"width": width, "height": 820}, service_workers="block"
        )
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script("localStorage.setItem('designerdb:v1:lang','" + lang + "')")
        p.goto(os.environ["TEST_URL"])
        p.wait_for_function("!!window.WS")
        for route in [
            "home",
            "about",
            "projects",
            "sql",
            "normalize",
            "documents",
            "learn",
            "report",
            "preferences",
            "er",
            "noer",
            "ra",
            "translater",
        ]:
            p.evaluate(
                "r=>location.hash=r",
                "#/"
                + (
                    route
                    if route == "about"
                    else ""
                    if route == "home"
                    else "tools/" + route
                ),
            )
            p.wait_for_function(
                "r=>document.body.dataset.route===r", arg=route, timeout=5000
            )
            p.wait_for_timeout(240)
            if route == "er":
                p.locator("[data-act=add-entity]").first.evaluate("b=>b.click()")
            for mode in ["light", "dark", "contrast", "darkContrast"]:
                p.evaluate(
                    """mode=>{WS.set('prefs',{dark:mode.startsWith('dark'),contrast:mode.toLowerCase().includes('contrast')});WS.prefs()}""",
                    mode,
                )
                p.wait_for_timeout(55)
                data = p.evaluate(
                    """()=>{const r=document.documentElement,s=getComputedStyle(r);return [r.dataset.theme,s.getPropertyValue('--surface').trim(),r.scrollWidth>innerWidth+2,getComputedStyle(document.body).filter]}"""
                )
                assert (
                    data[1]
                    == {
                        "light": "#f7f8fa",
                        "dark": "#16171e",
                        "contrast": "#fff",
                        "darkContrast": "#000",
                    }[mode]
                ), data
                if width == 1366 and route == "er":
                    p.evaluate("window.showSaveFilePicker=undefined")
                    for kind in ["svg", "png"]:
                        with p.expect_download(timeout=7000) as pending:
                            p.locator("[data-act=export-" + kind + "]").first.evaluate(
                                "b=>b.click()"
                            )
                        raw = Path(pending.value.path()).read_bytes()
                        if kind == "svg":
                            assert ElementTree.fromstring(raw).tag.endswith("svg")
                            assert b"var(--" not in raw
                        else:
                            assert raw.startswith(b"\x89PNG") and len(raw) > 500
                if width == 1366 and route == "report":
                    assert p.pdf().startswith(b"%PDF")
                if data[2]:
                    errors.append((width, route, mode, "overflow"))
                assert data[3] == "none"
                if (
                    width == 1366
                    and route in ["home", "er", "translater", "projects", "sql"]
                    and mode in ["light", "dark"]
                ):
                    p.screenshot(
                        path="desktop/dist/theme-" + route + "-" + mode + ".png",
                        timeout=8000,
                    )
            print(width, route)
        p.close()
    assert not errors, errors[:8]
    print("PASS themes")
    b.close()
