// Move an inert preview only. Never transform a live editor or its hit targets.
const slot='nkdb.transition.bounds'
const editors=['er','translater','noer','ra']
type Source={rect:DOMRect,preview?:HTMLElement,time:number,key:string}
let pending:Source|undefined
let returning:Source|undefined
let abort:AbortController|undefined
function reset(){abort?.abort();abort=undefined}
function allowed(){
  return !document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&
    window.nkMotion?.enabled('page')&&window.nkMotion.enabled('shared')
}
export function installSharedView(){
  document.addEventListener('click',e=>{
    pending=undefined
    if(!(e.target instanceof Element)||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey||e.button)return
    const action=e.target.closest<HTMLElement>('[data-do^="open:"],a[href*="#/tools/"]')
    if(!action)return
    const card=action.closest('[data-card]')
    const key=card?'er':action.getAttribute('href')?.split('#/tools/')[1]?.split('?')[0]
    if(!key||!editors.includes(key))return
    const preview=card?.querySelector<HTMLElement>('.ws-preview')??
      action.closest('.ah-slide')?.querySelector<HTMLElement>('.ah-slide-window img')
    const source=preview||action
    const rect=source.getBoundingClientRect()
    if(!rect.width||!rect.height)return
    const time=Date.now()
    pending={rect,time,key,preview:preview??undefined}
    // Only the project switch may replace the whole document.
    if(card&&allowed())try{
      sessionStorage.setItem(slot,JSON.stringify([time,rect.x,rect.y,rect.width,rect.height]))
    }catch{}
  },true)
  window.addEventListener('pagehide',()=>{reset();pending=returning=undefined})
}
export function sharedView(key:string){
  reset()
  let source=pending
  const back=key==='projects'&&returning
  returning=undefined
  pending=undefined
  try{
    const raw=sessionStorage.getItem(slot)
    if(raw){
      sessionStorage.removeItem(slot)
      const bounds=JSON.parse(raw)
      if(!source&&key==='er'&&Array.isArray(bounds)&&bounds.length===5&&bounds.every(Number.isFinite)){
        const [time,x,y,w,h]=bounds
        source={time,rect:new DOMRect(x,y,w,h),key}
      }
    }
  }catch{}
  if(back&&allowed()){
    const origin=back.rect
    // Use only the active card when the project list is available.
    const dest=document.querySelector<HTMLElement>('.ws-cards [data-card].ws-active .ws-preview')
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
        document.body.append(proxy)
        const a=proxy.animate([{transform:'translate('+dx+'px,'+dy+'px) scale('+scale+')',opacity:.25},
          {transform:'none',opacity:1}],{duration:window.nkMotion!.ms(290),easing:'cubic-bezier(.22,.75,.22,1)'})
        const controller=abort=new AbortController()
        controller.signal.onabort=()=>{a.cancel();proxy.remove();if(abort===controller)abort=undefined}
        for(const name of ['pointerdown','keydown','wheel','resize','visibilitychange','nk:motion'])
          window.addEventListener(name,()=>controller.abort(),{capture:true,signal:controller.signal})
        a.finished.then(()=>controller.abort(),()=>controller.abort())
      }
    }
    return
  }
  if(!source||key!==source.key||Date.now()-source.time>4000||!allowed())return
  const a=source.rect
  if(a.width<1||a.height<1||a.bottom<0||a.top>innerHeight)return
  const canvas:Record<string,string>={er:'#erCanvas',ra:'#raCanvas',noer:'#noerCanvas',translater:'#trSrc'}
  const dest=document.querySelector<HTMLElement>('#view '+canvas[key])||document.getElementById('view')
  if(!dest?.animate)return
  const b=dest.getBoundingClientRect()
  if(!b.width||!b.height)return
  if(source.preview?.matches('.ws-preview'))returning={rect:b,key,time:Date.now()}
  const layer=document.createElement('div')
  layer.inert=true
  layer.ariaHidden='true'
  layer.dataset.sharedView=key
  layer.style.cssText='position:fixed;pointer-events:none;z-index:102;overflow:hidden;contain:strict;transform-origin:0 0;border-radius:16px;background:var(--panel,var(--bg));box-shadow:inset 0 0 0 2px var(--accent)'
  Object.assign(layer.style,{left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px'})
  if(source.preview){
    const copy=source.preview.cloneNode(true) as HTMLElement
    copy.removeAttribute('id')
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
  const life=abort=new AbortController()
  const finish=()=>life.abort()
  const options={signal:life.signal,capture:true}
  for(const name of ['pointerdown','keydown','wheel','resize','hashchange','nk:motion','visibilitychange'])
    window.addEventListener(name,finish,options)
  document.body.append(layer)
  life.signal.onabort=()=>{layer.getAnimations().forEach(a=>a.cancel());layer.remove();if(abort===life)abort=undefined}
  try{
    const from='translate('+(a.x-b.x)+'px,'+(a.y-b.y)+'px) scale('+a.width/b.width+','+a.height/b.height+')'
    const animation=layer.animate([{transform:from,opacity:.94},{transform:'none',opacity:0}],
      {duration:window.nkMotion!.ms(390),easing:'cubic-bezier(.22,.75,.22,1)'})
    animation.finished.then(finish,finish)
  }catch{finish()}
}
