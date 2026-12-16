"""Run from the repository root against an isolated TEST_URL."""

import os

from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome")
    ctx = b.new_context(service_workers="block")
    a, c = ctx.new_page(), ctx.new_page()
    for p in (a, c):
        p.goto(os.environ["TEST_URL"] + "#/about")
        p.wait_for_selector(".info-page")
        p.evaluate("DDB.draft.load('er')")
    assert a.evaluate("WS.save('er',{model:{name:'A'}})")
    assert not c.evaluate("WS.save('er',{model:{name:'B'}})")
    assert not c.evaluate("DDB.draft.clear('er')")
    assert a.evaluate("WS.get('er').model.name") == "A"
    assert (
        c.evaluate(
            "WS.readProject(WS.list().find(x=>x.id!==WS.id).id).then(x=>x.data.er.model.name)"
        )
        == "B"
    )
    a.evaluate("Promise.all(Array.from({length:8},(_,i)=>WS.snapshot('qa'+i)))")
    assert (
        c.evaluate(
            "WS.pack().then(x=>new Set(x.history.map(h=>h.label).filter(n=>n.startsWith('qa'))).size)"
        )
        == 8
    )
    print("PASS stale save, stale deletion, recovery, concurrent snapshots")
    b.close()
