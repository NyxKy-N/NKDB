import {springOpen} from './container-motion'
import {showDialog,closeDialog} from './dialog-motion'
import {frame as shareFrame,shared,stopFrame} from './shared-frame'
import type {Translate} from './projects'
import {monitorLabel,openMonitor} from './runtime-monitor'
declare const WS:{t:Translate}
type Side='left'|'right'
type Position={x:number,y:number}
type Layout={left?:Position,right?:Position,swapped?:boolean}
type State={desktop:Record<string,number|boolean>,handles:(()=>void)[],storageKey:string}
const clamp=(n:number,max:number)=>Math.max(0,Math.min(max,n))
const icons={
  focus:'M9 4H5a1 1 0 0 0-1 1v4m11-5h4a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h4m11-5v4a1 1 0 0 1-1 1h-4M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  fullscreen:'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6M3 3l6 6m12 12-6-6',
  swap:'M3 8h17l-4-4m5 12H4l4 4',
  source:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M10 4v16',
  reset:'M4 10a8 8 0 1 1 1.1 7M4 4v6h6',
  performance:'M4 18a9 9 0 1 1 16 0M12 14l5-6M12 14a1 1 0 1 0 0 2 1 1 0 0 0 0-2',
  close:'M6 6l12 12M18 6 6 18'
}
function dockIcon(id:keyof typeof icons){
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  path.setAttribute('d',icons[id])
  svg.append(path)
  return svg
}
const stylesheet=`
/* Track sizes are local to the grid. Inheriting even a derived slot width
   invalidates every edit target and label during a window resize. */
@property --lbw{syntax:"<length>";inherits:false;initial-value:224px}
@property --rbw{syntax:"<length>";inherits:false;initial-value:356px}
@property --left-slot{syntax:"*";inherits:false;initial-value:0px}
@property --right-slot{syntax:"*";inherits:false;initial-value:0px}
.nk-grab,.nk-layout-open{display:none}
@media screen{
${typeof CSS!=='undefined'&&CSS.supports('container-type:inline-size')?'@container nk-viewport':'@media'} (min-width:1025px){
 .nk-dock{--left-slot:var(--lbw);--right-slot:var(--rbw);grid-template-columns:var(--left-slot) minmax(0,1fr) var(--right-slot)}
 html body .nk-dock.tool-body.lb-collapsed.rb-collapsed{column-gap:0!important}
 .nk-dock.tr-body{--left-slot:var(--tr-split,clamp(260px,28vw,356px));--right-slot:0px}
 .tr-tool .nk-dock.tr-body{grid-template-columns:var(--left-slot) minmax(0,1fr) var(--right-slot)}
 .nk-dock.nk-swapped{grid-template-columns:var(--right-slot) minmax(0,1fr) var(--left-slot)!important}
 .nk-dock.nk-float-left,.nk-dock.lb-collapsed{--left-slot:0px}
 .nk-dock.nk-float-right,.nk-dock.rb-collapsed{--right-slot:0px}
 .nk-dock>:is(.tool-left,.tool-right,.tool-canvas,.tr-src,.tr-editor-pane){grid-row:1}
 .nk-dock>:is(.tool-canvas,.tr-editor-pane){grid-column:2}
 .nk-dock>:is(.tool-left,.tr-src),.nk-dock.nk-swapped>.tool-right{grid-column:1}
 .nk-dock>.tool-right,.nk-dock.nk-swapped>:is(.tool-left,.tr-src){grid-column:3}
 .nk-dock.nk-swapped>.divider-left{grid-column:3;left:-5px;right:auto}
 .nk-dock.nk-swapped>.divider-right{grid-column:1;right:-5px;left:auto}
 .nk-swapped .side-toggles{flex-direction:row-reverse}
 .nk-dock.nk-float-left>.divider-left,.nk-dock.nk-float-right>.divider-right{display:none}
 .nk-dock .nk-grab{display:block;position:sticky;top:0;z-index:5;flex:none;margin-inline:auto;min-width:76px;width:55%;height:20px;touch-action:none;cursor:grab;background:var(--panel);border:none;border-radius:10px;padding:0}
 .nk-grab:after{content:'';display:block;margin:auto;width:38px;height:4px;border-radius:4px;background:var(--border-strong)}
 .nk-grab:is(:hover,:focus-visible):after{background:var(--accent)}
 .nk-dock>.nk-floating{grid-column:1/-1!important;position:absolute!important;left:var(--float-x)!important;top:var(--float-y)!important;right:auto!important;bottom:auto!important;z-index:16;max-height:calc(100% - 6px);height:min(580px,80%);box-shadow:0 6px 24px #0002;border:1px solid var(--border-strong);border-radius:var(--nk-card,20px);overflow-y:auto;overflow-x:hidden;box-sizing:border-box;background:var(--panel);margin:0;transition:none}
 .nk-dock>.nk-floating.tool-right>.tab-panel{min-width:0;max-width:100%;overflow-x:hidden}
 .nk-dock>.nk-floating:is(:focus-within,.nk-front){z-index:17}
 .nk-dock>.nk-floating.tool-left{--lbw:inherit;width:var(--lbw)}
 .nk-dock>.nk-floating.tool-right{--rbw:inherit;width:var(--rbw)}
 .nk-dock>.nk-floating.tr-src{width:var(--tr-split)}
 /* Keep minimap, badges and other canvas children below the floating
    inspector. Native popovers still have their independent top layer. */
 .nk-dock:is(.nk-float-left,.nk-float-right)>.tool-canvas{isolation:isolate}
 .nk-dock .nk-floating .nk-grab{cursor:move;background:transparent!important;box-shadow:none!important;border:none!important}
 .nk-dock .nk-floating .nk-grab::before{content:none!important}
 .nk-dock .nk-floating .nk-grab::after{border-radius:999px;corner-shape:round}
 .nk-dock>.nk-floating.nk-dragging{will-change:translate;transition:none!important;user-select:none;overflow-anchor:none}

 .nk-dock .nk-grab:active{cursor:grabbing}
 .nk-dock[data-target]::after{content:'';position:absolute;inset:0 auto 0 0;width:5%;background:var(--accent);opacity:.2;pointer-events:none;z-index:20}
 .nk-dock[data-target=right]::after{left:auto;right:0;transform-origin:right}
 @keyframes nk-dock-glow{from{transform:scaleX(.45);opacity:0}}
 html[data-nk-hover]:not([data-room-static]) .nk-dock[data-target]::after{animation:nk-dock-glow calc(190ms * var(--nk-rate,1)) ${springOpen};box-shadow:0 0 16px var(--accent)}
 .nk-dock[data-target=left]::after{transform-origin:left}
 .nk-dock.nk-focus>:is(.tool-left,.tool-right,.tr-src,.panel-divider),.nk-focus .side-toggles{display:none}
 /* Both the dock and the saved panel widths used to animate different
    properties. Interpolate the actual tracks, even when sides are swapped. */
 .nk-dock.tool-body:not(.lb-resizing),.nk-dock.tr-body:not(.lb-resizing){transition:none}
 .nk-dock:is(.lb-collapsed,.rb-collapsed)>:is(.tool-left,.tool-right,.tr-src):not(.nk-floating){width:auto;min-width:0}
 .nk-dock.lb-collapsed>.tr-src{overflow:hidden;padding:0;opacity:0;border:0}
 html:is([data-nk-motion=full],[data-nk-motion=balanced]) .nk-dock.nk-slide:not(.lb-resizing){
   transition:grid-template-columns calc(245ms * var(--nk-rate,1)) ${springOpen}
 }
 .nk-dock:not(.nk-slide)>:is(.tool-left,.tool-right,.tr-src){transition:none}
 .nk-dock.nk-slide>:is(.tool-left,.tool-right,.tr-src):not(.nk-floating){transition:opacity calc(195ms * var(--nk-rate,1)) ease}
 .nk-dock.nk-focus{--left-slot:0px;--right-slot:0px}
 .tool-bar .nk-layout-open{display:inline-flex}
 .tool:fullscreen{height:100dvh;background:var(--surface-2)}
}
}
`

const slides=new WeakMap<HTMLElement,number>()
export function slideDock(body:HTMLElement){
  clearTimeout(slides.get(body))
  const motion=window.nkMotion
  const animate=innerWidth>1024&&!!motion?.enabled('page')
  body.classList.toggle('nk-slide',animate)
  if(animate)slides.set(body,window.setTimeout(()=>{
    body.classList.remove('nk-slide')
    slides.delete(body)
  },Math.ceil(245/motion!.read().speed)+70))
}

export function mount(body:HTMLElement,{desktop,handles,storageKey}:State,apply:()=>void){
  if(!document.getElementById('nk-dock-style')){
    const style=document.createElement('style')
    style.id='nk-dock-style'
    style.textContent=stylesheet
    document.head.append(style)
  }
  const split=body.matches('.tr-body')
  const tool=body.closest<HTMLElement>('.tool')!
  const key=storageKey+':docking'
  const t=WS.t
  body.classList.add('nk-dock')
  let layout:Layout={},focus=false
  const sides:Side[]=split?['left']:['left','right']
  try{
    const raw=JSON.parse(localStorage.getItem(key)||'{}')
    layout.swapped=raw?.swapped===true
    for(const side of sides){
      const p=raw?.[side]
      if(Number.isFinite(p?.x)&&Number.isFinite(p?.y))layout[side]={x:p.x,y:p.y}
    }
  }catch{}
  function update(){
    try{localStorage.setItem(key,JSON.stringify(layout))}catch{}
    apply()
    window.dispatchEvent(new Event('resize'))
  }
  const open=document.createElement('button')
  open.type='button'
  open.className='btn btn--sm nk-layout-open'
  open.dataset.i18nSkip=''
  open.setAttribute('aria-haspopup','dialog')
  open.setAttribute('aria-expanded','false')
  tool.querySelector('.tool-bar')!.append(open)
  const menu=document.createElement('dialog')
  menu.className='nk-layout-menu ws-dialog'
  menu.onclick=e=>{
    if(e.target!==menu)return
    const r=menu.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog(menu)
  }
  menu.dataset.i18nSkip=''
  menu.onclose=()=>{if(!menu.open)open.setAttribute('aria-expanded','false')}
  body.append(menu)
  open.onclick=()=>{
    const header=document.createElement('div')
    header.className='nk-layout-header'
    const title=document.createElement('strong')
    title.textContent=t('Workspace layout','Layout di lavoro','工作区布局')
    const close=document.createElement('button')
    close.type='button'
    close.dataset.dock='close'
    close.setAttribute('aria-label',t('Close','Chiudi','关闭'))
    close.append(dockIcon('close'))
    close.onclick=()=>closeDialog(menu)
    header.append(title,close)
    menu.replaceChildren(header)
    const item=(id:Exclude<keyof typeof icons,'close'>,label:string,fn:()=>void)=>{
      const b=document.createElement('button')
      b.type='button'
      b.className='btn btn--sm'
      b.append(dockIcon(id),label)
      b.autofocus=id==='focus'
      b.dataset.dock=id
      const state:Record<string,boolean>={focus,swap:!!layout.swapped,source:!!desktop.left,fullscreen:!!document.fullscreenElement}
      if(id in state)b.setAttribute('aria-pressed',String(state[id]))
      b.onclick=()=>{closeDialog(menu);fn();update()}
      menu.append(b)
    }
    item('focus',focus?t('Leave focus mode','Esci dalla modalità concentrazione','退出专注模式'):t('Focus mode','Modalità concentrazione','专注模式'),()=>{focus=!focus})
    if(document.fullscreenEnabled)item('fullscreen',document.fullscreenElement?t('Exit full screen','Esci da schermo intero','退出全屏'):t('Full screen','Schermo intero','全屏'),()=>{
      const op=document.fullscreenElement?document.exitFullscreen():tool.requestFullscreen()
      op.catch(()=>{focus=true;apply()})
    })
    item('swap',t('Swap sides','Inverti lati','交换左右布局'),()=>{layout={swapped:!layout.swapped};focus=false})
    if(split)item('source',desktop.left?t('Show source','Mostra sorgente','显示源模型'):t('Hide source','Nascondi sorgente','隐藏源模型'),()=>{slideDock(body);desktop.left=!desktop.left;focus=false})
    item('reset',t('Reset workspace layout','Ripristina disposizione','重置工作区布局'),()=>{
      layout={};focus=false
      Object.assign(desktop,{left:false,right:false,leftWidth:0,rightWidth:0})
    })
    item('performance',monitorLabel(),()=>openMonitor(open))
    menu.setAttribute('aria-label',title.textContent)
    open.setAttribute('aria-expanded','true')
    menu.returnValue=''
    showDialog(menu,open.getBoundingClientRect())
  }
  handles.push(()=>{
    const compact=innerWidth<=1024
    if(compact&&menu.open)closeDialog(menu)
    body.classList.toggle('nk-focus',!compact&&focus)
    body.classList.toggle('nk-swapped',!compact&&!!layout.swapped)
    const label=focus&&!compact?t('Leave focus mode','Esci dalla modalità concentrazione','退出专注模式'):t('Panels','Pannelli','面板')
    if(open.textContent!==label)open.textContent=label
  })
  for(const side of sides){
    const panel=body.querySelector<HTMLElement>(split?'.tr-src':'.tool-'+side)!
    const grip=document.createElement('button')
    grip.type='button'
    grip.className='nk-grab'
    grip.dataset.i18nSkip=''
    panel.prepend(grip)
    // Absolutely positioned grid children start at the grid's content
    // edge. offsetLeft/Top include its padding and cannot be saved as insets.
    function limits(){
      const css=getComputedStyle(body),px=(v:string)=>parseFloat(v)||0
      return {x:body.clientWidth-px(css.paddingLeft)-px(css.paddingRight)-panel.offsetWidth,
        y:body.clientHeight-px(css.paddingTop)-px(css.paddingBottom)-panel.offsetHeight}
    }
    function place(p:Position){
      const max=limits()
      panel.style.setProperty('--float-x',clamp(p.x,max.x)+'px')
      panel.style.setProperty('--float-y',clamp(p.y,max.y)+'px')
    }
    const inset=(axis:string)=>parseFloat(panel.style.getPropertyValue('--float-'+axis))||0
    function sync(){
      if(drag?.moved)return
      const float=innerWidth>1024&&!desktop[side]?layout[side]:undefined
      const start=shared()&&panel.classList.contains('nk-floating')!==!!float?panel.getBoundingClientRect():null
      body.classList.toggle('nk-float-'+side,!!float)
      panel.classList.toggle('nk-floating',!!float)
      if(float)place(float)
      if(start)shareFrame(panel,start,'dock')
      const hint=t('Drag to either edge to dock. Click to float or dock.','Trascina su un bordo per ancorare. Clic per sganciare o ancorare.','拖到任一侧停靠，点击切换浮动和停靠。')
      if(grip.title!==hint){
        grip.title=hint
        grip.setAttribute('aria-label',hint)
      }
      const pressed=String(!!float)
      if(grip.getAttribute('aria-pressed')!==pressed)grip.setAttribute('aria-pressed',pressed)
    }
    handles.push(sync)
    let drag:{id:number,x:number,y:number,left:number,top:number,box:DOMRect,
      max:Position,position:Position,moved:boolean}|undefined
    let frame=0
    let suppress=false
    panel.addEventListener('pointerdown',()=>{
      for(const sibling of body.querySelectorAll('.nk-front'))sibling.classList.remove('nk-front')
      panel.classList.add('nk-front')
    })
    let session:AbortController|undefined
    grip.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return
      if(drag)finish(drag.id,false)
      const box=body.getBoundingClientRect(),r=panel.getBoundingClientRect()
      suppress=false
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,box,
        max:{x:0,y:0},position:{x:0,y:0},moved:false}
      session=new AbortController()
      const opts={capture:true,signal:session.signal}
      const id=e.pointerId
      const cancel=()=>finish(id,false)
      window.addEventListener('pointermove',move,opts)
      window.addEventListener('pointerup',ev=>finish(ev.pointerId,true),opts)
      window.addEventListener('pointercancel',ev=>finish(ev.pointerId,false),opts)
      window.addEventListener('blur',cancel,{signal:session.signal})
      window.addEventListener('pagehide',cancel,opts)
      window.addEventListener('resize',ev=>{if(ev.isTrusted)cancel()},opts)
      window.addEventListener('hashchange',cancel,opts)
      try{grip.setPointerCapture(id)}catch{/* Window listeners retain the drag. */}
    }
    function move(e:PointerEvent){
      if(!drag||drag.id!==e.pointerId)return
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y
      if(!drag.moved&&Math.hypot(dx,dy)<6)return
      if(!drag.moved){
        drag.moved=true
        stopFrame(panel)
        panel.classList.add('nk-floating','nk-dragging')
        body.classList.add('nk-float-'+side)
        panel.style.setProperty('--float-x','0px')
        panel.style.setProperty('--float-y','0px')
        const origin=panel.getBoundingClientRect()
        drag.left-=origin.left
        drag.top-=origin.top
        drag.max=limits()
      }
      const x=e.clientX-drag.box.left
      const edge=x<drag.box.width*.05?'left':x>drag.box.width*.95?'right':''
      if(edge!==body.dataset.target){
        if(edge)body.dataset.target=edge
        else delete body.dataset.target
      }
      drag.position={x:clamp(drag.left+dx,drag.max.x),y:clamp(drag.top+dy,drag.max.y)}
      if(!frame)frame=requestAnimationFrame(()=>{
        frame=0
        if(drag)panel.style.translate=drag.position.x+'px '+drag.position.y+'px'
      })
    }
    function finish(id:number,commit:boolean){
      if(!drag||drag.id!==id)return
      session?.abort()
      session=undefined
      if(grip.hasPointerCapture(id))grip.releasePointerCapture(id)
      const d=drag
      drag=undefined
      cancelAnimationFrame(frame)
      frame=0
      if(d.moved){
        panel.style.removeProperty('translate')
        panel.classList.remove('nk-dragging')
        place(d.position)
      }
      suppress=d.moved
      if(commit&&d.moved){
        if(body.dataset.target){
          delete layout[side]
          layout.swapped=side!==body.dataset.target
        }else layout[side]=d.position
      }
      delete body.dataset.target
      if(d.moved)update()
    }
    grip.onlostpointercapture=e=>{if(!e.buttons)finish(e.pointerId,true)}
    grip.onclick=e=>{
      if(suppress&&e.detail)return
      if(layout[side])delete layout[side]
      else layout[side]={x:(side==='left')!==!!layout.swapped?46:body.clientWidth-panel.offsetWidth-46,y:48}
      update()
    }
    grip.onkeydown=e=>{
      if(!layout[side]||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'].includes(e.key))return
      e.preventDefault();e.stopPropagation()
      if(e.key==='Escape')delete layout[side]
      else{
        const step=e.shiftKey?32:8
        layout[side]={x:inset('x')+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),
          y:inset('y')+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)}
      }
      update()
    }
  }
}
