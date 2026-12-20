import os
from playwright.sync_api import sync_playwright

base = os.environ["TEST_URL"]
# Drop one acknowledgement before transport. Only the test browser gets this bundle.
fault_script = None
if os.getenv('NKDB_DROP_ACK'):
    import subprocess
    from pathlib import Path
    root = Path(__file__).resolve().parent
    source = (root / 'session.ts').read_text(encoding='utf8')
    anchor = 'async function send(to: string, bytes: Uint8Array) {'
    assert source.count(anchor)==1
    source = source.replace(anchor,anchor+' if(bytes[0]===16 && window.dropAck){window.dropAck=false;return}')
    fault_script = subprocess.check_output(['node','-e',
        "process.stdout.write(require('esbuild').buildSync({stdin:{loader:'ts',sourcefile:'session.ts',contents:require('fs').readFileSync(0,'utf8'),resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',minify:true}).outputFiles[0].text)"],
        input=source.encode(), cwd=root)

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    errors = []

    def tab(link):
        p = b.new_page(viewport=dict(width=1480, height=900), service_workers="block")
        p.set_default_timeout(60000)
        p.on("dialog", lambda d: d.accept("Ari" if "?join=" in p.url else "HostQA") if d.type == "prompt" else d.accept())
        p.on("pageerror", lambda e: (errors.append(str(e)), print("ERR", str(e)[:160])))
        p.on("console", lambda m: print(m.text[:100]) if m.type == "warning" else None)
        if os.getenv("NKDB_LOOPBACK_PORT"):
            port = int(os.environ["NKDB_LOOPBACK_PORT"])
            p.add_init_script(
                "window.RTCPeerConnection=undefined;window.WebSocket=class extends WebSocket{constructor(url,...args){super('ws://127.0.0.1:PORT',...args)}}".replace(
                    "PORT", str(port)
                )
            )
        if os.getenv("NKDB_RESTORE_ROUNDS"):
            if os.getenv('NKDB_JOIN_RETRY') and '?join=' in link:
                p.add_init_script('window.retryFirstPaint=true')
            p.add_init_script("""Object.defineProperty(window,'startCollab',{configurable:true,set(start){
              Object.defineProperty(window,'startCollab',{configurable:true,value:(ui,...args)=>start({...ui,
                receive(...a){if(window.failTool===a[0]){window.failTool=null;window.injected++;throw Error('test paint')}
                  const result=ui.receive(...a)
                  ;(window.lastTools??={})[a[0]]=structuredClone(a[1]);return result},
                set(...a){
                  if(a[1]&&window.retryFirstPaint){window.retryFirstPaint=false;throw Error('test initial paint')}
                  if(window.failER){window.failER=false;window.injected++;throw Error('test ER paint')}
                  return ui.set(...a)}
              },...args).then(session=>{window.roomHistory=()=>session.versions().map(v=>[v,session.versionData(v.id)]);return session})})
            }})""")
        if fault_script:
            p.route('**/sync.min.js*',lambda route:route.fulfill(body=fault_script,content_type='application/javascript'))
        p.goto(link)
        return p

    def go(p, k):
        p.locator('.room-switch a[href="#/tools/' + k + '"]').click()
        p.wait_for_selector("body[data-route=" + k + "] .room-switch:visible")
        p.wait_for_timeout(300)
        assert p.locator(".room-switch:visible a").count() == 4
        assert p.locator(".dd-nav-pill .ddq-tool:visible").count() == 0

    h = tab(base + "#/tools/er")
    h.locator("[data-act=add-entity]").first.click()
    h.locator("[data-act=live]").click()
    link = h.locator(".collab-panel input[readonly]").input_value()
    h.locator(".collab-panel button").last.click()
    a, c, d = [tab(link) for _ in range(3)]
    for p in (a, c, d):
        p.wait_for_selector("[data-edit-name]")
    assert h.evaluate("WS.json('nickname')") == "HostQA"
    print("4 joined")
    assert a.evaluate("WS.json('nickname','')") == "Ari"
    a.locator(".er-entity").first.click()
    a.wait_for_timeout(80)
    a.mouse.move(640, 450)
    h.locator(".er-entity.peer-selected").first.wait_for(timeout=5000)
    assert "Ari" in h.locator(".board-cursors").inner_text()
    assert h.locator(".board-cursors i").count() == 0
    a.evaluate("window.originalOpen = IDBFactory.prototype.open; IDBFactory.prototype.open = function(name, ...args) { if(name === 'deepdb-rooms-v6') throw Error('quota'); return originalOpen.call(this,name,...args) }; true")
    a.locator("[data-act=add-rel]").first.click()
    a.wait_for_timeout(80)
    a.mouse.move(650, 460)
    h.locator(".er-rel.peer-selected :is(.nk-diamond,polygon)").first.wait_for(timeout=5000)
    assert h.locator(".er-entity.peer-selected").count() == 0
    assert h.locator(".er-rel.peer-selected :is(.nk-diamond,polygon)").first.evaluate(
        "el=>(el.matches('.nk-diamond')?getComputedStyle(el).backgroundColor:getComputedStyle(el).stroke)===getComputedStyle(document.querySelector('.board-cursors span')).backgroundColor")
    await_cache = '''async()=>new Promise((resolve,reject)=>{
      const r=indexedDB.open('deepdb-rooms-v6');
      r.onsuccess=()=>{const db=r.result;const q=db.transaction('snapshots').objectStore('snapshots').getAll();
      q.onsuccess=()=>{resolve(q.result.some(x=>x.data.byteLength && x.iv.length===12));db.close()}};
      r.onerror=()=>reject(r.error);
    })'''
    assert a.evaluate("WS.saveForUpdate().then(()=>false,()=>true)")
    a.evaluate("IDBFactory.prototype.open = originalOpen; true")
    a.wait_for_function(await_cache,timeout=5000)
    a.evaluate("WS.saveForUpdate()")
    assert not a.evaluate("WS.get('er')?.model?.relationships?.length")
    print("PASS nickname, entity/diamond outlines, encrypted checkpoint, guest isolation")
    h.evaluate("window.prompt=()=> 'first-comment'")
    h.locator("[data-board=tools]").click()
    h.get_by_text("Add note", exact=True).click(timeout=5000)
    a.locator(".ws-note").first.wait_for(timeout=10000)
    a.locator(".ws-note").first.click()
    a.locator(".nk-discussion textarea").fill("test-reply")
    a.locator(".nk-discussion button", has_text="Reply").click()
    a.locator(".nk-discussion button", has_text="Close").click()
    h.wait_for_timeout(1200)
    h.locator(".ws-note").first.click()
    h.locator(".nk-discussion").get_by_text("test-reply", exact=True).wait_for(
        timeout=9000
    )
    h.locator(".nk-discussion button", has_text="Close").click()
    h.evaluate("delete window.prompt")
    print("comment and reply OK")
    if fault_script:
        h.evaluate('window.dropAck=true')
    a.wait_for_function("document.querySelector('[data-act=live]').textContent.includes('4')")
    assert a.evaluate('''async () => {
      WS.save('er', {model:{name:'Personal', entities:[],relationships:[],isas:[]}});
      const save = DDB.room.saveTogether;
      let result;
      DDB.room.saveTogether = () => (result = save());
      try {
        if (!DDB.store.save('er','Shared', {name:'Shared'})) throw Error('named save failed');
        return await result;
      } finally { DDB.room.saveTogether = save; }
    }''') == {"saved": 4, "total": 4}
    if fault_script:
        assert h.evaluate('window.dropAck===false')
        print('PASS one dropped save acknowledgement')
    assert a.evaluate("WS.get('er').model.name") == "Personal"
    for peer in (h, c, d):
        peer.locator(".toast").filter(has_text="Ari ·").first.wait_for(timeout=3000)
    print("PASS four encrypted save acknowledgements and peer notifications")
    go(a, "translater")
    go(c, "noer")
    go(d, "ra")
    a.locator("[data-table-name]").first.fill("COURSE")
    a.locator("[data-table-name]").first.press("Tab")
    a.locator("[data-attr-input]").first.fill("code,title")
    a.locator("[data-attr-input]").first.press("Enter")
    c.locator("[data-act=add-col]").first.click()
    c.locator(".noer-node [data-act=add-field]").first.click()
    d.locator("[data-kind=select]").first.click()
    h.locator("[data-act=add-entity]").first.click()
    a.wait_for_function("DDB.room.currentER().entities.length===2 && document.querySelectorAll('#trSrc .tr-src-block').length===3", timeout=9000)
    print("live ER source OK")

    def verify(p):
        go(p, "translater")
        p.wait_for_function(
            "document.querySelector('[data-table-name]')?.value==='COURSE' && document.querySelectorAll('.tr-chip').length>=2"
        )
        print("tables OK")
        go(p, "noer")
        p.wait_for_selector(".noer-field")
        print("collections OK")
        go(p, "ra")
        p.wait_for_function("document.querySelectorAll('.ra-node').length>=2")
        print("tree OK")

    h.locator('[data-act=live]').click()
    panel=h.locator('.collab-panel')
    panel.locator('[data-role=admin]').first.click()
    panel.locator('[data-role=edit]').first.wait_for(timeout=4000)
    panel.locator('[data-log=activity] summary').click()
    panel.locator('[data-log=activity] > div > div').first.wait_for(timeout=4000)
    activity=panel.locator('[data-log=activity]')
    filters=activity.locator('select')
    if filters.count():
        filters.select_option('save')
        activity.locator('div > div').first.wait_for()
        activity.locator('input').fill('missing-session-entry-90819')
        assert activity.locator('div > div').count()==0
        activity.locator('input').fill('')
        filters.select_option('')
    panel.locator('[data-log=versions] summary').click()
    panel.locator('[data-version-action=compare]').first.click()
    h.locator('.ws-compare button').click()
    if os.getenv('NKDB_RESTORE_ROUNDS'):
        for peer in (a,h):peer.evaluate("window.failTool='translater';window.failER=true;window.injected=0")
    panel.locator('[data-version-action=restore]').first.click()
    a.wait_for_function("DDB.room.currentER().entities.length===1 && document.querySelectorAll('#trSrc .tr-src-block').length===2" , timeout=8000)
    c.wait_for_function("!document.querySelector('.noer-node')", timeout=8000)
    panel.locator('[data-log=versions] > div > div').filter(has_text='↶').first.locator('[data-version-action=restore]').click(timeout=10000)
    a.wait_for_function("DDB.room.currentER().entities.length===2 && document.querySelectorAll('#trSrc .tr-src-block').length===3", timeout=8000)
    if os.getenv('NKDB_RESTORE_ROUNDS'):
        assert all(peer.evaluate("window.injected")==2 for peer in (a,h))
        if os.getenv('NKDB_JOIN_RETRY'):
            assert all(p.evaluate('window.retryFirstPaint===false') for p in (a,c,d))
        from time import perf_counter
        import statistics
        def stats(peer):
            return peer.evaluate('''()=>({...DDB.room.diagnostics().metrics,
                heapBytes:performance.memory?.usedJSHeapSize??null})''')
        print('Encrypted protocol before restore stress', [stats(peer) for peer in (h,a,c,d)],flush=True)
        durations=[]
        for _ in range(int(os.environ['NKDB_RESTORE_ROUNDS'])):
            for count in (1, 2):
                start=perf_counter()
                panel.locator('[data-log=versions] > div > div').filter(has_text='↶').first.locator('[data-version-action=restore]').click(timeout=15000)
                for peer in (h,a,c,d):
                    peer.wait_for_function("n=>DDB.room.currentER().entities.length===n",arg=count,timeout=10000)
                expected=h.evaluate("DDB.room.currentER()")
                tools=h.evaluate("window.lastTools")
                assert set(tools)=={'translater','noer','ra'}
                for peer in (a,c,d):
                    peer.wait_for_function('''expected=>{
                      const stable=o=>JSON.stringify(o,(_,v)=>v && typeof v==='object'&&!Array.isArray(v)
                        ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
                      return stable(window.lastTools)===stable(expected)
                    }''',arg=tools,timeout=10000)
                assert all(peer.evaluate("DDB.room.currentER()")==expected for peer in (a,c,d))
                a.wait_for_function("n=>document.querySelectorAll('#trSrc .tr-src-block').length===n+1",arg=count)
                c.wait_for_function("n=>!!document.querySelector('.noer-node')===(n===2)",arg=count)
                durations.append(round((perf_counter()-start)*1000))
        print('Encrypted protocol after restore stress', [stats(peer) for peer in (h,a,c,d)],flush=True)
        if durations:
            print('Restore click to all views including automation (ms) median, max',statistics.median(durations),max(durations),flush=True)
        h.wait_for_function('''()=>DDB.room.phase==='READY' && !document.querySelector('[data-version-action=restore]:disabled')''',timeout=20000)
        history=h.evaluate('window.roomHistory()')
        assert len(history)>=2
        for peer in (a,c,d):
            peer.wait_for_function('''expected=>{
              const stable=o=>JSON.stringify(o,(_,v)=>v && typeof v==='object'&&!Array.isArray(v)
                ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
              return stable(window.roomHistory())===stable(expected)
            }''',arg=history,timeout=10000)
        print('PASS complete shared history after',int(os.environ['NKDB_RESTORE_ROUNDS']),'rounds')
    panel.locator('button').last.click()
    print("PASS admin, activity, shared ER diff, host restore and rollback")
    verify(h)
    late = tab(link)
    late.wait_for_selector("[data-edit-name]")
    verify(late)
    late.reload()
    late.wait_for_selector("body[data-route=ra] .room-switch:visible")
    late.wait_for_function("document.querySelectorAll('.ra-node').length>=2")
    print("reload OK")
    h.locator("[data-room]").click()
    h.locator(".collab-panel button").nth(1).click()
    c.locator("[data-act=add-col]").first.click()
    go(late, "noer")
    late.wait_for_function("document.querySelectorAll('.noer-node').length===2")
    h.locator("[data-room]").click()
    h.wait_for_selector(".room-switch:visible")
    go(h, "noer")
    h.wait_for_function("document.querySelectorAll('.noer-node').length===2")
    print("handoff and rejoin OK")
    go(late, "ra")
    late.locator("[data-room]").click()
    late.locator(".collab-panel button").nth(1).click()
    assert late.locator(".ra-node").count() <= 1
    late.wait_for_selector(".room-switch:visible", state="hidden")
    assert late.locator(".dd-nav-pill .ddq-tool").count() == 4
    assert not errors, errors
    print("PASS")
