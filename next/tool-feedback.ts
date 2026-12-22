import type {Category} from './motion-api'

// The three editors are independently built entries. All copies must use
// the same cancellation registry as the shell, including late lazy loads.
type Feedback={active:Map<Animation,()=>void>,stops:Set<()=>void>,ready:boolean}
declare global { interface Window {nkToolFeedback?:Feedback} }
const registry:Feedback=window.nkToolFeedback??={active:new Map(),stops:new Set(),ready:false}
const {active,stops}=registry
const can=(key:Category='nodes')=>registry.ready&&!document.hidden&&!document.documentElement.hasAttribute('data-room-static')&&window.nkMotion?.enabled(key)
const ms=(n:number)=>window.nkMotion!.ms(n)
function pulse(el:Element|null,from:Keyframe,time=230,delay=0,done?:()=>void){
  if(!el||active.size>=40||!can()){done?.();return}
  const a=el.animate([from,{}],{duration:ms(time),delay:ms(delay),fill:'backwards',easing:'cubic-bezier(.2,.8,.25,1)'})

  window.nkMotion?.track(a)
  const clean=()=>{if(active.delete(a))done?.()}
  active.set(a,clean)
  a.onfinish=clean;a.oncancel=clean
}
function reset(){
  for(const stop of [...stops])stop()
  for(const [a,clean] of active){a.cancel();clean()}
}
export function bindToolFeedback(signal:AbortSignal){
  registry.ready=true
  const css=document.createElement('style')
  css.textContent='.nk-ref-source .noer-card{outline:2px dashed var(--accent);cursor:not-allowed}.nk-ref-target .noer-card{outline:2px solid color-mix(in srgb,var(--accent) 45%,transparent);cursor:crosshair}'
  document.head.append(css)
  signal.addEventListener('abort',()=>css.remove(),{once:true})
  signal.addEventListener('abort',()=>{registry.ready=false;reset()},{once:true})
  for(const type of ['pagehide','hashchange','nk:motion','nk:room-motion','nk:performance'])
    window.addEventListener(type,reset,{signal})
  document.addEventListener('visibilitychange',reset,{signal})
  const interrupt=()=>{for(const stop of [...stops])stop()}
  for(const type of ['pointerdown','wheel'])document.addEventListener(type,interrupt,{signal,capture:true,passive:true})
  function symbol(e:PointerEvent|FocusEvent){
    if(!(e.target instanceof Element)||!can('hover')||!can())return
    const btn=e.target.closest<HTMLButtonElement>('.ra-ops button[data-kind]:enabled')
    if(!btn||e.relatedTarget instanceof Node&&btn.contains(e.relatedTarget))return
    const icon=btn.querySelector<HTMLElement>('.nk-operator')
    if(!icon||icon.getAnimations().length)return
    const kind=btn.dataset.kind
    pulse(icon,kind==='join'||kind==='project'?{scale:'.38 1'}:
      kind==='union'||kind==='intersect'?{translate:kind==='union'?'0 -4px':'0 4px'}:{rotate:'-32deg',scale:'.75'},190)
  }
  for(const type of ['pointerover','focusin'] as const)document.addEventListener(type,symbol,{signal})
}

// Capture only rectangles; never keep a detached editor or duplicate user input.
function outlines(host:HTMLElement,selector:string){
  const before=Array.from(host.querySelectorAll<HTMLElement>(selector))
  if(before.length>180)return
  const rects=new Map(before.map(el=>[el,el.getBoundingClientRect()]))
  return ()=>{
    if(!can())return
    let count=0
    for(const [el,b] of rects){
      if(host.contains(el)||!b.width||b.bottom<0||b.top>innerHeight)continue
      if(el.parentElement?.closest('.tr-table,.noer-node')?.isConnected===false)continue
      if(++count>8)break
      const ghost=document.createElement('i')
      ghost.className='nk-removal'
      ghost.ariaHidden='true'
      Object.assign(ghost.style,{position:'fixed',pointerEvents:'none',zIndex:'120',left:b.left+'px',top:b.top+'px',width:b.width+'px',height:b.height+'px',border:'1px solid var(--accent)',borderRadius:'8px',boxSizing:'border-box'})
      document.body.append(ghost)
      const a=window.nkMotion!.track(ghost.animate([{opacity:.7},{opacity:0,scale:'.93',clipPath:el.matches('.nested')?'inset(0 0 100%)':'none'}],{duration:ms(185),easing:'ease-out'}))
      const remove=()=>ghost.remove()
      a.finished.then(remove,remove)
    }
  }
}
type Field={id:string,name:string,_fk?:{table:string,column:string}|null}
export function beforeTables(host:HTMLElement,tables:{name:string,attrs:Field[]}[]){
  if(!can()||tables.length>48||host.childElementCount>48)return
  const old=new Map<HTMLElement,{x:number,y:number,pk:boolean,fk:boolean}>()
  const exits=outlines(host,'.tr-table,.tr-chip')
  let budget=180
  for(const row of host.children){
    if((budget-=row.querySelector('.tr-chips')?.childElementCount||0)<0)return
    for(const c of row.querySelectorAll<HTMLElement>('.tr-chip'))
      old.set(c,{x:c.offsetLeft,y:c.offsetTop,pk:c.classList.contains('pk'),fk:c.classList.contains('fk')})
  }
  return ()=>{
    exits?.()
    if(!can()||tables.reduce((n,t)=>n+t.attrs.length,0)>180)return
    const chips=Array.from(host.querySelectorAll<HTMLElement>('.tr-chip'))
    const coords=chips.map(c=>[c.offsetLeft,c.offsetTop])
    const keys=new Set<Element>()
    let i=0
    chips.forEach((c,j)=>{
      const p=old.get(c),pk=c.classList.contains('pk'),fk=c.classList.contains('fk')
      if(pk!==!!p?.pk&&c.parentElement)keys.add(c.parentElement)
      const [x,y]=coords[j]
      if(p&&pk===p.pk&&fk===p.fk&&x===p.x&&y===p.y)return
      const rect=c.getBoundingClientRect()
      if(rect.bottom<0||rect.top>innerHeight||!rect.width)return
      // A translated chip would shift the measured primary key underline.
      const offset=p?(p.x-x)+'px '+(p.y-y)+'px':'0 5px'
      pulse(c,pk?{backgroundColor:'var(--accent-soft)'}:{translate:offset,backgroundColor:'var(--accent-soft)'},240,p?0:Math.min(i++,8)*23)
      if(!p||fk!==p.fk){
        pulse(c.querySelector('i'),{opacity:0,translate:'-4px 0'},190,80)
        const link=tables[jTable(c)]?.attrs.find(a=>a.id===c.dataset.chip)?._fk
        if(fk&&link){
          const ref=tables.find(t=>t.name===link.table)?.attrs.find(a=>a.name===link.column)
          if(ref)pulse(chips.find(el=>el.dataset.chip===ref.id)||null,{backgroundColor:'var(--accent-soft)'},370)
        }
      }
    })
    function jTable(c:HTMLElement){return Array.prototype.indexOf.call(host.children,c.closest('.tr-table'))}
    for(const row of keys)pulse(row.querySelector('.tr-pk-line'),{clipPath:'inset(0 100% 0 0)'},275,50)
    for(const row of host.querySelectorAll('.tr-table')){
      const chip=row.querySelector<HTMLElement>('.tr-chip')
      if(chip&&!old.has(chip)&&!Array.from(row.querySelectorAll<HTMLElement>('.tr-chip')).some(c=>old.has(c)))
        pulse(row.querySelector('.tr-table-head'),{opacity:.55,translate:'-6px 0'})
    }
  }
}

export function beforeDocuments(host:HTMLElement){
  if(!can()||host.childElementCount>50)return
  const exits=outlines(host,'.noer-node,.noer-field.nested')
  const existing=new Set(host.children)
  const prev=new Map<HTMLElement,string>()
  for(const box of host.children){
    if((box.querySelector('.noer-fields')?.childElementCount||0)+prev.size>160)return
    for(const el of box.querySelectorAll<HTMLElement>('.ft'))prev.set(el,el.textContent||'')
  }
  return ()=>{
    exits?.()
    if(!can()||!host.childElementCount||host.childElementCount>50)return
    let i=0,count=0
    for(const box of host.children){
      if(!existing.has(box)){
        box.setAttribute('data-nk-entering','')
        pulse(box,{opacity:.12,scale:'.95'},210,0,()=>box.removeAttribute('data-nk-entering'))
      }
      if((count+=box.querySelector('.noer-fields')?.childElementCount||0)>160)return
      for(const field of box.querySelectorAll<HTMLElement>('.ft')){
        if(prev.get(field)===field.textContent)continue
        const row=field.parentElement!
        if(!prev.has(field)&&!row.matches('.nested'))continue
        pulse(field,{color:'var(--accent)',translate:'-5px 0',opacity:.35},220,Math.min(i++,6)*22)
        if(!prev.has(field))pulse(row,{clipPath:'inset(0 0 85% 0)'},220)
      }
    }
  }
}

export function traceReference(world:HTMLElement,d:string){
  if(!can('edges')||!can()||!CSS.supports('offset-path','path("M0 0 L1 1")'))return
  const dot=document.createElement('i')
  dot.ariaHidden='true'
  Object.assign(dot.style,{position:'absolute',top:'0',left:'0',width:'7px',height:'7px',borderRadius:'50%',
    pointerEvents:'none',background:'var(--accent)',offsetPath:'path("'+d+'")',offsetDistance:'100%'})
  world.append(dot)
  pulse(dot,{offsetDistance:'0%'},380,0,()=>dot.remove())
}

type Point={x:number,y:number}
export function beforeTree(cards:Map<string,HTMLElement>){
  for(const stop of [...stops])stop()
  if(!can('layout')||!cards.size||cards.size>36)return
  const old=new Map<string,Point>()
  for(const [id,el] of cards)old.set(id,{x:parseFloat(el.style.left),y:parseFloat(el.style.top)})
  return (now:Map<string,HTMLElement>,draw:(offsets?:Map<string,Point>)=>void)=>{
    if(!can('layout')||now.size>36)return
    const moving:Array<[string,HTMLElement,number,number]>=[]
    for(const [id,el] of now){
      const p=old.get(id)
      if(!p)continue
      const dx=p.x-parseFloat(el.style.left),dy=p.y-parseFloat(el.style.top)
      if(dx||dy)moving.push([id,el,dx,dy])
    }
    if(!moving.length)return
    const offsets=new Map<string,Point>()
    let stop:()=>void
    stop=window.nkMotion!.tween('layout',250,t=>{
      if(t===1){
        stops.delete(stop)
        for(const [,el] of moving)el.style.removeProperty('translate')
        if(moving[0][1].isConnected)draw()
        return
      }
      for(const [id,el,x,y] of moving){
        el.style.translate=x*(1-t)+'px '+y*(1-t)+'px'
        offsets.set(id,{x:x*(1-t),y:y*(1-t)})
      }
      draw(offsets)
    })
    stops.add(stop)

  }
}
