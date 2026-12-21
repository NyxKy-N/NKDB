// The only application and native storage owner stays in the top window.
// An isolated scroll document keeps the gallery styles and ticker disposable.
type LandingActions={
  language:()=>string
  change:(lang:string)=>void
  preload:()=>Promise<void>
  prepare:()=>void
  enter:()=>void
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
  let active=true,prepared=false,ready=false
  let loading:Promise<void>|undefined
  const preload=()=>loading??=actions.preload().catch(error=>{loading=undefined;throw error})
  const fallback=()=>{
    if(!active||ready)return
    // Release the inert overlay before a route retry, even when offline.
    dispose()
    location.replace('#/tools/projects')
  }
  const timeout=window.setTimeout(fallback,12000)
  const lock=()=>{for(const layer of layers)layer.inert=true}
  lock()
  let offset=0
  function measure(){offset=view.offsetTop}
  // Header height can also shift after fonts or localized labels load.
  const metrics=new ResizeObserver(measure)
  const syncContrast=()=>frame.contentDocument?.documentElement?.classList.toggle('ws-contrast',root.classList.contains('ws-contrast'))
  const appearance=new MutationObserver(syncContrast)
  appearance.observe(root,{attributeFilter:['class']})
  Object.assign(frame,{nkLanding:{
    language:actions.language,
    change(lang:string){if(active&&['en','zh','it'].includes(lang))actions.change(lang)},
    ready(){ready=true;clearTimeout(timeout);syncContrast()},
    preload,
    async prepare(){
      await preload()
      if(!active||prepared)return
      actions.prepare()
      prepared=true
      metrics.observe(header)
      measure()
      lock()
    },
    reveal(scale:number,y:number,radius:number,tilt:number){
      if(!active||!prepared)return
      const transform='translate3d(0,'+y+'px,0) perspective(2200px) rotateX('+tilt+'deg) scale('+scale+')'
      for(const layer of layers){
        layer.style.transformOrigin='50% calc(50dvh - '+(layer===view?offset:0)+'px)'
        layer.style.transform=transform
        layer.style.borderRadius=layer===view?'0 0 '+radius+'px '+radius+'px':radius+'px '+radius+'px 0 0'
      }
    },
    enter(){if(active&&prepared)actions.enter()}
  }})
  frame.src='assets/landing/index.html'
  frame.onerror=fallback
  document.body.append(frame)
  function dispose(){
    if(!active)return
    active=false
    clearTimeout(timeout)
    metrics.disconnect()
    appearance.disconnect()
    frame.remove()
    root.style.overflow=oldOverflow
    for(const layer of layers){
      layer.inert=false
      if(prepared){
        layer.style.removeProperty('transform')
        layer.style.removeProperty('transform-origin')
        layer.style.removeProperty('border-radius')
      }
    }
  }
  return dispose
}
