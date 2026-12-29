import {menuDuration} from './motion-geometry'
import {allows} from './surface-effect'
// Geometry only. Keep live controls, editor canvases and stored projects in place.
export function corners(el:Element,r=el.getBoundingClientRect()){
  const s=getComputedStyle(el),limit=Math.min(r.width,r.height)/2
  return [s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius]
    .map(v=>Math.min(limit,(parseFloat(v)||0)*(v.includes('%')?limit/50:1))+'px').join(' ')
}
// inset() always uses circular corners. Match the diagonal inset of the
// resting CSS superellipse so removing the mask never reveals a rounder edge.
export function menuMask(el:HTMLElement){
  const style=getComputedStyle(el)
  const radius=parseFloat(style.borderTopLeftRadius)||0
  const shape=style.getPropertyValue('corner-top-left-shape')
  const k=shape==='squircle'?2:Number(shape.match(/superellipse\(([\d.]+)\)/)?.[1]??1)
  const equivalent=radius*(1-2**(-1/2**k))/(1-Math.SQRT1_2)
  const round=Math.round(equivalent*10)/10+'px'
  return (insets:string)=>'inset('+insets+' round '+round+')'
}
export type Anchor={rect:DOMRect,radius:string,bg:string,edge:string,color?:string,label:string}
export function capture(el:Element,frame?:HTMLIFrameElement):Anchor{
  const b=el.getBoundingClientRect(),f=frame?.getBoundingClientRect()
  const rect=new DOMRect(b.left+(f?.left||0),b.top+(f?.top||0),b.width,b.height)
  const css=getComputedStyle(el)
  return {rect,radius:corners(el,b),bg:css.backgroundColor,edge:css.borderTopColor,color:css.color,label:(el.getAttribute('aria-label')||el.textContent||'').trim().slice(0,80)}
}
export function visibleBox(b:DOMRect){
  return b.width>0&&b.height>0&&b.bottom>0&&b.right>0&&b.left<innerWidth&&b.top<innerHeight
}
// Sampled spring on the compositor. Keep closure progressive through the final frame.
// Uses native GPU linear() when available, with cubic-bezier fallback.
function springCurve(stiffness:number,damping:number,fallback:string){
  if(typeof CSS==='undefined'||!CSS.supports('animation-timing-function','linear(0,1)'))return fallback
  const steps=32,dt=1/steps,pts:string[]=[]
  const w0=Math.sqrt(stiffness),zeta=damping/(2*w0),wd=w0*Math.sqrt(Math.max(0,1-zeta*zeta))
  // Normalize over 0.55s physical horizon so endpoints hit 0 and 1 cleanly.
  const T=.55
  const sample=(u:number)=>{
    const t=u*T
    if(zeta<1){
      const e=Math.exp(-zeta*w0*t)
      return 1-e*(Math.cos(wd*t)+(zeta*w0/wd)*Math.sin(wd*t))
    }
    const e=Math.exp(-w0*t)
    return 1-e*(1+w0*t)
  }
  const end=sample(1)
  for(let i=0;i<=steps;i++){
    const v=i===0?0:i===steps?1:sample(i*dt)/end
    pts.push(v.toFixed(4))
  }
  return 'linear('+pts.join(',')+')'
}
export const springOpen=springCurve(320,34,'cubic-bezier(.2,.9,.22,1)')
// Menu panels settle by about 2%. Navigation always uses springOpen.
export const menuSpring=springCurve(178,20.8,'cubic-bezier(.22,.85,.32,1.065)')
export const menuClose='cubic-bezier(.36,.04,.32,1)'
export function menuTiming(height:number,closing=false){
  return {duration:window.nkMotion!.ms(menuDuration(height,closing)),easing:closing?menuClose:menuSpring}
}
const modalOpen='cubic-bezier(.23,1,.32,1)'
export const springClose='cubic-bezier(.23,1,.32,1)'
const easing=springOpen
const inset=(t:number,r:number,b:number,l:number,radius:string)=>
  'inset('+[t,r,b,l].map(x=>x+'px').join(' ')+' round '+radius+')'
export const full=inset(0,0,0,0,'0px')
export function mask(a:Anchor){
  const b=a.rect
  return inset(b.top,innerWidth-b.right,innerHeight-b.bottom,b.left,a.radius)
}
export function modalPose(box:DOMRect,source?:Anchor):Keyframe{
  if(innerWidth<=640)return {transform:'translateY('+Math.max(0,innerHeight-box.top)+'px)',opacity:.15,clipPath:full}
  if(!source||!visibleBox(source.rect)||!window.nkMotion?.enabled('shared'))
    return {transform:'translateY(10px) scale(.93)',opacity:.15,clipPath:full}
  const a=source.rect
  // The initial *visible* rectangle, after scaling, matches the invoker.
  const scale=.9
  const x=Math.max(0,(box.width-a.width/scale)/2),y=Math.max(0,(box.height-a.height/scale)/2)
  const dx=a.left+a.width/2-box.left-box.width/2,dy=a.top+a.height/2-box.top-box.height/2
  return {transform:'translate3d('+dx+'px,'+dy+'px,0) scale('+scale+')',clipPath:inset(y,x,y,x,source.radius),opacity:.65}
}
export const resting={transform:'none',opacity:1,clipPath:full}
export function dialogFlight(el:HTMLElement,start:Keyframe,end:Keyframe,reverse=false){
  const m=window.nkMotion!
  const shared=start.clipPath!==end.clipPath||innerWidth<=640
  // The trigger supplies geometry, never the sheet's curvature. A circular
  // inset with the raw CSS radius would jump to a superellipse on release.
  if(shared&&innerWidth>640){
    const clip=menuMask(el)
    const contour=(frame:Keyframe)=>{
      const bounds=String(frame.clipPath).match(/^inset\(([^)]*)\)$/)?.[1]
      return bounds?{...frame,clipPath:clip(bounds.split(' round ')[0])}:frame
    }
    start=contour(start)
    end=contour(end)
  }else if(start.clipPath===full&&end.clipPath===full){
    // Sheets slide as a whole. Let native corners and shadows travel with them.
    start={...start,clipPath:'none'}
    end={...end,clipPath:'none'}
  }
  const sheet=innerWidth<=640
  const curve=reverse?'cubic-bezier(.32,.72,.15,1)':sheet?'cubic-bezier(.19,.8,.25,1)':modalOpen
  const frames=reverse?[{...start,easing:curve},{opacity:Number(start.opacity??1)*.72,offset:sheet ? .64 : .56,easing:'cubic-bezier(.23,1,.32,1)'},{...end,opacity:0}]:
    [{...start,easing:curve},{opacity:1,offset:sheet ? .42 : .32},end]
  const open=shared?(sheet?300:285):225
  const duration=reverse?Math.round(open*.72):open
  const a=m.track(el.animate(frames,{duration:m.ms(duration),easing:'linear',fill:reverse?'forwards':'backwards'}))
  a.id=reverse?'nk-dialog-exit':'nk-dialog-enter'
  // On the first open Chrome may acknowledge the animation before any
  // intermediate frame has been painted. Hand off after one visible step.
  // Leave direct seeks, reduced motion and reverse flights alone.
  if(!reverse&&performance.now()<2500&&document.documentElement.dataset.motion!=='reduced'){
    a.pause()
    a.currentTime=0
    let frame=requestAnimationFrame(()=>{
      if(a.playState!=='paused'||a.currentTime!==0)return
      if(!el.isConnected)return a.cancel()
      // The first callback may still belong to the initial paint.
      frame=requestAnimationFrame(()=>{
        if(a.playState!=='paused'||a.currentTime!==0)return
        if(!el.isConnected)return a.cancel()
        a.currentTime=Math.min(16,m.ms(duration)*.08)
        a.play()
      })
    })
    const cleanup=()=>cancelAnimationFrame(frame)
    a.finished.then(cleanup,cleanup)
  }
  return a
}
export function flick(){
  let last=0,time=0,speed=0
  return {
    reset(e:PointerEvent){last=e.clientY;time=e.timeStamp;speed=0},
    sample(e:PointerEvent){
      if(e.timeStamp>time&&e.clientY!==last){
        speed=(e.clientY-last)/(e.timeStamp-time)
        last=e.clientY;time=e.timeStamp
      }
    },
    speed:()=>speed,
    close(e:PointerEvent,dy:number){
      this.sample(e)
      return e.type==='pointerup'&&(dy>70||dy>28&&e.timeStamp-time<85&&speed>.45)
    }
  }
}
export const resisted=(dy:number)=>dy<0?-2*Math.sqrt(-dy):dy
const layers=new WeakMap<HTMLElement,Set<HTMLElement>>()
const initial=new WeakMap<HTMLElement,string[]>()
const flights=new WeakMap<HTMLElement,Animation>()
export function depth(el:HTMLElement,signal:AbortSignal,maxWidth=640){
  const view=document.getElementById('view')
  const page=view?.contains(el)&&!(el instanceof HTMLDialogElement)?view.querySelector<HTMLElement>('.tool-canvas,.tr-canvas,.canvas-wrap'):view
  const keys=['scale','border-top-left-radius','border-top-right-radius','transform-origin']
  let closed=false
  const enabled=()=>innerWidth<=maxWidth&&allows('shared')&&allows('dialog')
  function set(amount:number,time=0){
    if(!page)return
    const owners=layers.get(page)??new Set<HTMLElement>()
    if(closed||!enabled()){
      owners.delete(el)
      if(owners.size)return
      amount=0
    }else{
      owners.add(el);layers.set(page,owners)
      if(!initial.has(page))initial.set(page,keys.map(k=>page.style.getPropertyValue(k)))
      if(owners.size>1)amount=1
    }
    const prior=initial.get(page)
    if(!prior)return
    const old=flights.get(page)
    const style=old?getComputedStyle(page):page.style
    const start={scale:style.scale||'1'}
    flights.delete(page);old?.cancel()
    const pose={scale:String(1-.04*amount)}
    Object.assign(page.style,pose,{borderTopLeftRadius:20*amount+'px',borderTopRightRadius:20*amount+'px',transformOrigin:'center top'})
    const reset=()=>{
      if(owners.size)return
      initial.delete(page);layers.delete(page)
      keys.forEach((key,i)=>page.style.setProperty(key,prior[i]))
    }
    if(!time||!enabled()||start.scale===pose.scale){reset();return}
    const m=window.nkMotion!
    const a=m.track(page.animate([start,pose],{duration:m.ms(time),easing:closed?springClose:springOpen}))
    flights.set(page,a)
    const finish=()=>{if(flights.get(page)===a){flights.delete(page);reset()}}
    a.finished.then(finish,finish)
  }
  const paint=(dy?:number)=>{
    if(signal.aborted)return
    closed=false
    set(1-Math.min(1,Math.max(0,dy??0)/Math.max(100,innerHeight*.45)),dy===undefined?240:0)
  }
  function close(time=190){closed=true;set(0,time)}
  for(const name of ['resize','nk:motion','nk:room-motion','nk:performance'])
    window.addEventListener(name,()=>{if(!closed)paint()},{signal})
  document.addEventListener('visibilitychange',()=>{if(!closed)paint()},{signal})
  window.addEventListener('pagehide',()=>close(0),{signal})
  signal.addEventListener('abort',()=>{if(!closed)close(0)},{once:true})
  paint()
  return Object.assign(paint,{close})
}
export function sheet(el:HTMLElement,signal:AbortSignal,dismiss:()=>void){
  const viewport=window.visualViewport
  const place=()=>{
    if(innerWidth>640){el.style.removeProperty('--nk-bottom');el.style.removeProperty('--nk-visible');return}
    const h=viewport?.height||innerHeight
    el.style.setProperty('--nk-bottom',Math.max(0,innerHeight-h-(viewport?.offsetTop||0))+'px')
    el.style.setProperty('--nk-visible',h+'px')
  }
  place()
  for(const name of ['scroll','resize'])viewport?.addEventListener(name,place,{signal})
  window.addEventListener('resize',place,{signal})
  const drag=flick(),paint=depth(el,signal)
  signal.addEventListener('abort',()=>el.style.removeProperty('translate'),{once:true})
  let start:number|undefined
  el.addEventListener('pointerdown',e=>{
    if(innerWidth>640||e.pointerType!=='touch'||e.clientY-el.getBoundingClientRect().top>48||
      (e.target as Element).closest('button,input,textarea,select,a,summary'))return
    drag.reset(e);start=e.clientY
    el.setPointerCapture(e.pointerId)
  },{signal})
  el.addEventListener('pointermove',e=>{
    if(start===undefined)return
    drag.sample(e)
    if(window.nkMotion?.enabled('shared')&&window.nkMotion.enabled('dialog')){
      el.style.translate='0 '+resisted(e.clientY-start)+'px'
      paint(e.clientY-start)
    }
  },{signal})
  function release(e:PointerEvent){
    if(start===undefined)return
    const down=e.clientY-start
    start=undefined
    const value=el.style.translate
    if(drag.close(e,down)){
      // Keep the dragged position while the dialog hands off to its exit.
      dismiss()
      return
    }
    paint()
    el.style.removeProperty('translate')
    if(value&&window.nkMotion?.enabled('shared'))window.nkMotion.track(el.animate([{translate:value},{translate:'0 0'}],{duration:window.nkMotion.ms(155),easing}))
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)el.addEventListener(type,release,{signal})
  return paint.close
}

// Keep layout, hit testing and the glass shell fixed. Only the small, clipped
// foreground loses focus as it leaves the trigger or folds back into it.
export function panelFrames(from:Keyframe,to:Keyframe,closing=false):Keyframe[]{
  const soft=!document.documentElement.hasAttribute('data-nk-economy')&&
    !matchMedia('(prefers-reduced-motion:reduce),(prefers-reduced-transparency:reduce),(forced-colors:active)').matches
  if(!soft)return [from,to]
  const folded={filter:'blur(3.5px)',scale:'.93'}
  const clear={filter:'blur(0px)',scale:'1'}
  return closing?[{...clear,...from},{...folded,...to}]:[{...folded,...from},{...clear,...to}]
}

export function menuContentPose(node:Element){
  const style=getComputedStyle(node)
  return {...panelPose(style,node),opacity:style.opacity,clipPath:style.clipPath==='none'?'inset(0 0 0 0)':style.clipPath,translate:style.translate}
}

export function panelPose(css:CSSStyleDeclaration,panel?:Element){
  const veil=panel?.querySelector(':scope > .nk-panel-blur')
  const filter=veil?'blur('+3.5*Number(getComputedStyle(veil).opacity)+'px)':css.filter
  return {filter,scale:css.scale}
}

// Animate the coverage of one fixed Gaussian pass. Changing the kernel
// every frame forces new compositor programs on a cold graphics driver.
export function animatePanel(panel:HTMLElement,frames:Keyframe[],options:KeyframeAnimationOptions){
  const motion=window.nkMotion
  if(!motion||!frames.some(frame=>frame.filter&&frame.filter!=='none')||
    !CSS.supports('backdrop-filter','blur(1px)'))return panel.animate(frames,options)
  const veil=document.createElement('i')
  veil.className='nk-panel-blur'
  veil.ariaHidden='true'
  const coverage=frames.filter(frame=>frame.filter!=null).map(frame=>{
    const radius=Number(String(frame.filter).match(/[0-9.]+/)?.[0])||0
    return {opacity:Math.min(1,radius/3.5),easing:frame.easing,offset:frame.offset}
  })
  const geometry=frames.map(frame=>{
    const pose={...frame}
    delete pose.filter
    return pose
  })
  const scroll=panel.scrollTop
  if(scroll)veil.style.translate='0 '+scroll+'px'
  panel.append(veil)
  const animation=panel.animate(geometry,options)
  const fade=motion.track(veil.animate(coverage,options))
  const clear=()=>{veil.remove();fade.cancel()}
  animation.finished.then(clear,clear)
  return animation
}
