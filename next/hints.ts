import {effect,stopEffect} from './surface-effect'
import {springClose} from './container-motion'
// Preserve titles for touch and the native fallback. Limit custom hints to
// controls whose visible text already labels the action.
export function bindHints(signal:AbortSignal){
  let target:HTMLElement|undefined,title='',timer=0,last=0
  const mouse=matchMedia('(hover:hover) and (pointer:fine)')
  const hint=document.createElement('div')
  hint.className='nk-tip'
  hint.id='nk-control-hint'
  hint.setAttribute('role','tooltip')
  function clear(event?:Event){
    clearTimeout(timer)
    if(hint.isConnected)last=performance.now()
    const opacity=hint.isConnected?getComputedStyle(hint).opacity:'1'
    window.nkMotion?.cancel(hint)
    if(event?.type==='pointerout'&&hint.isConnected)
      effect(hint,'hover',[{opacity},{opacity:0,translate:'0 3px'}],95,springClose,()=>hint.remove())
    else {stopEffect(hint);hint.remove()}
    if(target){
      if(!target.title)target.title=title
      if(target.getAttribute('aria-describedby')===hint.id)target.removeAttribute('aria-describedby')
    }
    target=undefined
  }
  function focus(e:Event){
    if(!(e.target instanceof Element)||e instanceof PointerEvent&&(e.pointerType!=='mouse'||!mouse.matches))return
    const button=e.target.closest<HTMLElement>('.tool-bar>button:enabled,.nk-project-actions>button:enabled,.side-toggle')
    if(e.type==='focusin'&&!button?.matches(':focus-visible'))return clear()
    if(button===target||!button&&!target)return
    clear()
    if(!button?.title||button.hasAttribute('aria-describedby')||!button.textContent?.trim()||!window.nkMotion?.enabled('hover'))return
    title=button.title
    target=button
    button.removeAttribute('title')
    const warm=!!(last&&performance.now()-last<450)
    const reveal=()=>{
      if(!button.isConnected||!button.offsetWidth||button.title&&button.title!==title||!window.nkMotion?.enabled('hover'))return clear()
      const box=button.getBoundingClientRect()
      hint.textContent=title
      document.body.append(hint)
      button.setAttribute('aria-describedby',hint.id)
      hint.style.left=Math.max(8,Math.min(innerWidth-hint.offsetWidth-8,box.left+(box.width-hint.offsetWidth)/2))+'px'
      hint.style.top=(box.bottom+hint.offsetHeight+12<innerHeight?box.bottom+7:Math.max(6,box.top-hint.offsetHeight-7))+'px'
      if(!warm)window.nkMotion.enter(hint,'hint')
    }
    if(warm)reveal()
    else timer=window.setTimeout(reveal,475)
  }
  for(const name of ['focusin','pointerover'])document.addEventListener(name,focus,{signal})
  for(const name of ['pointerout','focusout'])document.addEventListener(name,e=>{
    if(target&&e.target instanceof Node&&target.contains(e.target)&&!target.contains((e as FocusEvent).relatedTarget as Node|null))clear(e)
  },{signal})
  for(const name of ['scroll','resize','blur','pointerdown','keydown','pointercancel','nk:room-motion','nk:performance','nk:motion','pagehide','ddb:lang'])
    window.addEventListener(name,clear,{capture:true,signal})
  document.addEventListener('visibilitychange',clear,{signal})
  signal.addEventListener('abort',clear,{once:true})
}