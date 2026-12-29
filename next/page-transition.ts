import {full,mask,springClose,springOpen,visibleBox,type Anchor} from './container-motion'

// A single route commit supplies the geometry after scroll and focus restoration.
// Nothing here owns a project, keeps an old editor alive or reads a canvas.
export type PageChange={
  kind:'enter'|'return'|'sibling'|'workspace'
  anchor?:Anchor
  sign?:number
  ready?:Promise<void>
}
type Commit=()=>PageChange|undefined
type Play=(target:Element,id:string,frames:Keyframe[],time:number,easing?:string,pseudoElement?:string)=>void
let active:AbortController|undefined
const root=document.documentElement
const oldPage='::view-transition-old(root)',newPage='::view-transition-new(root)'
const shift=(x:number)=>'translateX('+x+'px)'
const still={opacity:1,transform:'none'}
const point=(r:DOMRect)=>(r.x+r.width/2)+'px '+(r.y+r.height/2)+'px'

function surfaces({kind,anchor,sign=1}:PageChange,play:Play){
  const old=(frames:Keyframe[],time:number,curve=springOpen)=>play(root,'nk-page-out',frames,time,curve,oldPage)
  const next=(frames:Keyframe[],time:number,curve=springOpen)=>play(root,'nk-page-'+kind,frames,time,curve,newPage)
  // Compose one translucent surface over an opaque one. Fading both towards
  // the canvas background produces the double flash on light and dark themes.
  if(kind==='sibling'){
    old([{transform:'none'},{transform:shift(-18*sign)}],205)
    next([{opacity:.55,transform:shift(16*sign)},still],205)
    return
  }
  if(kind==='return'){
    next([{transform:'scale(.986)'},still],320,springClose)
    if(!anchor||!visibleBox(anchor.rect)){
      old([still,{opacity:0,transform:'scale(.965)'}],320,springClose)
      return
    }
    const b=anchor.rect
    // Scale the outgoing picture into the dock. Correct the clip for the
    // different aspect ratios so its last visible frame fits the exact button.
    const scale=Math.min(1,Math.max(b.width/innerWidth,b.height/innerHeight))
    const dx=b.left+b.width/2-innerWidth/2,dy=b.top+b.height/2-innerHeight/2
    const x=Math.max(0,(innerWidth-b.width/scale)/2),y=Math.max(0,(innerHeight-b.height/scale)/2)
    const radius=anchor.radius.split(' ').map(v=>parseFloat(v)/scale+'px').join(' ')
    const dock={transform:'translate('+dx+'px,'+dy+'px) scale('+scale+')',
      clipPath:'inset('+y+'px '+x+'px round '+radius+')'}
    old([{...still,clipPath:full,easing:springClose},{opacity:.85,offset:.45},
      {...dock,opacity:.28,offset:.85},{...dock,opacity:0}],320,'linear')
    return
  }
  if(!anchor||!visibleBox(anchor.rect)){
    old([{transform:'none'},{transform:'scale(.986)'}],320)
    next([{opacity:.18,transform:'scale(.985)'},still],320)
    return
  }
  const transformOrigin=point(anchor.rect)
  old([{transform:'none',transformOrigin},{transform:'scale(.94)',transformOrigin,offset:.45},
    {transform:'scale(.89)',transformOrigin}],380)
  next([{clipPath:mask(anchor),opacity:.14,transform:'scale(.965)',transformOrigin},
    {opacity:1,offset:.46},{...still,clipPath:full,transformOrigin}],380)
}

// The rail and the workspace shell stay in place between Projects and Report.
// Without native snapshots the same page API uses a live content entrance and
// an inert origin mask. Never clip away the only painted copy of the page.
function content({kind,anchor,sign=1}:PageChange,play:Play,signal:AbortSignal){
  const workspace=kind==='workspace'
  const node=document.querySelector<HTMLElement>(workspace?'.ws-shell>section>main':'#view > :first-child')
  if(!node)return
  if(workspace||kind==='sibling'){
    play(node,'nk-page-'+kind,[{opacity:workspace?.35:.55,transform:shift((workspace?12:16)*sign)},still],workspace?250:205)
    return
  }
  const reverse=kind==='return',origin=anchor&&visibleBox(anchor.rect)?anchor:undefined
  if(!reverse&&!origin){
    play(node,'nk-page-enter',[{opacity:.18},{opacity:1}],320)
    return
  }
  const time=reverse?320:380
  play(node,'nk-page-'+kind,[{opacity:reverse?.86:.55,transform:reverse?'scale(.986)':'scale(.965)'},still],time,reverse?springClose:springOpen)
  if(!origin)return
  const layer=document.createElement('div')
  layer.inert=true
  layer.ariaHidden='true'
  layer.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:1109;background:var(--panel,#fafafe)'
  document.body.append(layer)
  signal.addEventListener('abort',()=>layer.remove(),{once:true})
  const clipPath=mask(origin)
  play(layer,'nk-page-mask',reverse?
    [{clipPath:full,opacity:.42,easing:springClose},{clipPath,opacity:.7,offset:.85},{clipPath,opacity:0}]:
    [{clipPath,opacity:.9},{clipPath:full,opacity:0}],time,reverse?'linear':springOpen)
}

export function changePage(commit:Commit,capture:boolean){
  active?.abort()
  const life=active=new AbortController(),{signal}=life
  let transition:ViewTransition|undefined,plan:PageChange|undefined,committed=false
  const stop=()=>life.abort()
  const animations:Animation[]=[]
  const enabled=()=>!signal.aborted&&window.nkMotion?.enabled('page')&&window.nkMotion.enabled('shared')
  signal.onabort=()=>{
    transition?.skipTransition()
    for(const animation of animations)animation.cancel()
    if(active===life){
      active=undefined
      delete root.dataset.nkPage
    }
  }
  const events={signal,capture:true}
  for(const name of ['pagehide','beforeprint','visibilitychange','pointerdown','keydown','wheel','touchstart','hashchange','nk:motion','nk:performance','nk:room-motion'])
    window.addEventListener(name,stop,events)
  window.addEventListener('resize',e=>{if(e.isTrusted)stop()},events)
  matchMedia('(prefers-reduced-motion: reduce),(forced-colors: active)').addEventListener('change',stop,events)

  const play:Play=(target,id,frames,time,easing=springOpen,pseudoElement)=>{
    const m=window.nkMotion!
    const a=target.animate(frames,{id,duration:m.ms(time),easing,...(pseudoElement?{pseudoElement,fill:'both'}:{})})
    animations.push(m.track(a))
    // Some WebViews accept the option but silently animate the live root.
    if(pseudoElement&&(a.effect as KeyframeEffect).pseudoElement!==pseudoElement)
      throw Error('Unsupported transition target')
  }
  function update(){
    // A skipped ViewTransition still invokes its callback. The router checks
    // its ticket here as well, so a newer hash can never mount a stale page.
    if(!committed){
      committed=true
      plan=commit()
      if(!plan||!enabled())return stop()
      const m=window.nkMotion!
      m.signal()?.addEventListener('abort',stop,{once:true,signal})
      signal.addEventListener('abort',m.own('page-transition',stop),{once:true})
      if(transition)root.dataset.nkPage=plan.kind
    }
    return plan?.ready
  }
  function fallback(){
    if(!plan||!enabled())return stop()
    try{
      content(plan,play,signal)
      Promise.allSettled(animations.map(a=>a.finished)).then(stop)
    }catch{stop()}
  }
  function recover(){
    if(signal.aborted)return
    transition?.skipTransition()
    transition=undefined
    delete root.dataset.nkPage
    for(const animation of animations.splice(0))animation.cancel()
    Promise.resolve(update()).then(fallback,stop)
  }
  if(capture&&document.startViewTransition&&typeof KeyframeEffect!=='undefined'&&'pseudoElement' in KeyframeEffect.prototype){
    try{
      const current=transition=document.startViewTransition(update)
      current.ready.then(()=>{
        if(!plan||!enabled())return stop()
        try{
          surfaces(plan,play)
          current.finished.then(stop,stop)
        }catch{recover()}
      },recover)
      current.finished.catch(stop)
      return
    }catch{/* Synchronous capture failure still commits the requested route. */}
  }
  const ready=update()
  if(ready)ready.then(fallback,stop)
  else fallback()
}
