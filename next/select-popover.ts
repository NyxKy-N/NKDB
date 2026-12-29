import {verticalEdges} from './scroll-edges'
import {glide,menuMotion as move} from './file-menus'
import {menuDuration} from './motion-geometry'
import {animatePanel,panelFrames,panelPose,menuMask,menuSpring,menuClose} from './container-motion'

export function bindSelects(signal:AbortSignal){
  if(!('showPopover' in HTMLElement.prototype))return
  const desktop=matchMedia('(hover:hover) and (pointer:fine) and (forced-colors:none)')
  const eligible=(el:EventTarget|null):el is HTMLSelectElement=>desktop.matches&&el instanceof HTMLSelectElement&&
    !el.multiple&&el.size<=1&&!el.matches(':disabled')&&!!el.options.length
  let owner:HTMLSelectElement|undefined
  let close:((animate?:boolean,focus?:boolean)=>void)|undefined,retire:(()=>void)|undefined
  const reset=()=>{close?.(false);retire?.()}
  type Exit={select:HTMLSelectElement,list:HTMLElement,arrow:HTMLElement}
  let leaving:Exit|undefined
  // Sample before cancelling. The inert exit can belong to a different
  // control, in which case its geometry must never be reused.
  function pose(list:HTMLElement,arrow:HTMLElement){
    const css=getComputedStyle(list)
    return {shape:{...panelPose(css,list),clipPath:css.clipPath,transform:css.transform,opacity:css.opacity},
      angle:arrow.isConnected?getComputedStyle(arrow).transform:'none'}
  }
  function open(select:HTMLSelectElement,pointer=false){
    const resume=leaving?.select===select&&leaving.list.isConnected&&move()?pose(leaving.list,leaving.arrow):null
    reset()
    const life=new AbortController(),scope=life.signal
    const list=document.createElement('div')
    list.id='nk-select-list'
    list.toggleAttribute('data-pointer',pointer)
    list.className='nk-select-list'
    list.setAttribute('popover','manual')
    list.setAttribute('role','listbox')
    list.setAttribute('aria-label',select.getAttribute('aria-label')||select.labels?.[0]?.innerText||select.title||select.selectedOptions[0]?.label||'Options')
    list.tabIndex=-1
    list.dataset.i18nSkip=''
    const rows:HTMLElement[]=[]
    const previous=new Map(['aria-controls','aria-expanded'].map(k=>[k,select.getAttribute(k)]))
    const mark=document.createElement('i')
    mark.className='nk-glide'
    mark.ariaHidden='true'
    let lastGroup:HTMLOptGroupElement|undefined
    for(const option of select.options){
      if(option.hidden||option.closest('optgroup[hidden]'))continue
      const group=option.parentElement
      if(group instanceof HTMLOptGroupElement&&group!==lastGroup){
        lastGroup=group
        const label=document.createElement('small')
        label.textContent=group.label
        list.append(label)
      }
      const row=document.createElement('div')
      row.id='nk-option-'+option.index
      row.dataset.index=String(option.index)
      row.setAttribute('role','option')
      row.setAttribute('aria-selected',String(option.selected))
      if(option.matches(':disabled'))row.ariaDisabled='true'
      else rows.push(row)
      row.textContent=option.label
      list.append(row)
    }
    const root=select.closest('dialog[open],[popover]:popover-open')||document.body
    root.append(list)
    select.setAttribute('aria-controls',list.id)
    select.setAttribute('aria-expanded','true')
    list.showPopover()
    const r=select.getBoundingClientRect(),zoom=select.closest('.zoom-chip')
    const gap=zoom?7:0
    if(zoom)list.classList.add("nk-zoom-options")
    const below=innerHeight-r.bottom-8-gap,above=r.top-8-gap
    const width=Math.min(innerWidth-16,Math.max(zoom?132:166,r.width,Math.min(360,list.scrollWidth+28)))
    list.style.width=width+'px'
    const up=(!!zoom||list.scrollHeight+2>below)&&above>below
    // Keep the native control as the only data owner. Its visible face becomes
    // the stationary title of the listbox, including when it opens upwards.
    const head=document.createElement('div'),arrow=document.createElement('i')
    const joined=!zoom&&r.height>0&&r.height<100&&r.top>=0&&r.bottom<=innerHeight
    const bar=joined?r.height:0
    if(joined){
      head.className='nk-select-head'
      head.ariaHidden='true'
      const text=document.createElement('span')
      text.textContent=select.selectedOptions[0]?.label||list.ariaLabel
      head.style.height=(bar-1)+'px'
      head.append(text,arrow)
      if(up)list.append(head)
      else list.prepend(head)
      list.classList.add('joined')
      list.classList.toggle('above',up)
      select.setAttribute('data-nk-covered','')
    }
    const limit=Math.max(bar+34,Math.min(zoom?412:352,(up?above:below)+bar))
    list.style.maxHeight=limit+'px'
    if(zoom&&list.scrollHeight>limit&&rows.length){
      // Show complete steps, with space for both edges of the scrolling list.
      const unit=rows[0].offsetHeight
      if(unit>0)list.style.maxHeight=Math.max(34,Math.floor((limit-14)/unit)*unit+14)+'px'
    }
    // Prefer a common left edge for the option labels and the field.
    // Right-align only when opening to the right would cross the viewport.
    const left=zoom?r.left+(r.width-width)/2:r.left+width>innerWidth-8?r.right-width:r.left
    const x=Math.max(8,Math.min(innerWidth-width-8,left))
    // When the list grows leftwards, keep the caption and chevron inside
    // the field's visible rectangle even on the first frame of the mask.
    if(joined){
      const offset=Math.max(0,r.left-x),end=Math.max(0,x+width-r.right)
      if(offset)head.style.paddingLeft=17+offset+'px'
      if(end)head.style.paddingRight=17+end+'px'
    }
    const height=list.offsetHeight
    const y=Math.max(8,Math.min(innerHeight-height-8,up?r.top-gap+bar-height:r.bottom+gap-bar))
    if(joined)list.classList.toggle('scrollable',list.scrollHeight>list.clientHeight)
    Object.assign(list.style,{left:x+'px',top:y+'px',transformOrigin:(r.left+r.width/2-x)+'px '+(up?'100%':'0')})
    let active=rows.findIndex(row=>row.ariaSelected==='true'),timer=0,prefix=''
    function highlight(i:number,scroll=true){
      if(!rows.length)return
      rows[active]?.removeAttribute('data-pointed')
      active=(i+rows.length)%rows.length
      rows[active].toggleAttribute('data-pointed',true)
      const row=rows[active]
      list.setAttribute('aria-activedescendant',row.id)
      if(scroll){
        const inset=Math.min(24,Math.max(0,(list.clientHeight-bar-row.offsetHeight)/2))
        const before=(up?0:bar)+inset,after=(up?bar:0)+inset
        if(row.offsetTop<list.scrollTop+before)list.scrollTop=row.offsetTop-before
        else if(row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight-after)
          list.scrollTop=row.offsetTop+row.offsetHeight-list.clientHeight+after
      }
      glide(mark,row,list)
    }
    if(joined)list.style.setProperty('--nk-header-size',bar+'px')
    verticalEdges(list,scope)
    list.focus({preventScroll:true})
    if(zoom&&active>=0){
      const unit=rows[active].offsetHeight
      if(unit)list.scrollTop=Math.max(0,active-Math.floor(list.clientHeight/(2*unit)))*unit
    }
    highlight(Math.max(0,active))
    const m=window.nkMotion!
    const box=list.getBoundingClientRect()
    const cut=(v:number)=>Math.max(0,v)+'px'
    const mask=menuMask(list)
    const full=mask('0px')
    const clip=mask([r.top-box.top,box.right-r.right,box.bottom-r.bottom,r.left-box.left].map(cut).join(' '))
    const side=cut((box.width-r.width)/2)
    const depth=cut(box.height-r.height)
    const lens=mask((up?depth:'0px')+' '+side+' '+(up?'0px':depth)+' '+side)
    const folded=zoom?{clipPath:lens,transform:'translateY('+(up?gap+r.height:-(gap+r.height))+'px)',opacity:.35}:
      joined?{clipPath:clip,opacity:1}:{clipPath:full,transform:'translateY('+(up?6:-6)+'px)',opacity:0}
    const timing={duration:m.ms(menuDuration(box.height)),easing:menuSpring}
    // Keep the pivot aligned with the actual trigger, including flipped lists.
    const opening=move()?m.track(animatePanel(list,panelFrames(resume?.shape??folded,{clipPath:full,transform:'none',opacity:1}),timing)):null
    if(opening&&zoom)opening.id='nk-zoom-open'
    const turn=opening&&joined?m.track(arrow.animate([{transform:resume?.angle??'rotate(0deg)'},{transform:'rotate(180deg)'}],timing)):null
    head.addEventListener('click',()=>dismiss(true,true),{signal:scope})
    const observer=new MutationObserver(()=>dismiss(false))
    const resize=new ResizeObserver(()=>{
      if(!select.isConnected||!select.offsetWidth||Math.abs(select.getBoundingClientRect().width-r.width)>1)dismiss(false)
    })
    resize.observe(select)
    observer.observe(select,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','hidden','label']})
    function dismiss(animate=true,focus=false){
      if(scope.aborted)return
      owner=undefined
      close=undefined
      life.abort();observer.disconnect();resize.disconnect();clearTimeout(timer)
      for(const [k,v] of previous)v===null?select.removeAttribute(k):select.setAttribute(k,v)
      const style=getComputedStyle(list)
      const start={...panelPose(style,list),transform:style.transform,opacity:style.opacity,clipPath:style.clipPath==='none'?full:style.clipPath}
      const angle=joined?getComputedStyle(arrow).transform:'none'
      opening?.cancel();turn?.cancel()
      select.removeAttribute('data-nk-covered')
      list.inert=true
      list.style.pointerEvents='none'
      if(focus&&select.isConnected)select.focus({preventScroll:true})
      if(!animate||!move()||!list.isConnected){list.remove();return}
      const duration=m.ms(menuDuration(box.height,true))
      const [begin,end]=panelFrames(start,{...folded,opacity:0},true)
      const ending=m.track(animatePanel(list,[{...begin,easing:menuClose},{opacity:start.opacity,offset:joined?.58:.26,easing:'ease-out'},end],{duration,easing:'linear',fill:'both'}))
      if(zoom)ending.id='nk-zoom-close'
      const flip=joined?m.track(arrow.animate([{transform:angle},{transform:'rotate(0deg)'}],{duration,easing:menuClose,fill:'both'})):null
      const reveal=joined?m.track(select.animate([{opacity:0},{opacity:0,offset:.58},{opacity:1}],{duration})):null
      leaving={select,list,arrow}
      const remove=()=>{
        if(retire===remove){retire=undefined;leaving=undefined}
        list.remove();ending.cancel();flip?.cancel();reveal?.cancel()
      }
      retire=remove
      ending.finished.then(remove,remove)
    }
    select.closest('dialog')?.addEventListener('close',()=>dismiss(false),{signal:scope})
    owner=select
    close=dismiss
    function choose(row:HTMLElement){
      const index=Number(row.dataset.index)
      const option=select.options[index]
      if(!option||option.matches(':disabled')||select.matches(':disabled'))return
      dismiss(true,true)
      if(index===select.selectedIndex)return
      if(zoom)select.dispatchEvent(new CustomEvent('nk:zoom-pick',{detail:Number(option.value),bubbles:true}))
      select.selectedIndex=index
      for(const type of ['input','change'])select.dispatchEvent(new Event(type,{bubbles:true}))
    }
    list.addEventListener('pointermove',e=>{
      const row=e.target as HTMLElement
      if(row!==rows[active]&&row.dataset.index&&row.ariaDisabled!=='true'){
        const index=rows.indexOf(row)
        if(index!==-1)highlight(index,false)
      }
    },{signal:scope})
    list.addEventListener('click',e=>{
      if(e.target instanceof HTMLElement&&rows.includes(e.target))choose(e.target)
    },{signal:scope})
    list.addEventListener('keydown',e=>{
      if(e.isComposing)return
      list.removeAttribute('data-pointer')
      e.stopPropagation()
      if(e.key==='Tab'){dismiss(false,true);return}
      e.preventDefault()
      if(e.key==='Escape')dismiss(true,true)
      else if(e.key==='Enter'||e.key===' '){if(rows[active])choose(rows[active])}
      else if(e.key==='ArrowDown'||e.key==='ArrowUp')highlight(active+(e.key==='ArrowDown'?1:-1))
      else if(e.key==='Home'||e.key==='End')highlight(e.key==='Home'?0:rows.length-1)
      else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey){
        clearTimeout(timer);prefix+=e.key.toLocaleLowerCase()
        const i=rows.findIndex(row=>row.textContent?.trim().toLocaleLowerCase().startsWith(prefix))
        if(i!==-1)highlight(i)
        timer=window.setTimeout(()=>prefix='',650)
      }
    },{signal:scope})
    const outside=(e:Event)=>{
      if(!(e.target instanceof Node)||list.contains(e.target))return
      // An earlier scrollIntoView can dispatch its scroll event after pointerdown.
      if(e.type==='scroll'){
        const now=select.getBoundingClientRect()
        if(Math.abs(now.x-r.x)<.5&&Math.abs(now.y-r.y)<.5)return
        dismiss(false)
      }else dismiss(true)
    }
    for(const type of ['pointerdown','focusin','scroll'])document.addEventListener(type,outside,{capture:true,signal:scope})
  }
  document.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='mouse'||e.button!==0||!eligible(e.target))return
    e.preventDefault()
    // Handle a second press before open() resets the existing popover.
    if(owner===e.target){close?.(true,true);return}
    open(e.target,true)
  },{capture:true,signal})
  document.addEventListener('keydown',e=>{
    if(e.isComposing||e.ctrlKey||e.metaKey||!eligible(e.target)||!['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    open(e.target)
    if(!e.altKey&&!['Enter',' '].includes(e.key))document.getElementById('nk-select-list')?.dispatchEvent(new KeyboardEvent('keydown',{key:e.key}))
  },{capture:true,signal})
  desktop.addEventListener('change',reset,{signal})
  window.addEventListener('resize',e=>{if(e.isTrusted)reset()},{signal})
  document.addEventListener('visibilitychange',reset,{signal})
  for(const name of ['blur','nk:motion','nk:room-motion','pagehide'])window.addEventListener(name,reset,{signal})
  signal.addEventListener('abort',reset,{once:true})
}
