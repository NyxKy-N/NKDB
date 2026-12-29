import {afterEach,expect,it,vi} from 'vitest'
import {transport} from '../device-sync/link.js'
import {b64,hash,sign} from '../device-sync/vault.js'

const mdns='a=candidate:1 1 udp 100 fixture.local 9000 typ host\r\n'
async function fixture(sdp=mdns,answer=false){
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify'])
  const raw=new Uint8Array(await crypto.subtle.exportKey('spki',pair.publicKey))
  const peer={id:await hash(raw),pub:b64(raw),online:true,status:'trusted'}
  const who={id:answer?'!':'~',key:pair.privateKey}
  const begin=vi.fn(()=>42),end=vi.fn(),remote=vi.fn(async()=>{})
  vi.stubGlobal('NKCompanion',{beginIceMulticast:begin,endIceMulticast:end})
  vi.stubGlobal('RTCPeerConnection',class {
    connectionState='connecting'
    iceGatheringState='complete'
    localDescription={type:answer?'offer':'answer',sdp:''}
    createDataChannel(){return Object.assign(new EventTarget(),{label:'nkdb-device-1',readyState:'connecting'})}
    createOffer(){return this.localDescription}
    createAnswer(){return this.localDescription}
    setLocalDescription(){}
    setRemoteDescription=remote
    async getStats(){return new Map()}
    close(){}
  })
  const peers=transport({who,account:'fixture',devices:()=>[peer],ice:()=>[],
    allowed:()=>peer.status==='trusted',change:vi.fn(),api:vi.fn(),vault:{db:{},all:async()=>[]}})
  if(answer)await peers.update([])
  const session=answer?peers.links.get(peer.id).session:'test'
  const type=answer?'answer':'offer'
  const proof=await sign(pair.privateKey,[1,'fixture',peer.id,who.id,session,type,sdp])
  const receive=(payload=sdp)=>peers.update([{from:peer.id,session,type,sdp:payload,proof}])
  return {peers,peer,begin,end,remote,receive}
}
afterEach(()=>vi.unstubAllGlobals())

it.each([true,false])('bounds multicast to signed mDNS negotiation (answer %s)',async answer=>{
  const {peers,peer,begin,end,remote,receive}=await fixture(mdns,answer)
  await receive()
  expect(begin).toHaveBeenCalledWith()
  expect(begin.mock.invocationCallOrder[0]).toBeLessThan(remote.mock.invocationCallOrder[0])
  expect(end).not.toHaveBeenCalled()
  const pc=peers.links.get(peer.id).pc
  pc.connectionState='connected'
  await pc.onconnectionstatechange()
  expect(end).toHaveBeenCalledWith(42)
  peers.close()
  expect(end).toHaveBeenCalledTimes(1)
})
it('releases pending holds on rejection, revocation or shutdown',async()=>{
  const {peers,peer,end,remote,receive}=await fixture()
  remote.mockRejectedValueOnce(Error('description'))
  await expect(receive()).rejects.toThrow('description')
  expect(end).toHaveBeenCalledTimes(1)
  await receive()
  peer.status='revoked'
  await peers.update([])
  expect(end).toHaveBeenCalledTimes(2)
  peer.status='trusted'
  await receive()
  peers.close()
  expect(end).toHaveBeenCalledTimes(3)
})
it('does not request a lock on numeric host candidates',async()=>{
  const {peers,begin,receive}=await fixture(mdns.replace('fixture.local','192.0.2.1'))
  await receive()
  peers.close()
  expect(begin).not.toHaveBeenCalled()
})
it('rejects altered descriptions before asking Android to receive multicast',async()=>{
  const {peers,begin,receive,remote}=await fixture()
  await expect(receive(mdns.replace('fixture','changed'))).rejects.toThrow('INVALID')
  expect(begin).not.toHaveBeenCalled()
  expect(remote).not.toHaveBeenCalled()
  peers.close()
})
it('continues with ordinary ICE when multicast is unavailable',async()=>{
  const {peers,begin,end,receive,remote}=await fixture()
  begin.mockImplementationOnce(()=>{throw Error('unavailable')}).mockReturnValueOnce(0)
  await receive()
  await receive()
  peers.close()
  expect(remote).toHaveBeenCalledTimes(2)
  expect(end).not.toHaveBeenCalled()
})
