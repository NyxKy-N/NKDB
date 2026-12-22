import {flip,stopFlip} from './shared-frame'
import type {Project, Translate} from './projects'

const cardSelector='article[data-card]'
const visible=(r:DOMRect)=>r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth
const cardList=(host:HTMLElement)=>Array.from(host.querySelectorAll<HTMLElement>(':scope > '+cardSelector))

/** Sample visible cards only. Never delay Vue's patch or retain a departed card. */
export function rearrange(host:HTMLElement,ids:Set<string>,update:()=>void){
  const motion=window.nkMotion
  if(!motion||!host.isConnected||document.hidden||!motion.enabled('layout')||document.documentElement.dataset.motion==='reduced'||host.childElementCount>400)return update()
  const before=new Map<HTMLElement,DOMRect>()
  for(const el of cardList(host)){
    const rect=el.getBoundingClientRect()
    if(visible(rect))before.set(el,rect)
    if(rect.top>innerHeight)break
  }
  const byId=new Map(Array.from(before,([el,r])=>[el.dataset.card!,r]))
  for(const el of before.keys()){
    stopFlip(el)
    motion.cancel(el)
    if(!ids.has(el.dataset.card!))motion.exit(el)
  }
  update()
  // Batch reads before applying any transforms to avoid a style pass per card.
  const after=new Map<HTMLElement,DOMRect>()
  for(const el of cardList(host)){
    const rect=el.getBoundingClientRect()
    if(visible(rect))after.set(el,rect)
    if(rect.top>innerHeight)break
  }
  for(const [el,rect] of after){
    const from=byId.get(el.dataset.card!)
    if(!from)motion.enter(el,'card')
    else flip(el,from,rect,'cards')
  }
}

export function projectOrder(all:Project[],order:unknown,mode:string){
  const rank=new Map<string,number>()
  if(mode==='manual'&&Array.isArray(order))
    order.forEach((value,i)=>{if(typeof value==='string')rank.set(value,i)})
  const position=(p:Project)=>rank.get(p.id)??rank.size
  return all.slice().sort((x,y)=>Number(!!y.pinned)-Number(!!x.pinned)||
    (mode==='A–Z'?x.name.localeCompare(y.name):position(x)-position(y)||y.updated-x.updated))
}

// Reorder only the visible subset. Hidden results must retain their exact slots
// when the user types a query, and pinned cards stay in their own section.
export function manualOrder(host:HTMLElement,t:Translate,save:(visibleIds:string[])=>void,fail:(error:unknown)=>void){
  let drag:HTMLElement|null=null,highlight:HTMLElement|null=null
  const closest=(e:Event,selector=cardSelector)=>e.target instanceof Element?e.target.closest<HTMLElement>(selector):null
  const clear=()=>{
    if(highlight)highlight.style.removeProperty('outline')
    highlight=null
  }
  function move(el:HTMLElement,target?:HTMLElement|null,delta=0){
    const list=cardList(host),index=list.indexOf(el)
    const dest=target?list.indexOf(target):index+delta
    if(index<0||!list[dest]||index===dest||el.dataset.pinned!==list[dest].dataset.pinned)return
    list.splice(index,1)
    list.splice(dest,0,el)
    try{
      save(list.map(item=>item.dataset.card!))
      el.querySelector<HTMLElement>('[data-order-handle]')?.focus({preventScroll:true})
      const status=host.parentElement?.querySelector('[data-order-status]')
      if(status)status.textContent=t('Position','Posizione','位置')+' '+(dest+1)+' / '+list.length
    }catch(error){fail(error)}
  }
  host.addEventListener('keydown',e=>{
    if(!closest(e,'[data-order-handle]')||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return
    const direction=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0
    if(direction){e.preventDefault();move(closest(e)!,null,direction)}
  })
  host.addEventListener('click',e=>{
    const button=closest(e,'[data-order-step]')
    if(button)move(closest(e)!,null,Number(button.dataset.orderStep))
  })
  host.ondragstart=e=>{
    if(!e.dataTransfer||!closest(e,'[data-order-handle]'))return
    drag=closest(e)
    e.dataTransfer.effectAllowed='move'
    e.dataTransfer.setData('application/x-nkdb-card','move')
  }
  host.ondragover=e=>{
    if(!drag||!e.dataTransfer)return
    const target=closest(e)
    if(target!==highlight)clear()
    if(!target||target===drag||target.dataset.pinned!==drag.dataset.pinned){
      e.dataTransfer.dropEffect='none'
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect='move'
    highlight=target
    target.style.outline='2px solid var(--accent)'
  }
  host.ondragleave=e=>{
    if(highlight&&!highlight.contains(e.relatedTarget as Node|null))clear()
  }
  host.ondragend=()=>{clear();drag=null}
  host.ondrop=e=>{
    if(!drag)return
    e.preventDefault()
    e.stopPropagation()
    clear()
    move(drag,closest(e))
    drag=null
  }
}
