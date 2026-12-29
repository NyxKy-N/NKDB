import {describe,expect,it,vi} from 'vitest'
import {exchange} from '../device-sync/link.js'
import {hash} from '../device-sync/vault.js'

// The relay remains approved in every test. Only the original author's
// permission or the selected project's policy changes during an operation.
async function relay(outbound=false){
  const data=new Uint8Array([5,4,3,2,1])
  const block=await hash(data)
  const revision={id:'r',meta:{project:'project',origin:'author',parents:[],blocks:[block]}}
  const channel={
    readyState:'open',bufferedAmount:0,send:vi.fn(),
    close:vi.fn(()=>{channel.readyState='closed'}),
    onopen:undefined as undefined|(()=>Promise<void>),
    onmessage:undefined as undefined|((event:{data:string})=>Promise<void>)
  }
  const config={approved:true,paused:false}
  const write=vi.fn()
  const db={
    get:vi.fn(async(key:string)=>key==='b:'+block?data:undefined),
    put:vi.fn(),list:vi.fn(async()=>[])
  }
  const vault={
    db,authenticate:vi.fn(),all:vi.fn(async()=>outbound?[revision]:[]),
    commit:vi.fn(async(_rev:unknown,_link:unknown,guard:()=>void)=>{guard();write()})
  }
  const ctx={
    session:'active',vault,devices:()=>[],allowed:(id:string)=>id==='relay',
    trusted:(id:string)=>id==='author'&&config.approved,
    accept:()=>true,scope:()=>true,paused:()=>config.paused,
    received:vi.fn(),change:vi.fn(),error:vi.fn()
  }
  exchange(channel,{id:'relay'},ctx)
  await channel.onopen!()
  const receive=(payload:object)=>channel.onmessage!({data:'!'+JSON.stringify(payload)})
  const offer=()=>receive({type:'offer',rev:revision})
  return {receive,offer,channel,ctx,vault,config,block,write,data}
}

describe('authorization of relayed revisions',()=>{
  it('guards the final write after asynchronous decompression',async()=>{
    const r=await relay()
    r.vault.commit.mockImplementationOnce(async(_rev,_link,guard)=>{
      r.config.approved=false
      guard()
      r.write()
    })
    await r.offer()
    expect(r.ctx.error).toHaveBeenCalledOnce()
    expect(r.write).not.toHaveBeenCalled()
    expect(r.ctx.received).not.toHaveBeenCalled()
    expect(r.channel.send).not.toHaveBeenCalled()
  })
  it('does not send a block if its author was revoked during the read',async()=>{
    const r=await relay(true)
    r.vault.db.get.mockImplementationOnce(async()=>{r.config.approved=false;return r.data})
    await r.receive({type:'need',id:'r',missing:[r.block]})
    expect(r.ctx.error).toHaveBeenCalledOnce()
    expect(r.channel.send).toHaveBeenCalledTimes(1)
    expect(r.channel.send.mock.calls[0]![0]).toContain('"offer"')
    expect(r.vault.db.put).not.toHaveBeenCalled()
  })
  it('rejects a receipt for a paused project, allowing a new connection to retry',async()=>{
    const first=await relay(true)
    first.config.paused=true
    await first.receive({type:'ack',id:'r'})
    expect(first.vault.db.put).not.toHaveBeenCalled()
    expect(first.channel.close).toHaveBeenCalledOnce()
    const retry=await relay(true)
    await retry.receive({type:'ack',id:'r'})
    expect(retry.vault.db.put).toHaveBeenCalledWith('ack:relay:r',expect.objectContaining({peer:'relay',id:'r'}),expect.any(Function))
  })
  it('announces a verified commit to other channels only after sending its receipt',async()=>{
    const r=await relay()
    await r.offer()
    expect(r.write).toHaveBeenCalledOnce()
    expect(r.ctx.received).toHaveBeenCalledWith('relay')
    expect(r.channel.send.mock.calls[0]![0]).toContain('"ack"')
    expect(r.write.mock.invocationCallOrder[0]).toBeLessThan(r.channel.send.mock.invocationCallOrder[0]!)
    expect(r.channel.send.mock.invocationCallOrder[0]).toBeLessThan(r.ctx.received.mock.invocationCallOrder[0]!)
  })
  it('applies the packet budget to the final fragment too',async()=>{
    const r=await relay()
    for(let i=0;i<24;i++)await r.channel.onmessage!({data:'+'+' '.repeat(12000)})
    await r.channel.onmessage!({data:'!'+' '.repeat(12000)})
    expect(r.ctx.error).toHaveBeenCalledWith(expect.objectContaining({message:'SIZE'}))
    expect(r.write).not.toHaveBeenCalled()
  })
})
