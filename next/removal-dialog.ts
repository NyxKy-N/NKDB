import {animatePanel,menuSpring,panelFrames,panelPose,menuClose,visibleBox,menuMask} from './container-motion'
import {allows} from './surface-effect'
import type {Translate} from './projects'

export type Choice={source?:HTMLElement,label?:string,detail?:HTMLElement,trash?:boolean,browse?:boolean,hold?:boolean}

// Hold time is a safety threshold, independent of animation preferences.
// Commit on release inside the button so moving away can still cancel.
function bindHold(button:HTMLButtonElement,t:Translate,signal:AbortSignal,accept:()=>void){
  const ms=1200
  const label=button.textContent
  const progress=document.createElement('span'),caption=document.createElement('span')
  progress.className='nk-hold-fill'
  progress.ariaHidden='true'
  const holding=t('Keep holding…','Continua a premere…','继续按住…')
  const ready=t('Release to delete','Rilascia per eliminare','松开注销')
  // Reserve the largest translation so pressing near an edge stays safe.
  const sizes=[label,holding,ready].map(text=>{
    const span=document.createElement('span')
    span.textContent=text
    span.ariaHidden='true'
    span.className='nk-hold-size'
    return span
  })
  caption.textContent=label
  button.replaceChildren(progress,...sizes,caption)
  button.classList.add('nk-hold')
  button.setAttribute('aria-live','polite')
  let input:string|number|undefined,timer=0,animation:Animation|undefined
  function reset(){
    input=undefined
    clearTimeout(timer)
    animation?.cancel()
    delete button.dataset.armed
    caption.textContent=label
  }
  function begin(id:string|number){
    if(input!==undefined||signal.aborted||document.hidden)return
    input=id
    button.focus({preventScroll:true})
    caption.textContent=holding
    if(allows('dialog'))animation=window.nkMotion!.track(progress.animate(
      [{transform:'scaleX(0)'},{transform:'scaleX(1)'}],{duration:ms,fill:'forwards'}))
    timer=window.setTimeout(()=>{
      if(input!==id)return
      button.dataset.armed='true'
      caption.textContent=ready
    },ms)
  }
  function end(id:string|number){
    if(input!==id)return
    const ok=button.dataset.armed==='true'&&button.isConnected&&!document.hidden&&document.hasFocus()
    reset()
    if(ok)accept()
  }
  const inside=(e:PointerEvent)=>button.contains(document.elementFromPoint(e.clientX,e.clientY))
  button.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||input!==undefined)return
    button.setPointerCapture(e.pointerId)
    begin(e.pointerId)
  },{signal})
  button.addEventListener('pointermove',e=>{if(input===e.pointerId&&!inside(e))reset()},{signal})
  button.addEventListener('pointerup',e=>{if(inside(e))end(e.pointerId);else reset()},{signal})
  for(const name of ['pointercancel','lostpointercapture','blur'])button.addEventListener(name,reset,{signal})
  button.addEventListener('contextmenu',e=>e.preventDefault(),{signal})
  button.addEventListener('keydown',e=>{
    if(![' ','Enter'].includes(e.key)||e.isComposing)return
    e.preventDefault()
    if(!e.repeat)begin(e.key)
  },{signal})
  button.addEventListener('keyup',e=>end(e.key),{signal})
  window.addEventListener('blur',reset,{signal})
  signal.addEventListener('abort',reset,{once:true})
}
let active:HTMLDialogElement|undefined
let invocation:WeakRef<Event>|undefined
// Pointer activation may not focus the button, and the handler may disable
// it immediately. Only use the event during its actual dispatch. A microtask
// can already run between capture and the target listener for a native click.
function removalSource(){
  const click=invocation?.deref()
  if(click?.eventPhase&&click.target instanceof Element)
    return click.target.closest<HTMLElement>('button,a,[role=button],summary')
}
export function rememberRemovalSource(e:Event){
  if(typeof WeakRef!=='undefined')invocation=new WeakRef(e)
}

// Native modality also works inside another dialog. Never re-dispatch the
// original click: only the caller that opened this prompt can commit the change.
export function confirmRemoval(t:Translate,message:string,options:Choice={}):Promise<boolean>{
  if(active)return Promise.resolve(false)
  const trigger=options.source??removalSource()??(document.activeElement instanceof HTMLElement?document.activeElement:null)
  const focused=trigger?.closest<HTMLElement>('button,a,[role=button],summary')
  const rect=focused?.getBoundingClientRect()
  const origin=rect&&visibleBox(rect)?rect:null
  const label=options.label||(options.browse?t('Open trash','Apri cestino','打开回收站'):
    options.trash?t('Move to trash','Sposta nel cestino','移入回收站'):t('Delete','Elimina','删除'))
  const d=active=document.createElement('dialog')
  d.className='nk-removal nk-confirm'
  d.dataset.i18nSkip=''
  d.setAttribute('role',options.browse?'dialog':'alertdialog')
  d.setAttribute('aria-labelledby','nk-removal-title')
  d.setAttribute('aria-describedby','nk-removal-copy')
  const head=document.createElement('button')
  head.type='button';head.id='nk-removal-title'
  head.textContent=options.browse||options.trash?t('Trash','Cestino','回收站'):t('Confirm action','Conferma azione','确认操作')
  const text=document.createElement('div')
  text.id='nk-removal-copy';text.textContent=message
  if(options.detail)text.append(options.detail)
  const actions=document.createElement('div')
  actions.className='nk-removal-actions'
  const cancel=document.createElement('button'),yes=document.createElement('button')
  cancel.type=yes.type='button'
  cancel.autofocus=true;cancel.className='btn';cancel.textContent=t('Cancel','Annulla','取消')
  yes.className='btn '+(options.browse?'btn--primary':'btn--danger')
  yes.textContent=label;yes.value='ok';cancel.value='cancel'
  actions.append(cancel,yes);d.append(head,text,actions)
  const life=new AbortController(),signal=life.signal
  const route=window.nkMotion?.signal()
  const parent=focused?.closest('dialog')
  const old=focused?.getAttribute('aria-expanded')
  focused?.setAttribute('aria-expanded','true')
  if(origin)focused?.setAttribute('data-nk-removing','')
  document.body.append(d)
  d.showModal()
  const box=d.getBoundingClientRect()
  const w=box.width,h=box.height
  const clamp=(n:number,limit:number)=>Math.max(0,Math.min(n,limit))
  const above=origin&&origin.top+h>innerHeight-8&&origin.bottom>=h+8
  const x=origin?clamp(origin.left+(origin.width-w)/2,innerWidth-w):(innerWidth-w)/2
  const y=origin?clamp(above?origin.bottom-h:origin.top,innerHeight-h):(innerHeight-h)/2
  d.style.left=x+'px';d.style.top=y+'px'
  d.classList.toggle('above',!!above)
  const dx=origin?origin.left+origin.width/2-x-w/2:0
  const dy=origin?origin.top+origin.height/2-y-h/2:6
  const insetX=origin?Math.max(0,(w-origin.width)/2):0
  const insetY=origin?Math.max(0,(h-origin.height)/2):0
  const mask=menuMask(d)
  const closed={transform:'translate('+dx+'px,'+dy+'px)',clipPath:mask(insetY+'px '+insetX+'px'),opacity:.28}
  const open={transform:'none',clipPath:mask('0px 0px'),opacity:1}
  const motion=window.nkMotion
  const move=()=>motion&&allows('dialog')
  let animation:Animation|undefined
  if(motion&&move()){
    animation=motion.track(animatePanel(d,panelFrames(closed,open),{duration:motion.ms(235),easing:menuSpring}))
    animation.id='nk-removal-enter'
  }
  return new Promise(resolve=>{
    let closing=false
    function cleanup(){
      if(signal.aborted)return
      life.abort()
      animation?.cancel()
      if(d.open)d.close()
      d.remove();active=undefined
      focused?.removeAttribute('data-nk-removing')
      if(old==null)focused?.removeAttribute('aria-expanded')
      else focused?.setAttribute('aria-expanded',old)
      if(!route?.aborted&&focused?.isConnected&&focused.offsetWidth)focused.focus({preventScroll:true})
      if(!closing)resolve(false)
    }
    function finish(ok=false){
      if(closing||signal.aborted)return
      closing=true
      const valid=ok&&!route?.aborted&&(!parent||parent.open)
      if(motion&&move()){
        const style=getComputedStyle(d)
        const start={...panelPose(style,d),transform:style.transform,clipPath:style.clipPath==='none'?open.clipPath:style.clipPath,opacity:style.opacity}
        animation?.cancel()
        d.inert=true
        if(origin&&focused?.isConnected){
          focused.removeAttribute('data-nk-removing')
          motion.track(focused.animate([{opacity:0},{opacity:1}],{duration:motion.ms(135),easing:'ease-out'}))
        }
        animation=motion.track(animatePanel(d,panelFrames(start,{...closed,opacity:0},true),{duration:motion.ms(165),easing:menuClose,fill:'forwards'}))
        animation.id='nk-removal-exit'
        animation.finished.then(cleanup,cleanup)
      }else cleanup()
      resolve(valid)
    }
    cancel.onclick=head.onclick=()=>finish()
    if(options.hold)bindHold(yes,t,signal,()=>finish(true))
    else yes.onclick=()=>finish(true)
    d.addEventListener('cancel',e=>{e.preventDefault();finish()},{signal})
    d.addEventListener('click',e=>{if(e.target===d)finish()},{signal})
    d.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish()}
      else if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){
        e.preventDefault()
        ;(e.key==='ArrowRight'||e.key==='End'?yes:cancel).focus()
      }
    },{signal})
    d.addEventListener('close',cleanup,{signal})
    parent?.addEventListener('close',cleanup,{signal})
    route?.addEventListener('abort',cleanup,{signal})
    for(const ev of ['resize','hashchange','pagehide','visibilitychange'])window.addEventListener(ev,cleanup,{signal})
  })
}
