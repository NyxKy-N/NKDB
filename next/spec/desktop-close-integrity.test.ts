import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest'
import {protectDesktopClose} from '../desktop-close'

const native=vi.hoisted(()=>({onCloseRequested:vi.fn(),destroy:vi.fn()}))
vi.mock('@tauri-apps/api/window',()=>({getCurrentWindow:()=>native}))

describe('native close after asynchronous approval',()=>{
  let host:Window & Record<string,any>
  let requests:()=>Promise<void>
  let generation=0
  let plans:string[]=[]
  const checkpoint=vi.fn()
  beforeEach(async()=>{
    plans=[]
    generation=0
    const room={active:false,saveFailed:false,updateToken:()=>{
      const snapshot=generation
      return ()=>snapshot===generation
    }}
    host=Object.assign(new EventTarget(),{
      DDB:{room},WS:{leave:async()=>true,registry:{plans:()=>plans},hasUnsaved:()=>false},
      __TAURI_INTERNALS__:{metadata:{currentWindow:{label:'main'}}}
    }) as unknown as Window & Record<string,any>
    Object.defineProperty(host,'top',{value:host})
    host.addEventListener('nkdb:confirmed-close',checkpoint)
    vi.stubGlobal('window',host)
    vi.stubGlobal('__EXAM__',false)
    vi.stubGlobal('navigator',{})
    vi.stubGlobal('alert',vi.fn())
    vi.stubGlobal('HTMLElement',class{})
    vi.stubGlobal('document',{activeElement:null})
    native.onCloseRequested.mockImplementation(async fn=>{requests=()=>fn({preventDefault:vi.fn()})})
    await protectDesktopClose({needsFlush:false,failed:false,flush:async()=>{}},()=> 'unsaved')
  })
  afterEach(()=>{vi.unstubAllGlobals();vi.resetAllMocks()})
  it('lets device cancellation veto discard before removing the draft',async()=>{
    const discard=vi.fn()
    host.nkDeviceExit=vi.fn(async()=>false)
    host.WS.leave=async(approve?:()=>Promise<boolean>)=>{
      if(approve&&!await approve())return false
      discard()
      return true
    }
    await requests()
    expect(host.nkDeviceExit).toHaveBeenCalledTimes(1)
    expect(discard).not.toHaveBeenCalled()
    expect(native.destroy).not.toHaveBeenCalled()
  })
  it('does not close when another room is joined during device exit',async()=>{
    host.DDB.room.active=true
    host.nkDeviceExit=async()=>{generation++;return true}
    await requests()
    expect(native.destroy).not.toHaveBeenCalled()
  })
  it('reopens the persisted view after hiding an explicitly discarded draft',async()=>{
    const reload=vi.fn(),replaceState=vi.fn()
    vi.stubGlobal('location',{href:'http://localhost/?project=temp#/tools/er',reload})
    vi.stubGlobal('history',{state:null,replaceState})
    host.nkBackground=true
    host.__TAURI_INTERNALS__.invoke=vi.fn()
    host.WS.leave=async()=>{host.WS.dropped=true;return true}
    Object.assign(document,{documentElement:{lang:'en'}})
    await requests()
    expect(host.__TAURI_INTERNALS__.invoke).toHaveBeenCalledWith('device_hide',{lang:'en'})
    expect(replaceState).toHaveBeenCalledWith(null,'','http://localhost/#/tools/er')
    expect(reload).toHaveBeenCalledTimes(1)
    expect(native.destroy).not.toHaveBeenCalled()
  })
  it('does not checkpoint a different pending move after a lock wait',async()=>{
    vi.stubGlobal('navigator',{locks:{request:async(_name:string,run:()=>void)=>{
      plans=['late']
      run()
    }}})
    await requests()
    expect(checkpoint).not.toHaveBeenCalled()
    expect(native.destroy).not.toHaveBeenCalled()
  })
  it('still closes after a clean checkpoint',async()=>{
    await requests()
    expect(checkpoint).toHaveBeenCalledTimes(1)
    expect(native.destroy).toHaveBeenCalledTimes(1)
  })
})
