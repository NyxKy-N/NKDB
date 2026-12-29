"""Only serves local source modules to the isolated test context."""
from pathlib import Path
from playwright.sync_api import sync_playwright
base = "http://localhost:4174/"
src = Path(__file__).resolve().parents[1] / "next/device-sync"
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for lang in ("zh","it","en"):
        ctx=browser.new_context(service_workers="block",reduced_motion="reduce")
        ctx.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','"+lang+"')")
        p=ctx.new_page()
        p.route("**/__module/*.js",lambda route:route.fulfill(path=src/route.request.url.split('/')[-1],content_type='application/javascript'))
        p.goto(base+'#/tools/projects')
        p.locator('.nk-project-menu summary').click()
        p.locator('.nk-project-menu [data-device-account]').click()
        p.wait_for_selector('.nk-account .nk-providers')
        for w in [390,768,1024,1440,1920]:
            p.set_viewport_size(dict(width=w,height=800))
            assert p.evaluate("()=>{const d=document.querySelector('.nk-account');return d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth}"),(lang,w)
        p.locator('.nk-account nav a').first.click()
        p.wait_for_selector('.nk-account',state='detached')
        print('PASS login route',lang)
        if lang!='en':
            ctx.close()
    print(p.evaluate("""async()=>{
      const {vault,store,identity,heads,b64,ensure}=await import('/__module/vault.js')
      const {discovery}=await import('/__module/lan.js')
      const {exchange}=await import('/__module/link.js')
      const fail=async fn=>{try{await fn()}catch{return}throw Error('expected failure')}
      const snap={format:'deepDB/2',name:'test',database:'',data:{er:{model:{entities:['a','b'].map(id=>({id,name:id,x:10,y:15,attributes:[]})),relationships:[],isas:[]}}}}
      const edit=(idx,name)=>{const s=structuredClone(snap);s.data.er.model.entities[idx].name=name;return s}
      const {merge}=window.nkDeviceModels
      ensure(merge(snap,edit(0,'first'),edit(1,'second')).data.er.model.entities.map(e=>e.name).join()==='first,second')
      await fail(()=>merge(snap,edit(0,'a1'),edit(0,'a2')))
      const removed=structuredClone(snap);removed.data.er.model.entities.shift()
      await fail(()=>merge(snap,removed,edit(0,'edited')))
      const plan=window.nkDeviceModels.plan(snap,edit(0,'first'),edit(0,'second'))
      ensure(plan.fields.length===1)
      const choices=new Map([[plan.fields[0].key,'right']])
      ensure(plan.apply(choices).data.er.model.entities[0].name==='second')
      const multi=window.nkDeviceModels.combine([edit(0,'first'),edit(1,'second'),edit(1,'third')])
      ensure(multi.apply(new Map([['data.er',2]])).data.er.model.entities[1].name==='third')
      await fail(()=>multi.apply(new Map()))
      const account=crypto.randomUUID(),pid=crypto.randomUUID()
      const a=await identity(await store('a')),b=await identity(await store('b'))
      const devices=[a,b].map(d=>({...d,status:'trusted'}))
      const A=await vault(account,a,'one'),B=await vault(account,b,'two')
      const saved=await vault(account,a,'retention')
      const sequence=[]
      for(let i=0;i<7;i++){
        const s=edit(0,'name'+i)
        if(i===2)s.history=[{pinned:true,label:'pin',obj:snap}]
        const r=await saved.publish(s,pid,i?[sequence.at(-1).id]:[])
        sequence.push(r)
        if(i!==3)await saved.db.put('ack:'+b.id+':'+r.id,{peer:b.id,id:r.id})
      }
      ensure(await saved.trim([b.id],2)===2)
      const stored=await saved.all()
      ensure(stored.filter(r=>r.compact).every(r=>[sequence[1].id,sequence[4].id].includes(r.id)))
      ensure(heads(stored)[0].id===sequence.at(-1).id)
      ensure((await saved.read(sequence[2])).history[0].pinned)
      const replay=await vault(account,b,'replay')
      await new Promise((ok,no)=>{
        const timeout=setTimeout(()=>no(Error('retention timeout')),5000)
        const ctx={session:'resume',devices:()=>devices,allowed:()=>true,scope:()=>true,paused:()=>false,accept:()=>true,trusted:()=>true,error:no,change:()=>{}}
        const left={readyState:'open',close(){}},right={...left}
        left.send=data=>right.onmessage({data})
        right.send=data=>{
          left.onmessage({data})
          if(data.includes(sequence.at(-1).id)&&data.includes('"ack"')){clearTimeout(timeout);ok()}
        }
        exchange(left,b,{...ctx,vault:saved})
        exchange(right,a,{...ctx,vault:replay,scope:()=>false})
      })
      ensure((await replay.read(heads(await replay.all())[0])).data.er.model.entities[0].name==='name6')
      const base=await A.publish(snap,pid,[])
      const del=await A.publish(snap,pid,[base.id],true)
      const restored=await A.publish(snap,pid,[del.id])
      const branch=await A.publish(edit(0,'off'),pid,[base.id])
      const third=await A.publish(edit(1,'branch'),pid,[base.id])
      ensure(heads(await A.all()).length===3)
      await A.publish(snap,crypto.randomUUID(),[])
      ensure(heads(await A.all()).length===4)
      await B.authenticate(base,devices)
      await fail(()=>B.authenticate({...base,proof:'bad'},devices))
      await fail(()=>B.authenticate(base,[{...a,status:'revoked'}]))
      await fail(()=>B.authenticate(del,devices))
      await fail(()=>B.commit(base))
      ensure(!(await B.all()).length)
      const large=structuredClone(snap)
      large.data.notes={text:b64(crypto.getRandomValues(new Uint8Array(60000)))}
      const target=await A.publish(large,pid,[restored.id,branch.id,third.id])
      const ids=target.meta.blocks
      ensure(ids.length>3)
      let interrupted=false,first=0,resent=[]
      const transfer=async cut=>new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('timeout')),10000)
        const session=crypto.randomUUID()
        const common={session,devices:()=>devices,allowed:()=>true,scope:()=>true,paused:()=>false,accept:()=>true,trusted:()=>true,error:reject,change:()=>{}}
        const left={readyState:'open',close(){}},right={...left}
        left.send=data=>{
          if(data.includes('"block"'))resent.push(JSON.parse(data.slice(1)).id)
          if(data.includes(ids[0])&&data.includes('"block"'))first++
          if(cut&&data.includes(ids[2])&&data.includes('"block"')){
            interrupted=true;clearTimeout(timeout);resolve();return
          }
          if(!interrupted)right.onmessage({data})
        }
        right.send=data=>{
          if(interrupted)return
          left.onmessage({data})
          if(data.includes('"ack"')&&data.includes(target.id)){clearTimeout(timeout);resolve()}
        }
        exchange(left,b,{...common,vault:A})
        exchange(right,a,{...common,vault:B,scope:()=>false})
      })
      await transfer(true)
      for(let i=0;i<100&&!await B.db.get('b:'+ids[0]);i++)await new Promise(r=>setTimeout(r,10))
      ensure(await B.db.get('b:'+ids[0])&&!await B.db.get('r:'+target.id))
      interrupted=false
      await transfer(false)
      ensure(first===1&&(await B.read(target)).data.notes.text===large.data.notes.text)
      await B.commit(target)
      ensure((await B.all()).length===(await A.all()).length)
      await B.db.put('b:'+ids[0],new Uint8Array(1))
      await fail(()=>B.read(target))
      resent=[]
      await transfer(false)
      ensure(resent.length===1&&resent[0]===ids[0])
      ensure((await B.read(target)).data.notes.text===large.data.notes.text)
      ensure((await B.all()).length===(await A.all()).length)
      const {engine}=await import('/__module/engine.js')
      const session={account,ticket:'fixture'}
      const run=await engine({session,who:b,endpoint:'two',current:async()=>session,api:async()=>({devices,bound:[],signals:[],now:Date.now()})},()=>{})
      await run.configure({enabled:true,accept:false})
      await run.tick()
      const peer=devices[0]
      let sent=false
      const ch={readyState:'open',close(){},send(){sent=true}}
      const remote=await vault(account,b,'relay')
      const restricted={vault:remote,session:'local',allowed:()=>true,scope:run.scope,paused:()=>false,trusted:()=>true,error:e=>{throw e}}
      await remote.db.commit(base)
      const push=exchange(ch,peer,restricted)
      await push()
      ensure(!sent)
      await run.configure({accept:true})
      await push()
      ensure(sent)
      run.stop()
      // Reproduce resume during a pending network poll. Waiting for the
      // normal 10s interval would lose the explicit wakeup.
      let entered,release,again,calls=0
      const started=new Promise(resolve=>entered=resolve)
      const gate=new Promise(resolve=>release=resolve)
      const resumed=new Promise(resolve=>again=resolve)
      const recovery=await engine({session,who:b,endpoint:'resume',current:async()=>session,
        api:async()=>{
          if(++calls===1){entered();await gate}else again()
          return {devices:[devices[1]],bound:[],signals:[],now:Date.now()}
        }},()=>{})
      await recovery.configure({enabled:true})
      const polling=recovery.tick()
      await started
      document.dispatchEvent(new Event('freeze'))
      document.dispatchEvent(new Event('resume'))
      release()
      await polling
      let deadline
      try{
        await Promise.race([resumed,new Promise((_,no)=>{deadline=setTimeout(()=>no(Error('resume timeout')),3000)})])
        ensure(calls===2)
      }finally{clearTimeout(deadline);recovery.stop()}
      const key=b64(crypto.getRandomValues(new Uint8Array(32)))
      const wire=[]
      const sender=await discovery(key,account,a.id,async data=>{wire.push(data);return []})
      const receiver=await discovery(key,account,b.id,async data=>data?[]:wire)
      await sender.post({type:'hello'})
      await sender.post({type:'offer',target:b.id,sdp:'private'})
      ensure(!wire.join().includes('private'))
      wire.unshift(wire[1].slice(0,40)+'xxxxx')
      const found=await receiver.poll()
      ensure(found.near.has(a.id)&&found.signals.length===1&&!(await receiver.poll()).signals.length)
      return 'PASS retention, retransfer, field choice, merge, conflict, branches, deletion, restore, idempotency, integrity, interrupted/resumed blocks, encrypted LAN envelopes, wake during poll'
    }"""))
    browser.close()
