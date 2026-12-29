import {changeLocale} from './locale-motion'
import {capture,visibleBox} from './container-motion'
import {container,homeEntry} from './shared-view'

export function releaseLanding(view:HTMLElement){
  view.inert=false
  const head=document.querySelector<HTMLElement>('.app-header')
  if(head)head.inert=false
  for(const el of document.querySelectorAll('#nk-landing,[data-landing-curtain],body>.nk-morph,body>.nk-flight-caption,body>.nk-select-list'))el.remove()
  for(const el of document.querySelectorAll<HTMLElement>('.nk-fly[popover]'))el.hidePopover?.()
}
// The only application and native storage owner stays in the top window.
// An isolated scroll document keeps the gallery styles and ticker disposable.
type LandingActions={
  language:()=>string
  change:(lang:string)=>void
  preload:(path:string)=>Promise<void>
  prepare:(path:string)=>void
  enter:(path:string)=>void
}
export function mountLanding(view:HTMLElement,actions:LandingActions){
  const frame=document.createElement('iframe')
  const header=document.querySelector<HTMLElement>('.app-header')!
  const layers=[header,view]
  const root=document.documentElement
  const oldOverflow=root.style.overflow
  root.style.overflow='hidden'
  window.scrollTo(0,0)
  frame.id='nk-landing'
  frame.title='NK.DB'
  frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;z-index:1100;border:0;background:transparent'
  const home='#/tools/projects'
  const routes=new Set([home,'#/changelog','#/tools/settings','#/tools/er','#/tools/translater','#/tools/noer','#/tools/ra'])
  let active=true,prepared='',ready=false,revision=0
  const loading=new Map<string,Promise<void>>()
  function preload(path=home){
    if(!routes.has(path))throw new Error('Unsupported workspace')
    const cached=loading.get(path)
    if(cached)return cached
    const pending=actions.preload(path).catch(error=>{loading.delete(path);throw error})
    loading.set(path,pending)
    return pending
  }
  const fallback=()=>{
    if(!active||ready)return
    // Release the inert overlay before a route retry, even when offline.
    dispose()
    if(root.dataset.phoneOnly){
      view.replaceChildren()
      actions.prepare(home)
    }else location.replace('#/tools/projects')
  }
  const timeout=window.setTimeout(fallback,12000)
  let curtain:HTMLElement|undefined,curtainTimer=0
  const clearCurtain=()=>{clearTimeout(curtainTimer);curtain?.remove();curtain=undefined}
  const wantsReturn=()=>{
    const m=window.nkMotion,config=m?.read()
    return !!(homeEntry.last&&m&&config&&!root.hasAttribute("data-nk-economy")&&!['off','reduced'].includes(config.mode)&&!config.disabled.some(k=>k==='shared'||k==='page')&&
      !root.hasAttribute('data-room-static')&&!matchMedia('(prefers-reduced-motion:reduce),(forced-colors:active)').matches)
  }
  if(wantsReturn()){
    curtain=document.createElement('div')
    curtain.dataset.landingCurtain=""
    curtain.inert=true;curtain.ariaHidden='true'
    curtain.style.cssText='position:fixed;inset:0;z-index:1109;pointer-events:none;background:var(--panel,#fafafe)'
    document.body.append(curtain)
    curtainTimer=window.setTimeout(clearCurtain,900)
  }
  const lock=()=>{for(const layer of layers)layer.inert=true}
  lock()
  const syncContrast=()=>frame.contentDocument?.documentElement?.classList.toggle('ws-contrast',root.classList.contains('ws-contrast'))
  const appearance=new MutationObserver(syncContrast)
  appearance.observe(root,{attributeFilter:['class']})
  Object.assign(frame,{nkLanding:{
    language:actions.language,
    translate(apply:()=>void){
      if(active&&frame.contentDocument)changeLocale(frame.contentDocument,apply)
      else apply()
    },
    change(lang:string){if(active&&['en','zh','it'].includes(lang))actions.change(lang)},
    ready(){
      ready=true;clearTimeout(timeout);syncContrast()
      if(!active)return
      const origin=homeEntry.last
      const animateReturn=wantsReturn()
      homeEntry.last=undefined
      if(!origin||!animateReturn){clearCurtain();return}
      requestAnimationFrame(()=>{
        clearCurtain()
        if(!active)return
        const el=frame.contentDocument?.querySelector<HTMLElement>('[data-entry-id="'+CSS.escape(origin.id)+'"]')
        const visible=el&&visibleBox(el.getBoundingClientRect())
        container('home',visible?capture(el,frame):undefined,true,undefined,visible?el:undefined)
      })
    },
    restoreScroll(){return homeEntry.last?.scroll||0},
    launch(path:string,button:HTMLElement){
      if(!active||path!==prepared||button.ownerDocument!==frame.contentDocument)return
      if(root.dataset.phoneOnly){actions.enter(path);return}
      const m=window.nkMotion
      if(!m?.enabled('shared')||!m.enabled('page')){actions.enter(path);return}
      const source=capture(button,frame)
      homeEntry.last={id:button.dataset.entryId||'',scroll:frame.contentWindow?.scrollY||0}
      const start=location.hash
      frame.inert=true
      view.style.removeProperty('clip-path')
      view.style.removeProperty('transform')
      view.style.removeProperty('transform-origin')
      const fade=m.track(frame.animate([{opacity:1},{opacity:1,offset:.35},{opacity:0}],{duration:m.ms(365),easing:'cubic-bezier(.22,.75,.22,1)',fill:'both'}))
      container(path.split('/').pop()!,source,false,()=>{
        fade.cancel()
        if(active&&start===location.hash)actions.enter(path)
      })
    },
    preload,
    async prepare(path=home){
      const ticket=++revision
      await preload(path)
      if(!active||!frame.isConnected||ticket!==revision)throw new Error('Superseded landing request')
      if(prepared!==path){
        actions.prepare(path)
        prepared=path
      }
      // Let React flush and the editor measure its real viewport behind the overlay.
      await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
      if(!active||ticket!==revision||!view.childElementCount)throw new Error('Workspace unavailable')
    },
    cancel(){revision++;loading.clear()},
    reveal(scale:number,y:number,radius:number){
      if(!active||!prepared)return
      // Transform from the top edge, never crop the workspace title or toolbar.
      view.style.transformOrigin='50% 0'
      view.style.transform='translate3d(0,'+y+'px,0) scale('+scale+')'
      view.style.clipPath='inset(0 round '+radius+'px)'
    },
    enter(path=home){
      if(!active||prepared!==path)return
      // An exhausted scroll dock must never auto-enter a second time on Back.
      homeEntry.last={id:'landing-0',scroll:0}
      actions.enter(path)
    }
  }})
  frame.src='assets/landing/index.html'
  frame.onerror=fallback
  document.body.append(frame)
  function dispose(){
    if(!active)return
    active=false
    clearTimeout(timeout)
    clearCurtain()
    appearance.disconnect()
    frame.remove()
    root.style.overflow=oldOverflow
    for(const layer of layers){
      layer.inert=false
      if(prepared&&layer===view){
        layer.style.removeProperty('transform')
        layer.style.removeProperty('transform-origin')
        layer.style.removeProperty('clip-path')
      }
    }
  }
  return dispose
}
