import {getCurrentWindow} from '@tauri-apps/api/window'

declare const __EXAM__:boolean
type Disk={needsFlush:boolean,failed:boolean,flush:()=>Promise<void>}
type Host=Window & {
  __TAURI_INTERNALS__?:{metadata?:{currentWindow?:{label:string}}}
  DDB?:{room?:{active:boolean,saveFailed?:boolean,updateToken?:()=>()=>boolean}}
  WS?:{
    leave:(beforeDiscard?:()=>Promise<boolean>)=>Promise<boolean>
    dropped?:boolean
    hasUnsaved:()=>boolean
    registry:{plans:()=>unknown[]}
    t:(en:string,it:string,zh:string)=>string
  }
}

// Each top-level native editor owns its own pending drafts and close guard.
export async function protectDesktopClose(disk:Disk,warn:()=>string){
  const host=window as Host
  const label=host.__TAURI_INTERNALS__?.metadata?.currentWindow?.label||''
  if(window.top!==window||!(label==='main'||(/^editor-[0-9]+$/.test(label)&&!__EXAM__)))return
  const win=getCurrentWindow()
  let closing=false
  const unlisten=await win.onCloseRequested(async event=>{
    // Tauri waits for this handler. Never let a second Alt+F4 bypass a dialog.
    event.preventDefault()
    if(closing)return
    closing=true
    let destroyed=false
    const focused=document.activeElement
    const ws=host.WS
    try{
      const room=host.DDB?.room
      const active=room?.active
      const sameSession=room?.updateToken?.()
      let reviewed:string|undefined
      const unchanged=()=>host.WS===ws&&host.DDB?.room===room&&active===room?.active&&
        !room?.saveFailed&&(!sameSession||sameSession())&&
        (!ws||JSON.stringify(ws.registry.plans())===reviewed)
      const ready=()=>unchanged()&&!disk.needsFlush&&!disk.failed&&(!ws||active||!ws.hasUnsaved())
      const background=()=>!__EXAM__&&label==='main'&&!!(host as Window&{nkBackground?:boolean}).nkBackground
      let verified=false
      const verifyDevice=async()=>{
        if(!__EXAM__&&label==='main'&&!background()&&!verified){
          const verify=(host as Window&{nkDeviceExit?:()=>Promise<boolean>}).nkDeviceExit
          if(verify&&!await verify())return false
          verified=true
        }
        return unchanged()
      }
      if(ws){
        if(focused instanceof HTMLElement&&focused.matches('input,textarea,[contenteditable=true]'))focused.blur()
        const plans=ws.registry.plans()
        reviewed=JSON.stringify(plans)
        if(plans.length&&!confirm(ws.t(
          'A project move is pending. Keep the recovery record and close?',
          'Uno spostamento è in sospeso. Conservare il registro di ripristino e chiudere?',
          '仍有项目尚未完成移动，保留恢复记录并关闭吗？'
        )))return
        if(!await ws.leave(verifyDevice))return
      }
      // A revision conflict or edits arriving during IPC must keep the window
      // open. Never retry a stale snapshot by forcing it over a newer revision.
      if(disk.needsFlush||disk.failed)await disk.flush()
      if(!ready()){
        alert(warn())
        return
      }
      if(background()){
        await (window as unknown as {__TAURI_INTERNALS__:{invoke:(cmd:string,args:object)=>Promise<void>}}).__TAURI_INTERNALS__.invoke('device_hide',{lang:document.documentElement.lang.split('-')[0]})
        return
      }
      if(!__EXAM__&&label==='main'){
        if(!await verifyDevice())return
        if(!ready()){alert(warn());return}
      }
      if(!room?.active){
        const checkpoint=()=>{
          if(!ready())return false
          window.dispatchEvent(new Event('nkdb:confirmed-close'))
          return true
        }
        // Serialize read/merge/write across WebViews sharing one profile.
        const recorded=navigator.locks?await navigator.locks.request('nkdb:undo-close',checkpoint):checkpoint()
        if(!recorded||!ready()){alert(warn());return}
      }
      await win.destroy()
      destroyed=true
    }catch{
      alert(warn())
    }finally{
      if(!destroyed){
        closing=false
        // A hidden window or failed native destroy can outlive a confirmed
        // discard. Reopen persisted state instead of leaving writes disabled.
        if(ws?.dropped&&host.WS===ws&&!ws.hasUnsaved()&&!disk.failed&&!disk.needsFlush){
          const url=new URL(location.href)
          url.searchParams.delete('project')
          history.replaceState(history.state,'',url.href)
          location.reload()
        }
        if(focused instanceof HTMLElement&&focused.isConnected&&document.activeElement===document.body)
          focused.focus({preventScroll:true})
      }
    }
  })
  window.addEventListener('pagehide',event=>{if(!event.persisted)unlisten()})
}
