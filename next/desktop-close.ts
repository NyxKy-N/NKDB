import {getCurrentWindow} from '@tauri-apps/api/window'

type Disk={needsFlush:boolean,failed:boolean,flush:()=>Promise<void>}
type Host=Window & {
  __TAURI_INTERNALS__?:{metadata?:{currentWindow?:{label:string}}}
  DDB?:{room?:{active:boolean,saveFailed?:boolean}}
  WS?:{
    leave:()=>Promise<boolean>
    hasUnsaved:()=>boolean
    registry:{plans:()=>unknown[]}
    t:(en:string,it:string,zh:string)=>string
  }
}

// Register on the native main window only. Child frames and web installations
// must never gain their own close handshakes or a second storage owner.
export async function protectDesktopClose(disk:Disk,warn:()=>string){
  const host=window as Host
  if(window.top!==window||host.__TAURI_INTERNALS__?.metadata?.currentWindow?.label!=='main')return
  const win=getCurrentWindow()
  let closing=false
  const unlisten=await win.onCloseRequested(async event=>{
    // Tauri waits for this handler. Never let a second Alt+F4 bypass a dialog.
    event.preventDefault()
    if(closing)return
    closing=true
    let destroyed=false
    const focused=document.activeElement
    try{
      const ws=host.WS
      if(ws){
        if(focused instanceof HTMLElement&&focused.matches('input,textarea,[contenteditable=true]'))focused.blur()
        const plans=ws.registry.plans()
        if(plans.length&&!confirm(ws.t(
          'A project move is pending. Keep the recovery record and close?',
          'Uno spostamento è in sospeso. Conservare il registro di ripristino e chiudere?',
          '仍有项目尚未完成移动，保留恢复记录并关闭吗？'
        )))return
        if(!await ws.leave())return
      }
      // A revision conflict or edits arriving during IPC must keep the window
      // open. Never retry a stale snapshot by forcing it over a newer revision.
      if(disk.needsFlush||disk.failed)await disk.flush()
      const room=host.DDB?.room
      if(disk.needsFlush||disk.failed||room?.saveFailed||(!room?.active&&ws?.hasUnsaved())){
        alert(warn())
        return
      }
      await win.destroy()
      destroyed=true
    }catch{
      alert(warn())
    }finally{
      if(!destroyed){
        closing=false
        if(focused instanceof HTMLElement&&focused.isConnected&&document.activeElement===document.body)
          focused.focus({preventScroll:true})
      }
    }
  })
  window.addEventListener('pagehide',event=>{if(!event.persisted)unlisten()})
}
