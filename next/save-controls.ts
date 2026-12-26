import {prepareAurora,saveAurora} from './save-aurora'
import {showDialog,closeDialog} from './dialog-motion'
import type {Translate} from './projects'
export function question(t:Translate,message:string,labels?:string[]){
  return new Promise<number>(resolve=>{
    const dlg=document.createElement('dialog')
    dlg.className='ws-dialog nk-leave'
    const title=document.createElement('h2')
    title.id='nk-leave-title'
    title.textContent=message
    dlg.setAttribute('aria-labelledby',title.id)
    const buttons=document.createElement('div')
    buttons.className='ws-row'
    const options=labels||[t('Save and leave','Salva ed esci','保存并离开'),t('Don’t save','Non salvare','不保存'),t('Cancel','Annulla','取消')]
    options.forEach((value,i)=>{
      const button=document.createElement('button')
      button.textContent=value
      button.className=i===0?'btn btn--primary':'btn'
      button.onclick=()=>closeDialog(dlg,String(i))
      buttons.append(button)
    })
    dlg.onclose=()=>dlg.remove()
    dlg.append(title,buttons)
    document.body.append(dlg)
    showDialog(dlg,undefined,v=>resolve(v===''?-1:Number(v)))
  })
}
type Hooks={t:Translate,save:()=>Promise<boolean>,leave:()=>Promise<boolean>,dirty:()=>boolean,
  busy:()=>boolean,room:()=>boolean,linked:()=>boolean,failed:()=>boolean,name:()=>string}
export function saveControls({t,save,leave,dirty,busy,room,linked,failed,name}:Hooks){
  const button=document.createElement('button'),status=document.createElement('span')
  button.type='button'
  button.id='nk-save'
  button.dataset.i18nSkip=''
  button.className='btn'
  status.id='nk-save-state'
  status.setAttribute('role','status')
  status.dataset.i18nSkip=''
  const caption=document.createElement('span')
  const result=document.createElement('span'),text=document.createElement('span')
  result.className='nk-save-result'
  result.setAttribute('aria-hidden','true')
  const path=document.createElementNS('http://www.w3.org/2000/svg','svg')
  path.setAttribute('viewBox','0 0 24 24')
  path.setAttribute('width','16')
  path.setAttribute('height','16')
  path.setAttribute('fill','none')
  for(const d of ['M12 3A9 9 0 1 1 3 12','M4 13L10 19L21 5']){
    const stroke=document.createElementNS(path.namespaceURI!,'path')
    stroke.setAttribute('d',d)
    stroke.setAttribute('pathLength','1')
    path.append(stroke)
  }
  result.append(path,text)
  button.append(caption,result)
  let pending=false,feedbackTimer=0,request=0
  type Phase='idle'|'pending'|'saving'|'saved'|'retry'|'upload'
  let phase:Phase='idle'
  function present(next:Phase){
    phase=next
    button.dataset.savePhase=phase
    button.toggleAttribute('data-nk-saved',phase==='saved'&&!room()&&!!window.nkMotion?.enabled('hover'))
    update()
  }
  function clearFeedback(){
    request++
    clearTimeout(feedbackTimer)
    present('idle')
  }
  async function manual(source={x:innerWidth/2,y:innerHeight/2}){
    clearFeedback()
    const id=request
    const shared=room(),cloud=!shared&&linked()
    present('pending')
    feedbackTimer=window.setTimeout(()=>{if(id===request&&busy())present('saving')},250)
    let ok=false
    try{ok=await save()}catch{ok=false}
    if(request===id){
      clearTimeout(feedbackTimer)
      // A confirmed transaction already has a stable request id. Waiting
      // for the next refresh here can put feedback behind a full route paint.
      if(room()!==shared||!shared&&linked()!==cloud)return clearFeedback()
      if(!ok||failed()){
        present(cloud&&!failed()&&!dirty()?'upload':'retry')
        return
      }
      if(dirty()||busy()||document.hidden)return clearFeedback()
      present('saved')
      if(!shared)saveAurora(source)
      feedbackTimer=window.setTimeout(()=>{
        // Removing the checkmark repaints the entire live drawable. Keep
        // this acknowledgement through the sweep, then update the DOM
        // once the original surface is back. New writes invalidate id.
        const wave=!shared&&document.querySelector('.nk-wave-surface')
          ?document.querySelector('.nk-save-aurora')?.getAnimations()[0]:null
        if(wave?.playState==='running'&&wave.playbackRate>0){
          const settle=()=>{if(request===id)clearFeedback()}
          wave.finished.then(settle,settle)
        }else clearFeedback()
      },1250)
    }
  }
  for(const event of ['nk:room-motion','nk:motion','hashchange','pagehide','nkdb:write-failed'])
    addEventListener(event,clearFeedback)
  addEventListener('nkdb:changed',()=>{if(phase==='saved')clearFeedback()})
  function reflect(){
    pending=false
    const route=document.body.dataset.route
    const slot=document.querySelector('[data-save-slot]')
    const workspace=route==='projects'||route==='report'||(route==='home'&&!!slot)
    if(!workspace&&!['er','translater','noer','ra','report'].includes(route||'')){
      button.remove();status.remove();return
    }
    const label=room()?t('Save for all','Salva per tutti','全员保存'):
      linked()?t('Save and upload','Salva e carica','保存并上传云端'):t('Save','Salva','保存')
    const uploadPending=phase==='upload'&&!failed()&&!busy()
    const retry=phase==='retry'||failed()&&!busy()
    const saving=(busy()&&phase!=='pending')||phase==='saving'
    const done=phase==='saved'&&!dirty()&&!retry&&!uploadPending&&!saving
    const message=saving?room()?t('Saving for all…','Salvataggio condiviso…','正在全员保存…'):
        linked()?t('Saving and syncing…','Salvataggio e sincronizzazione…','正在保存并同步…'):t('Saving…','Salvataggio…','正在保存…'):
      uploadPending?t('Saved locally · upload pending','Salvato · caricamento in attesa','本地已保存 · 待上传'):
      retry?t('Save failed','Salvataggio fallito','保存失败'):
      dirty()?t('Unsaved','Da salvare','未保存'):
      room()?(done?t('Saved for all','Salvato per tutti','已全员保存'):'P2P'):
      done&&linked()?t('Synced','Sincronizzato','已同步'):t('Saved locally','Salvato in locale','已保存到本地')
    const feedback=saving?t('Saving','Salvo','保存中'):retry?t('Retry','Riprova','重试'):uploadPending?t('Pending','In attesa','待上传'):done?t('Saved','Salvato','已保存'):''
    button.toggleAttribute('data-status-only',workspace&&!!slot&&done)
    button.classList.toggle('nk-wide',label.length>=9)
    if(text.textContent!==feedback)text.textContent=feedback
    button.toggleAttribute('data-retry',retry&&!saving)
    button.toggleAttribute('data-upload-pending',uploadPending&&!saving)
    button.toggleAttribute('data-dirty',dirty()||failed())
    button.setAttribute('aria-label',retry&&!saving?feedback:label)
    button.setAttribute('aria-busy',String(saving))
    const host=workspace?slot:document.querySelector('.app-header')
    if(host&&button.parentNode!==host){
      if(route!=='home')prepareAurora()
      if(workspace)host.append(status,button)
      else host.querySelector('.header-right')?.before(status,button)
    }
    button.disabled=busy()
    if(caption.textContent!==label)caption.textContent=label
    button.title=name()+' · '+message+' · Ctrl / ⌘ S'
    if(status.textContent!==message)status.textContent=message
    const state=retry?'failed':uploadPending?'pending':saving?'saving':dirty()?'dirty':done?'saved':'idle'
    if(status.dataset.phase!==state)status.dataset.phase=state
    status.dataset.dirty=String(dirty()||failed())
  }
  function update(){
    if(pending)return
    pending=true
    requestAnimationFrame(reflect)
  }
  button.onclick=e=>void manual(e.detail ? {x:e.clientX,y:e.clientY} : undefined)
  for(const name of ['nkdb:changed','nkdb:write-failed','nkdb:save-state','ddb:lang','nkdb:room','pageshow'])
    addEventListener(name,update)
  new MutationObserver(update).observe(document.body,{attributes:true,attributeFilter:['data-route','class']})
  new MutationObserver(update).observe(document.querySelector('#view')!,{childList:true})
  update()
  let previous=location.href,decision:URL|undefined
  // Only the capture listener owns navigation. A pushState/committed render
  // updates the same cursor even if the browser did not fire hashchange.
  const sync=()=>{previous=location.href;decision=undefined}
  addEventListener('nk:route-ready',()=>{
    // A cold import may resolve while leave() is flushing the old route.
    // Repainting that same URL cannot revoke the pending user decision.
    if(!decision||location.href!==previous)sync()
  })
  addEventListener('pagehide',sync)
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
          previous=url.href
          location.hash=url.hash
        }
      }finally{if(decision===url)decision=undefined}
    })()
  },true)
  addEventListener('keydown',e=>{
    if((!e.ctrlKey&&!e.metaKey)||e.altKey||e.shiftKey||e.isComposing||e.key.toLowerCase()!=='s'||!button.isConnected||document.body.dataset.route==='home')return
    e.preventDefault()
    e.stopImmediatePropagation()
    if(!e.repeat&&!document.querySelector('dialog[open],.modal-backdrop'))void manual()
  },true)
  return update
}
