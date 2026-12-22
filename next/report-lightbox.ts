import {flick,resisted} from './container-motion'
import {flip,stopFlip} from './shared-frame'
import {springOpen} from './container-motion'

export function bindLightbox(signal:AbortSignal){
  let dialog:HTMLDialogElement|undefined
  const selector='#paperBody > :is(img[alt=designER],svg)[role=button]'
  function show(source:Element){
    if(dialog)return
    const box=document.createElement('dialog')
    const image=new Image()
    const close=document.createElement('button')
    const life=new AbortController()
    const lang=document.documentElement.lang
    const m=window.nkMotion
    const canMove=()=>!!m?.enabled('dialog')&&!document.documentElement.hasAttribute('data-room-static')&&
      !matchMedia('(prefers-reduced-motion:reduce)').matches
    let backdropAnim:Animation|undefined
    const fadeBackdrop=(reverse:boolean)=>{
      backdropAnim?.cancel()
      if(!canMove()||!box.animate)return
      try{
        backdropAnim=m!.track(box.animate(reverse?[{opacity:1},{opacity:0}]:[{opacity:0},{opacity:1}],{
          pseudoElement:'::backdrop',duration:m!.ms(reverse?180:220),easing:'ease-out',fill:reverse?'forwards':'backwards'
        }))
      }catch{}
    }
    close.className='btn'
    close.textContent=lang.startsWith('zh')?'关闭':lang.startsWith('it')?'Chiudi':'Close'
    image.alt='designER'
    image.style.touchAction='pan-x pinch-zoom'
    box.className='nk-lightbox'
    box.setAttribute('aria-label','designER')
    box.append(close,image)
    dialog=box
    const remove=()=>{
      if(dialog!==box)return
      life.abort()
      backdropAnim?.cancel()
      stopFlip(box)
      box.close()
      box.remove()
      dialog=undefined
    }
    let closing=false
    const hide=()=>{
      if(closing)return
      closing=true
      const now=box.getBoundingClientRect()
      stopFlip(box)
      box.style.removeProperty('translate')
      box.style.removeProperty('opacity')
      fadeBackdrop(true)
      const animation=flip(box,source.getBoundingClientRect(),now,'report-image',true)
      if(animation)animation.finished.then(remove,remove)
      else remove()
    }
    const options={signal:life.signal}
    signal.addEventListener('abort',remove,options)
    box.addEventListener('cancel',e=>{e.preventDefault();hide()},options)
    box.addEventListener('click',e=>{if(e.target===box||e.target===close)hide()},options)
    box.addEventListener('close',remove,options)
    // Touch vertical swipe-to-dismiss with spring snap-back
    const drag=flick()
    let dragStart:number|undefined
    box.addEventListener('pointerdown',e=>{
      if(e.pointerType!=='touch'||(e.target as Element).closest('button'))return
      drag.reset(e);dragStart=e.clientY
      box.setPointerCapture(e.pointerId)
    },options)
    box.addEventListener('pointermove',e=>{
      if(dragStart===undefined)return
      const dy=e.clientY-dragStart
      drag.sample(e)
      if(Math.abs(dy)>6&&canMove()){
        box.style.translate='0 '+resisted(dy)+'px'
        box.style.opacity=String(Math.max(.35,1-Math.max(0,dy)/360))
      }
    },options)
    const endDrag=(e:PointerEvent)=>{
      if(dragStart===undefined)return
      const dy=e.clientY-dragStart
      dragStart=undefined
      if(drag.close(e,dy)){hide();return}
      const fromT=box.style.translate||'0 0',fromO=box.style.opacity||'1'
      box.style.removeProperty('translate')
      box.style.removeProperty('opacity')
      if(canMove()&&fromT!=='0 0'&&box.animate){
        m!.track(box.animate([{translate:fromT,opacity:fromO},{translate:'0 0',opacity:'1'}],{duration:m!.ms(220),easing:springOpen}))
      }
    }
    for(const ev of ['pointerup','pointercancel','lostpointercapture'] as const)box.addEventListener(ev,endDrag,options)
    image.addEventListener('load',()=>{
      if(!source.isConnected)return remove()
      document.body.append(box)
      box.showModal()
      fadeBackdrop(false)
      flip(box,source.getBoundingClientRect(),box.getBoundingClientRect(),'report-image')
    },options)
    image.addEventListener('error',remove,options)
    image.src=source instanceof HTMLImageElement?source.src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(source))
  }
  document.addEventListener('click',e=>{
    const source=e.target instanceof Element&&e.target.closest(selector)
    if(source)show(source)
  },{signal})
  document.addEventListener('keydown',e=>{
    if((e.key===' '||e.key==='Enter')&&e.target instanceof Element&&e.target.matches(selector)){
      e.preventDefault();show(e.target)
    }
  },{signal})
}
