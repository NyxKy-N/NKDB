// Move an inert preview only. Never transform a live editor or its hit targets.
const slot='nkdb.transition.bounds'
const editors=['er','translater','noer','ra']
type Source={rect:DOMRect,preview?:HTMLElement,time:number,key:string,cardId?:string}
let pending:Source|undefined
let returning:Source|undefined
let abort:AbortController|undefined
let waiting=0
function reset(){
  cancelAnimationFrame(waiting)
  waiting=0
  abort?.abort()
  abort=undefined
}
function transition(layer:HTMLElement,frames:Keyframe[],duration:number){
  if(!layer.animate)return
  const life=abort=new AbortController()
  let animation:Animation|undefined
  const finish=()=>life.abort()
  life.signal.onabort=()=>{
    layer.remove()
    if(abort===life)abort=undefined
    animation?.cancel()
  }
  const options={signal:life.signal,capture:true}
  for(const name of ['pointerdown','keydown','wheel','resize','hashchange','nk:motion','nk:performance','beforeprint','visibilitychange','touchstart','pointercancel'])
    window.addEventListener(name,finish,options)
  window.addEventListener('storage',e=>{
    if(e.key===null||e.key==='nkdb.motion.v1'||e.key==='nkdb.performance.v1')finish()
  },options)
  window.visualViewport?.addEventListener('resize',finish,options)
  window.visualViewport?.addEventListener('scroll',finish,options)
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',finish,options)
  try{
    document.body.append(layer)
    animation=layer.animate(frames,{duration:window.nkMotion!.ms(duration),easing:'cubic-bezier(.22,.75,.22,1)'})
    animation.finished.then(finish,finish)
  }catch{finish()}
}
function allowed(){
  return !document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&
    window.nkMotion?.enabled('page')&&window.nkMotion.enabled('shared')
}
// A bounded in-memory route trail keeps scroll and focus independent of
// the stored project. Never retain a detached editor or store input values.
type Origin={route:string,x:number,y:number,focus?:WeakRef<HTMLElement>,card?:string,
  query?:string,sort?:string,panes:[WeakRef<HTMLElement>,number,number][]}
const trail:Origin[]=[]
let restore:Origin|undefined
export function leaveView(from:string|null,to:string){
  restore=undefined
  if(typeof WeakRef==='undefined'||!from||from===to||document.documentElement.dataset.roomStatic==='1')return
  const i=trail.map(x=>x.route).lastIndexOf(to)
  const focused=document.activeElement
  const focus=focused instanceof HTMLElement&&focused!==document.body?focused:undefined
  const panes:Origin['panes']=[]
  for(const el of document.querySelectorAll<HTMLElement>('#view :is(.tool-left,.tool-right,.ws-shell main,.tr-src,.tr-body,.modal-body)')){
    if(el.scrollTop||el.scrollLeft)panes.push([new WeakRef(el),el.scrollLeft,el.scrollTop])
  }
  const projects=from==='projects'
  const state:Origin={route:from,x:scrollX,y:scrollY,focus:focus?new WeakRef(focus):undefined,panes,
    card:projects?focus?.closest<HTMLElement>('[data-card]')?.dataset.card:undefined,
    query:projects?document.querySelector<HTMLInputElement>('#view #query')?.value:undefined,
    sort:projects?document.querySelector<HTMLSelectElement>('#view #sort')?.value:undefined}
  if(i>=0)restore=trail.splice(i,1)[0]
  trail.push(state)
  if(trail.length>32)trail.shift()
  if(returning&&editors.includes(from)){
    const canvas=document.querySelector('#view :is(#erCanvas,#raCanvas,#noerCanvas,#trSrc)')
    if(canvas)returning.rect=canvas.getBoundingClientRect()
  }
}
export function restoreView(key:string){
  const origin=restore
  restore=undefined
  if(!origin||key!==origin.route||document.documentElement.dataset.roomStatic==='1')return
  let focus=origin.focus?.deref()
  if(key==='projects'){
    const query=document.querySelector<HTMLInputElement>('#view #query')
    const sort=document.querySelector<HTMLSelectElement>('#view #sort')
    if(query&&sort&&origin.query!==undefined&&origin.sort&&
       (query.value!==origin.query||sort.value!==origin.sort)){
      query.value=origin.query
      if(Array.from(sort.options).some(o=>o.value===origin.sort))sort.value=origin.sort
      query.dispatchEvent(new Event('input',{bubbles:true}))
    }
    if(origin.card&&!focus?.isConnected){
      const card=Array.from(document.querySelectorAll<HTMLElement>('#view [data-card]')).find(el=>el.dataset.card===origin.card)
      focus=card?.querySelector<HTMLElement>('[data-do^="open:"]')??query??undefined
    }
  }
  for(const [ref,x,y] of origin.panes){
    const el=ref.deref()
    if(el?.isConnected)el.scrollTo({left:x,top:y,behavior:'instant'})
  }
  if(key==='home'||key==='projects')window.scrollTo({left:origin.x,top:origin.y,behavior:'instant'})
  if(focus?.isConnected&&!focus.closest('[inert]')&&!document.querySelector('dialog[open],.modal-backdrop'))
    focus.focus({preventScroll:true})
}
export function installSharedView(){
  document.addEventListener('click',e=>{
    pending=undefined
    if(document.documentElement.dataset.roomStatic==='1'||!(e.target instanceof Element)||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey||e.button)return
    const action=e.target.closest<HTMLElement>('[data-do^="open:"],a[href*="#/tools/"]')
    if(!action||action.hasAttribute("download")||action.getAttribute("target")==="_blank")return
    const card=action.closest('[data-card]')
    const key=card?'er':action.getAttribute('href')?.split('#/tools/')[1]?.split('?')[0]
    if(!key||!editors.includes(key))return
    const preview=card?.querySelector<HTMLElement>('.ws-preview')??
      action.closest('.ah-slide')?.querySelector<HTMLElement>('.ah-slide-window img')
    const source=preview||action
    const rect=source.getBoundingClientRect()
    if(!rect.width||!rect.height)return
    const time=Date.now()
    // Keep only a detached copy. A cancelled navigation must not retain
    // the original project page and all its event listeners.
    pending={rect,time,key,cardId:card?.getAttribute('data-card')??undefined,preview:preview?.cloneNode(true) as HTMLElement|undefined}
    // Only the project switch may replace the whole document.
    if(card&&allowed())try{
      sessionStorage.setItem(slot,JSON.stringify([time,rect.x,rect.y,rect.width,rect.height]))
    }catch{}
  },true)
  const clear=()=>{reset();pending=returning=undefined;restore=undefined;trail.length=0}
  window.addEventListener('pagehide',clear)
  window.addEventListener('nk:room-motion',clear)
}
export function sharedView(key:string){
  reset()
  let source=pending
  const back=key==='projects'&&returning
  if(key==='projects'||!editors.includes(key))returning=undefined
  pending=undefined
  try{
    const raw=sessionStorage.getItem(slot)
    if(raw){
      sessionStorage.removeItem(slot)
      const bounds=JSON.parse(raw)
      if(!source&&key==='er'&&Array.isArray(bounds)&&bounds.length===5&&bounds.every(Number.isFinite)&&bounds[0]<=Date.now()&&bounds[3]>0&&bounds[4]>0){
        const [time,x,y,w,h]=bounds
        source={time,rect:new DOMRect(x,y,w,h),key}
      }
    }
  }catch{}
  if(back&&allowed()){
    const origin=back.rect
    // Use only the active card when the project list is available.
    const card=back.cardId?Array.from(document.querySelectorAll<HTMLElement>('.ws-cards [data-card]')).find(el=>el.dataset.card===back.cardId):document.querySelector('.ws-cards [data-card].ws-active')
    const dest=card?.querySelector<HTMLElement>('.ws-preview')
    if(dest&&origin.width&&origin.height){
      const rect=dest.getBoundingClientRect()
      if(rect.width&&rect.height&&rect.bottom>0&&rect.top<innerHeight){
        const scale=Math.min(2,origin.width/rect.width)
        const dx=origin.x+origin.width/2-rect.x-rect.width/2
        const dy=origin.y+origin.height/2-rect.y-rect.height/2
        const proxy=dest.cloneNode(true) as HTMLElement
        proxy.inert=true
        proxy.ariaHidden='true'
        proxy.style.cssText='position:fixed;pointer-events:none;z-index:102;overflow:hidden;background:var(--surface);border-radius:14px;display:grid;grid-template-columns:repeat(2,1fr);place-items:center'
        Object.assign(proxy.style,{left:rect.x+'px',top:rect.y+'px',width:rect.width+'px',height:rect.height+'px'})
        proxy.dataset.sharedView='projects'
        transition(proxy,[{transform:'translate('+dx+'px,'+dy+'px) scale('+scale+')',opacity:.25},
          {transform:'none',opacity:1}],290)
      }
    }
    return
  }
  if(!source||key!==source.key||Date.now()-source.time>4000||!allowed())return
  const a=source.rect
  if(a.width<1||a.height<1||a.bottom<0||a.top>innerHeight||a.right<0||a.left>innerWidth)return
  const canvas:Record<string,string>={er:'#erCanvas',ra:'#raCanvas',noer:'#noerCanvas',translater:'#trSrc'}
  const target=document.querySelector<HTMLElement>('#view '+canvas[key])
  if(!target&&Date.now()-source.time<1200){
    const original=source
    const route=location.hash
    waiting=requestAnimationFrame(()=>{
      waiting=0
      if(route!==location.hash||pending||!allowed())return
      pending=original
      sharedView(key)
    })
    return
  }
  const dest=target||document.getElementById('view')
  if(!dest?.animate)return
  const b=dest.getBoundingClientRect()
  if(!b.width||!b.height||b.right<=0||b.left>=innerWidth||b.bottom<=0||b.top>=innerHeight)return
  if(source.cardId||source.preview?.matches('.ws-preview'))returning={rect:b,key,time:Date.now(),cardId:source.cardId}
  const layer=document.createElement('div')
  layer.inert=true
  layer.ariaHidden='true'
  layer.dataset.sharedView=key
  layer.style.cssText='position:fixed;pointer-events:none;z-index:102;overflow:hidden;contain:strict;transform-origin:0 0;border-radius:16px;background:var(--panel,var(--bg));box-shadow:inset 0 0 0 2px var(--accent)'
  Object.assign(layer.style,{left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px'})
  if(source.preview){
    const copy=source.preview
    copy.removeAttribute('id')
    copy.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'))
    copy.style.cssText='width:100%;height:100%;display:grid;place-items:center;object-fit:cover;grid-template-columns:repeat(2,1fr);font-size:clamp(16px,3vw,48px)'
    layer.append(copy)
  }
  if(!source.preview){
    // Retain a recognisable anchor when the source was a toolbar link.
    const mark=document.createElement('span')
    mark.textContent=({er:'designER',translater:'translatER',noer:'noER',ra:'designQT'} as Record<string,string>)[key]
    mark.style.cssText='display:grid;place-items:center;height:100%;font-size:clamp(20px,5vw,72px);font-weight:700;color:var(--accent)'
    layer.append(mark)
  }
  const from='translate('+(a.x-b.x)+'px,'+(a.y-b.y)+'px) scale('+a.width/b.width+','+a.height/b.height+')'
  transition(layer,[{transform:from,opacity:.94},{transform:'none',opacity:0}],390)
}
