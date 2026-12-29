import {describe,expect,it,vi} from 'vitest'
import {channelReady,exchange,scanPeer} from '../device-sync/link.js'

// The transport owns real ordering, allow/deny decisions and receipts. Only
// the channel and storage boundary are replaced with a local, empty fixture.
function fixture(initial='connecting'){
  const peer={id:'receiver'}
  let trusted=true
  const channel={
    readyState:initial,bufferedAmount:0,send:vi.fn(),
    close:vi.fn(()=>{channel.readyState='closed'}),
    onopen:undefined as undefined|(()=>Promise<void>),
    onmessage:undefined as undefined|((event:{data:string})=>Promise<void>)
  }
  const revision={id:'first',meta:{project:'fixture',origin:'source',parents:[],blocks:[]}}
  const db={get:vi.fn(),put:vi.fn(),list:vi.fn(async():Promise<{peer:string,session:string,id:string}[]>=>[])}
  const vault={db,all:vi.fn(async()=>[revision]),authenticate:vi.fn(),commit:vi.fn()}
  const ctx={session:'current',vault,scope:()=>true,paused:()=>false,devices:()=>[],
    allowed:()=>trusted,trusted:()=>trusted,accept:()=>true,change:vi.fn(),error:vi.fn()}
  const push=exchange(channel,peer,ctx)
  const receive=(payload:object)=>channel.onmessage!({data:'!'+JSON.stringify(payload)})
  return {vault,channel,ctx,revision,push,receive,revoke:()=>{trusted=false}}
}

describe('device transfer lifecycle',()=>{
  it.each([{session:'expired',peer:'receiver'},{session:'current',peer:'different'}])(
    'does not skip work based on a mismatched receipt %j',async receipt=>{
      const f=fixture()
      f.vault.db.list.mockResolvedValueOnce([{...receipt,id:'first'}])
      f.channel.readyState='open'
      await f.channel.onopen!()
      expect(f.channel.send).toHaveBeenCalledOnce()
      expect(f.channel.send.mock.calls[0]![0]).toContain('"offer"')
    })
  it('rejects a receipt for a different revision',async()=>{
    const f=fixture('open')
    await f.receive({type:'ack',id:'another'})
    expect(f.vault.db.put).not.toHaveBeenCalled()
    expect(f.channel.close).toHaveBeenCalledOnce()
  })
  it('coalesces revisions made during a disconnected ICE path',()=>{
    const link={pc:{connectionState:'disconnected'},channel:{readyState:'open'},push:vi.fn()}
    scanPeer(link,true)
    scanPeer(link,true)
    expect(link.push).not.toHaveBeenCalled()
    link.pc.connectionState='connected'
    scanPeer(link)
    scanPeer(link)
    expect(link.push).toHaveBeenCalledTimes(1)
  })
  it('does not store a revision after trust changes during verification',async()=>{
    const f=fixture('open')
    f.vault.authenticate.mockImplementationOnce(async()=>f.revoke())
    await f.receive({type:'offer',rev:f.revision})
    expect(f.vault.commit).not.toHaveBeenCalled()
    expect(f.ctx.error).toHaveBeenCalledOnce()
    expect(f.ctx.change).not.toHaveBeenCalled()
    expect(f.channel.send.mock.calls.some(([s])=>s.includes('"ack"'))).toBe(false)
  })
  it('only considers an open data channel on a connected peer ready',()=>{
    const link={pc:{connectionState:'connected'},channel:{readyState:'connecting'}}
    expect(channelReady(undefined)).toBe(false)
    expect(channelReady(link)).toBe(false)
    link.channel.readyState='open'
    expect(channelReady(link)).toBe(true)
    link.pc.connectionState='disconnected'
    expect(channelReady(link)).toBe(false)
  })
  it('coalesces activation before the channel is ready with a single initial scan',async()=>{
    const f=fixture()
    await f.push()
    expect(f.channel.send).not.toHaveBeenCalled()
    expect(f.channel.close).not.toHaveBeenCalled()
    f.channel.readyState='open'
    await f.channel.onopen!()
    expect(f.vault.all).toHaveBeenCalledTimes(1)
    expect(f.channel.send).toHaveBeenCalledTimes(1)
    expect(f.vault.db.put).not.toHaveBeenCalled()
    await f.receive({type:'ack',id:'first'})
    expect(f.vault.db.put).toHaveBeenCalledWith('ack:receiver:first',
      expect.objectContaining({id:'first',peer:'receiver',session:'current'}),expect.any(Function))
  })
  it('does not rescan on an open event delivered after attachment',async()=>{
    const f=fixture('open')
    await f.channel.onopen!()
    await f.receive({type:'ack',id:'first'})
    expect(f.vault.all).toHaveBeenCalledTimes(1)
    expect(f.channel.send).toHaveBeenCalledTimes(1)
  })
  it('does not count skip as success and allows retry',async()=>{
    const f=fixture('open')
    await f.receive({type:'skip',id:'first'})
    expect(f.vault.db.put).not.toHaveBeenCalled()
    await f.push()
    expect(f.channel.send).toHaveBeenCalledTimes(2)
    await f.receive({type:'ack',id:'first'})
    expect(f.vault.db.put).toHaveBeenCalledTimes(1)
  })
  it('refuses late receipts after device revocation',async()=>{
    const f=fixture('open')
    await f.channel.onopen!()
    f.revoke()
    await f.receive({type:'ack',id:'first'})
    expect(f.channel.close).toHaveBeenCalled()
    expect(f.vault.db.put).not.toHaveBeenCalled()
    expect(f.ctx.change).not.toHaveBeenCalled()
  })
  it('does not confirm a copy when the store rejects the commit',async()=>{
    const f=fixture('open')
    f.vault.commit.mockRejectedValueOnce(Error('QUOTA'))
    await f.receive({type:'offer',rev:f.revision})
    expect(f.vault.commit).toHaveBeenCalledOnce()
    expect(f.ctx.error).toHaveBeenCalledOnce()
    expect(f.ctx.change).not.toHaveBeenCalled()
    expect(f.channel.send.mock.calls.some(([s])=>s.includes('"ack"'))).toBe(false)
  })
})
