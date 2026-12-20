"""Three local RTC data channels, no external signalling, STUN or MQTT relay.

Set NKDB_RTC_DROP to lookup or dial to lose one initial offer.
"""
import os
import subprocess
from pathlib import Path
from time import perf_counter
from playwright.sync_api import sync_playwright


with subprocess.Popen(
    ["node", str(Path(__file__).with_name("loopback-signal.mjs"))],
    stdout=subprocess.PIPE, stdin=subprocess.PIPE, text=True
) as server, sync_playwright() as pw:
    try:
        port = int(server.stdout.readline())
        browser = pw.chromium.launch(channel="chrome")
        errors = []
        def join(link):
            page = browser.new_page(service_workers="block")
            page.set_default_timeout(20000)
            page.on("pageerror", lambda e: errors.append(e.name))
            page.on("dialog", lambda d: d.accept())
            page.route("**/network.js", lambda route: route.fulfill(
                content_type="application/javascript",
                body="window.deepDBNetwork={signal:{host:'signal.invalid'},relay:'wss://relay.invalid/'}"))
            page.add_init_script("""window.WebSocket=class extends WebSocket {
              constructor(url,...args){
                const u=new URL(url)
                if(u.hostname==='signal.invalid')super('ws://127.0.0.1:PORT'+u.pathname+u.search,...args)
                else super('ws://127.0.0.1:1/',...args)
              }
            }
            window.connections=[]
            window.RTCPeerConnection=class extends RTCPeerConnection {
              constructor(config){super({...config,iceServers:[]});connections.push(this)}
            }""".replace("PORT",str(port)))
            page.goto(link,wait_until="domcontentloaded")
            page.wait_for_selector("#erCanvas")
            return page

        host = join(os.environ["TEST_URL"]+"#/tools/er")
        host.locator("[data-act=add-entity]").first.click()
        host.locator("[data-act=live]").first.click()
        link = host.locator(".collab-panel input[readonly]").input_value()
        host.locator(".collab-panel button").last.click()
        clients = [host]
        for i in [1,2]:
            start = perf_counter()
            guest = join(link)
            guest.wait_for_selector("#erNodes [data-node]")
            synced=perf_counter()
            clients.append(guest)
            for page in clients:
                page.wait_for_function(
                    "n=>document.querySelector('[data-act=live]').title.includes('WebRTC × '+n)",
                    arg=i)
            metrics=guest.evaluate("DDB.room.diagnostics().metrics")
            print("Local RTC: first model, full mesh, internal peer and sync ms",
                  round(1000*(synced-start)),round(1000*(perf_counter()-start)),
                  metrics['firstPeerMs'],metrics['initialSyncMs'],flush=True)
        for page in clients:
            page.locator("[data-act=add-entity]").first.click()
        for page in clients:
            page.wait_for_function("DDB.room.currentER().entities.length===4")
            assert page.evaluate("""async()=>{
                let connected=0
                for(const pc of connections){
                  if(pc.connectionState!=='connected')continue
                  const stats=await pc.getStats()
                  for(const s of stats.values())if(s.type==='data-channel'&&s.state==='open'&&s.bytesReceived>0&&s.bytesSent>0)connected++
                }
                return connected>=2
            }""")
        models=[p.evaluate("DDB.room.currentER()") for p in clients]
        assert all(m==models[0] for m in models)
        assert len({e['id'] for e in models[0]['entities']})==4
        assert not errors,errors
        browser.close()
        if os.environ.get("NKDB_RTC_DROP"):
            server.terminate()
            server.wait(timeout=5)
            assert server.stdout.read().strip() == "dropped", "Expected one lost offer"
        print("PASS three local peers, full WebRTC mesh and identical ER models")
    finally:
        server.terminate()
