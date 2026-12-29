// Chromium can ignore a CSS mask on the same composited layer as a
// backdrop filter. Apply the alpha ramp to the filtered result in sRGB.
// Both directions share a pair of vector masks, independent of panel size.
// The workspace and motion bundles can both own scroll surfaces.
const edgeKey=Symbol.for('nkdb.scroll.owners')
function useEdgeMasks(signal:AbortSignal,host:HTMLElement){
  if(!('chrome' in window)||signal.aborted)return
  const shared=window as Window&{[edgeKey]?:Map<AbortSignal,Set<HTMLElement>>}
  const edgeUsers=shared[edgeKey]??=new Map<AbortSignal,Set<HTMLElement>>()
  const surfaces=edgeUsers.get(signal)
  if(surfaces?.has(host))return
  const root=document.documentElement
  if(root.hasAttribute('data-nk-economy')||matchMedia('(forced-colors:active),(prefers-reduced-transparency:reduce)').matches)return
  if(!edgeUsers.size){
    const defs=document.createElementNS('http://www.w3.org/2000/svg','svg')
    defs.id='nk-edge-masks'
    defs.setAttribute('aria-hidden','true')
    defs.style.cssText='position:fixed;width:0;height:0;pointer-events:none'
    for(const direction of ['top','bottom']){
      const id='nk-fade-'+direction
      const axis=direction==='top'?'y1="0" y2="100%"':'y1="100%" y2="0"'
      const ramp='<svg xmlns="http://www.w3.org/2000/svg" width="1" height="100" preserveAspectRatio="none">'+
        '<linearGradient id="a" x2="0" '+axis+'><stop stop-color="white"/>'+
        '<stop offset="60%" stop-color="white" stop-opacity=".22"/><stop offset="100%" stop-color="white" stop-opacity="0"/>'+
        '</linearGradient><rect width="100%" height="100%" fill="url(#a)"/></svg>'
      defs.insertAdjacentHTML('beforeend','<filter id="'+id+'" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">'+
        '<feImage href="data:image/svg+xml,'+encodeURIComponent(ramp)+'" preserveAspectRatio="none" result="fade"/>'+
        '<feComposite in="SourceGraphic" in2="fade" operator="in"/></filter>')
    }
    document.body.append(defs)
  }
  // Keep the mask URLs on the scroll surface. Updating inherited properties
  // on html forces the whole diagram to resolve styles at a panel breakpoint.
  host.style.setProperty('--nk-fade-top','url("#nk-fade-top")')
  host.style.setProperty('--nk-fade-bottom','url("#nk-fade-bottom")')
  if(surfaces){surfaces.add(host);return}
  const owned=new Set([host])
  edgeUsers.set(signal,owned)
  signal.addEventListener('abort',()=>{
    edgeUsers.delete(signal)
    for(const surface of owned){
      if([...edgeUsers.values()].some(hosts=>hosts.has(surface)))continue
      surface.style.removeProperty('--nk-fade-top')
      surface.style.removeProperty('--nk-fade-bottom')
    }
    if(edgeUsers.size)return
    delete shared[edgeKey]
    document.getElementById('nk-edge-masks')?.remove()
  },{once:true})
}

// The element owns its listeners. No window scroll loop or delayed focus change.
const bound=new WeakSet<HTMLElement>()
export function measureScrollEdges(strip:HTMLElement){
  if(!strip.isConnected)return
  const x=strip.scrollLeft,max=strip.scrollWidth-strip.clientWidth
  const left=x>1,right=max-x>1
  strip.toggleAttribute('data-scroll-left',left)
  strip.toggleAttribute('data-scroll-right',right)
  if(strip.matches('.ws-shell>aside')){
    strip.toggleAttribute('data-more-left',left)
    strip.toggleAttribute('data-more-right',right)
  }
}
export function scrollEdges(strip:HTMLElement){
  if(bound.has(strip))return
  bound.add(strip)
  let frame=0
  function update(){
    frame=0
    measureScrollEdges(strip)
  }
  function request(){if(!frame)frame=requestAnimationFrame(update)}
  strip.addEventListener('scroll',request,{passive:true})
  strip.addEventListener('focusin',event=>{
    const el=event.target
    // Centering during pointer focus moves the target between press and click.
    if(!(el instanceof HTMLElement)||!el.matches(':focus-visible')||strip.scrollWidth<=strip.clientWidth)return
    const a=el.getBoundingClientRect(),b=strip.getBoundingClientRect()
    if(a.left<b.left+10||a.right>b.right-10)el.scrollIntoView({block:'nearest',inline:'center',behavior:'instant'})
    request()
  })
  const observer=new ResizeObserver(request)
  observer.observe(strip)
  for(const item of strip.children)observer.observe(item)
  request()
}

// Keep the selected tab and the scrollbar outside the fade. Observe content
// as well as the viewport because inspector fields change without a resize.
export function inspectorEdges(view:HTMLElement,signal:AbortSignal){
  const panels=Array.from(view.querySelectorAll<HTMLElement>('.tool-right>.tab-panel'))
  if(!panels.length)return
  let frame=0
  function measure(){
    frame=0
    const boxes=panels.filter(panel=>panel.clientHeight).map(panel=>{
      const host=panel.parentElement!
      const start=panel.offsetTop,top=panel.scrollTop
      return {panel,host,start,end:host.clientHeight-start-panel.offsetHeight,
        above:top>1,below:panel.scrollHeight-panel.clientHeight-top>1}
    })
    for(const {panel,host,start,end,above,below} of boxes){
      if(above||below)useEdgeMasks(signal,host)
      // The pill is narrower than the scrolling area and can move when
      // docked. Anchor both full-width strips to the panel's padding box.
      for(const [key,value] of [['--panel-start',start],['--panel-end',end]] as const){
        if(host.style.getPropertyValue(key)!==value+'px')host.style.setProperty(key,value+'px')
      }
      panel.toggleAttribute('data-above',above)
      panel.toggleAttribute('data-below',below)
    }
  }
  function queue(){if(!frame)frame=requestAnimationFrame(measure)}
  const size=new ResizeObserver(queue)
  const content=new MutationObserver(()=>{
    size.disconnect()
    observe()
    queue()
  })
  function observe(){
    for(const panel of panels){
      size.observe(panel.parentElement!)
      size.observe(panel)
      for(const child of panel.children)size.observe(child)
    }
  }
  for(const panel of panels){
    panel.addEventListener('scroll',queue,{passive:true,signal})
    content.observe(panel,{childList:true})
  }
  observe()
  queue()
  signal.addEventListener('abort',()=>{
    size.disconnect()
    content.disconnect()
    cancelAnimationFrame(frame)
  },{once:true})
}

// Fixed-size sticky strips sample just the content leaving the viewport.
// Scroll, keyboard and asynchronous list refreshes share one measurement.
export function verticalEdges(panel:HTMLElement,signal:AbortSignal){
  if(signal.aborted||panel.hasAttribute('data-soft-edges'))return
  panel.toggleAttribute('data-soft-edges',true)
  let frame=0
  function measure(){
    frame=0
    const top=panel.scrollTop,rest=panel.scrollHeight-panel.clientHeight-top
    if(top>1||rest>1)useEdgeMasks(signal,panel)
    panel.toggleAttribute('data-above',top>1)
    panel.toggleAttribute('data-below',rest>1)
  }
  function queue(){if(!frame)frame=requestAnimationFrame(measure)}
  const size=new ResizeObserver(()=>{
    const inset=getComputedStyle(panel).paddingInlineStart
    if(panel.style.getPropertyValue('--soft-inset')!==inset)panel.style.setProperty('--soft-inset',inset)
    queue()
  })
  const changes=new MutationObserver(queue)
  size.observe(panel)
  changes.observe(panel,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','open']})
  panel.addEventListener('scroll',queue,{passive:true,signal})
  panel.addEventListener('load',queue,{capture:true,signal})
  panel.addEventListener('toggle',queue,{capture:true,signal})
  queue()
  signal.addEventListener('abort',()=>{
    size.disconnect()
    changes.disconnect()
    cancelAnimationFrame(frame)
    panel.style.removeProperty('--soft-inset')
    for(const key of ['data-above','data-below','data-soft-edges'])panel.removeAttribute(key)
  },{once:true})
}

// Utility pages can scroll the document or a fixed-height application host.
export function pageEdges(view:HTMLElement,signal:AbortSignal){
  if(!['account','devices','changelog'].includes(document.body.dataset.route||''))return
  let frame=0
  function measure(){
    frame=0
    const page=document.scrollingElement
    if(!page)return
    const scroll=view.scrollHeight>view.clientHeight+1&&/auto|scroll/.test(getComputedStyle(view).overflowY)?view:page
    const top=scroll.scrollTop,rest=scroll.scrollHeight-scroll.clientHeight-top
    if(top>1||rest>1)useEdgeMasks(signal,view)
    view.toggleAttribute('data-page-above',top>1)
    view.toggleAttribute('data-page-below',rest>1)
  }
  function queue(){if(!frame)frame=requestAnimationFrame(measure)}
  const size=new ResizeObserver(queue)
  size.observe(view)
  size.observe(document.body)
  const content=new MutationObserver(queue)
  content.observe(view,{childList:true,subtree:true})
  document.addEventListener('scroll',queue,{signal,passive:true,capture:true})
  window.addEventListener('resize',queue,{signal,passive:true})
  view.addEventListener('toggle',queue,{signal,capture:true})
  queue()
  signal.addEventListener('abort',()=>{
    size.disconnect()
    content.disconnect()
    cancelAnimationFrame(frame)
    view.removeAttribute('data-page-above')
    view.removeAttribute('data-page-below')
  },{once:true})
}
