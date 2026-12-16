"""Ten isolated browser profiles. The broker and all clients are on localhost."""

import asyncio
import os
import subprocess

from playwright.async_api import async_playwright


async def run(port):
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        errors = []

        async def accept(dialog):
            await dialog.accept()

        async def visit(link):
            p = await b.new_page(
                viewport={"width": 1440, "height": 920}, service_workers="block"
            )
            p.on("dialog", accept)
            p.on("pageerror", lambda e: errors.append(e.name))
            await p.add_init_script(
                """window.RTCPeerConnection=undefined;
     window.WebSocket=class extends WebSocket{
       constructor(url,...args){super('ws://127.0.0.1:TEST_PORT',...args)}
     }
     Object.defineProperty(window,'startCollab',{set(fn){window.runTestRoom=(ui,invite)=>{
       window.modelForTest=ui.get;return fn(ui,invite)
     }},get(){return window.runTestRoom}})
   """.replace("TEST_PORT", str(port))
            )
            await p.goto(link, wait_until="domcontentloaded")
            if "join=" in link:
                await p.wait_for_selector("[data-edit-name]")
            return p

        h = await visit(os.environ["TEST_URL"] + "#/tools/er")
        await h.locator("[data-act=add-entity]").first.click()
        await h.locator("[data-act=live]").click()
        link = await h.locator(".collab-panel input").input_value()
        await h.locator(".collab-panel button").last.click()
        clients = [h, *await asyncio.gather(*(visit(link) for _ in range(9)))]
        await asyncio.gather(
            *(
                p.wait_for_function(
                    "document.querySelector('[data-act=live]').textContent.includes('10')"
                )
                for p in clients
            )
        )
        await asyncio.gather(
            *(
                p.evaluate("document.querySelector('[data-act=add-entity]').click()")
                for p in clients
            )
        )
        await asyncio.gather(
            *(
                p.wait_for_function("modelForTest().entities.length===11")
                for p in clients
            )
        )
        models = await asyncio.gather(*(p.evaluate("modelForTest()") for p in clients))
        assert len({e["id"] for e in models[0]["entities"]}) == 11
        assert all(m == models[0] for m in models)
        assert not errors, errors
        print("PASS 10 browser profiles, 11 distinct entities, identical ER JSON")
        await b.close()


with subprocess.Popen(
    ["node", "tools/collab/loopback.mjs"],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    text=True,
) as broker:
    try:
        asyncio.run(run(int(broker.stdout.readline())))
    finally:
        broker.terminate()
