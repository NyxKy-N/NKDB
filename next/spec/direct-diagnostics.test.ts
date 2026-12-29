import {afterEach,describe,expect,it,vi} from 'vitest'
import {transport,visiblePeerIssue} from '../device-sync/link.js'

// No network. Use the actual signaling and timeout paths, with synthetic ICE
// states and reserved candidate names that cannot identify a device.
const host='a=candidate:1 1 udp 100 host.invalid 9000 typ host\r\n'
class Trial {
  connectionState='connecting'
  signalingState='stable'
  iceConnectionState='checking'
  iceGatheringState='complete'
  localDescription={type:'offer',sdp:host}
  remoteDescription={type:'answer',sdp:host}
  channel=Object.assign(new EventTarget(),{label:'nkdb-device-1',readyState:'connecting'})
  createDataChannel(){return this.channel}
  async createOffer(){return this.localDescription}
  async setLocalDescription(){}
  async getStats(){return new Map()}
  close(){}
  onconnectionstatechange?:()=>Promise<void>
  onicecandidateerror?:(event:{errorCode:number})=>void
  async state(value:string){
    this.connectionState=value
    await this.onconnectionstatechange!()
  }
}
async function setup(){
  vi.stubGlobal('RTCPeerConnection',Trial)
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify'])
  const peer={id:'b',online:true,status:'trusted'}
  const servers:string[]=[]
  const api=vi.fn(async()=>{})
  const peers=transport({
    who:{id:'a',key:pair.privateKey},account:'test',devices:()=>[peer],
    ice:()=>servers,allowed:()=>peer.status==='trusted',change:vi.fn(),api,
    vault:{db:{},all:async()=>[]},error:vi.fn()
  })
  const start=async()=>{
    await peers.update([])
    return peers.links.get('b').pc as Trial
  }
  const fail=async()=>{
    const pc=await start()
    await pc.state('failed')
    return peers.issue('b')
  }
  return {peer,peers,servers,api,start,fail}
}
afterEach(()=>vi.unstubAllGlobals())

describe('device transfer diagnostics',()=>{
  it('requires consecutive host-only failures and clears the streak on recovery or close',async()=>{
    const {peers,start,fail}=await setup()
    expect(await fail()).toBe('path')
    expect(await fail()).toBe('direct-stalled')
    const pc=await start()
    await pc.state('connected')
    expect(peers.issue('b')).toBeUndefined()
    await pc.state('failed')
    expect(peers.issue('b')).toBe('path')
    expect(await fail()).toBe('path')
    peers.close()
    expect(await fail()).toBe('path')
  })
  it('counts an expired attempt only after signaling and candidate gathering',async()=>{
    const {peers,start}=await setup()
    const expire=async()=>{
      peers.links.get('b').at=Date.now()-66000
      await peers.update([])
      return peers.issue('b')
    }
    await start()
    peers.links.get('b').signaled=false
    expect(await expire()).toBe('timeout')
    expect(await expire()).toBe('timeout')
    expect(await expire()).toBe('direct-stalled')
  })
  it.each(['missing','mixed','malformed','gathering','signaling','servers','ice-connected'])(
    'does not diagnose a stalled direct path with %s',async kind=>{
      const {start,fail,servers,peers}=await setup()
      expect(await fail()).toBe('path')
      const pc=await start()
      if(kind==='missing')pc.remoteDescription.sdp=''
      if(kind==='mixed')pc.localDescription.sdp+=host.replace('typ host','typ relay')
      if(kind==='malformed')pc.remoteDescription.sdp+='a=candidate:unknown\r\n'
      if(kind==='gathering')pc.iceGatheringState='gathering'
      if(kind==='signaling')pc.signalingState='have-local-offer'
      if(kind==='servers')servers.push('stun:server.invalid')
      if(kind==='ice-connected')pc.iceConnectionState='connected'
      await pc.state('failed')
      expect(peers.issue('b')).toBe('path')
      servers.length=0
      expect(await fail()).toBe('path')
    })
  it.each([[401,'credentials'],[438,'credentials'],[701,'unreachable']] as const)(
    'preserves ICE error %i',async(code,reason)=>{
      const {start,fail,peers}=await setup()
      await fail()
      const pc=await start()
      pc.onicecandidateerror!({errorCode:code})
      await pc.state('failed')
      expect(peers.issue('b')).toBe(reason)
      expect(await fail()).toBe('path')
    })
  it('preserves signaling errors and resets on revoked or offline peers',async()=>{
    const {api,peer,peers,start,fail}=await setup()
    await fail()
    api.mockRejectedValueOnce(Error('403'))
    await expect(start()).rejects.toThrow('403')
    expect(peers.issue('b')).toBe('signaling')
    expect(await fail()).toBe('path')
    peer.status='revoked'
    await peers.update([])
    expect(peers.issue('b')).toBeUndefined()
    peer.status='trusted'
    expect(await fail()).toBe('path')
    peer.online=false
    await peers.update([])
    peer.online=true
    expect(await fail()).toBe('path')
  })
  it('distinguishes an interrupted channel even if it closed before ICE failed',async()=>{
    const {start,fail,peers}=await setup()
    await fail()
    const pc=await start()
    pc.channel.readyState='open'
    pc.channel.dispatchEvent(new Event('open'))
    pc.channel.readyState='closed'
    await pc.state('failed')
    expect(peers.issue('b')).toBe('interrupted')
    expect(await fail()).toBe('path')
  })
  it('only offers network settings to active, online, trusted peers',()=>{
    vi.stubGlobal('navigator',{onLine:true})
    const peer={id:'b',status:'trusted',online:true}
    const run={devices:[peer],status:'trusted',active:true,prefs:{blocked:[]},
      peers:{issue:()=> 'direct-stalled',links:new Map()}}
    expect(visiblePeerIssue(run,'b')).toBe('direct-stalled')
    for(const override of [{active:false},{retrying:true},{offline:true},{iceMode:'TURN'},
      {status:'403'},{status:'pending'},{status:'revoked'},{prefs:{blocked:['b']}},
      {devices:[]},{devices:[{...peer,online:false}]},{devices:[{...peer,status:'revoked'}]},
      {devices:[{...peer,status:'pending'}]}]){
      expect(visiblePeerIssue({...run,...override},'b')).toBeUndefined()
    }
    vi.stubGlobal('navigator',{onLine:false})
    expect(visiblePeerIssue(run,'b')).toBeUndefined()
  })
})
