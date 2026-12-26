// The element owns its listeners. No window scroll loop or delayed focus change.
const bound=new WeakSet<HTMLElement>()
export function scrollEdges(strip:HTMLElement){
  if(bound.has(strip))return
  bound.add(strip)
  let frame=0
  function update(){
    frame=0
    if(!strip.isConnected)return
    const x=strip.scrollLeft,max=strip.scrollWidth-strip.clientWidth
    strip.toggleAttribute('data-scroll-left',x>1)
    strip.toggleAttribute('data-scroll-right',max-x>1)
  }
  function request(){if(!frame)frame=requestAnimationFrame(update)}
  strip.addEventListener('scroll',request,{passive:true})
  strip.addEventListener('focusin',event=>{
    const el=event.target
    if(!(el instanceof HTMLElement)||strip.scrollWidth<=strip.clientWidth)return
    const a=el.getBoundingClientRect(),b=strip.getBoundingClientRect()
    if(a.left<b.left+10||a.right>b.right-10)el.scrollIntoView({block:'nearest',inline:'center',behavior:'instant'})
    request()
  })
  const observer=new ResizeObserver(request)
  observer.observe(strip)
  for(const item of strip.children)observer.observe(item)
  request()
}
