import {singleOwner,workspaceUI} from './workspace-runtime'
import {prepareEditorSurface,prepareAurora,prepareSaveFeedback,saveAurora} from './save-aurora'
import {showDialog,closeDialog} from './dialog-motion'
import type {Translate} from './projects'
export function question(t:Translate,message:string,labels?:string[]){
  return new Promise<number>(resolve=>{
    const dlg=document.createElement('dialog')
    dlg.className='ws-dialog nk-leave'
    dlg.setAttribute('aria-labelledby','nk-leave-title')
    const options=labels||[t('Save and leave','Salva ed esci','保存并离开'),t('Don’t save','Non salvare','不保存'),t('Cancel','Annulla','取消')]
    const ui=workspaceUI()
    const select=(index:number)=>closeDialog(dlg,String(index))
    if(ui){
      const {reactElement,Fragment,ActionButton}=ui
      ui.mount(reactElement(Fragment,null,reactElement('h2',{id:'nk-leave-title'},message),
        reactElement('div',{className:'ws-row'},options.map((value,i)=>
          reactElement(ActionButton,{key:i,type:'button',className:i===0?'btn btn--primary':'btn',
            onClick:()=>select(i)},value)))),dlg)
    }else{
      // Recovery can ask while the offline UI chunk is still loading.
      const title=document.createElement('h2')
      title.id='nk-leave-title'
      title.textContent=message
      const buttons=document.createElement('div')
      buttons.className='ws-row'
      options.forEach((value,i)=>{
        const button=document.createElement('button')
        button.textContent=value
        button.className=i===0?'btn btn--primary':'btn'
        button.onclick=()=>select(i)
        buttons.append(button)
      })
      dlg.append(title,buttons)
    }
    dlg.onclose=()=>{ui?.mount(null,dlg);dlg.remove()}
    document.body.append(dlg)
    showDialog(dlg,undefined,v=>resolve(v===''?-1:Number(v)))
  })
}
export type SaveTiming=import('./history-transaction').HistoryTiming&{
  intent:number,confirmed:number,requested?:number,acquired?:number,persisted?:number
}
type UploadState='pending'|'conflict'|'synced'|'failed'|undefined
type Hooks={autoSaveEnabled?:()=>boolean,t:Translate,save:(timing:SaveTiming)=>Promise<boolean>,leave:()=>Promise<boolean>,dirty:()=>boolean,
  owner:()=>string,updated?:()=>number,uploadState?:()=>UploadState,
  busy:()=>boolean,room:()=>boolean,linked:()=>boolean,failed:()=>boolean,name:()=>string}
const claimControls=singleOwner()
export function saveControls({autoSaveEnabled,t,save,leave,dirty,busy,room,linked,failed,name,owner,updated,uploadState}:Hooks){
  const {signal,dispose}=claimControls()
  prepareEditorSurface()
  const button=document.createElement('button'),status=document.createElement('span')
  const infoButton=document.createElement('button')
  button.type='button'
  button.id='nk-save'
  button.dataset.i18nSkip=''
  button.className='btn'
  status.id='nk-save-state'
  status.setAttribute('role','status')
  infoButton.type='button'
  infoButton.setAttribute('aria-haspopup','dialog')
  status.dataset.i18nSkip=''
  const statusBox=document.createElement('span'),statusText=document.createElement('span')
  statusBox.className='nk-save-message'
  statusBox.append(statusText)
  infoButton.append(statusBox)
  status.append(infoButton)
  const disk='M4 5Q4 3 6 3H15L20 8V19Q20 21 18 21H6Q4 21 4 19ZM8 3V9H15V3M8 21V14H16V21'
  const glyphs=['M12 3A9 9 0 1 1 3 12','M4 13L10 19L21 5']
  let mounted:ReturnType<typeof workspaceUI>
  let shownLabel:string|undefined,shownFeedback:string|undefined
  let fallback:{caption:Text,text:HTMLElement}|undefined
  function paintButton(label:string,feedback:string){
    const runtime=mounted??workspaceUI()
    // A parent workspace unmount can retire a nested React root before
    // this stable button moves to the next toolbar.
    if(button.childElementCount&&runtime===mounted&&shownLabel===label&&shownFeedback===feedback)return
    if(runtime){
      const {reactElement,Fragment}=runtime
      runtime.mount(reactElement(Fragment,null,
        reactElement('span',null,
          reactElement('svg',{className:'nk-save-icon','aria-hidden':'true',viewBox:'0 0 24 24',width:16,height:16,fill:'none'},
            reactElement('path',{d:disk})),label),
        reactElement('span',{className:'nk-save-result','aria-hidden':'true'},
          reactElement('svg',{viewBox:'0 0 24 24',width:16,height:16,fill:'none'},
            glyphs.map(d=>reactElement('path',{key:d,d,pathLength:1}))),
          reactElement('span',null,feedback))),button)
      mounted=runtime
      fallback=undefined
    }else{
      // The capture-phase shortcut must remain usable during a failed
      // workspace chunk reload. Never fetch React for the landing page.
      if(!fallback||!button.childElementCount){
        const caption=document.createElement('span'),text=document.createElement('span')
        const result=document.createElement('span')
        result.className='nk-save-result'
        result.setAttribute('aria-hidden','true')
        const path=document.createElementNS('http://www.w3.org/2000/svg','svg')
        path.setAttribute('viewBox','0 0 24 24')
        path.setAttribute('width','16')
        path.setAttribute('height','16')
        path.setAttribute('fill','none')
        for(const d of glyphs){
          const stroke=document.createElementNS(path.namespaceURI!,'path')
          stroke.setAttribute('d',d)
          stroke.setAttribute('pathLength','1')
          path.append(stroke)
        }
        const icon=path.cloneNode(false) as SVGSVGElement
        icon.classList.add('nk-save-icon')
        icon.setAttribute('aria-hidden','true')
        const face=document.createElementNS(path.namespaceURI!,'path')
        face.setAttribute('d',disk)
        icon.append(face)
        const captionText=document.createTextNode(label)
        caption.append(icon,captionText)
        result.append(path,text)
        button.append(caption,result)
        fallback={caption:captionText,text}
      }
      fallback.caption.textContent=label
      fallback.text.textContent=feedback
    }
    shownLabel=label
    shownFeedback=feedback
  }
  let pending=0,feedbackTimer=0,request=0
  type Phase='idle'|'pending'|'saving'|'saved'|'retry'|'upload'
  let phase:Phase='idle'
  // Preserve the toolbar's entry layers for an immediate keyboard save. Never
  // keep a GPU reservation for the lifetime of an idle editor or a hidden tab.
  let entryTimer=0
  function releaseEntry(){
    if(!entryTimer)return
    clearTimeout(entryTimer)
    entryTimer=0
    document.body.removeAttribute('data-nk-save-entry')
  }
  function releaseWhenIdle(){
    if(phase==='pending'||phase==='saving'||document.querySelector('.nk-save-aurora')){
      entryTimer=window.setTimeout(releaseWhenIdle,250)
    }else releaseEntry()
  }
  signal.addEventListener('abort',releaseEntry,{once:true})
  document.addEventListener('visibilitychange',releaseEntry,{signal})
  for(const name of ['pagehide','hashchange','nk:motion','nk:room-motion'])
    addEventListener(name,releaseEntry,{signal})
  let feedbackOwner:string|undefined
  let stopStroke:(()=>void)|undefined
  function present(next:Phase){
    stopStroke?.()
    stopStroke=undefined
    phase=next
    if(button.dataset.savePhase!==phase)button.dataset.savePhase=phase
    button.toggleAttribute('data-nk-saved',phase==='saved'&&!room()&&!!window.nkMotion?.enabled('hover'))
    update()
  }
  function clearFeedback(){
    request++
    clearTimeout(feedbackTimer)
    feedbackOwner=undefined
    present('idle')
  }
  async function manual(source:{x:number,y:number,centered?:boolean}={x:innerWidth/2,y:innerHeight/2,centered:true}){
    const timing={intent:performance.now(),confirmed:0}
    const identity=owner(),route=location.href
    clearTimeout(feedbackTimer)
    const id=++request
    feedbackOwner=identity
    const shared=room(),cloud=!shared&&linked()
    present('pending')
    feedbackTimer=window.setTimeout(()=>{if(id===request&&busy())present('saving')},250)
    let ok=false
    try{
      const result=save(timing)
      // Only a neutral button press is visible while persistence is pending.
      // Compile the renderer and map in parallel. The visible sweep still requires success.
      if(!shared&&!signal.aborted&&request===id){
        prepareSaveFeedback(source)
        try{window.nkMotion?.prepareCheck?.()}catch{/* optional animation */}
      }
      ok=await result
    }catch{ok=false}
    if(request===id){
      clearTimeout(feedbackTimer)
      // A confirmed transaction already has a stable request id. Waiting
      // for the next refresh here can put feedback behind a full route paint.
      if(route!==location.href||identity!==owner()||room()!==shared||!shared&&linked()!==cloud)return clearFeedback()
      const upload=cloud?uploadState?.():undefined
      if(failed()){
        present('retry')
        return
      }
      if(upload&&upload!=='synced')return present('upload')
      // Superseded commits can finish while a newer local edit still needs saving.
      if(!ok){
        if(!shared&&(dirty()||busy()))return clearFeedback()
        present(cloud&&upload!=='synced'?'upload':'retry')
        return
      }
      if(dirty()||busy()||document.hidden)return clearFeedback()
      timing.confirmed=performance.now()
      Reflect.set(window,Symbol.for('nkdb.aurora.timing'),timing)
      // The sweep reads visualViewport, scrolling and workspace geometry.
      // Changing the toolbar's CSS phase first would invalidate that layout.
      // Publish the real confirmation in this task even if rendering fails.
      try{
        if(!shared)saveAurora(source,timing,button)
      }finally{
        if(request===id){
          present('saved')
          feedbackTimer=window.setTimeout(finishFeedback,1250)
        }
      }
      if(!shared&&request===id&&!signal.aborted&&!document.hidden&&button.isConnected){
        // The stroke and sweep form one confirmation. Register both owners
        // before observers see the sweep's first insertion.
        const stroke=button.querySelector<SVGPathElement>('.nk-save-result path:last-child')
        if(stroke)stopStroke=window.nkMotion?.check(stroke)
      }
      function finishFeedback(){
        // Removing the checkmark repaints the entire live drawable. Keep
        // this acknowledgement through the sweep, then update the DOM
        // once the original surface is back. New writes invalidate id.
        const wave=!shared&&document.querySelector('.nk-wave-surface')
          ?document.querySelector('.nk-save-aurora')?.getAnimations()[0]:null
        if(wave?.playState==='running'&&wave.playbackRate>0){
          const settle=()=>{if(request===id)clearFeedback()}
          wave.finished.then(settle,settle)
        }else clearFeedback()
      }
    }
  }
  signal.addEventListener('abort',()=>{
    request++
    decision=undefined
    clearTimeout(feedbackTimer)
    if(pending)cancelAnimationFrame(pending)
    stopStroke?.()
    button.onclick=null
    mounted?.mount(null,button)
    button.remove()
    status.remove()
  },{once:true})
  for(const event of ['nk:room-motion','nk:motion','hashchange','pagehide','nkdb:write-failed'])
    addEventListener(event,clearFeedback,{signal})
  addEventListener('nkdb:changed',()=>{if(phase==='saved')clearFeedback()},{signal})
  // Build details only on demand. A status query must never flush a draft
  // or ask a disconnected provider to sign in.
  let details:ReturnType<typeof openDetails>|undefined
  function openDetails(){
    const identity=owner(),dlg=document.createElement('dialog')
    dlg.className='ws-dialog nk-save-details'
    dlg.setAttribute('aria-labelledby','save-detail-title')
    const heading=document.createElement('h2'),project=document.createElement('p')
    heading.id='save-detail-title'
    heading.textContent=t('Save status','Stato del salvataggio','保存状态')
    project.textContent=name()
    const rows=document.createElement('dl')
    function row(label:string){
      const key=document.createElement('dt'),value=document.createElement('dd')
      key.textContent=label
      rows.append(key,value)
      return value
    }
    const here=row(t('Local copy','Copia locale','本地副本'))
    const time=row(t('Last update','Ultima modifica','上次更新'))
    const remote=row(t('Sync','Sincronizzazione','同步'))
    const actions=document.createElement('div')
    actions.className='ws-row'
    const close=document.createElement('button'),again=document.createElement('button')
    close.type=again.type='button'
    close.className='btn'
    close.textContent=t('Close','Chiudi','关闭')
    close.onclick=()=>closeDialog(dlg)
    again.className='btn btn--primary'
    again.hidden=true
    again.onclick=()=>{
      if(identity!==owner()||busy()||again.hidden||dlg.inert)return
      closeDialog(dlg)
      void manual()
    }
    actions.append(close,again)
    dlg.append(heading,project,rows,actions)
    dlg.onclose=()=>{
      if(details?.dlg===dlg)details=undefined
      dlg.remove()
    }
    document.body.append(dlg)
    return {identity,dlg,here,time,remote,again}
  }
  function dismissDetails(){
    details?.dlg.close()
    details=undefined
  }
  for(const event of ['hashchange','pagehide','nkdb:room','ddb:lang'])addEventListener(event,dismissDetails,{signal})
  signal.addEventListener('abort',dismissDetails,{once:true})
  infoButton.onclick=()=>{
    if(details?.dlg.open)return
    details=openDetails()
    reflectNow()
    if(details)showDialog(details.dlg)
  }
  function reflect(){
    if(signal.aborted)return
    pending=0
    const route=document.body.dataset.route
    const slot=document.querySelector('[data-save-slot]')
    const workspace=route==='projects'||route==='report'||(route==='home'&&!!slot)
    if(!workspace&&!['er','translater','noer','ra','report'].includes(route||'')){
      dismissDetails();button.remove();status.remove();return
    }
    const shared=room(),cloud=!shared&&linked(),working=busy(),unsaved=dirty(),failure=failed()
    const upload=cloud?uploadState?.():undefined
    const remoteIssue=!!upload&&upload!=='synced'
    if(feedbackOwner!==undefined&&feedbackOwner!==owner()||
       phase==='upload'&&(!cloud||upload==='synced')||
       phase==='saved'&&(unsaved||failure||remoteIssue))clearFeedback()
    const retry=!working&&(phase==='retry'||failure)
    const uploadPending=!working&&!retry&&(remoteIssue||phase==='upload')
    // Busy is immediate. Keep the existing caption during short saves and
    // let the progress timer switch the visible message for longer writes.
    const saving=(working&&phase!=='pending')||phase==='saving'
    const done=phase==='saved'&&!unsaved&&!retry&&!uploadPending&&!saving
    const label=shared?t('Save for all','Salva per tutti','全员保存'):
      cloud?t('Save and upload','Salva e carica','保存并上传云端'):t('Save','Salva','保存')
    const local=unsaved?t('Unsaved','Da salvare','未保存'):t('Saved locally','Salvato in locale','已保存到本地')
    const issue=upload==='conflict'?t('Sync conflict','Conflitto di sincronizzazione','同步冲突'):
      upload==='failed'?t('Upload failed','Caricamento fallito','上传失败'):
      t('Upload pending','Caricamento in attesa','待上传')
    const message=saving?shared?t('Saving for all…','Salvataggio condiviso…','正在全员保存…'):
        cloud?t('Saving and syncing…','Salvataggio e sincronizzazione…','正在保存并同步…'):t('Saving…','Salvataggio…','正在保存…'):
      uploadPending?local+' · '+issue:
      retry?t('Save failed','Salvataggio fallito','保存失败'):
      unsaved?local:
      shared?(done?t('Saved for all','Salvato per tutti','已全员保存'):'P2P'):
      cloud&&(done||upload==='synced')?t('Synced','Sincronizzato','已同步'):local
    const info=t('Save status','Stato del salvataggio','保存状态')+' · '+message
    if(infoButton.title!==info){infoButton.title=info;infoButton.setAttribute('aria-label',info)}
    if(details&&details.identity!==owner())dismissDetails()
    if(details){
      const {here,time,remote,again}=details
      here.textContent=retry||shared?message:working?t('Saving…','Salvataggio…','正在保存…'):local
      const stamp=updated?.()
      time.textContent=stamp?new Date(stamp).toLocaleString(document.documentElement.lang||undefined):'—'
      remote.textContent=shared?'P2P':!cloud?t('Not connected','Non connessa','未连接'):
        remoteIssue||uploadPending?issue:unsaved?t('Changes not synced','Modifiche non sincronizzate','更改尚未同步'):
        upload==='synced'||done?t('Synced','Sincronizzato','已同步'):t('Connected','Connessa','已连接')
      again.hidden=working||(!retry&&!uploadPending&&!unsaved)
      again.textContent=retry?t('Retry save','Riprova a salvare','重新保存'):
        uploadPending&&!unsaved?t('Retry sync','Riprova a sincronizzare','重试同步'):label
    }
    // Keep the hidden success caption laid out so the first acknowledgement
    // needs no React rerender or label remeasurement during the wave.
    const feedback=saving?t('Saving','Salvo','保存中'):retry?t('Retry','Riprova','重试'):uploadPending?t('Pending','In attesa','待上传'):t('Saved','Salvato','已保存')
    button.classList.toggle('nk-wide',label.length>=9)
    paintButton(label,feedback)
    button.toggleAttribute('data-retry',retry&&!saving)
    button.toggleAttribute('data-upload-pending',uploadPending&&!saving)
    button.toggleAttribute('data-dirty',unsaved||failure)
    const clean=!working&&!saving&&!retry&&!unsaved&&!uploadPending&&!failure&&!shared
    button.toggleAttribute('data-auto-clean',route==='projects'&&clean&&!!autoSaveEnabled?.())
    if(uploadPending){
      if(button.getAttribute('aria-description')!==message)button.setAttribute('aria-description',message)
    }else button.removeAttribute('aria-description')
    const accessibleLabel=retry&&!saving?feedback:label
    if(button.getAttribute('aria-label')!==accessibleLabel)button.setAttribute('aria-label',accessibleLabel)
    const ariaBusy=String(working||saving)
    if(button.getAttribute('aria-busy')!==ariaBusy)button.setAttribute('aria-busy',ariaBusy)
    const host=workspace?slot:document.querySelector('.app-header')
    if(host&&button.parentNode!==host){
      if(route!=='home')prepareAurora()
      if(!workspace&&!shared&&!document.hidden&&'chrome' in window&&
          window.nkMotion?.enabled('decoration')&&window.nkMotion.enabled('hover')){
        clearTimeout(entryTimer)
        document.body.toggleAttribute('data-nk-save-entry',true)
        entryTimer=window.setTimeout(releaseWhenIdle,5000)
      }
      if(workspace)host.append(status,button)
      else host.querySelector('.header-right')?.before(status,button)
    }
    if(button.disabled!==working)button.disabled=working
    const title=name()+' · '+message+' · Ctrl / ⌘ S'
    if(button.title!==title)button.title=title
    const reserve=shared?t('Saving for all…','Salvataggio condiviso…','正在全员保存…'):
      cloud?t('Saving and syncing…','Salvataggio e sincronizzazione…','正在保存并同步…'):
      t('Saved locally','Salvato in locale','已保存到本地')
    if(statusBox.dataset.reserve!==reserve)statusBox.dataset.reserve=reserve
    if(statusText.textContent!==message)statusText.textContent=message
    const state=retry?'failed':uploadPending?upload==='conflict'?'conflict':upload==='failed'?'upload-failed':'pending':
      saving?'saving':unsaved?'dirty':done?'saved':upload==='synced'?'synced':'idle'
    if(status.dataset.phase!==state)status.dataset.phase=state
    const dirtyFlag=String(unsaved||failure)
    if(status.dataset.dirty!==dirtyFlag)status.dataset.dirty=dirtyFlag
  }
  function update(){
    if(signal.aborted||pending)return
    pending=requestAnimationFrame(reflect)
  }
  button.onclick=e=>void manual(e.detail ? {x:e.clientX,y:e.clientY} : undefined)
  // A background tab may not receive another frame. Publish failures as
  // soon as the storage event has finished, even during a toolbar remount.
  function reflectNow(){
    if(pending)cancelAnimationFrame(pending)
    reflect()
  }
  addEventListener('nkdb:write-failed',()=>queueMicrotask(reflectNow),{signal})
  addEventListener('nk:save-slot-ready',reflectNow,{signal})
  for(const name of ['nkdb:changed','nkdb:save-state','ddb:lang','nkdb:room','pageshow'])
    addEventListener(name,update,{signal})
  const observer=new MutationObserver(update)
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
  observer.observe(document.body,{attributes:true,attributeFilter:['data-route','class']})
  observer.observe(document.querySelector('#view')!,{childList:true})
  update()
  let previous=location.href,decision:URL|undefined
  // Only the capture listener owns navigation. A pushState/committed render
  // updates the same cursor even if the browser did not fire hashchange.
  const sync=()=>{previous=location.href;decision=undefined}
  addEventListener('nk:route-ready',()=>{
    // The editor is already interactive. In a fresh process the compositor
    // can still be waiting for its first frame. Install the real shortcut
    // target now, without letting a missed frame invoke browser Save As.
    reflectNow()
    // Prepare the numeric sampler when the toolbar is mounted. No glyph,
    // layer or success signal is published until the transaction finishes.
    if(button.isConnected&&!room()){
      try{window.nkMotion?.prepareCheck?.()}catch{/* optional animation */}
    }
    // A cold import may resolve while leave() is flushing the old route.
    // Repainting that same URL cannot revoke the pending user decision.
    if(!decision||location.href!==previous)sync()
  },{signal})
  addEventListener('pagehide',sync,{signal})
  addEventListener('pagehide',event=>{if(!event.persisted)dispose()},{signal})
  addEventListener('hashchange',e=>{
    if(e.newURL&&e.newURL!==location.href)return
    const url=new URL(location.href),old=new URL(previous)
    const tools=/^#\/tools\/(er|translater|noer|ra|report)$/
    if(url.href===previous||(!tools.test(old.hash)&&old.hash!=='#/tools/projects')||tools.test(url.hash)||room())return sync()
    dispatchEvent(new Event('nkdb:flush'))
    if(!dirty()&&!failed()&&!busy())return sync()
    e.stopImmediatePropagation()
    history.replaceState(history.state,'',previous)
    if(decision){decision.hash=url.hash;return}
    decision=url
    void (async()=>{
      try{
        if(!await leave()||decision!==url)return
        if((window as Window&{WS?:{dropped?:boolean}}).WS?.dropped){
          url.searchParams.delete('project')
          history.replaceState(history.state,'',url.href)
          location.reload()
        }else{
          // hashchange has already moved the history cursor. Reuse its
          // entry (and return metadata) after the write. Assigning hash
          // here pushes a duplicate and drops the browser's forward stack.
          const oldURL=location.href
          history.replaceState(history.state,'',url.href)
          sync()
          if(oldURL!==url.href)dispatchEvent(new HashChangeEvent('hashchange',{oldURL,newURL:url.href}))
        }
      }finally{if(decision===url)decision=undefined}
    })()
  },{capture:true,signal})
  addEventListener('keydown',e=>{
    if((!e.ctrlKey&&!e.metaKey)||e.altKey||e.shiftKey||e.isComposing||e.keyCode===229||e.key.toLowerCase()!=='s'||!button.isConnected||document.body.dataset.route==='home')return
    e.preventDefault()
    e.stopImmediatePropagation()
    if(!e.repeat&&!document.querySelector('dialog[open],.modal-backdrop'))void manual()
  },{capture:true,signal})
  return Object.assign(update,{dispose})
}
