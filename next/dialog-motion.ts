import type {Translate} from './projects'
import {capture,dialogFlight,modalPose,resting,sheet,visibleBox} from './container-motion'

type DialogSession={finish:(value?:string)=>void,dispose:()=>void,previous:Element|null}
const states=new WeakMap<HTMLDialogElement,DialogSession>()
let lastClicked:WeakRef<HTMLElement>|undefined,lastClickAt=0
if(typeof document!=='undefined')document.addEventListener('pointerdown',e=>{
  const el=e.target instanceof Element?e.target.closest<HTMLElement>('button,a,summary,[role=option]'):null
  if(el){lastClicked=new WeakRef(el);lastClickAt=performance.now()}
},{capture:true,passive:true})
export function closeDialog(el:HTMLDialogElement,value=''){
  const close=states.get(el)
  if(close)close.finish(value)
  else el.close(value)
}

export function showDialog(el:HTMLDialogElement,source?:DOMRect,submit?:(value:string)=>void,centered=false){
  // A reusable menu may reopen while its previous exit is still in flight.
  const prior=states.get(el)
  const previous=prior?.previous??document.activeElement
  prior?.dispose()
  if(prior)el.inert=false
  const clicked=performance.now()-lastClickAt<900?lastClicked?.deref():undefined
  const activeTrigger=previous instanceof HTMLElement&&previous.matches('button,a,summary')?previous:null
  const trigger=centered?null:activeTrigger||((clicked?.isConnected&&visibleBox(clicked.getBoundingClientRect()))?clicked:null)
  const fallbackTrigger=trigger?.closest('details')?.querySelector<HTMLElement>('summary')||null
  const origin=source?{rect:source,radius:trigger?capture(trigger).radius:'12px',label:'',bg:'',edge:''}:trigger?capture(trigger):undefined
  let box:DOMRect
  const pose=(box:DOMRect,anchor?:Parameters<typeof modalPose>[1])=>
    el.classList.contains('nk-commands')&&innerWidth>640
      ?{transform:'translateY(-18px) scale(.97)',opacity:0,clipPath:'inset(0px 4% '+Math.max(0,box.height-54)+'px 4% round 20px)'}
      :modalPose(box,anchor)
  const events=new AbortController(),signal=events.signal
  const m=window.nkMotion
  let closing=false,anim:Animation|undefined,backdropAnim:Animation|undefined
  const backdropFade=(reverse:boolean)=>{
    backdropAnim?.cancel()
    if(!el.animate)return
    try{
      backdropAnim=m!.track(el.animate(reverse?[{opacity:1},{opacity:0}]:[{opacity:0},{opacity:1}],{
        pseudoElement:'::backdrop',duration:m!.ms(reverse?210:235),easing:'cubic-bezier(.23,1,.32,1)',fill:reverse?'forwards':'backwards'
      }))
    }catch{}
  }
  function dispose(){
    events.abort();anim?.cancel();backdropAnim?.cancel()
    states.delete(el)
  }
  const immediate=()=>{
    if(signal.aborted)return
    el.style.visibility='hidden'
    anim?.cancel();backdropAnim?.cancel()
    if(el.open)el.close(el.returnValue)
    el.inert=false
    el.style.removeProperty('visibility')
  }
  function finish(value=''){
    if(closing)return
    closing=true
    restoreDepth()
    el.returnValue=value
    const style=getComputedStyle(el)
    const midFlight=anim?.playState==='running'
    const start={opacity:style.opacity,transform:style.transform,clipPath:style.clipPath==='none'?resting.clipPath:style.clipPath}
    anim?.cancel()
    if(!midFlight){
      const measured=el.getBoundingClientRect()
      if(measured.width&&measured.height)box=measured
    }
    if(playable()){
      const live=trigger?.isConnected?capture(trigger):undefined
      const summaryAnchor=fallbackTrigger?.isConnected?capture(fallbackTrigger):undefined
      const dest=source&&document.querySelector('.nk-templates[open]')?origin:
        live&&visibleBox(live.rect)?live:
        summaryAnchor&&visibleBox(summaryAnchor.rect)?summaryAnchor:origin
      el.inert=true
      backdropFade(true)
      anim=dialogFlight(el,start,pose(box,dest),true)
      anim.finished.then(immediate,immediate)
    }else immediate()
    submit?.(value)
  }
  const playable=()=>m?.enabled('dialog')&&!document.documentElement.hasAttribute('data-nk-economy')&&!document.documentElement.hasAttribute('data-room-static')&&
    !matchMedia('(forced-colors:active), (prefers-reduced-motion:reduce)').matches&&document.documentElement.dataset.motion!=='reduced'
  states.set(el,{finish,dispose,previous})
  el.addEventListener('cancel',e=>{e.preventDefault();finish()},{signal})
  el.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing&&!e.defaultPrevented&&!(CSS.supports('selector(:popover-open)')&&document.querySelector(':popover-open:not(.nk-track-value)'))){
      e.preventDefault();e.stopPropagation();finish()
    }
  },{signal})
  el.addEventListener('submit',e=>{
    if(e.target instanceof HTMLFormElement&&e.target.method==='dialog'){
      e.preventDefault();finish((e.submitter as HTMLButtonElement)?.value)
    }
  },{signal})
  el.addEventListener('click',e=>{if(closing){e.preventDefault();e.stopImmediatePropagation()}},{capture:true,signal})
  el.addEventListener('close',()=>{
    if(el.open)return // queued close from a previous session
    dispose()
    el.style.removeProperty('visibility')
    if(!closing)submit?.('')
    if(document.activeElement===document.body){
      const restoreTarget=previous instanceof HTMLElement&&previous.isConnected&&previous.offsetWidth?previous:
        fallbackTrigger?.isConnected&&fallbackTrigger.offsetWidth?fallbackTrigger:null
      restoreTarget?.focus({preventScroll:true})
    }
  },{signal})
  m?.signal()?.addEventListener('abort',immediate,{signal})
  window.addEventListener('pagehide',immediate,{signal})
  if(!el.open)el.showModal()
  const restoreDepth=sheet(el,signal,()=>finish())
  box=el.getBoundingClientRect()
  if(!playable())return
  backdropFade(false)
  anim=dialogFlight(el,pose(box,origin),resting)
  if(source&&document.querySelector('.nk-templates[open]'))anim.id='nk-template'
  const settle=(e:Event)=>{
    if(closing||centered&&e.type==='keydown'||(e as KeyboardEvent).key==='Escape'||e.target instanceof Element&&e.target.closest('.nk-close,[data-close]'))return
    anim?.cancel()
  }
  for(const name of ['pointerdown','keydown','wheel','resize','orientationchange'])
    window.addEventListener(name,settle,{signal,capture:true})
  window.visualViewport?.addEventListener('resize',settle,{signal})
}

export function confirmAction(t:Translate,message:string){
  const d=document.createElement('dialog')
  d.className='ws-dialog nk-confirm'
  d.dataset.i18nSkip=''
  d.setAttribute('aria-label',message)
  const form=document.createElement('form'),copy=document.createElement('p')
  form.method='dialog'
  copy.textContent=message
  copy.style.whiteSpace='pre-line'
  const actions=document.createElement('div')
  actions.className='ws-row'
  for(const [key,text] of [['cancel',t('Cancel','Annulla','取消')],['ok',t('Confirm','Conferma','确认')]]){
    const b=document.createElement('button')
    b.className=key==='ok'?'btn btn--primary':'btn'
    b.value=key;b.textContent=text;actions.append(b)
  }
  form.append(copy,actions);d.append(form);document.body.append(d)
  d.onclose=()=>d.remove()
  return new Promise<boolean>(resolve=>showDialog(d,undefined,v=>resolve(v==='ok')))
}
export function noticeDialog(t:Translate,message:string){
  const d=document.createElement('dialog')
  d.className='ws-dialog nk-confirm'
  d.dataset.i18nSkip=''
  d.setAttribute('aria-label',message)
  const form=document.createElement('form'),copy=document.createElement('p'),actions=document.createElement('div')
  form.method='dialog'
  copy.textContent=message
  copy.style.whiteSpace='pre-line'
  actions.className='ws-row'
  const ok=document.createElement('button')
  ok.className='btn btn--primary';ok.value='ok';ok.textContent=t('OK','OK','确定')
  actions.append(ok);form.append(copy,actions);d.append(form);document.body.append(d)
  d.onclose=()=>d.remove()
  return new Promise<void>(resolve=>showDialog(d,undefined,()=>resolve()))
}
export function chooseDialog(t:Translate,message:string,options:[string,string][]){
  const d=document.createElement('dialog')
  d.className='ws-dialog nk-confirm'
  d.dataset.i18nSkip=''
  d.setAttribute('aria-label',message)
  const form=document.createElement('form'),copy=document.createElement('p'),actions=document.createElement('div')
  form.method='dialog'
  copy.textContent=message
  copy.style.whiteSpace='pre-line'
  actions.className='ws-row'
  options.forEach(([key,text],i)=>{
    const b=document.createElement('button')
    b.className=i===0?'btn btn--primary':'btn'
    b.value=key;b.textContent=text;actions.append(b)
  })
  const cancel=document.createElement('button')
  cancel.className='btn';cancel.value='';cancel.textContent=t('Cancel','Annulla','取消')
  actions.append(cancel);form.append(copy,actions);d.append(form);document.body.append(d)
  d.onclose=()=>d.remove()
  return new Promise<string>(resolve=>showDialog(d,undefined,v=>resolve(v||'')))
}
