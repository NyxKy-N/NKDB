"""Isolated signaling failures, interrupted ICE and pending-device recovery."""
from pathlib import Path
from playwright.sync_api import sync_playwright

src = Path(__file__).resolve().parents[1] / 'next/device-sync'
with sync_playwright() as pw:
    for browser in (pw.chromium, pw.webkit, pw.firefox):
        b = browser.launch(**({'channel':'chrome'} if browser==pw.chromium else {}))
        p = b.new_page(service_workers='block')
        p.route('**/sync-test/**', lambda r: r.fulfill(
            path=src/r.request.url.split('/')[-1],content_type='application/javascript')
            if r.request.url.endswith('.js') else r.fulfill(body='<body>Test</body>',content_type='text/html'))
        p.goto('http://localhost:4174/sync-test/')
        p.evaluate("""async()=>{
          const {transport}=await import('./link.js')
          const {identity,store}=await import('./vault.js')
          const {engine}=await import('./engine.js')
          const who=await identity(await store('fixture'))
          let held=false,failed=true
          const pcs=[],sent=[]
          window.RTCPeerConnection=class {
            constructor(){pcs.push(this);this.iceGatheringState=held?'gathering':'complete'}
            createDataChannel(label){return Object.assign(new EventTarget(),{label,readyState:'connecting'})}
            async createOffer(){return {type:'offer',sdp:'fixture'}}
            async setLocalDescription(o){this.localDescription=o}
            close(){this.closed=true}
          }
          const peers=Array.from('12345',n=>({id:who.id+n,online:true}))
          const net=transport({who,account:'fixture',vault:{db:{}},devices:()=>peers,
            ice:()=>[],change:()=>{},allowed:()=>true,api:async(_,s)=>{
              if(failed&&s.target===peers[0].id)throw Error('503')
              sent.push(s.target)
            }})
          const check=(v,msg)=>{if(!v)throw Error(msg)}
          check(await net.update([]).then(()=>false,e=>e.message==='503'),'signal error')
          check(sent.length===4&&net.links.size===4&&pcs[0].closed,'failure isolation')
          check(net.issue(peers[0].id)==='signaling','signaling hint')
          const id=peers[1].id
          const pc=net.links.get(id).pc
          pc.onicecandidateerror({errorCode:401})
          pc.connectionState='failed'
          await pc.onconnectionstatechange()
          check(net.issue(id)==='credentials'&&!net.links.has(id),'TURN failure hint')
          failed=false
          await net.update([])
          check(new Set(sent).size===5&&sent.length===6,'retry only failed peers')
          net.close()
          check(!net.issue(id),'clear private diagnostics')
          held=true
          const waiting=net.update([])
          await new Promise(resolve=>setTimeout(resolve,0))
          check(net.links.size===3,'concurrency bound')
          net.close()
          await waiting
          check(net.links.size===0&&pcs.length===10&&pcs.every(pc=>pc.closed&&!pc.onicegatheringstatechange),'cancel queued peers')
          const session={account:crypto.randomUUID(),ticket:'fixture'}
          let polls=0
          const api=async()=>{
            if(++polls===2)throw Error('503')
            return {now:Date.now(),bound:[],signals:[],devices:[{...who,status:polls===1?'pending':'trusted'}]}
          }
          const run=await engine({public:true,who,session,endpoint:'fixture',api,current:async()=>session},()=>{})
          // Let the initial battery notification finish before counting manual polls.
          await navigator.getBattery?.().catch(()=>{})
          const timer=window.setTimeout,delays=[]
          try{
            window.setTimeout=(fn,ms,...args)=>{delays.push(ms);return timer(fn,ms,...args)}
            await run.tick()
            await run.tick()
            check(run.status==='503'&&delays.some(ms=>ms>=6000&&ms<6801),'pending recovery')
            await run.tick()
            check(run.status==='trusted'&&!run.active,'approval without enabling sync')
          }finally{window.setTimeout=timer;run.stop()}
        }""")
        print('PASS',browser.name,'partial outage, retry, bounded gathering, cancellation, pending approval')
        b.close()
