"""Use real isolated IndexedDB transactions and the production transfer protocol."""
from pathlib import Path
from playwright.sync_api import sync_playwright

src = Path(__file__).resolve().parents[1] / 'next/device-sync'
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    page = browser.new_page(service_workers='block')
    def local(route):
        url = route.request.url
        if url == 'https://receipt.invalid/':
            return route.fulfill(content_type='text/html', body='<title>Isolated</title>')
        if url.startswith('https://receipt.invalid/') and url.split('/')[-1] in ('vault.js', 'link.js'):
            return route.fulfill(path=src/url.split('/')[-1], content_type='application/javascript')
        route.abort()

    page.route('**/*', local)
    page.goto('https://receipt.invalid/')
    results = page.evaluate("""async()=>{
      const {vault,store,identity,b64}=await import('/vault.js')
      const {exchange}=await import('/link.js')
      const account=crypto.randomUUID(), project=crypto.randomUUID()
      const a=await identity(await store('a')),b=await identity(await store('b'))
      const A=await vault(account,a,'one'),B=await vault(account,b,'two')
      const make=name=>A.publish({format:'deepDB/2',name,data:{}},project,[])
      const first=await make('one'),other=await make('two')
      const devices=[a,b].map(x=>({...x,status:'trusted'}))
      async function receive(){
        const sent=[],errors=[]
        const channel={readyState:'open',bufferedAmount:0,send:s=>sent.push(JSON.parse(s.slice(1)).type),
          close(){this.readyState='closed'}}
        const cfg={allowed:()=>true,scope:()=>false,paused:()=>false,accept:()=>true,devices:()=>devices,
          trusted:()=>true,session:'fixture',vault:B,change(){},error:e=>errors.push(e.message)}
        exchange(channel,a,cfg)
        const send=payload=>channel.onmessage({data:'!'+JSON.stringify(payload)})
        const offer=()=>send({type:'offer',rev:first})
        const block=async id=>send({type:'block',id,data:b64(await A.db.get('b:'+id))})
        return {sent,errors,offer,block,channel,cfg}
      }
      const out={}
      // Simulate a previously valid revision being stored under the wrong key.
      for(const id of other.meta.blocks)await B.db.put('b:'+id,await A.db.get('b:'+id))
      const key='r:'+first.id
      await B.db.put(key,other)
      const bad=await receive()
      await bad.offer()
      out.wrongVersionRejected=!bad.sent.includes('ack')&&bad.errors.length===1
      await B.db.del(key)
      // Change policy after opening the transaction but before its first IDB event.
      let permitted=true
      const write=B.db.commit(first,undefined,()=>{if(!permitted)throw Error('TRUST')})
      permitted=false
      out.revokedWriteRejected=await write.then(()=>false,e=>e.message==='TRUST')&&!await B.db.get(key)
      await B.db.del(key)
      for(const name of ['ack:peer:revision','b:example']){
        let checks=0
        const late=await B.db.put(name,'example',()=>{
          if(++checks===2)throw Error('TRUST')
        }).then(()=>false,e=>e.message==='TRUST')
        out[name.startsWith('ack')?'lateAckBlocked':'lateBlockBlocked']=late&&!await B.db.get(name)
      }
      const partial=await B.db.commit(first,{local:'example',invalid:()=>{}})
        .then(()=>false,e=>e.name==='DataCloneError')
      out.invalidLinkAbortsRevision=partial&&!await B.db.get(key)
      await B.db.del(key)
      const rejected=await receive()
      rejected.cfg.accept=()=>false
      await rejected.offer()
      out.rejectHasNoAck=rejected.sent.join()==='skip'&&!await B.db.get(key)
      const interrupted=await receive()
      await interrupted.offer()
      interrupted.channel.readyState='closed'
      for(const id of first.meta.blocks)await interrupted.block(id)
      out.closedNoAck=!interrupted.sent.includes('ack')&&!await B.db.get(key)
      const lost=await receive()
      await lost.offer()
      lost.cfg.accept=()=>false
      await lost.block(first.meta.blocks[0])
      out.revokedBeforeBlock=!lost.sent.includes('ack')&&!await B.db.get(key)&&
        !await B.db.get('b:'+first.meta.blocks[0])
      // An interrupted earlier transfer may leave corrupt bytes at a valid key.
      const damaged='b:'+first.meta.blocks[0]
      await B.db.put(damaged,new Uint8Array([0]))
      const ok=await receive()
      await ok.offer()
      for(const id of first.meta.blocks)await ok.block(id)
      out.resumedAfterCorruption=ok.sent.join()==='need,ack'&&(await B.read(await B.db.get(key))).name==='one'
      await B.db.put(key,first)
      await B.db.del(damaged)
      const full=await receive()
      full.cfg.limit=1
      await full.offer()
      out.repairHonorsQuota=full.errors.join()==='QUOTA'&&!full.sent.length&&!await B.db.get(damaged)
      const revoked=await receive()
      await revoked.offer()
      revoked.cfg.accept=()=>false
      await revoked.block(first.meta.blocks[0])
      out.repairHonorsRevocation=revoked.sent.join()==='need'&&!await B.db.get(damaged)
      const fixed=await receive()
      await fixed.offer()
      await fixed.block(first.meta.blocks[0])
      out.repairedExisting=fixed.sent.join()==='need,ack'&&(await B.read(await B.db.get(key))).name==='one'
      await B.db.del(key)
      await B.db.del(damaged)
      const clean=await receive()
      await clean.offer()
      for(const id of first.meta.blocks)await clean.block(id)
      out.committed=clean.sent.join()==='need,ack'&&(await B.read(await B.db.get(key))).name==='one'
      const duplicate=await receive()
      await duplicate.offer()
      out.idempotent=duplicate.sent.join()==='ack'&&(await B.all()).length===1
      await duplicate.block(first.meta.blocks[0])
      out.unsolicitedRejected=duplicate.errors.length===1&&duplicate.sent.join()==='ack'
      return out
    }""")
    print(results, flush=True)
    assert all(results.values()), 'Invalid receipt or late write'
