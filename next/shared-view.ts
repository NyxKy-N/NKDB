import {selectionInk} from './selection-ink'
import {changePage,type PageChange} from './page-transition'
import {capture,mask,full,visibleBox,springOpen,springClose,type Anchor} from './container-motion'
// Move an inert preview only. Never transform a live editor or its hit targets.
const slot='nkdb.transition.bounds'
let navStart:DOMRect|undefined
// A single painted selection travels under the actual labels. Never move
// hit targets, and sample the live marker before cancelling a reverse trip.
function slideSelection(tab:HTMLElement,from:DOMRect,name:'nav'|'account'){
  const group=tab.parentElement,m=window.nkMotion
  if(!group||!m)return
  const cls='nk-'+name+'-flight'
  const previous=group.querySelector<HTMLElement>('.'+cls)
  if(previous){
    from=previous.getBoundingClientRect()
    previous.getAnimations().forEach(a=>a.cancel())
    previous.remove()
  }
  const to=tab.getBoundingClientRect()
  if(!to.width||!from.width||!to.height||!from.height)return
  const marker=document.createElement('i')
  marker.className=cls
  marker.ariaHidden='true'
  group.classList.add('nk-nav-arrival')
  const box=group.getBoundingClientRect()
  Object.assign(marker.style,{width:to.width+'px',height:to.height+'px',
    left:to.x-box.x+group.scrollLeft-group.clientLeft+'px',
    top:to.y-box.y+group.scrollTop-group.clientTop+'px'})
  group.append(marker)
  const transform='translate('+(from.x-to.x)+'px,'+(from.y-to.y)+'px) scale('+from.width/to.width+','+from.height/to.height+')'
  const flight=m.track(marker.animate([{transform},{transform:'none'}],{id:'nk-'+name,duration:m.ms(routeDuration),easing:springOpen}))
  selectionInk(group,from,to,flight)
  const done=()=>{
    marker.remove()
    if(!group.querySelector('.'+cls))group.classList.remove('nk-nav-arrival')
  }
  flight.finished.then(done,done)
}
type Source={key:string,time:number,cardId?:string,anchor:Anchor,selector:string}
let pending:Source|undefined
let back:Source|undefined
let outgoingSnap:{el:HTMLElement,time:number}|undefined
let abort:AbortController|undefined
let waiting=0
function clearSnap(){outgoingSnap=undefined}
// Build a fast, inert visual mirror of the outgoing screen (canvas bitmap +
// surface/header silhouette; zero IDs, form controls or event listeners) so
// reverse transitions genuinely shrink the live page back into its origin button.
function captureViewSnapshot(menu:boolean){
  try{
    const view=document.getElementById('view')
    if(!view||!view.childElementCount)return
    const snap=document.createElement('div')
    snap.inert=true;snap.ariaHidden='true'
    const bodyBg=getComputedStyle(document.body).backgroundColor||'var(--surface,#f7f7fb)'
    snap.style.cssText='position:absolute;inset:0;pointer-events:none;overflow:hidden;background:'+bodyBg
    // 1. Copy visible header / toolbar strip
    const header=document.querySelector<HTMLElement>('.app-header:not([style*="display: none"]),#view .tool-bar,#view .ws-shell section>header,#view .nk-info-bar,#view .about-hero,#view .release-page h1')
    if(header){
      const hr=header.getBoundingClientRect()
      if(hr.width>0&&hr.height>0){
        const hc=getComputedStyle(header)
        const bar=document.createElement('div')
        Object.assign(bar.style,{position:'absolute',left:hr.left+'px',top:hr.top+'px',width:hr.width+'px',height:hr.height+'px',
          background:hc.backgroundColor==='rgba(0, 0, 0, 0)'?'var(--panel,#fff)':hc.backgroundColor,
          borderBottom:'1px solid var(--border,#e2e0ec)',display:'flex',alignItems:'center',padding:'0 20px',boxSizing:'border-box',
          color:'var(--ink)',font:'700 18px/1.2 system-ui',overflow:'hidden',whiteSpace:'nowrap'})
        const heading=document.querySelector<HTMLElement>('#view h1,.tool-bar .dd-file-sum,.ws-shell h1')
        bar.textContent=(heading?.textContent||document.title.split('·')[0]||'').trim().slice(0,48)
        snap.append(bar)
      }
    }
    // 2. Copy sidebar rail if visible
    const rail=view.querySelector<HTMLElement>('.ws-shell>aside,.tool-left:not(.hidden)')
    if(rail){
      const rr=rail.getBoundingClientRect()
      if(rr.width>40&&rr.height>80&&rr.right>0){
        const rc=getComputedStyle(rail)
        const side=document.createElement('div')
        Object.assign(side.style,{position:'absolute',left:rr.left+'px',top:rr.top+'px',width:rr.width+'px',height:rr.height+'px',
          background:rc.backgroundColor==='rgba(0, 0, 0, 0)'?'var(--panel,#fff)':rc.backgroundColor,
          borderRight:'1px solid var(--border,#e2e0ec)'})
        snap.append(side)
      }
    }
    // 3. Copy live ER/board Canvas bitmap at 1x CSS size (< 2ms, zero DOM clone)
    const canvases=view.querySelectorAll<HTMLCanvasElement>('canvas')
    for(const src of canvases){
      const cr=src.getBoundingClientRect()
      if(cr.width<80||cr.height<80||cr.bottom<0||cr.top>innerHeight||!src.width||!src.height)continue
      const copy=document.createElement('canvas')
      const scale=Math.min(1,1600/cr.width,1000/cr.height)
      copy.width=Math.max(1,Math.round(cr.width*scale))
      copy.height=Math.max(1,Math.round(cr.height*scale))
      Object.assign(copy.style,{position:'absolute',left:cr.left+'px',top:cr.top+'px',width:cr.width+'px',height:cr.height+'px'})
      const ctx=copy.getContext('2d')
      if(ctx){ctx.drawImage(src,0,0,copy.width,copy.height);snap.append(copy)}
    }
    // Empty boards have no node bitmaps. Retain their visual landmark during
    // the return flight too, copying only the two static, translated labels.
    const hint=view.querySelector<HTMLElement>('#raHint,#noerHint')
    if(hint){
      const r=hint.getBoundingClientRect()
      if(visibleBox(r)){
        const box=document.createElement('div'),css=getComputedStyle(hint)
        Object.assign(box.style,{position:'absolute',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',
          display:'grid',alignContent:'center',textAlign:'center',overflow:'hidden',border:css.border,borderRadius:css.borderRadius,
          background:css.backgroundColor,padding:css.padding,boxSizing:'border-box'})
        for(const child of hint.children){
          const line=document.createElement('div'),style=getComputedStyle(child)
          line.textContent=child.textContent
          Object.assign(line.style,{font:style.font,color:style.color})
          box.append(line)
        }
        snap.append(box)
      }
    }
    // 4. Copy up to 8 visible card/section silhouettes for non-canvas pages
    const cards=Array.from(view.querySelectorAll<HTMLElement>('.ws-cards>article,.noer-card,.ra-node,.tr-table,.about-card,.release-list>details,.ws-report>section,#paperBody,.nk-account-body,.nk-profile,.nk-metrics,.nk-security,.nk-device-card')).slice(0,8)
    for(const c of cards){
      const r=c.getBoundingClientRect()
      if(!visibleBox(r)||r.width<40||r.height<24)continue
      const cs=getComputedStyle(c)
      const box=document.createElement('div')
      Object.assign(box.style,{position:'absolute',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',
        background:cs.backgroundColor==='rgba(0, 0, 0, 0)'?'var(--panel,#fff)':cs.backgroundColor,
        border:'1px solid '+(cs.borderTopColor||'var(--border,#e2e0ec)'),borderRadius:cs.borderRadius||'14px',
        padding:'12px 16px',boxSizing:'border-box',overflow:'hidden',color:'var(--ink)',font:'600 14px/1.4 system-ui'})
      const h=menu||c.closest('.nk-account')?null:c.querySelector<HTMLElement>('.tr-table-name')||c.querySelector<HTMLElement>('h1,h2,h3,summary,.tr-table-head,.noer-title,.ra-title')
      if(h){
        const title=document.createElement('div')
        const txt=h instanceof HTMLInputElement?h.value:h.textContent
        title.textContent=(txt||'').trim().slice(0,48)
        title.style.cssText='font-weight:650;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
        box.append(title)
      }
      if(c.classList.contains('tr-table')){
        const chips=Array.from(c.querySelectorAll<HTMLElement>('.tr-chip')).slice(0,5)
        if(chips.length){
          const row=document.createElement('div')
          row.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin-top:4px'
          for(const ch of chips){
            const pill=document.createElement('span')
            pill.textContent=(ch.textContent||'').trim().slice(0,20)
            pill.style.cssText='padding:2px 8px;border-radius:999px;font:500 12px/1.4 system-ui;background:var(--surface-2,#f0f1f5);border:1px solid var(--border,#dfe1e8);color:var(--ink)'
            row.append(pill)
          }
          box.append(row)
        }
      }
      snap.append(box)
    }
    // 5. Copy visible Report inline ER diagram (SVG or IMG) so Report return keeps its visual diagram
    const diagram=view.querySelector<Element>('#paperBody > svg, #paperBody > img')
    if(diagram){
      const dr=diagram.getBoundingClientRect()
      if(visibleBox(dr)&&dr.width>60&&dr.height>40){
        const clone=diagram.cloneNode(true) as HTMLElement
        clone.removeAttribute('id');clone.removeAttribute('role');clone.removeAttribute('tabindex')
        clone.querySelectorAll?.('[id]').forEach(n=>n.removeAttribute('id'))
        Object.assign(clone.style,{position:'absolute',left:dr.left+'px',top:dr.top+'px',width:dr.width+'px',height:dr.height+'px',
          pointerEvents:'none',borderRadius:'10px',objectFit:'contain',background:getComputedStyle(diagram).backgroundColor||'#fff'})
        snap.append(clone)
      }
    }
    outgoingSnap={el:snap,time:Date.now()}
  }catch{clearSnap()}
}
function reset(){
  cancelAnimationFrame(waiting)
  waiting=0
  abort?.abort()
  abort=undefined
}
type TransitionOptions={
  target?:HTMLElement,start?:string,onEnd?:()=>void,dock?:HTMLElement,snap?:HTMLElement,
  title?:HTMLElement,sign?:number
}
function transition(layer:HTMLElement,frames:Keyframe[],duration:number,effects:TransitionOptions={}){
  const {target,start,onEnd,dock,snap,title,sign=1}=effects
  if(!layer.animate){onEnd?.();return}
  const life=abort=new AbortController()
  // The home document owns no editor runtime after unmount. Resolve the
  // return duration using its saved motion rate without mounting it again.
  const m=window.nkMotion!
  const time=layer.dataset.sharedView==='home'?Math.round(duration/m.read().speed):m.ms(duration)
  let animation:Animation|undefined,reveal:Animation|undefined,ink:Animation|undefined,dockAnim:Animation|undefined,snapAnim:Animation|undefined,bgDepth:Animation|undefined
  const finish=()=>life.abort()
  life.signal.onabort=()=>{
    snap?.remove()
    layer.remove()
    if(abort===life)abort=undefined
    animation?.cancel();reveal?.cancel();ink?.cancel();dockAnim?.cancel();snapAnim?.cancel();bgDepth?.cancel();onEnd?.()
  }
  const options={signal:life.signal,capture:true}
  for(const name of ['pagehide','orientationchange','pointerdown','keydown','wheel','hashchange','nk:motion','nk:performance','beforeprint','visibilitychange','touchstart','pointercancel'])
    window.addEventListener(name,finish,options)
  window.addEventListener('resize',e=>{if(e.isTrusted)finish()},options)
  window.addEventListener('storage',e=>{
    if(e.key===null||e.key==='nkdb.motion.v1'||e.key==='nkdb.performance.v1')finish()
  },options)
  const home=document.querySelector<HTMLIFrameElement>('#nk-landing')?.contentWindow
  if(home)for(const name of ['pointerdown','keydown','wheel'])home.addEventListener(name,finish,options)
  const vp=window.visualViewport
  const vpStart=vp?{w:vp.width,h:vp.height,x:vp.offsetLeft,y:vp.offsetTop}:null
  vp?.addEventListener('resize',()=>{if(!vpStart||Math.abs(vp.width-vpStart.w)>1||Math.abs(vp.height-vpStart.h)>1)finish()},options)
  vp?.addEventListener('scroll',()=>{if(!vpStart||Math.abs(vp.offsetLeft-vpStart.x)>1||Math.abs(vp.offsetTop-vpStart.y)>1)finish()},options)
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',finish,options)
  try{
    document.body.append(layer)
    const reverse=!target&&!!start
    const curve=reverse?'linear':target&&layer.dataset.sharedView==='about'?'cubic-bezier(.26,.08,.2,1)':springOpen
    animation=window.nkMotion!.track(layer.animate(frames,{duration:time,easing:curve,fill:'forwards'}))
    if(title){
      ink=m.track(title.animate([{translate:sign*7+'px 0',opacity:.8},{translate:'0 0',opacity:1}],
        {id:'nk-tool-title',duration:time,easing:springOpen}))
      // The mode badge may be localized after the route has committed.
      // Follow changes in its intrinsic width only while the cue is alive.
      if(typeof ResizeObserver!=='undefined'){
        const observer=new ResizeObserver(()=>{
          if(!title.isConnected)return finish()
          const box=titleBox(title)
          layer.style.width=box.width+'px'
          layer.style.top=box.bottom+3+'px'
        })
        life.signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
        observer.observe(title)
      }
    }
    const cx=Number(layer.dataset.x||0)+Number(layer.dataset.w||0)/2
    const cy=Number(layer.dataset.y||0)+Number(layer.dataset.h||0)/2
    if(snap){
      if(target){
        snap.style.position='fixed'
        snap.style.zIndex='1109'
        layer.before(snap)
      }
      snap.style.transformOrigin=cx+'px '+cy+'px'
      // Contract the preview along with its mask. A fixed-size snapshot would
      // otherwise crop away the entire canvas centre before the card is reached.
      const small=Math.max(.12,Math.min(1,Number(layer.dataset.w)/innerWidth,Number(layer.dataset.h)/innerHeight))
      const frames:Keyframe[]=reverse?[
        {transform:'none',opacity:1,easing:springClose},
        {opacity:.85,offset:.45},
        {transform:'translate('+(cx-innerWidth/2)*small+'px,'+(cy-innerHeight/2)*small+'px) scale('+small+')',opacity:0,offset:.85},
        {opacity:0}
      ]:[{transform:'scale(1)',opacity:1},{transform:'scale(.94)',opacity:.92,offset:.45},{transform:'scale(.89)',opacity:0,offset:.85},{transform:'scale(.89)',opacity:0}]
      snapAnim=m.track(snap.animate(frames,{duration:time,easing:curve,fill:'forwards'}))
    }
    const caption=layer.querySelector<HTMLElement>('[data-shared-caption]')
    if(caption){
      ink=m.track(caption.animate(target?[{opacity:1},{opacity:0,offset:.34},{opacity:0}]:[{opacity:0},{opacity:0,offset:.46},{opacity:1,offset:.84},{opacity:1}],{duration:time,fill:'forwards'}))
    }
    // SharedView Kit background depth settle on the destination page during return.
    if(reverse){
      const under=layer.dataset.sharedView==='home'?document.getElementById('nk-landing'):document.getElementById('view')
      if(under?.animate){
        bgDepth=m.track(under.animate([{transform:'scale(.986)'},{transform:'none'}],{duration:time,easing:curve}))
      }
    }
    if(dock&&reverse&&dock.animate){
      dockAnim=m.track(dock.animate([{opacity:0,transform:'scale(.97)'},{opacity:0,transform:'scale(.97)',offset:.76},{opacity:1,transform:'none'}],{duration:time,easing:curve}))
    }
    if(target&&start){
      const b=target.getBoundingClientRect()
      const a=layer.dataset
      const x=Number(a.x)-b.x,y=Number(a.y)-b.y
      const ox=(x+Number(a.w)/2)+'px '+(y+Number(a.h)/2)+'px'
      const area='inset('+Math.max(0,y)+'px '+Math.max(0,b.width-x-Number(a.w))+'px '+Math.max(0,b.height-y-Number(a.h))+'px '+Math.max(0,x)+'px round '+a.radius+')'
      reveal=window.nkMotion!.track(target.animate([
        {clipPath:area,opacity:.14,transform:'scale(.965)',transformOrigin:ox},
        {opacity:1,offset:.46},
        {clipPath:full,opacity:1,transform:'none',transformOrigin:ox}
      ],{duration:time,easing:curve}))
    }
    animation.finished.then(finish,finish)
  }catch{finish()}
}
function allowed(){
  return !document.hidden&&!matchMedia('(prefers-reduced-motion: reduce),(forced-colors: active)').matches&&
    window.nkMotion?.enabled('page')&&window.nkMotion.enabled('shared')
}
// Route state is bounded by the fixed set of destinations, independent of
// the stored project. Never retain a detached editor or store input values.
type Origin={route:string,source?:Source,x:number,y:number,focus?:WeakRef<HTMLElement>,card?:string,
  query?:string,sort?:string,panes:[WeakRef<HTMLElement>,number,number][]}
export const homeEntry:{last?:{id:string,scroll:number}}={}
const origins=new Map<string,Origin>()
const parents=new Map<number,Source>()
// Shared route timing also applies to destinations mounted after session lookup.
const routeDuration=280
const accountRoutes=['account','login','devices']
let accountSlide:{key:string,sign:number,tab?:DOMRect}|undefined
function revealAccount(key:string,body:HTMLElement){
  const slide=accountSlide
  accountSlide=undefined
  const m=window.nkMotion
  if(!m||!allowed()||document.querySelector('.nk-workspace-tour[data-moving]'))return
  routeCue(key,undefined,false,slide?.sign)
  if(slide?.key===key){
    const tab=body.querySelector<HTMLElement>('nav [aria-current=page]')
    const rect=tab?.getBoundingClientRect()
    // Keep landmarks fixed. Only changed content accompanies the tab marker.
    let index=0
    for(const node of body.querySelectorAll<HTMLElement>(':scope > section:not(.nk-profile)')){
      const move=m.track(node.animate([{opacity:.32,translate:slide.sign*18+'px 0'},{opacity:1,translate:'0 0'}],
        {duration:m.ms(240),delay:m.ms(Math.min(++index,3)*18),fill:'backwards',easing:springOpen}))
      move.id='nk-account-slide'
    }
    const flow=body.querySelector<HTMLElement>('.nk-profile-flow')
    if(flow&&m.enabled('decoration')&&flow.offsetWidth){
      const drift=m.track(flow.animate([{transform:'translateX('+(-slide.sign*24)+'px)'},{transform:'none'}],
        {duration:m.ms(380),easing:springOpen}))
      drift.id='nk-profile-flow'
    }
    if(tab&&rect&&slide.tab&&visibleBox(rect)&&visibleBox(slide.tab)){
      slideSelection(tab,slide.tab,'account')
    }
    return
  }
  // The hero owns the login form. Signed-in cards share the title clock,
  // with the stagger inside that clock so their endpoints stay synchronized.
  if(key==='login')return
  const sections=body.querySelectorAll<HTMLElement>(':scope > section')
  const span=Math.max(routeDuration,Math.min(4,sections.length-1)*24+225)
  sections.forEach((section,i)=>{
    const start=Math.min(i,4)*24/span
    const from={opacity:.42,translate:'0 7px'},to={opacity:1,translate:'0 0'}
    const enter=m.track(section.animate([
      from,{...from,offset:start,easing:springOpen},{...to,offset:start+225/span},to
    ],{duration:m.ms(routeDuration)}))
    enter.id='nk-account-enter'
  })
}
function watchAccount(signal:AbortSignal){
  const key=document.body.dataset.route
  if(!key||!accountRoutes.includes(key))return
  const host=document.querySelector<HTMLElement>('#view .nk-account')
  if(!host||!window.nkMotion?.enabled('page'))return
  // The session guard can redirect before any real content mounts. Release
  // native capture at the existing loading threshold even on a slow identity
  // lookup. The observer still starts the cards once, on actual insertion.
  return new Promise<void>(resolve=>{
    const timer=window.setTimeout(resolve,150)
    const done=()=>{
      clearTimeout(timer)
      observer.disconnect()
      resolve()
    }
    const ready=()=>{
      if(signal.aborted||!host.isConnected)return done()
      const body=host.querySelector<HTMLElement>('.nk-account-body')
      if(!body||host.dataset.ready!==key)return
      done()
      if(document.body.dataset.route===key)revealAccount(key,body)
    }
    const observer=new MutationObserver(ready)
    signal.addEventListener('abort',done,{once:true})
    observer.observe(host,{childList:true,attributes:true,attributeFilter:['data-ready']})
    if(host.dataset.ready===key&&host.querySelector('.nk-account-body'))queueMicrotask(ready)
  })
}
const tiers=[['home'],['projects','report'],['er','translater','noer','ra'],['about','changelog',...accountRoutes]]
const tier=(key:string)=>tiers.findIndex(row=>row.includes(key))
// Keep persistent shells in place. The home portal owns both of its boundaries.
export function transitionRoute(from:string|null,to:string,commit:()=>PageChange|undefined){
  if(from===to||from==='home'||to==='home'||(from&&!allowed())||document.querySelector('.nk-workspace-tour[data-moving]')){
    commit()
    return
  }
  const panels=from&&accountRoutes.includes(from)&&accountRoutes.includes(to)
  const workspace=from&&tier(from)===1&&tier(to)===1
  changePage(commit,!!from&&!panels&&!workspace)
}
let mode:'enter'|'return'|'sibling'|undefined
let direction=1
let restore:Origin|undefined
export function leaveView(from:string|null,to:string){
  accountSlide=undefined
  restore=back=mode=navStart=undefined
  clearSnap()
  if(typeof WeakRef==='undefined'||!from||from===to||document.documentElement.dataset.roomStatic==='1')return
  navStart=allowed()&&!pending?.cardId&&['projects','report'].includes(to)?(document.querySelector('.ws-shell .nk-nav-flight')??document.querySelector('.ws-shell>aside>a.current'))?.getBoundingClientRect():undefined
  const a=tier(from),b=tier(to)
  mode=a===b?'sibling':b<a?'return':'enter'
  if(mode==='sibling'&&a>=0)direction=tiers[a].indexOf(to)>tiers[a].indexOf(from)?1:-1
  if(allowed()&&((from==='account'&&to==='devices')||(from==='devices'&&to==='account'))){
    accountSlide={key:to,sign:direction,tab:(document.querySelector('.nk-account-flight')??document.querySelector('.nk-account nav [aria-current=page]'))?.getBoundingClientRect()}
  }
  const focused=document.activeElement
  const focus=focused instanceof HTMLElement&&focused!==document.body?focused:undefined
  const panes:Origin['panes']=[]
  for(const el of document.querySelectorAll<HTMLElement>('#view :is(.tool-left,.tool-right,.ws-shell main,.tr-src,.tr-body,.modal-body)')){
    if(el.scrollTop||el.scrollLeft)panes.push([new WeakRef(el),el.scrollLeft,el.scrollTop])
  }
  const projects=from==='projects'
  const state:Origin={route:from,source:pending?.key===to&&Date.now()-pending.time<5000?pending:undefined,x:scrollX,y:scrollY,focus:focus?new WeakRef(focus):undefined,panes,
    card:projects?focus?.closest<HTMLElement>('[data-card]')?.dataset.card:undefined,
    query:projects?document.querySelector<HTMLInputElement>('#view #query')?.value:undefined,
    sort:projects?document.querySelector<HTMLSelectElement>('#view #sort')?.value:undefined}
  origins.set(from,state)
  if(to==='home')homeEntry.last??={id:'landing-0',scroll:0}
  restore=origins.get(to)
  if(mode==='enter'){
    if(state.source)parents.set(b,state.source)
    else parents.delete(b)
  }else if(mode==='return'){
    back=parents.get(b+1)
    const accountReturn=accountRoutes.includes(from)&&parents.get(a)
    if(accountReturn&&accountRoutes.includes(accountReturn.key)&&to!=='projects')back=accountReturn
    else if(to==='projects'&&accountRoutes.includes(from)){
      back={key:from,time:Date.now(),selector:'.nk-project-menu>summary',anchor:{rect:new DOMRect(),radius:'14px',bg:'',edge:'',label:''}}
    }else if(to==='projects'&&a>=2){
      const id=(window as Window&{WS?:{id?:string}}).WS?.id
      const card=parents.get(2)
      if(id&&(!card||card.cardId&&card.cardId!==id))back={key:from,time:Date.now(),selector:'[data-card="'+CSS.escape(id)+'"]',cardId:id,
        anchor:{rect:new DOMRect(),radius:'14px',bg:'',edge:'',label:''}}
    }
    for(const level of parents.keys())if(level>b)parents.delete(level)
  }
  // The landing portal owns its return preview. Tool routes never clone
  // a board, its canvas backing or a temporary copy of its text.
  if(to==='home'&&allowed())captureViewSnapshot(state.source?.selector==='[data-menu-trigger]')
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
export function installSharedView(signal?:AbortSignal){
  if(!signal)return
  const ready=watchAccount(signal)
  // Read the real link before the document-level menu handler closes its details.
  window.addEventListener('click',e=>{
    pending=undefined
    if(document.documentElement.dataset.roomStatic==='1'||!(e.target instanceof Element)||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey||e.button)return
    const action=e.target.closest<HTMLElement>('[data-do^="open:"],[data-do^="report:"],a[href*="#/"]')
    if(!action||action.hasAttribute('download')||action.getAttribute('target')==='_blank')return
    const key=action.dataset.do?.startsWith('report:')?'report':action.dataset.do?.startsWith('open:')?'er':
      action.getAttribute('href')?.split('#/')[1]?.replace(/^tools\//,'').split(/[/?]/)[0]
    if(!key||key===document.body.dataset.route)return
    const card=action.closest<HTMLElement>('[data-card]')
    const menu=action.closest('.nk-project-menu,.nk-navigation')
    const source=menu?.querySelector<HTMLElement>('summary')||card||action
    const anchor=capture(source)
    if(card)anchor.label=card.querySelector('h2')?.textContent?.slice(0,80)||''
    if(!visibleBox(anchor.rect))return
    const selector=menu?.matches('.nk-project-menu')?'.nk-project-menu>summary':menu?'[data-menu-trigger]':card?'[data-card="'+CSS.escape(card.dataset.card!)+'"]':
      'a[href="'+CSS.escape(action.getAttribute('href')||'')+'"]'
    const time=Date.now(),rect=anchor.rect
    pending={anchor,time,key,selector,cardId:card?.dataset.card}
    // Only the project switch may replace the whole document.
    if(card&&allowed())try{
      sessionStorage.setItem(slot,JSON.stringify([time,rect.x,rect.y,rect.width,rect.height,key,card.getAttribute('data-card'),card.querySelector('h2')?.textContent?.slice(0,160)]))
    }catch{}
  },{capture:true,signal})
  const clear=()=>{accountSlide=undefined;reset();clearSnap();pending=back=undefined;restore=undefined;origins.clear();parents.clear()}
  signal.addEventListener('abort',()=>{reset();if(location.hash==='#/'||!location.hash){pending=back=undefined;restore=undefined;origins.clear();parents.clear()}},{once:true})
  window.addEventListener('pagehide',clear,{signal})
  window.addEventListener('nk:room-motion',clear,{signal})
  return ready
}
export function sharedView(key:string,initial:boolean):PageChange|undefined{
  reset()
  const current=document.querySelector<HTMLElement>('.ws-shell>aside>a.current')
  if(current&&navStart&&allowed())slideSelection(current,navStart,'nav')
  navStart=undefined
  let source=pending
  const reverse=back;back=undefined
  pending=undefined
  const travel=mode
  mode=undefined
  if(document.querySelector('.nk-workspace-tour[data-moving]')){
    clearSnap()
    return
  }
  try{
    const raw=sessionStorage.getItem(slot)
    if(raw){
      sessionStorage.removeItem(slot)
      const bounds=JSON.parse(raw)
      if(!source&&Array.isArray(bounds)&&key===bounds[5]&&bounds.slice(0,5).every(Number.isFinite)&&bounds[0]<=Date.now()&&bounds[3]>0&&bounds[4]>0){
        const [time,x,y,w,h]=bounds
        const id=typeof bounds[6]==='string'?bounds[6]:''
        source={time,key,cardId:id,selector:'[data-card="'+CSS.escape(id)+'"]',anchor:{rect:new DOMRect(x,y,w,h),radius:'14px',bg:'',edge:'',label:''}}
        if(id&&tier(key)===2)parents.set(2,source)
      }
    }
  }catch{}
  if(!allowed()||key==='home')return
  const origin=source&&Date.now()-source.time<5000&&
    (source.key===key||key==='login'&&accountRoutes.includes(source.key))?source.anchor:undefined
  if(accountRoutes.includes(key)){
    if(!travel||accountSlide?.key===key||travel==='sibling'&&!origin)return
    return {kind:travel,anchor:origin,sign:direction}
  }
  if(travel==='sibling'){
    routeCue(key,origin,false,direction)
    return {kind:tier(key)===1?'workspace':'sibling',sign:direction}
  }
  if(reverse){
    const change:PageChange={kind:'return'}
    const find=()=>{
      const el=Array.from(document.querySelectorAll<HTMLElement>(reverse.selector)).find(n=>visibleBox(n.getBoundingClientRect()))
      if(!el&&!document.querySelector('.ws-cards,.aboutpage,.release-page,.tool-bar')&&attempts++<12){
        waiting=requestAnimationFrame(find)
        return
      }
      change.anchor=el?capture(el):undefined
      if(allowed())routeCue(key,change.anchor,true)
    }
    let attempts=0
    find()
    return change
  }
  if(travel==='return'){
    routeCue(key,undefined,true)
    return {kind:'return'}
  }
  if(origin)routeCue(key,origin,false)
  // A direct first load has no old picture. Start its content in this
  // commit, before the first paint, never from a later animation frame.
  if(travel||origin||initial&&document.querySelector('#view .view-tool,#view .release-page'))
    return {kind:'enter',anchor:origin}
}

// A block heading can fill a whole row. Trace just its text, while the
// inline editor label includes its mode badge and padding.
function titleBox(title:HTMLElement){
  const box=title.getBoundingClientRect()
  if(!title.matches('h1'))return box
  const range=document.createRange()
  range.selectNodeContents(title)
  const text=range.getBoundingClientRect()
  return new DOMRect(text.left,box.top,Math.min(text.width,box.width),box.height)
}

// Keep both the visible document and its hit targets at their final geometry.
// A narrow trace opens from the selected control, or closes towards it on
// return. This cue is independent of the page surfaces and owns no editor pixels.
function routeCue(key:string,origin:Anchor|undefined,reverse:boolean,sign=reverse?-1:1){
  reset()
  const b=origin?.rect
  const x=b&&visibleBox(b)?Math.max(0,Math.min(innerWidth,b.x+b.width/2)):innerWidth/2
  const layer=document.createElement('div')
  layer.inert=true
  layer.ariaHidden='true'
  // Animate only the destination label, keeping controls and canvas hit
  // targets fixed. The line travels in menu order on sibling switches.
  const title=document.querySelector<HTMLElement>(tier(key)===2?'#view .tool-bar .tool-title':
    '#view :is(.ws-shell>section>header,.nk-account-body>header,.log-heading) h1')
  const rect=title&&titleBox(title)
  if(title&&rect&&visibleBox(rect)){
    Object.assign(layer.dataset,{sharedView:key,w:rect.width,radius:'2px'})
    layer.style.cssText='position:fixed;pointer-events:none;z-index:1110;height:2px;border-radius:2px;background:var(--accent)'
    Object.assign(layer.style,{left:rect.x+'px',top:rect.bottom+3+'px',width:rect.width+'px'})
    const head='inset(0 100% 0 0)',tail='inset(0 0 0 100%)'
    transition(layer,[
      {clipPath:sign>0?head:tail,opacity:.35},
      {clipPath:'inset(0 0 0 0)',opacity:.78,offset:.54},
      {clipPath:sign>0?tail:head,opacity:0}
    ],routeDuration,{title,sign})
    return
  }
  Object.assign(layer.dataset,{sharedView:key,w:innerWidth,radius:'2px'})
  layer.style.cssText='position:fixed;inset:0 0 auto;height:3px;pointer-events:none;z-index:1110;background:linear-gradient(90deg,transparent,var(--accent) 25%,var(--accent) 75%,transparent)'
  const point='inset(0 '+Math.max(0,innerWidth-x-15)+'px 0 '+Math.max(0,x-15)+'px round 2px)'
  const edge='inset(0 0px 0 0px round 2px)'
  transition(layer,[
    {clipPath:reverse?edge:point,opacity:.32},
    {opacity:.85,offset:.32},
    {clipPath:reverse?point:edge,opacity:0}
  ],routeDuration)
}

// The inert layer carries only paint and bounds. The editor retains its final
// layout, pointer coordinates and canvas resolution throughout the reveal.
export function container(key:string,origin:Anchor|undefined,reverse:boolean,done?:()=>void,dock?:HTMLElement){
  reset()
  const snap=outgoingSnap&&Date.now()-outgoingSnap.time<1500?outgoingSnap.el:undefined
  clearSnap()
  const layer=document.createElement('div')
  layer.inert=true
  layer.ariaHidden='true'
  layer.dataset.sharedView=key
  layer.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:1110;overflow:hidden;background:var(--panel,#fafafe);will-change:clip-path,opacity'
  if(!origin||!visibleBox(origin.rect)){
    if(snap)layer.append(snap)
    transition(layer,[{opacity:snap?.94:.28,transform:'scale(1)'},{opacity:0,transform:'scale(.975)'}],200,{onEnd:done})
    return
  }
  const b=origin.rect,start=mask(origin)
  Object.assign(layer.dataset,{x:b.x,y:b.y,w:b.width,h:b.height,radius:origin.radius})
  const color=origin.bg==='rgba(0, 0, 0, 0)'||!origin.bg?'var(--panel,#fafafe)':origin.bg
  const border=origin.edge&&origin.edge!=='rgba(0, 0, 0, 0)'?origin.edge:'color-mix(in srgb,var(--accent) 28%,var(--border,#dcd8eb))'
  if(snap&&reverse)layer.append(snap)
  const caption=document.createElement('span')
  caption.dataset.sharedCaption=''
  caption.textContent=origin.label
  Object.assign(caption.style,{position:'absolute',display:'grid',placeItems:'center',font:'600 14px system-ui',color:origin.color||'var(--ink)',left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px',borderRadius:origin.radius,boxSizing:'border-box',border:'1px solid '+border,overflow:'hidden',whiteSpace:'nowrap'})
  layer.append(caption)
  const frames=reverse?
    [{clipPath:full,easing:springClose,background:'var(--panel,#fafafe)',opacity:1,boxShadow:'0 24px 64px rgba(0,0,0,.22)'},
     {background:'var(--panel,#fafafe)',opacity:.75,offset:.58},
     {clipPath:start,background:color,opacity:.28,boxShadow:'0 4px 16px rgba(0,0,0,.08)',offset:.85},
     {clipPath:start,background:color,opacity:0,boxShadow:'none'}]:
    [{clipPath:start,background:color,opacity:1,boxShadow:'0 16px 44px rgba(0,0,0,.16)'},
     {background:'var(--panel,#fafafe)',opacity:.65,offset:.22},
     {clipPath:full,opacity:0,offset:.72,boxShadow:'none'},
     {clipPath:full,opacity:0,boxShadow:'none'}]
  transition(layer,frames,reverse?320:key==='about'?470:380,{target:reverse?undefined:document.getElementById('view')!,start,onEnd:done,dock,snap})
}
