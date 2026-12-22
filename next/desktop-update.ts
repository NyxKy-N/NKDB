import {showDialog,closeDialog} from './dialog-motion'
import {invoke} from '@tauri-apps/api/core'
import type {Translate} from './projects'

type Desktop=Window & {
  isTauri?:boolean
  __TAURI_INTERNALS__?:{metadata?:{currentWindow?:{label:string}}}
  DDB?:{room?:{active:boolean}}
}
type Target=[version:string,asset:string]
type Release={draft?:boolean,prerelease?:boolean,tag_name?:string,assets?:{name:string,state:string,size:number}[]}

function newer(tag:string,current:string){
  const candidate=/^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.exec(tag)
  const installed=/^(\d+)\.(\d+)\.(\d+)(-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?$/.exec(current)
  if(!candidate||!installed)return false
  for(const i of [1,2,3])if(+candidate[i]!==+installed[i])return +candidate[i]>+installed[i]
  return !!installed[4]
}

// A release can be published before assets finish uploading. Only offer the
// matching package. The native command constructs its own fixed-origin URL.
async function available([current,pattern]:Target){
  const response=await fetch('https://api.github.com/repos/NyxKy-N/NKDB/releases/latest',{
    credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',
    signal:AbortSignal.timeout(10000)
  })
  if(!response.ok)throw Error()
  const release:Release=await response.json()
  const tag=release?.tag_name
  if(typeof tag!=='string'||!Array.isArray(release.assets)||release.draft!==false||release.prerelease!==false)throw Error()
  if(!newer(tag,current))return ''
  const version=tag.slice(1)
  const file=pattern.replace('{version}',version)
  if(!release.assets.some(item=>item?.name===file&&item.state==='uploaded'&&item.size>0))throw Error()
  return version
}

export function desktopUpdates(t:Translate){
  const host=window as Desktop
  if(!host.isTauri||window!==window.top||host.__TAURI_INTERNALS__?.metadata?.currentWindow?.label!=='main')return
  const info=invoke<Target|null>('desktop_update_info').catch(()=>null)
  let pending:Promise<string>|undefined
  let offered='',waiting='',next=0,timer=0
  const busy=()=>document.hidden||host.DDB?.room?.active||
    document.querySelector('dialog[open],.modal-backdrop,.nk-workspace-tour,input:focus,textarea:focus,[contenteditable=true]:focus')

  function offer(version:string,current:string){
    if(document.getElementById('nk-desktop-update'))return
    offered=version
    waiting=''
    const modal=document.createElement('dialog')
    modal.id='nk-desktop-update'
    modal.className='ws-dialog nk-leave'
    modal.dataset.i18nSkip=''
    const title=document.createElement('h2')
    title.id='nk-desktop-update-title'
    modal.setAttribute('aria-labelledby',title.id)
    title.textContent=t('Update available','Aggiornamento disponibile','发现新版本')
    const versions=document.createElement('p')
    versions.className='nk-version-change'
    versions.textContent='NKDB '+current+' → '+version
    const note=document.createElement('p')
    note.setAttribute('role','status')
    note.textContent=t('Download in your browser. Save your work and close NKDB before installing.',
      'Scarica nel browser. Salva il lavoro e chiudi NKDB prima di installare.',
      '将在浏览器中下载安装包。安装前请保存工作并关闭 NKDB。')
    const actions=document.createElement('div')
    actions.className='ws-row'
    const later=document.createElement('button')
    later.className='btn'
    later.autofocus=true
    later.textContent=t('Later','Più tardi','稍后')
    later.onclick=()=>closeDialog(modal)
    const download=document.createElement('button')
    download.className='btn btn--primary'
    download.textContent=t('Download update','Scarica aggiornamento','下载更新')
    download.onclick=async()=>{
      download.disabled=true
      try{
        await invoke('desktop_open_update',{version})
        closeDialog(modal)
      }catch{
        note.textContent=t('Cannot open the browser. Try again.','Impossibile aprire il browser. Riprova.','无法打开浏览器，请重试。')
        download.disabled=false
      }
    }
    actions.append(later,download)
    modal.append(title,versions,note,actions)
    modal.onclose=()=>modal.remove()
    document.body.append(modal)
    showDialog(modal)
  }

  function lookup(target:Target){
    return pending??=available(target).finally(()=>{pending=undefined})
  }
  function schedule(ms:number){
    clearTimeout(timer)
    timer=window.setTimeout(check,ms)
  }
  async function check(){
    const target=await info
    if(!target||document.hidden||!navigator.onLine)return
    if(busy()){schedule(15000);return}
    if(Date.now()>=next){
      next=Date.now()+6*3600000
      try{waiting=await lookup(target)}catch{next=Date.now()+30*60000;waiting=''}
    }
    if(waiting&&waiting!==offered){
      if(busy()){schedule(15000);return}
      offer(waiting,target[0])
    }
    schedule(Math.max(1000,next-Date.now()))
  }
  schedule(4500)
  window.addEventListener('online',()=>schedule(2000))
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)clearTimeout(timer)
    else schedule(2000)
  })
  return async (slot:HTMLElement)=>{
    const target=await info
    if(!target||!slot?.isConnected){if(slot)slot.hidden=true;return}
    const row=document.createElement('div')
    row.className='upd-line'
    const version=document.createElement('span')
    version.className='upd-version'
    version.textContent='NKDB '+target[0]
    const button=document.createElement('button')
    button.className='btn btn--sm'
    button.textContent=t('Check for updates','Controlla aggiornamenti','检查更新')
    const status=document.createElement('div')
    status.className='upd-note'
    status.setAttribute('role','status')
    row.append(version,button)
    slot.append(row,status)
    button.onclick=async()=>{
      button.disabled=true
      status.textContent=t('Checking…','Verifica…','正在检查…')
      try{
        const result=await lookup(target)
        if(!slot.isConnected)return
        status.textContent=result?'NKDB '+result:t('Up to date','Versione aggiornata','已是最新版本')
        if(result)offer(result,target[0])
      }catch{
        status.textContent=t('Unable to verify an update. Try again later.',
          'Verifica non riuscita. Riprova più tardi.','无法确认是否有更新，请稍后重试。')
      }finally{button.disabled=false}
    }
  }
}
