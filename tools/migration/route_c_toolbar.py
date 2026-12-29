"""Check the real landing portal and Projects toolbar in disposable desktop profiles."""
import argparse
import json
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[2]
CASES = [(390, 844, "en"), (527, 1224, "it"), (1440, 900, "en")]
CONTROLS = ".nk-project-actions button,.nk-project-actions .nk-export > summary"
MEASURE = """selector => {
    const toolbar = document.querySelector('.nk-project-actions')
    const controls = [...document.querySelectorAll(selector)]
    const items = controls.map(b => {
        const s = getComputedStyle(b)
        const isMenuItem = !!b.closest('.nk-export-options')
        const anchor = b.matches('summary') ? b.parentElement : b
        const ink = b.querySelector('[data-nk-ink]') || b
        const range = document.createRange()
        range.selectNodeContents(ink)
        const lines = new Set([...range.getClientRects()].filter(r=>r.width).map(r=>r.top)).size
        return {key:b.dataset.do || 'summary', text:b.textContent, isMenuItem,
            width:b.offsetWidth, height:b.offsetHeight, font:s.font, size:s.fontSize,
            weight:s.fontWeight, lineHeight:s.lineHeight, padding:s.padding, radius:s.borderRadius,
            display:s.display, top:anchor.offsetTop, left:anchor.offsetLeft,
            overflowX:b.scrollWidth-b.clientWidth, overflowY:b.scrollHeight-b.clientHeight, lines}
    })
    const rows = [...new Set(items.filter(b=>!b.isMenuItem).map(b=>b.top))].sort((a,b)=>a-b)
    return {items, rows, wrap:getComputedStyle(toolbar).flexWrap,
        overflowX:toolbar.scrollWidth-toolbar.clientWidth,
        pageOverflow:document.documentElement.scrollWidth-innerWidth}
}"""
HITS = """selector => [...document.querySelectorAll(selector)].map(b => {
    const r = b.getBoundingClientRect()
    const points = [[.5,.5],[.15,.5],[.85,.5],[.5,.15],[.5,.85]]
    const hits = points.map(([x,y])=>b.contains(document.elementFromPoint(
        r.left+r.width*x, r.top+r.height*y)))
    return {key:b.dataset.do || 'summary', left:r.left, top:r.top, width:r.width, height:r.height,
        right:r.right, bottom:r.bottom, hits}
})"""


class Fixture(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def settle(page):
    page.evaluate("document.fonts.ready")
    page.wait_for_function("""() => !document.getAnimations().some(a=>
        a.playState==='running' && a.effect?.target?.closest?.('.nk-project-actions')
        && Number.isFinite(a.effect.getComputedTiming().endTime))""")


def check_layout(metrics, width):
    items = metrics["items"]
    top = [b for b in items if not b["isMenuItem"]]
    primary = [b for b in items if not b["isMenuItem"] or b["key"] == "erReport"]
    assert {"new", "models", "templates", "summary"} <= {b["key"] for b in top}
    assert len({b["key"] for b in items}) == len(items)
    assert next(b for b in items if b["key"] == "erReport")["isMenuItem"] == (width <= 600)
    assert len({(b["height"], b["font"], b["size"], b["weight"], b["lineHeight"],
                 b["padding"]) for b in primary}) == 1, primary
    assert all(b["height"] >= (44 if width <= 600 else 36) for b in primary), primary
    assert all(b["width"] > 0 and b["lines"] and b["overflowX"] <= 0 and b["overflowY"] <= 0
               for b in top), top
    assert metrics["wrap"] == "wrap" and metrics["rows"]
    assert metrics["overflowX"] <= 0 and metrics["pageOverflow"] <= 0, metrics


def check_hits(hits, width, height):
    assert hits
    for i, a in enumerate(hits):
        assert all(a["hits"]), a
        assert a["left"] >= 0 and a["right"] <= width and a["top"] >= 0 and a["bottom"] <= height, a
        assert min(a["height"], a["width"]) >= (44 if width <= 600 else 36), a
        for b in hits[:i]:
            assert (a["right"] <= b["left"] or b["right"] <= a["left"] or
                    a["bottom"] <= b["top"] or b["bottom"] <= a["top"]), (a, b)


def inspect(browser, base, out, case, row):
    width, height, lang = case
    context = browser.new_context(viewport={"width":width, "height":height},
                                  service_workers="block", locale=lang)
    page = context.new_page()
    page.set_default_timeout(15000)
    errors = row["errors"] = []
    def route(request):
        if request.request.url.startswith(base):
            request.continue_()
        else:
            request.abort()
    context.route("**/*", route)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("response", lambda r: errors.append([r.status, urlsplit(r.url).path]) if r.status >= 400 else None)
    page.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done')")
    try:
        page.goto(base)
        home = page.frame_locator("#nk-landing")
        home.locator("#intro.active").wait_for()
        page.locator("#nk-welcome footer button:last-child").click()
        page.locator("#nk-welcome").wait_for(state="detached")
        home.locator("select").select_option(value=lang.upper())
        assert page.evaluate("DDB_I18N.lang") == lang
        for visit in (1, 2):
            state = row[str(visit)] = {}
            home.locator("#portal").wait_for(state="attached")
            frame = page.locator("#nk-landing").element_handle().content_frame()
            frame.evaluate('go("#get",true)')
            frame.evaluate('lenis.scrollTo(portal,{immediate:true,offset:-innerHeight*.8})')
            page.locator("#sort").wait_for()
            frame.wait_for_function("loaded")
            settle(page)
            assert page.evaluate("document.documentElement.hasAttribute('data-nk-motion')")
            ref = page.evaluate_handle("""s => [document.querySelector('.ws-shell'),
                document.querySelector('.nk-project-actions'), ...document.querySelectorAll(s)]""", CONTROLS)
            before = state["preview"] = page.evaluate(MEASURE, CONTROLS)
            for progress in (0, .45, .2, .9):
                frame.evaluate("""d=>lenis.scrollTo(dock.offsetTop+d*(dock.offsetHeight-innerHeight),
                    {immediate:true})""", progress)
                assert page.evaluate("document.querySelector('#view').inert")
            if visit == 1:
                page.screenshot(path=out / f"{width}-preview.png")
            home.locator("#portal").evaluate("a=>a.click()")
            page.wait_for_url("**/#/tools/projects")
            page.wait_for_function("""() => !document.querySelector('#view').inert &&
                !document.querySelector('#view').style.transform && !document.querySelector('#nk-landing')""")
            page.mouse.move(0, 0)
            settle(page)
            state["identity"] = page.evaluate("""([ref,s]) => {
                const now = [document.querySelector('.ws-shell'),document.querySelector('.nk-project-actions'),
                    ...document.querySelectorAll(s)]
                return now.length === ref.length && now.every((node,i)=>node && node===ref[i])
            }""", [ref, CONTROLS])
            ref.dispose()
            assert state["identity"] and len(page.frames) == 1
            after = state["entered"] = page.evaluate(MEASURE, CONTROLS)
            active = state["hits"] = page.evaluate(HITS, ".nk-project-actions > button,.nk-export > summary")
            if visit == 1:
                page.screenshot(path=out / f"{width}-entered.png")
            check_layout(before, width)
            check_layout(after, width)
            assert before == after, "preview/entered metrics differ"
            check_hits(active, width, height)
            page.locator(".nk-export > summary").click()
            page.locator(".nk-export[open] .nk-export-options").wait_for()
            page.mouse.move(0, 0)
            settle(page)
            state["open"] = page.evaluate(MEASURE, CONTROLS)
            report = ".nk-project-actions [data-do=erReport]"
            page.locator(report).wait_for()
            state["report"] = page.evaluate(HITS, report)
            if visit == 1:
                page.screenshot(path=out / f"{width}-menu.png")
            check_layout(state["open"], width)
            check_hits(state["report"], width, height)
            page.locator(".nk-export > summary").click()
            page.locator(".nk-export[open]").wait_for(state="detached")
            page.go_back()
            home.locator("#intro.active").wait_for()
            assert home.locator("select").input_value() == lang.upper()
            assert len(page.frames) == 2 and not errors, errors
        assert row["1"]["preview"] == row["2"]["preview"], "metrics changed on return"
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT / "next/dist")
    parser.add_argument("--out", type=Path, default=ROOT / "test-results/refactor5" / f"route-c-toolbar-{time.time_ns()}")
    args = parser.parse_args()
    assert (args.root / "index.html").is_file()
    args.out.mkdir(parents=True, exist_ok=False)
    print(args.out, flush=True)
    rows = []
    handler = partial(Fixture, directory=str(args.root.resolve()))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pw.chromium.launch(channel="chrome") as browser:
                for case in CASES:
                    row = {"case":case, "browser":browser.version}
                    rows.append(row)
                    try:
                        inspect(browser, f"http://127.0.0.1:{server.server_port}/", args.out, case, row)
                        print("PASS", case, flush=True)
                    except Exception as exc:
                        row["failure"] = f"{type(exc).__name__}: {exc}"
                        print("FAIL", case, row["failure"][:240], flush=True)
                    (args.out / "metrics.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
        finally:
            server.shutdown()
    if any("failure" in row for row in rows):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
