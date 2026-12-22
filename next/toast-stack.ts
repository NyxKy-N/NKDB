import {springOpen,springClose} from './container-motion'

const cards=(host:HTMLElement)=>Array.from(host.querySelectorAll<HTMLElement>('.toast'))
// When folded, each card shares one grid cell. Only the front three and
// the previous third need updating. Never measure the entire stack on insert.
function layout(host:HTMLElement,expanded:boolean,before?:Map<HTMLElement,number>){
  const wasOpen=host.hasAttribute('data-expanded')
  const flip=window.nkMotion?.enabled('toast')&&window.nkMotion.enabled('shared')
  const items=wasOpen||expanded?cards(host):undefined
  const tops=before??(items&&flip?new Map(items.map(e=>[e,e.getBoundingClientRect().top])):undefined)
  host.toggleAttribute('data-expanded',expanded)
  let depth=0
  for(let el=host.lastElementChild;el instanceof HTMLElement&&depth<4;el=el.previousElementSibling){
    if(!el.matches('.toast'))continue
    el.toggleAttribute('data-front',depth===0)
    el.style.setProperty('--depth',String(Math.min(depth,2)))
    el.toggleAttribute('data-behind',depth>=3)
    depth++
  }
  if(!tops||!flip)return
  const moves=Array.from(tops,([el,y])=>[el,y-el.getBoundingClientRect().top] as const)
  for(const [el,dy] of moves)if(Math.abs(dy)>1&&!el.hasAttribute('data-exiting'))window.nkMotion?.move(el,0,dy)
}
export function attachToast(host:HTMLElement,el:HTMLElement,ttl:number){
  const m=window.nkMotion
  const life=new AbortController(),{signal}=life
  let timer=0,remaining=ttl,started=0,paused=true,closing=false
  let progress:Animation|undefined,flight:Animation|undefined
  let swipe:{pointer:number,x:number,last:number,time:number,speed:number}|undefined
  const dynamic=()=>m?.enabled('toast')&&m.enabled('shared')
  function clear(){
    clearTimeout(timer)
    life.abort();progress?.cancel();flight?.cancel();m?.cancel(el)
    el.remove()
    if(!host.childElementCount)host.removeAttribute('data-expanded')
  }
  function finish(){
    if(signal.aborted)return
    const expanded=host.hasAttribute('data-expanded')
    const tops=expanded&&dynamic()?new Map(cards(host).filter(n=>n!==el).map(n=>[n,n.getBoundingClientRect().top])):undefined
    clear()
    layout(host,expanded&&!!host.childElementCount,tops)
  }
  function dismiss(dx=0){
    if(closing)return
    closing=true
    el.setAttribute('data-exiting','')
    clearTimeout(timer);progress?.cancel();m?.cancel(el)
    if(!dynamic())return finish()
    const to=dx?Math.sign(dx)*(innerWidth/2+el.offsetWidth):0
    flight=m!.track(el.animate([{}, {opacity:0,translate:to+'px '+(dx?0:8)+'px'}],{duration:m!.ms(165),easing:springClose,fill:'forwards'}))
    flight.finished.then(finish,finish)
  }
  function hold(value:boolean){
    if(closing||paused===value)return
    paused=value
    if(value){
      remaining=Math.max(0,remaining-(performance.now()-started))
      clearTimeout(timer);progress?.pause()
    }else{
      started=performance.now()
      timer=window.setTimeout(()=>dismiss(),remaining)
      if(progress&&progress.playState!=='idle')progress.play()
    }
  }
  function expand(){
    if(signal.aborted||swipe)return
    const active=host.matches(':focus-within')||matchMedia('(hover:hover)').matches&&host.matches(':hover')
    if(active!==host.hasAttribute('data-expanded'))layout(host,active)
    hold(active)
  }
  for(const name of ['mouseenter','mouseleave','focusin','focusout'])host.addEventListener(name,()=>queueMicrotask(expand),{signal})
  for(const name of ['hashchange','pagehide'])window.addEventListener(name,clear,{signal})
  m?.signal()?.addEventListener('abort',clear,{signal})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()},{signal})
  el.addEventListener('nk:renew',e=>{
    hold(true)
    remaining=ttl=(e as CustomEvent<number>).detail||ttl
    if(!host.hasAttribute('data-expanded')&&el!==host.lastElementChild){
      host.append(el)
      layout(host,false)
    }
    resetProgress()
    expand()
  },{signal})
  el.addEventListener('pointerdown',e=>{
    if(e.button||closing||swipe||!e.isPrimary||(e.target as Element).closest('button'))return
    hold(true);flight?.cancel()
    swipe={pointer:e.pointerId,x:e.clientX,last:e.clientX,time:e.timeStamp,speed:0}
    el.setPointerCapture(e.pointerId)
  })
  el.addEventListener('pointermove',e=>{
    if(swipe?.pointer!==e.pointerId)return
    swipe.speed=(e.clientX-swipe.last)/Math.max(1,e.timeStamp-swipe.time)
    swipe.last=e.clientX;swipe.time=e.timeStamp
    if(dynamic())el.style.translate=e.clientX-swipe.x+'px 0'
  })
  function release(e:PointerEvent){
    if(swipe?.pointer!==e.pointerId)return
    const dx=e.clientX-swipe.x,v=e.timeStamp-swipe.time<90?swipe.speed:0
    swipe=undefined
    if(e.type==='pointerup'&&(Math.abs(dx)>65||Math.abs(dx)>18&&Math.sign(dx)*v>.45))return dismiss(dx)
    el.style.removeProperty('translate')
    if(dynamic())flight=m!.track(el.animate([{translate:dx+'px 0'},{}],{duration:m!.ms(220),easing:springOpen}))
    expand()
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'] as const)el.addEventListener(name,release,{signal})
  el.querySelector('.x')!.addEventListener('click',()=>dismiss(),{signal})
  host.append(el)
  layout(host,host.hasAttribute('data-expanded'))
  m?.enter(el,'toast')
  function resetProgress(){
    progress?.cancel()
    progress=undefined
    el.querySelector('.nk-toast-time')?.remove()
    if(ttl<4000||!dynamic())return
    const bar=document.createElement('i')
    bar.className='nk-toast-time'
    el.append(bar)
    progress=m!.track(bar.animate([{scale:'1 1'},{scale:'0 1'}],{duration:ttl,fill:'both'}))
    progress.pause()
  }
  resetProgress()
  expand()
}