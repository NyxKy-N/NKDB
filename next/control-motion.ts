import {createElement,useLayoutEffect,useRef,type ComponentPropsWithRef} from 'react'
import {useAnimate} from 'motion/react-mini'

// NKDB adaptation of @animate-ui/react 2.5.2 primitives/buttons/button.
// Keep its native button and tap scale. Drive the spring through the same
// lifecycle as the toolbar so room mode can stop a held press immediately.
export function ActionButton({ref,...props}:ComponentPropsWithRef<'button'>){
  const [scope,animate]=useAnimate<HTMLButtonElement>()
  const local=useRef<HTMLButtonElement|null>(null)
  useLayoutEffect(()=>{
    const node=local.current!
    // Only the non-interactive caption contracts. The outer button stays
    // under the pointer throughout the native down/up/click sequence.
    const caption=node.querySelector<HTMLElement>(':scope > [data-nk-ink]')
    if(!caption)return
    const ink=caption
    const events=new AbortController()
    let release:(()=>void)|undefined,returning=false
    function press(event:PointerEvent|KeyboardEvent){
      if('key' in event?(event.repeat||event.isComposing||![' ','Enter'].includes(event.key)):event.button!==0||!event.isPrimary)return
      const m=window.nkMotion
      if(!m?.enabled('hover')||node.disabled||document.hidden||release&&!returning)return
      // An immediate re-press continues from the displayed return position.
      // The old release promise owns only its own lease.
      const start=returning?getComputedStyle(ink).transform:'scale(1)'
      const scale=.97
      release?.()
      const input=new AbortController()
      const original=ink.style.transform
      let action:ReturnType<typeof animate>|undefined
      const dispose=()=>{
        input.abort()
        action?.cancel()
        scope.animations.length=0
        ink.style.transform=original
        release=undefined
        returning=false
      }
      release=m.own('animate-ui',dispose)
      const lift=(up:Event)=>{
        if(up instanceof KeyboardEvent&&(!('key' in event)||up.key!==event.key))return
        if(up instanceof PointerEvent&&(!('pointerId' in event)||up.pointerId!==event.pointerId))return
        if(up.type==='blur'&&up.target!==window&&up.target!==node)return
        returning=true
        input.abort()
        const from=getComputedStyle(ink).transform
        action?.cancel()
        const done=release!
        action=animate(ink,{transform:[from,'scale(1)']},{duration:m.ms(155)/1000,ease:[.2,.8,.25,1]})
        action.finished.then(done,done)
      }
      for(const name of ['pointerup','pointercancel','keyup','blur','dragstart'])
        window.addEventListener(name,lift,{capture:true,signal:input.signal})
      action=animate(ink,{transform:[start,'scale('+scale+')']},{duration:m.ms(110)/1000,ease:[.2,.8,.25,1]})
      action.finished.catch(()=>{})
    }
    node.addEventListener('pointerdown',press,{signal:events.signal})
    node.addEventListener('keydown',press,{signal:events.signal})
    return ()=>{events.abort();release?.()}
  },[])
  const children=typeof props.children==='string'?createElement('span',{'data-nk-ink':''},props.children):props.children
  return createElement('button',{...props,children,'data-slot':'button',ref:(node:HTMLButtonElement|null)=>{
    local.current=node
    if(typeof ref==='function')return ref(node)
    if(ref)ref.current=node
  }})
}

// React Bits SpotlightCard, DavidHDev/react-bits 7b3b7c2. Only the project
// preview receives light. No document-wide mouse listeners or ambient loop.
export function ProjectLight(props:ComponentPropsWithRef<'div'>){
  const light=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    const layer=light.current!,preview=layer.parentElement!,card=preview.closest('article')!
    const life=new AbortController()
    let presence=0,x=0,y=0,stop:(()=>void)|undefined,release:(()=>void)|undefined
    function paint(px:number,py:number,level:number){
      x=px;y=py;presence=level
      const size=160*(1+.2*level)
      layer.style.background='radial-gradient(circle '+size.toFixed(1)+'px at '+x.toFixed(1)+'px '+y.toFixed(1)+'px,var(--accent),transparent)'
      layer.style.opacity=String(.14*level)
    }
    const media=matchMedia('(forced-colors:active),(prefers-reduced-motion:reduce),(prefers-reduced-transparency:reduce)')
    let frame=0,latest:PointerEvent|undefined
    const reset=()=>{
      cancelAnimationFrame(frame)
      frame=0
      latest=undefined
      release?.()
    }
    function move(event?:PointerEvent|FocusEvent){
      if(event instanceof PointerEvent&&event.pointerType==='touch')return
      if(event instanceof PointerEvent){
        latest=event
        if(!frame)frame=requestAnimationFrame(()=>{
          frame=0
          const current=latest
          latest=undefined
          update(current)
        })
        return
      }
      cancelAnimationFrame(frame)
      frame=0
      latest=undefined
      if(event||release)update(event)
    }
    function update(event?:PointerEvent|FocusEvent){
      const m=window.nkMotion
      if(!m?.enabled('hover')||!m.enabled('decoration')||document.hidden||
        media.matches)return reset()
      const box=preview.getBoundingClientRect()
      if(!box.width||!box.height)return
      const targetX=event instanceof PointerEvent?Math.max(0,Math.min(box.width,event.clientX-box.left)):box.width/2
      const targetY=event instanceof PointerEvent?Math.max(0,Math.min(box.height,event.clientY-box.top)):box.height/2
      const a=presence?x:targetX,b=presence?y:targetY,p=presence
      stop?.()
      if(!release){
        const active=new AbortController()
        const options={signal:active.signal}
        media.addEventListener('change',reset,options)
        window.addEventListener('blur',reset,options)
        release=m.own('react-bits',()=>{
          active.abort()
          cancelAnimationFrame(frame)
          frame=0
          latest=undefined
          stop?.()
          release=undefined
          presence=0
          layer.removeAttribute('style')
        })
      }
      const travel=Math.hypot(targetX-a,targetY-b)
      const duration=event?Math.min(155,120+travel*.25):145
      const finish=m.tween('hover',duration,t=>{
        if(!event&&t===1){release?.();return}
        paint(event?a+(targetX-a)*t:x,event?b+(targetY-b)*t:y,p+((event?1:0)-p)*t)
      })
      stop=()=>finish(false)
    }
    const options={signal:life.signal}
    preview.addEventListener('pointermove',move,options)
    preview.addEventListener('pointerleave',()=>move(),options)
    card.addEventListener('focusin',e=>{if((e.target as Element).matches(':focus-visible'))move(e)},options)
    card.addEventListener('focusout',()=>move(),options)
    return ()=>{life.abort();reset()}
  },[])
  return createElement('div',props,props.children,createElement('i',{ref:light,'aria-hidden':true,className:'nk-preview-light'}))
}
