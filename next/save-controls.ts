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
      button.onclick=()=>dlg.close(String(i))
      buttons.append(button)
    })
    dlg.onclose=()=>{dlg.remove();resolve(dlg.returnValue===''?-1:Number(dlg.returnValue))}
    dlg.append(title,buttons)
    document.body.append(dlg)
    dlg.showModal()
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
  let pending=false
  function reflect(){
    pending=false
    const route=document.body.dataset.route
    const slot=document.querySelector('[data-save-slot]')
    const workspace=route==='projects'||(route==='home'&&!!slot)
    if(!workspace&&!['er','translater','noer','ra','report'].includes(route||'')){
      button.remove();status.remove();return
    }
    const label=room()?t('Save for all','Salva per tutti','全员保存'):
      linked()?t('Save and upload','Salva e carica','保存并上传云端'):t('Save','Salva','保存')
    const message=failed()?t('Save failed','Salvataggio fallito','保存失败'):busy()?t('Saving…','Salvataggio…','正在保存…'):
      dirty()?t('Unsaved','Da salvare','未保存'):t('Saved locally','Salvato in locale','已保存到本地')
    const host=workspace?slot:document.querySelector('.app-header')
    if(host&&button.parentNode!==host){
      if(workspace)host.append(status,button)
      else host.querySelector('#wsGo')?.after(status,button)
    }
    button.disabled=busy()
    button.textContent=label
    button.title=name()+' · '+message+' · Ctrl / ⌘ S'
    status.textContent=room()?'P2P':message
    status.dataset.dirty=String(dirty()||failed())
  }
  function update(){
    if(pending)return
    pending=true
    requestAnimationFrame(reflect)
  }
  button.onclick=()=>void save()
  for(const name of ['nkdb:changed','nkdb:write-failed','nkdb:save-state','ddb:lang','nkdb:room','pageshow'])
    addEventListener(name,update)
  new MutationObserver(update).observe(document.body,{attributes:true,attributeFilter:['data-route','class']})
  new MutationObserver(update).observe(document.querySelector('#view')!,{childList:true})
  update()
  let previous=location.href,checking=false
  // Capture before the router. Restore the original address while the decision
  // is pending so a second click cannot change which project is being saved.
  addEventListener('hashchange',async e=>{
    const url=new URL(location.href)
    const tools=/^#\/tools\/(er|translater|noer|ra|report)$/
    const old=new URL(previous)
    const leavingProjects=old.hash==='#/tools/projects'&&url.hash!=='#/tools/projects'
    if((!tools.test(old.hash)&&!leavingProjects)||tools.test(url.hash)||room()){previous=url.href;return}
    dispatchEvent(new Event('nkdb:flush'))
    if(!dirty()&&!failed()&&!busy()){previous=url.href;return}
    e.stopImmediatePropagation()
    history.replaceState(history.state,'',previous)
    if(checking)return
    checking=true
    try{
      if(await leave()){
        previous=url.href
        if((window as Window&{WS?:{dropped?:boolean}}).WS?.dropped){
          url.searchParams.delete('project')
          history.replaceState(history.state,'',url.href)
          location.reload()
        }else location.hash=url.hash
      }
    }finally{checking=false}
  },true)
  addEventListener('keydown',e=>{
    if((!e.ctrlKey&&!e.metaKey)||e.altKey||e.shiftKey||e.isComposing||e.key.toLowerCase()!=='s'||!button.isConnected||document.body.dataset.route==='home')return
    e.preventDefault()
    e.stopImmediatePropagation()
    if(!e.repeat&&!document.querySelector('dialog[open],.modal-backdrop'))void save()
  },true)
  return update
}
