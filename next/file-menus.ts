import {corners,springOpen,springClose} from './container-motion'
import {allows} from './surface-effect'
type Menu=HTMLDetailsElement
const selector='details:is(.dd-file-menu,.nk-project-menu,.nk-export,.nk-navigation,.nk-language)'
const moves=()=>allows('shared')&&allows('dialog')&&!document.documentElement.dataset.roomStatic
const px=(n:number)=>Math.round(n)+'px'
const curve=springOpen
const host=(e:EventTarget|null)=>e instanceof Element?e.closest<Menu>(selector):null

export function glide(mark:HTMLElement,item:HTMLElement,panel:HTMLElement){
  const local=item.offsetParent===panel
  const w=item.offsetWidth,h=item.offsetHeight
  let x=item.offsetLeft,y=item.offsetTop
  if(!local){
    const row=item.getBoundingClientRect(),box=panel.getBoundingClientRect()
    x=row.left-box.left+panel.scrollLeft-panel.clientLeft
    y=row.top-box.top+panel.scrollTop-panel.clientTop
  }
  // Counteract the unequal axes of the moving highlight, especially on wide rows.
  mark.style.borderRadius=(1000/Math.max(1,w))+'px / '+(360/Math.max(1,h))+'px'
  Object.assign(mark.style,{transform:'translate('+px(x)+','+px(y)+') scale('+w/100+','+h/36+')',opacity:'1'})
  mark.classList.toggle('danger',item.matches('.danger,.btn--danger,[data-do^="delete"],[data-do^="purge"],[data-do^="trash"],[data-do^="removeVersion"]'))
  if(!mark.isConnected)panel.append(mark)
}

export function bindFileMenus(scope:AbortSignal,track:(a:Animation)=>Animation){
  const animate=(node:Element,frames:Keyframe[],opts:KeyframeAnimationOptions)=>track(node.animate(frames,opts))
  let current:Menu|undefined,dispose:(reverse:boolean)=>void=()=>{},timer=0,pinned=false
  const mark=document.createElement('i')
  mark.className='nk-glide'
  mark.ariaHidden='true'
  const shell=document.createElement('div')
  shell.className='nk-morph'
  shell.ariaHidden='true'
  shell.setAttribute('popover','manual')
  const title=document.createElement('span')
  title.dataset.i18nSkip=''
  const arrow=document.createElement('i')
  arrow.className='nk-morph-arrow'
  shell.append(title,arrow)
  let parts:Animation[]=[]
  const pose=()=>[title,arrow].map(el=>getComputedStyle(el).transform)
  function stopParts(){for(const a of parts)a.cancel();parts=[]}
  function moveParts(from:string[],to:string[],timing:KeyframeAnimationOptions){
    stopParts()
    parts=[title,arrow].map((el,i)=>animate(el,[{transform:from[i]},{transform:to[i]}],timing))
  }
  let origin:Menu|undefined,flight:Animation|undefined,returning:Animation|undefined
  function remove(){
    returning?.cancel();returning=undefined
    flight?.cancel();flight=undefined
    stopParts()
    shell.querySelector('.nk-morph-exit')?.remove()
    origin?.classList.remove('is-closing')
    shell.remove();origin=undefined
  }
  function shut(reverse=true,focus=false){
    clearTimeout(timer)
    const d=current
    if(!d)return
    current=undefined
    if(reverse)d.classList.add('is-closing')
    dispose(reverse)
    dispose=()=>{}
    d.open=false
    d.classList.remove('is-open')
    if(focus)d.querySelector('summary')?.focus({preventScroll:true})
  }
  function open(d:Menu,lock=true){
    clearTimeout(timer)
    if(current===d){pinned||=lock;return}
    const trigger=d.querySelector<HTMLElement>('summary')
    const panel=trigger?.nextElementSibling
    if(!trigger||!(panel instanceof HTMLElement)||!trigger.offsetWidth)return
    shut(false)
    const start=shell.isConnected&&origin===d?getComputedStyle(shell).clipPath:null
    const alpha=start?getComputedStyle(shell).opacity:'1'
    const resume=start?pose():null
    remove()
    const anchor=trigger.getBoundingClientRect()
    const radius=corners(trigger,anchor)
    const text=trigger.querySelector('span')||trigger
    const range=document.createRange()
    range.selectNodeContents(text)
    const ink=range.getClientRects()[0]||anchor
    const caret=trigger.querySelector('.df-caret,.dd-dots')?.getBoundingClientRect()
    // A generated ::after has no DOMRect. Derive its center from the actual
    // inline gap and width, rather than assuming fixed summary padding.
    const gap=parseFloat(getComputedStyle(trigger).columnGap)||0
    const cw=parseFloat(getComputedStyle(trigger,'::after').width)||0
    const arrowX=caret?.width?caret.left+caret.width/2:cw?ink.right+gap+cw/2:anchor.right-14
    current=d;pinned=lock
    origin=d
    d.open=true;d.classList.add('is-open')
    const life=new AbortController(),signal=life.signal
    const list=()=>Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')).filter(n=>n.offsetWidth)
    const topLayer='showPopover' in HTMLElement.prototype
    const anchored=anchor

    const label=()=>trigger.querySelector('span')?.textContent||trigger.textContent||''
    title.textContent=label()
    shell.classList.toggle('key-focus',trigger.matches(':focus-visible'))
    document.body.append(shell)
    if(topLayer)shell.showPopover()
    panel.classList.add('nk-fly')
    if(topLayer){panel.setAttribute('popover','manual');panel.showPopover()}
    trigger.setAttribute('aria-expanded','true')
    let frame=0,above=false,hot:HTMLElement|undefined
    function position(){
      frame=0
      if(!trigger!.isConnected||!trigger!.offsetWidth)return shut(false)
      const r=trigger!.getBoundingClientRect()
      if(r.bottom<0||r.top>innerHeight)return shut(false)
      const vp=window.visualViewport
      const top=vp?.offsetTop||0,bottom=top+(vp?.height||innerHeight)
      const left=vp?.offsetLeft||0,rightEdge=left+(vp?.width||innerWidth)
      const width=Math.min(rightEdge-left-16,Math.max(r.width,d.matches('.nk-language')?172:Math.min(322,Math.max(d.matches('.nk-navigation')?184:210,...list().map(el=>(el.textContent?.length||0)*8+45)))))
      const right=r.left+r.width/2>innerWidth/2
      const x=Math.max(left+8,Math.min(right?r.right-width:r.left,rightEdge-width-8))
      panelEl.style.setProperty('--sw',px(width))
      const h=panelEl.scrollHeight+2
      above=bottom-r.bottom<h+10&&r.top-top>bottom-r.bottom
      const height=Math.min(h,Math.max(36,(above?r.top-top:bottom-r.bottom)-8))
      const y=above?r.top-height:r.top
      panelEl.style.setProperty('--sx',px(x))
      panelEl.style.setProperty('--sy',px(above?y:r.bottom))
      panelEl.style.setProperty('--sh',px(height))
      Object.assign(shell.style,{left:px(x),top:px(y),width:px(width),height:px(height+r.height)})
      Object.assign(title.style,{height:px(r.height),top:px(above?height:0),textAlign:'left'})
      arrow.style.top=px((above?height:0)+r.height/2-9)
      shell.classList.toggle('above',above)

      if(hot)highlight(hot)
    }
    const panelEl=panel
    if(d.matches('.dd-file-menu')){
      const mod=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl+'
      for(const b of panel.querySelectorAll<HTMLButtonElement>('button[data-act],button[data-tr]')){
        const key:Record<string,string>={save:'S',undo:'Z',redo:'Y'}
        const id=b.dataset.act||b.dataset.tr||''
        if(Object.hasOwn(key,id))b.dataset.shortcut=mod+key[id]
      }
    }
    // Keep the command elements and their native dispatchers in the same tree.
    const exports=Array.from(panel.querySelectorAll<HTMLButtonElement>(':scope > button[data-act^="export-"]')).filter(el=>el.offsetWidth)
    const drill=document.createElement('button')
    drill.type='button'
    drill.className='nk-drill'
    const lang=document.documentElement.lang
    const caption=lang.startsWith('zh')?'导出':lang.startsWith('it')?'Esporta':'Export'
    const hidden=new Map<HTMLElement,boolean>()
    let labelFlight:Animation|undefined
    function level(deeper:boolean){
      panelEl.classList.add('nk-drilling')
      const from=(deeper?drill:title).getBoundingClientRect()
      labelFlight?.cancel()
      highlight()
      for(const [item,was] of hidden)item.hidden=was||(deeper?!exports.includes(item as HTMLButtonElement):exports.includes(item as HTMLButtonElement))
      drill.textContent=deeper?(lang.startsWith('zh')?'返回 ':lang.startsWith('it')?'Indietro ':'Back ')+label()+' / '+caption:caption
      drill.setAttribute('aria-expanded',String(deeper))
      title.textContent=deeper?caption:label()
      if(!shell.isConnected)return
      panelEl.style.removeProperty('--sh')
      position()
      if(moves()){
        flight?.cancel();stopParts()
        const target=deeper?title:drill
        for(const a of title.getAnimations())a.cancel()
        for(const a of drill.getAnimations())a.cancel()
        const rect=target.getBoundingClientRect()
        if(window.nkMotion!.enabled('shared')){
          // Use a separate top-layer caption so neither the glass clip nor
          // the menu's own scrolling rows can occlude its path.
          const label=document.createElement('b')
          label.className='nk-flight-caption'
          label.ariaHidden='true'
          label.textContent=caption
          label.setAttribute('popover','manual')
          const x=title.getBoundingClientRect().left
          const y=rect.top+(rect.height-28)/2
          Object.assign(label.style,{left:px(x-4),top:px(y)})
          document.body.append(label)
          if(topLayer)label.showPopover()
          const remove=()=>label.remove()
          const dy=from.top+(from.height-28)/2-y
          const timing={duration:window.nkMotion!.ms(212),easing:'cubic-bezier(.36,.1,.22,1)'}
          labelFlight=animate(label,[{transform:'translateY('+px(dy)+')'},{transform:'translateY(0)',offset:.91,opacity:1},{transform:'translateY(0)',opacity:0}],timing)
          labelFlight.id='nk-export-flight'
          labelFlight.finished.then(remove,remove)
          animate(target,[{opacity:0},{opacity:0,offset:.91},{opacity:1}],timing)
        }
        for(const row of list())if(row!==drill)animate(row,[{translate:deeper?'8px 0':'-8px 0',opacity:.25},{}],{duration:window.nkMotion!.ms(180),easing:curve})
      }
      drill.focus({preventScroll:true})
    }
    if(exports.length>1){
      for(const item of Array.from(panel.children))if(item instanceof HTMLElement)hidden.set(item,item.hidden)
      exports[0].before(drill)
      for(const item of exports)item.hidden=true
      drill.textContent=caption
      drill.setAttribute('aria-expanded','false')
      drill.onclick=()=>level(drill.getAttribute('aria-expanded')!=='true')
    }
    function schedule(){if(!frame)frame=requestAnimationFrame(position)}
    function highlight(item?:HTMLElement){
      if(item?.closest('.nk-project-langs'))item=undefined
      hot=item
      if(!item){mark.style.opacity='0';return}
      glide(mark,item,panelEl)
    }
    position()
    if(!current){
      life.abort();drill.remove()
      for(const [item,was] of hidden)item.hidden=was
      trigger.setAttribute('aria-expanded','false')
      panel.classList.remove('nk-fly','nk-drilling');panel.removeAttribute('popover');remove();return
    }
    const mask=(a:DOMRect,b:DOMRect)=>'inset('+[b.top-a.top,a.right-b.right,a.bottom-b.bottom,b.left-a.left].map(n=>px(Math.max(0,n))).join(' ')+' round '+radius+')'
    const full='inset(0px 0px 0px 0px round 17px)'
    const heading=title.getBoundingClientRect(),icon=arrow.getBoundingClientRect()
    const closed=[
      'translate('+(ink.left-heading.left)+'px,'+(ink.top+ink.height/2-heading.top-heading.height/2)+'px)',
      'translate('+(arrowX-icon.left-icon.width/2)+'px,'+(anchor.top+anchor.height/2-icon.top-icon.height/2)+'px) rotate(0deg)'
    ]
    const expanded=['none','rotate(180deg)']
    if(moves()){
      const timing={duration:window.nkMotion!.ms(220),easing:springOpen}
      moveParts(resume||closed,expanded,timing)
      const collapsed=mask(shell.getBoundingClientRect(),anchored)
      flight=animate(shell,[{clipPath:start&&start!=='none'?start:collapsed,opacity:alpha},{clipPath:full,opacity:1}],timing)
      animate(panel,[{clipPath:above?'inset(100% 0 0 0)':'inset(0 0 100% 0)',opacity:0},{clipPath:'inset(0 0 0 0)',opacity:1}],timing)
    }
    const resize=new ResizeObserver(schedule)
    resize.observe(trigger);resize.observe(panel)
    const content=new MutationObserver(schedule)
    content.observe(panel,{subtree:true,characterData:true,childList:true})
    window.addEventListener('resize',schedule,{signal})
    window.visualViewport?.addEventListener('resize',schedule,{signal})
    window.visualViewport?.addEventListener('scroll',schedule,{signal})
    document.addEventListener('scroll',schedule,{signal,capture:true,passive:true})
    function point(e:Event){
      if(!(e.target instanceof Element))return
      const item=e.target.closest<HTMLElement>('button:enabled,a[href]')||undefined
      if(item!==hot)highlight(item)
    }
    d.addEventListener('focusin',()=>shell.classList.toggle('key-focus',trigger.matches(':focus-visible')),{signal})
    panel.addEventListener('pointerover',point,{signal})
    panel.addEventListener('focusin',point,{signal})
    panel.addEventListener('pointerleave',()=>highlight(),{signal})
    dispose=reverse=>{
      const pr=reverse&&moves()?panel.getBoundingClientRect():null
      const ghost=pr&&pr.height>0?panel.cloneNode(true) as HTMLElement:null
      labelFlight?.cancel();life.abort();resize.disconnect();content.disconnect();cancelAnimationFrame(frame)
      mark.remove()
      for(const a of panel.getAnimations())a.cancel()
      drill.remove()
      for(const [item,was] of hidden)item.hidden=was
      if(topLayer)panel.removeAttribute('popover')
      panel.classList.remove('nk-fly','nk-drilling')
      trigger.setAttribute('aria-expanded','false')
      const a=shell.getBoundingClientRect(),b=trigger.getBoundingClientRect()
      const clip=getComputedStyle(shell).clipPath
      const opacity=getComputedStyle(shell).opacity
      flight?.cancel()
      if(!reverse||!moves()||!b.width)return remove()
      if(ghost&&pr){
        ghost.className='nk-morph-exit'
        ghost.inert=true;ghost.ariaHidden='true';ghost.removeAttribute('popover')
        ghost.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'))
        ghost.querySelector('.nk-glide')?.remove()
        Object.assign(ghost.style,{position:'absolute',left:'0',right:'0',top:px(pr.top-a.top),height:px(pr.height),
          display:'flex',flexDirection:'column',gap:'1px',padding:'5px 7px',boxSizing:'border-box',pointerEvents:'none',overflow:'hidden'})
        shell.prepend(ghost)
        animate(ghost,[{opacity:.92,transform:'none'},{opacity:0,transform:above?'translateY(6px)':'translateY(-6px)'}],{duration:window.nkMotion!.ms(115),easing:springClose,fill:'forwards'})
      }
      const timing={duration:window.nkMotion!.ms(170),easing:'linear',fill:'both' as const}
      moveParts(pose(),closed,{...timing,easing:springClose})
      returning=animate(trigger,[{opacity:0},{opacity:0,offset:.58},{opacity:1}],timing)
      const back=animate(shell,[{clipPath:clip==='none'?full:clip,opacity,easing:springClose},{opacity,offset:.58,easing:'ease-out'},{clipPath:mask(a,b),opacity:0}],timing)
      flight=back
      const done=()=>{if(flight===back)remove()}
      back.finished.then(done,done)
    }
  }
  document.addEventListener('toggle',e=>{
    const d=host(e.target)
    if(!d||d!==e.target)return
    if(d.open&&d!==current)open(d)
    else if(!d.open&&current===d)shut()
  },{capture:true,signal:scope})
  document.addEventListener('pointerdown',e=>{if(current&&host(e.target)!==current)shut()},{capture:true,signal:scope})
  document.addEventListener('click',e=>{
    const d=host(e.target)
    if(!d||!(e.target instanceof Element))return
    if(e.target.closest('.nk-drill'))return
    if(e.target.closest('.nk-project-langs button')){
      clearTimeout(timer)
      if(!moves())shut(false,true)
      else timer=window.setTimeout(()=>{if(current===d)shut(true,true)},210)
      return
    }
    if(e.target.closest('summary')){
      e.preventDefault()
      if(current===d&&pinned)shut()
      else open(d)
    }else if(current===d&&e.target.closest('button,a'))shut(!e.target.closest('[data-project-settings],[data-hdr-settings]'),d.matches('.nk-language'))
  },{capture:true,signal:scope})
  let dwell=0
  const stopDwell=()=>clearTimeout(dwell)
  scope.addEventListener('abort',stopDwell,{once:true})
  document.addEventListener('pointerdown',stopDwell,{signal:scope,capture:true})
  document.addEventListener('keydown',stopDwell,{signal:scope,capture:true})
  document.addEventListener('pointerover',e=>{
    const d=host(e.target)
    if(d===current)clearTimeout(timer)
    if(!d||current===d||e.pointerType!=='mouse'||innerWidth<=900||e.buttons)return
    if(!(e.target instanceof Element&&e.target.closest('summary')))return
    if(pinned&&current||!matchMedia('(hover:hover) and (pointer:fine)').matches)return
    if(d.matches('.dd-file-menu'))return open(d,false)
    stopDwell()
    dwell=window.setTimeout(()=>{
      if(!current&&d.isConnected&&d.querySelector('summary:hover')&&!document.querySelector('dialog[open],.modal-backdrop:not(:empty)'))open(d,false)
    },310)
  },{signal:scope})
  let priorX=0,priorY=0
  document.addEventListener('pointermove',e=>{priorX=e.clientX;priorY=e.clientY},{signal:scope,passive:true})
  document.addEventListener('pointerout',e=>{
    if(current&&!pinned&&host(e.target)===current&&host(e.relatedTarget)!==current){
      const rect=current.querySelector('.dd-file-pop,.nk-fly')?.getBoundingClientRect()
      const dx=e.clientX-priorX,dy=e.clientY-priorY
      const time=rect&&dy?((dy>0?rect.top:rect.bottom)-e.clientY)/dy:-1
      const x=e.clientX+time*dx
      const aiming=rect&&time>=0&&x>rect.left-12&&x<rect.right+12
      const other=e.relatedTarget instanceof Element&&e.relatedTarget.closest('button,summary')
      clearTimeout(timer)
      timer=window.setTimeout(()=>shut(),aiming?360:other?100:195)
    }
  },{signal:scope})
  document.addEventListener('focusin',e=>{
    // WebKit can focus the enclosing route between mousedown and click on a button.
    // Outside pointerdown already closes the menu. Keep this press alive until click.
    if(current&&e.target instanceof Node&&!current.contains(e.target)&&!e.target.contains(current))shut()
  },{signal:scope})
  document.addEventListener('keydown',e=>{
    const d=host(e.target)
    if(current&&['Escape','ArrowLeft'].includes(e.key)){
      const back=current.querySelector<HTMLButtonElement>('.nk-drill[aria-expanded=true]')
      if(back){e.preventDefault();e.stopPropagation();back.click();return}
    }
    if(e.key==='Escape'&&current){e.preventDefault();e.stopPropagation();shut(true,true);return}
    if(e.key==='ArrowRight'&&e.target instanceof Element&&e.target.matches('.nk-drill[aria-expanded=false]')){
      e.preventDefault();(e.target as HTMLElement).click();return
    }
    if(!d||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    open(d)
    const items=Array.from(d.querySelectorAll<HTMLElement>('button:enabled,a[href]')).filter(n=>n.offsetWidth)
    const i=items.indexOf(document.activeElement as HTMLElement)
    items[e.key==='Home'?0:e.key==='End'?items.length-1:e.key==='ArrowDown'?(i+1)%items.length:i<=0?items.length-1:i-1]?.focus()
  },{capture:true,signal:scope})
  const reset=()=>{shut(false);remove()}
  window.addEventListener('orientationchange',reset,{signal:scope})
  let width=innerWidth,height=innerHeight
  window.addEventListener('resize',e=>{
    if(!e.isTrusted||width===innerWidth&&height===innerHeight)return
    width=innerWidth;height=innerHeight
    if(!current)remove()
  },{signal:scope})
  window.addEventListener('blur',reset,{signal:scope})
  document.addEventListener('pointercancel',()=>{if(!pinned)reset()},{signal:scope})
  for(const name of ['pagehide','hashchange','nk:room-motion','nk:motion'])window.addEventListener(name,reset,{signal:scope})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()},{signal:scope})
  scope.addEventListener('abort',reset,{once:true})
}
