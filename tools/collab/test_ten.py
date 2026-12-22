"""Ten isolated browser profiles. The broker and all clients are on localhost."""

import asyncio
import json
import os
import subprocess
from time import perf_counter

from playwright.async_api import async_playwright


async def run(port):
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=["--enable-precise-memory-info"],executable_path=os.getenv("CHROMIUM_PATH"))
        errors = []
        editable_ms = {}
        navigation_ms = {}

        async def accept(dialog):
            await dialog.accept()

        async def visit(link,guest_index=0):
            p = await b.new_page(
                viewport={"width": 1440, "height": 920}, service_workers="block"
            )
            other=os.getenv("NKDB_GUEST_BUNDLE" if "join=" in link else "NKDB_HOST_BUNDLE")
            if other:
                await p.route("**/assets/js/sync.min.js*", lambda route: route.fulfill(path=other))
            if guest_index==0 and 'join=' in link and os.getenv('NKDB_TEST_RETRY')=='1':
                failed=set()
                async def fail_once(route):
                    name=route.request.url.split('?')[0].split('/')[-1]
                    if name in ('next.js','sync.min.js') and name not in failed:
                        failed.add(name)
                        return await route.abort()
                    return await route.continue_()
                await p.route('**/assets/js/*',fail_once)
            mode=os.getenv("NKDB_BENCH_MODE")
            if mode:
                await p.add_init_script("localStorage.setItem('nkdb.motion.v1',"+json.dumps(json.dumps({'mode':mode}))+")")
            p.on("dialog", accept)
            p.on("pageerror", lambda e: errors.append(e.name))
            await p.add_init_script(
                """window.RTCPeerConnection=undefined;
     window.sentBytes=0;window.openTestSockets=0;
     window.receivedBytes=window.sentMessages=window.receivedMessages=0;
     const bytes=new TextEncoder();
     window.WebSocket=class extends WebSocket{
       send(data){
         super.send(data);
         window.sentMessages++;
         window.sentBytes+=typeof data==='string'?bytes.encode(data).length:data.byteLength??data.size;
       }
       constructor(url,...args){
         super('ws://127.0.0.1:TEST_PORT',...args)
         window.openTestSockets++
         this.addEventListener('close',()=>window.openTestSockets--,{once:true})
         this.addEventListener('message',({data})=>{
           window.receivedMessages++;
           window.receivedBytes+=typeof data==='string'?bytes.encode(data).length:data.byteLength??data.size;
         })
       }
     }
     Object.defineProperty(window,'startCollab',{set(fn){window.runTestRoom=(ui,invite)=>{
       window.modelForTest=ui.get;window.sizeForTest=()=>ui.peek().entities.length
       const set=ui.set
       ui.set=function(...args){
         const result=set.apply(this,args)
         if(window.editStarted && !window.editApplied && sizeForTest()===window.expectedSize)
           window.editApplied=performance.now()-window.editStarted
         return result
       }
       return fn(ui,invite)
     }},get(){return window.runTestRoom}})
   """.replace("TEST_PORT", str(port))
            )
            if "join=" in link and os.getenv("NKDB_TEST_NETWORK") == "no-decompression":
                await p.add_init_script("window.DecompressionStream=undefined")
            navigation_start = perf_counter()
            await p.goto(link, wait_until="domcontentloaded")
            if "join=" in link:
                await p.locator(".modal input").fill(f"Peer{guest_index}")
                await p.locator(".modal .btn--primary").click()
                if os.getenv("NKDB_TEST_NETWORK") == "slow-seed":
                    await p.wait_for_selector(".nk-room-preview canvas", timeout=8000)
                    assert await p.evaluate("""()=>{
                      const el=document.querySelector('.nk-room-preview canvas')
                      const ctx=el.getContext('2d')
                      const locked=document.querySelector('[data-act=add-entity]').closest('[inert]')
                      const isolated=window.sizeForTest()===0
                      const bytes=()=>ctx.getImageData(0,0,el.width,el.height).data.reduce((count,n)=>count+(n>0),0)
                      const before=bytes()
                      el.parentElement.querySelectorAll('button')[1].click()
                      return new Promise(resolve=>requestAnimationFrame(()=>{
                        resolve(!!locked && isolated && before>0 && before!==bytes())
                      }))
                    }"""), "Preview was not independently interactive"
                    if early:
                        await p.evaluate('''()=>{
                          const add=document.querySelector('[data-queue-entity]')
                          add.click();add.click()
                          document.querySelector('[data-cancel-entity]').click()
                          if(sizeForTest()!==0)throw Error('Partial write')
                        }''')
                    await p.locator('.nk-room-preview canvas').press('ArrowDown')
                    await p.wait_for_function("()=>DDB.room.diagnostics().metrics.previewTiles>0",timeout=5500)
                    if early and os.getenv('NKDB_TEST_INSERT')=='1' and guest_index==0:
                        for item in ('Field','Child','Link'):
                            await p.evaluate("""item=>{
                              const panel=document.querySelector('.nk-room-preview')
                              const [select,to]=panel.querySelectorAll('select')
                              select.selectedIndex=item==='Child'?select.querySelector('[data-kind=attribute]').index:item==='Field'?5:6
                              select.dispatchEvent(new Event('change'))
                              if(item==='Link'){to.selectedIndex=8;to.dispatchEvent(new Event('change'))}
                              panel.querySelector('input').value='Early'+item
                              const button=panel.querySelector(item==='Link'?'[data-live-link]':'[data-live-field]')
                              if(button.hidden||button.disabled||sizeForTest()!==0)throw Error('Missing insert '+item)
                              button.click()
                            }""",item)
                            await p.wait_for_function("item=>document.querySelector('.nk-room-preview')?.dataset.liveInserted==='Early'+item && sizeForTest()===0",arg=item,timeout=2000)
                    if early and os.getenv('NKDB_TEST_DETAILS')=='1' and guest_index==0:
                        for kind in ('attribute','relationship'):
                            key=await p.evaluate("""kind=>{
                              const panel=document.querySelector('.nk-room-preview')
                              const select=panel.querySelector('select')
                              const option=select.querySelectorAll('[data-kind="'+kind+'"]')[kind==='attribute'&&panel.dataset.liveInserted?1:0]
                              if(!option||sizeForTest()!==0)throw Error('Missing live '+kind)
                              delete panel.dataset.liveApplied
                              select.selectedIndex=option.index
                              select.dispatchEvent(new Event('change'))
                              if(!panel.querySelector('[data-live-move]').disabled)throw Error('Invalid move')
                              panel.querySelector('input').value='BeforeSync'+kind
                              panel.querySelector('[data-live-rename]').click()
                              return option.value
                            }""",kind)
                            await p.wait_for_function("key=>document.querySelector('.nk-room-preview')?.dataset.liveApplied===key && sizeForTest()===0",arg=key,timeout=2000)
                    if early and os.getenv('NKDB_TEST_MOVE')=='1' and guest_index==0:
                        await p.wait_for_selector('[data-live-move]:visible',timeout=2000)
                        key=await p.evaluate("""()=>{
                          const b=document.querySelector('[data-live-move]')
                          const select=b.parentElement.querySelector('select')
                          select.selectedIndex=3
                          const id=select.value
                          if(!id||b.disabled||sizeForTest()!==0)throw Error('Missing move control')
                          b.click()
                          return id
                        }""")
                        await p.wait_for_function("key=>document.querySelector('.nk-room-preview')?.dataset.liveMoved===key && sizeForTest()===0",arg=key,timeout=3500)
                        await h.wait_for_function("""key=>{
                          const item=modelForTest().entities.find(e=>e.id===key),n=Number(key.slice(1))
                          return item&&(item.x!==420*(n%15)||item.y!==300*Math.floor(n/15))
                        }""",arg=key,timeout=3500)
                    if early and os.getenv('NKDB_TEST_RENAME')=='1':
                        await p.wait_for_selector('[data-queue-rename]:visible',timeout=2000)
                        immediate=os.getenv('NKDB_TEST_INSTANT')=='1'
                        await p.evaluate('''([index,immediate])=>{
                          const b=document.querySelector('[data-queue-rename]')
                          const select=b.parentElement.querySelector('select')
                          select.selectedIndex=index
                          select.dispatchEvent(new Event('change'))
                          b.previousElementSibling.value='PreviewRename'+index
                          const target=immediate?document.querySelector('[data-live-rename]'):b
                          if(target.hidden||target.disabled)throw Error('Missing rename control')
                          target.click()
                          if(sizeForTest()!==0)throw Error('Partial rename')
                        }''',[guest_index,immediate])
                        if immediate:
                            # Observe ACK and incomplete seed atomically. The seed can finish during the host round trip.
                            await p.wait_for_function("()=>document.querySelector('.nk-room-preview[data-live-applied]') && sizeForTest()===0",timeout=3500)
                            await h.wait_for_function("name=>modelForTest().entities.some(e=>e.name===name)",arg='PreviewRename'+str(guest_index),timeout=3500)
                # A virtualized canvas may have no mounted label for the first
                # entity. Verify the complete seed and an unlocked edit action.
                await p.wait_for_function("""n=>{
                  const button=document.querySelector('[data-act=add-entity]')
                  return button && button.getClientRects().length && !button.disabled &&
                    !button.closest('[inert]') && window.DDB?.room?.diagnostics?.()?.metrics?.initialSyncMs!=null &&
                    window.sizeForTest?.()===n
                }""",arg=seed+1+(people-1 if early else 0))
                now = perf_counter()
                if guest_index==0 and os.getenv('NKDB_TEST_RETRY')=='1':
                    assert failed=={'next.js','sync.min.js'}
                editable_ms[p] = round((now-start)*1000)
                navigation_ms[p] = round((now-navigation_start)*1000)
                assert not await p.locator(".nk-room-preview").count()
            return p

        seed=int(os.getenv("NKDB_LARGE_SEED","0"))
        people=int(os.getenv("NKDB_BENCH_PEERS","10"))
        assert 2<=people<=10 and 0<=seed<=5000
        h = await visit(os.environ["TEST_URL"] + ("#/about" if seed else "#/tools/er"))
        grid = os.getenv("NKDB_LARGE_GRID") == "1"
        nested = os.getenv("NKDB_NESTED_REFERENCE") == "1"
        if nested:
            assert seed >= 2
        if seed:
            await h.wait_for_selector('.info-page')
            await h.evaluate("""([size,grid,nested])=>{
              const entities=Array.from({length:size},(_,i)=>({id:'e'+i,name:'Table'+i,x:420*(i%15),y:300*Math.floor(i/15),
                attributes:Array.from({length:5},(_,j)=>({id:'a'+i+'_'+j,name:'field'+j})),fks:[]}))
              if(nested){
                Object.assign(entities[0].attributes[0],{composite:true,children:[
                  {id:'inner',name:'Region',composite:true,children:[{id:'leaf',name:'Code',key:true}]}]})
                entities[1].fks=[{id:'fk',refEntityId:'e0',refAttrId:'leaf',relId:'',inPk:false}]
              }
              const relationships=[]
              if(grid)for(let i=0;i<size;i++)for(const step of [1,15]){
                if(i+step>=size||(step===1&&i%15===14))continue
                const a=entities[i],b=entities[i+step],id='grid'+i+'_'+step
                relationships.push({id,name:'Link'+i,x:(a.x+b.x)/2,y:(a.y+b.y)/2,attributes:[],
                  participants:[a,b].map((n,j)=>({id:id+'p'+j,entityId:n.id,min:0,max:'N',role:''}))})
              }
              if(!WS.save('er',{model:{name:'Large',entities,relationships,isas:[]},view:{x:120,y:100,s:.35}}))throw Error('seed')
              location.hash='#/tools/er'
            }""",[seed,grid,nested])
            await h.wait_for_selector('#erNodes [data-node=e0]')
        early=os.getenv("NKDB_TEST_EARLY")=="1"
        if early:assert os.getenv("NKDB_TEST_NETWORK")=="slow-seed"
        expected=seed+people+1+(people-1 if early else 0)
        await h.locator("[data-act=add-entity]").first.click()
        await h.locator("[data-act=live]").click()
        await h.locator(".modal input").fill("Owner")
        await h.locator(".modal .btn--primary").click()
        link = await h.locator(".collab-panel input[readonly]").input_value()
        await h.locator(".collab-panel button").last.click()
        start=perf_counter()
        clients = [h, *await asyncio.gather(*(visit(link,i) for i in range(people-1)))]
        await asyncio.gather(
            *(
                p.wait_for_function(
                    "n=>document.querySelector('[data-act=live]').textContent.includes(String(n))",arg=people
                )
                for p in clients
            )
        )
        if early:
            await h.wait_for_function("n=>sizeForTest()===n",arg=seed+people)
        joined=perf_counter()
        async def sample():
            return await asyncio.gather(*(p.evaluate("[sentBytes, performance.memory.usedJSHeapSize,receivedBytes,sentMessages,receivedMessages]") for p in clients))
        initial=await sample()
        edited=perf_counter()
        await asyncio.gather(
            *(
                p.evaluate("""n=>{
                    window.expectedSize=n
                    window.editStarted=performance.now()
                    document.querySelector('[data-act=add-entity]').click()
                    if(sizeForTest()===n&&!window.editApplied)window.editApplied=performance.now()-window.editStarted
                }""",expected)
                for p in clients
            )
        )
        await asyncio.gather(
            *(
                p.wait_for_function("n=>sizeForTest()===n",arg=expected)
                for p in clients
            )
        )
        converged=perf_counter()
        final=await sample()
        # This local clock excludes coordinator IPC and paint polling. Keep
        # the original end-to-end timer and full equality checks as well.
        local_ms=await asyncio.gather(*(p.evaluate('window.editApplied') for p in clients))
        assert all(t is not None and t>=0 for t in local_ms), local_ms
        # Transfer one JSON string per profile, avoiding huge CDP object
        # graphs. Still compare every field of each decoded document.
        async def documents():
            return [json.loads(payload) for payload in await asyncio.gather(*(
                p.evaluate("JSON.stringify(modelForTest())") for p in clients
            ))]
        models = await documents()
        inserted=early and os.getenv('NKDB_TEST_INSERT')=='1'
        if inserted:
            for doc in models:
                fields=[a for e in doc['entities'] for a in e['attributes']]
                assert sum(a['name']=='EarlyField' for a in fields)==1
                assert sum(c['name']=='EarlyChild' for a in fields for c in a.get('children',[]))==1
                assert sum(r['name']=='EarlyLink' for r in doc['relationships'])==1
        if early and os.getenv('NKDB_TEST_DETAILS')=='1':
            for doc in models:
                assert any(a['name']=='BeforeSyncattribute' for e in doc['entities'] for a in e['attributes'])
                assert any(r['name']=='BeforeSyncrelationship' for r in doc['relationships'])
        if early and os.getenv('NKDB_TEST_RENAME')=='1':
            assert {f'PreviewRename{i}' for i in range(people-1)} <= {n['name'] for n in models[0]['entities']}
        assert len({e["id"] for e in models[0]["entities"]}) == expected
        if nested:
            for m in models:
                owner=next(e for e in m["entities"] if e["id"]=="e1")
                assert [fk["refAttrId"] for fk in owner["fks"]]==["leaf"], "Nested foreign key lost"
        if grid:
            edges = models[0]["relationships"]
            assert len(edges) == max(seed-15,0) + seed - (seed+14)//15 + int(inserted)
            assert len({link["id"] for link in edges}) == len(edges)
            assert all(len(link["participants"])==2 for link in edges)
            print("Grid relationships",len(edges))
        assert all(m == models[0] for m in models)
        assert not errors, errors
        print("Local relay, aggregate app WebSocket payload and sampled JS heaps",
              dict(join_ms=round((joined-start)*1000), editable_ms=[editable_ms[p] for p in clients[1:]],
                   navigation_ms=[navigation_ms[p] for p in clients[1:]], batch_ms=round((converged-edited)*1000),
                   editor_apply_ms=[round(t,1) for t in local_ms],sent_bytes=sum(x[0] for x in final),
                   heap_mib=[round(sum(x[1] for x in samples)/1048576,1) for samples in (initial,final)]))
        # Collect phase data after timing, without exporting member IDs, URLs or content.
        phases=await asyncio.gather(*(p.evaluate("""()=>{
          const {firstPeerMs,initialSyncMs,remoteEdits,editorPaints,completeBursts,joinRetries,previewMs}=DDB.room.diagnostics().metrics
          return [firstPeerMs,initialSyncMs,remoteEdits,editorPaints,completeBursts,joinRetries,previewMs]
        }""") for p in clients[1:]))
        timings=await asyncio.gather(*(p.evaluate("""()=>{
          const {seedApplyMs,firstDecodeMs,firstPaintMs,lastDecodeMs,lastPaintMs,lastCheckpointEncodeMs}=DDB.room.diagnostics().metrics
          return {seedApplyMs,firstDecodeMs,firstPaintMs,lastDecodeMs,lastPaintMs,lastCheckpointEncodeMs}
        }""") for p in clients))
        print("Phase timing per editor (ms)",timings)
        if os.getenv("NKDB_TEST_NETWORK") == "lost-hello":
            assert any(v[5] > 0 for v in phases), "First discovery retry was not exercised"
        compact=await h.evaluate("DDB.room.diagnostics().metrics.compactSeeds")
        if not seed and os.getenv("NKDB_TEST_NETWORK") == "no-decompression":
            assert compact and any(v[5] for v in phases), "Raw seed fallback was not exercised"
        transfers=await h.evaluate("""()=>{
          const {partitionSeeds,partitionRepairs,partitionReads}=DDB.room.diagnostics().metrics
          return [partitionSeeds,partitionRepairs,partitionReads]
        }""")
        if os.getenv("NKDB_TEST_NETWORK") == "slow-seed":
            assert transfers[1] == 0, "In-flight parts were retransmitted before delivery"
            assert all(v[6] is not None and v[6]<v[1] for v in phases)
        if os.getenv("NKDB_TEST_NETWORK") == "lost-part":
            assert transfers[1] == 1, transfers
            assert transfers[0] == people-1, "Repeated a full seed instead of repairing the dropped fragment"
        if seed >= 128 and os.getenv("NKDB_GUEST_BUNDLE") and not os.getenv("NKDB_HOST_BUNDLE"):
            if os.getenv("NKDB_GUEST_PARTITIONS") == "1":
                assert transfers[0] == people-1, "Missing negotiated partition transfer"
            else:
                assert transfers[0] == 0, "A legacy client received a negotiated extension"
        print("Guest timing and per-profile WebSocket bytes",
              dict(first_peer_ms=[v[0] for v in phases], preview_ms=[v[6] for v in phases], initial_sync_ms=[v[1] for v in phases],
                   remote_edits=[v[2] for v in phases],
                   editor_paints=[v[3] for v in phases],
                   seed_reuses=await h.evaluate("DDB.room.diagnostics().metrics.seedReuses"),
                   compact_seeds=compact, partition_seeds=transfers[0], partition_repairs=transfers[1],
                   partition_reads=transfers[2],
                   join_retries=[v[5] for v in phases],
                   complete_bursts=[v[4] for v in phases],
                   join_bytes=[v[0] for v in initial],
                   batch_bytes=[b[0]-a[0] for a,b in zip(initial,final)]))
        fragments=await asyncio.gather(*(p.evaluate("""()=>{
          const m=DDB.room.diagnostics().metrics
          return [m.sentFragments??null,m.receivedFragments??null]
        }""") for p in clients))
        # Legacy bundles have no fragment telemetry. Never report missing as zero.
        print("Transport counters",json.dumps(dict(
            people=people, transport="loopback-websocket", consistent=True,
            received_bytes=sum(x[2] for x in final),sent_messages=sum(x[3] for x in final),
            received_messages=sum(x[4] for x in final),
            sent_fragments=sum(v[0] for v in fragments) if all(v[0] is not None for v in fragments) else None,
            received_fragments=sum(v[1] for v in fragments) if all(v[1] is not None for v in fragments) else None
        )),flush=True)
        print(f"PASS {people} browser profiles, {expected} distinct entities, identical ER JSON")
        if os.getenv("NKDB_CHECK_DISTANT"):
            guest=clients[1]
            await guest.evaluate("""()=>{
              const el=document.querySelector('#erNodes .er-entity[data-er-culled]')
              if(!el)throw Error('Missing offscreen entity')
              window.distant=el.dataset.node
              const row=Array.from(document.querySelectorAll('#erOutline button')).find(e=>e.dataset.id===distant)
              if(!row)throw Error('Missing outline row')
              row.click()
            }""")
            await guest.wait_for_function("""()=>{
              const el=document.querySelector('#erNodes [data-node="'+CSS.escape(distant)+'"]')
              const attrs=Array.from(document.querySelectorAll('#erAttrNodes [data-nid="'+CSS.escape(distant)+'"]'))
              const caption=el?.querySelector('[data-edit-name]')
              const owner=modelForTest().entities.find(e=>e.id===distant)
              return caption && owner && caption.title===owner.name &&
                !el.hasAttribute('data-er-culled') && el.style.transform &&
                el.offsetWidth && attrs.length && attrs.every(a=>a.style.transform && a.offsetWidth &&
                  a.querySelector('.er-attr-name')?.textContent &&
                  (a.hasAttribute('data-er-culled') || a.querySelector('.er-attr-card') || !owner.attributes.find(f=>f.id===a.dataset.attrId&&!f.nocard)))
            }""",timeout=6000)
            assert all(m==models[0] for m in await documents())
            print("PASS distant entity and attributes restored on navigation")
        # Optional sustained run. Keep one room open and rotate the writer.
        if os.getenv("NKDB_CHECK_MONITOR"):
            await h.locator(".nk-layout-open").click()
            await h.locator('[data-dock="performance"]').click()
            await h.wait_for_function("""n=>{
              const cells=document.querySelectorAll('.nk-perf dd')
              return cells.length===9&&Number(cells[4].textContent)===n-1&&
                cells[6].textContent.startsWith('0 · 0 B')&&cells[7].textContent!=='0 B'&&cells[8].textContent!=='0 B'
            }""",arg=people,timeout=5000)
            await h.keyboard.press("Escape")
            assert await h.evaluate("!window.nkRenderSample&&!document.querySelector('.nk-perf')")
            print("PASS live room monitor, counters and shutdown")
        minutes = float(os.getenv("NKDB_SOAK_MINUTES", "0"))
        simulate = int(os.getenv("NKDB_SIMULATE_EDITS", "0"))
        if simulate and minutes:
            raise ValueError("Choose simulated edits or a timed soak")
        if minutes > 0 or simulate > 0:
            began = perf_counter()
            timings = []
            now = final
            peak = sum(x[1] for x in final)
            while len(timings) < simulate or perf_counter() - began < 60 * minutes:
                if not simulate:
                    await asyncio.sleep(min(15, max(0, 60 * minutes - (perf_counter() - began))))
                writer = clients[len(timings) % len(clients)]
                start = perf_counter()
                await writer.evaluate("document.querySelector('[data-act=add-entity]').click()")
                count = expected + 1 + len(timings)
                await asyncio.gather(*(p.wait_for_function(
                    "n=>sizeForTest()===n", arg=count
                ) for p in clients))
                timings.append(round((perf_counter() - start) * 1000))
                saved = await documents()
                assert all(row == saved[0] for row in saved), count
                assert len({e["id"] for e in saved[0]["entities"]}) == count
                assert not errors, errors
                now = await sample()
                heap = sum(x[1] for x in now)
                peak = max(peak, heap)
                print("SIM" if simulate else "SOAK", len(timings), timings[-1], round(heap/1048576,1), flush=True)
            print("PASS simulation" if simulate else "PASS soak", dict(seconds=round(perf_counter()-began),
                rounds=len(timings), peak_mib=round(peak/1048576,1),
                sent_bytes=sum(x[0] for x in now), latency_ms=timings))
        if os.getenv("NKDB_CHECK_RELEASE") == "1":
            async def release(page):
                cd = await page.context.new_cdp_session(page)
                assert await page.evaluate("""()=>document.documentElement.dataset.nkMotion==='off'
                  && !window.nkMotion.enabled('collaboration')
                  && !document.getAnimations().some(a=>a.playState==='running')""")
                await page.evaluate("""()=>{
                  if(!document.querySelector('.collab-panel'))
                    document.querySelector('[data-act=live]').click()
                }""")
                await page.locator(".collab-panel input[readonly] + div > button").first.click(timeout=5000)
                await page.wait_for_function("()=>openTestSockets===0 && !document.querySelector('.collab-panel')", timeout=8000)
                await page.wait_for_function("()=>!document.documentElement.dataset.roomStatic", timeout=2500)
                if os.getenv("NKDB_BENCH_MODE") in ("full","off"):
                    assert await page.evaluate("document.documentElement.dataset.nkMotion") == os.environ["NKDB_BENCH_MODE"]
                await cd.send("HeapProfiler.collectGarbage")
                return dict(heap=(await cd.send("Runtime.getHeapUsage"))["usedSize"], workers=len(page.workers))
            print("PASS release", await asyncio.gather(*(release(p) for p in clients)))
            assert not errors, errors
        await b.close()


if (os.getenv("NKDB_TEST_NETWORK") in {"slow-seed", "lost-part"}
        and os.getenv("NKDB_GUEST_BUNDLE") and os.getenv("NKDB_GUEST_PARTITIONS") != "1"):
    raise SystemExit("Partition fault injection needs a partition-capable guest. "
                     "Clear NKDB_GUEST_BUNDLE to use the current build.")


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
