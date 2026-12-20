import type {Translate} from './projects'
import {monitorLabel,openMonitor} from './runtime-monitor'
declare const WS:{t:Translate}
type Side='left'|'right'
type Position={x:number,y:number}
type Layout={left?:Position,right?:Position,swapped?:boolean}
type State={desktop:Record<string,number|boolean>,handles:(()=>void)[],storageKey:string}
const clamp=(n:number,max:number)=>Math.max(0,Math.min(max,n))
const stylesheet=`
.nk-grab,.nk-layout-open{display:none}
@media screen and (min-width:1025px){
 .nk-dock{--left-slot:var(--lbw);--right-slot:var(--rbw);grid-template-columns:var(--left-slot) minmax(0,1fr) var(--right-slot)}
 .nk-dock.tr-body{--left-slot:var(--tr-split,42%);--right-slot:0px}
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
 .nk-swapped .side-toggle{transform:rotate(180deg)}
 .nk-dock.nk-float-left>.divider-left,.nk-dock.nk-float-right>.divider-right{display:none}
 .nk-dock .nk-grab{display:block;position:sticky;top:0;z-index:5;flex:none;margin-inline:auto;min-width:76px;width:55%;height:20px;touch-action:none;cursor:grab;background:var(--panel);border:none;border-radius:10px;padding:0}
 .nk-grab:after{content:'';display:block;margin:auto;width:38px;height:4px;border-radius:4px;background:var(--border-strong)}
 .nk-grab:is(:hover,:focus-visible):after{background:var(--accent)}
 .nk-dock>.nk-floating{grid-column:1/-1!important;position:absolute!important;left:var(--float-x)!important;top:var(--float-y)!important;right:auto!important;bottom:auto!important;z-index:16;max-height:calc(100% - var(--float-y) - 6px);height:min(580px,80%);box-shadow:0 6px 24px #0002;border:1px solid var(--border-strong);border-radius:14px;overflow:auto;background:var(--panel);margin:0;transition:none}
 .nk-dock>.nk-floating:is(:focus-within,.nk-front){z-index:17}
 .nk-dock>.nk-floating.tool-left{width:var(--lbw)}
 .nk-dock>.nk-floating.tool-right{width:var(--rbw)}
 .nk-dock>.nk-floating.tr-src{width:var(--tr-split)}
 .nk-dock .nk-floating .nk-grab{cursor:move}
 .nk-dock .nk-grab:active{cursor:grabbing}
 .nk-dock[data-target]::after{content:'';position:absolute;inset:0 auto 0 0;width:5%;background:var(--accent);opacity:.2;pointer-events:none;z-index:20}
 .nk-dock[data-target=right]::after{left:auto;right:0}
 .nk-dock.nk-focus>:is(.tool-left,.tool-right,.tr-src,.panel-divider),.nk-focus .side-toggles{display:none}
 /* Both the dock and the saved panel widths used to animate different
    properties. Interpolate the actual tracks, even when sides are swapped. */
 .nk-dock.tool-body:not(.lb-resizing),.nk-dock.tr-body:not(.lb-resizing){transition:none}
 .nk-dock:is(.lb-collapsed,.rb-collapsed)>:is(.tool-left,.tool-right,.tr-src):not(.nk-floating){width:auto;min-width:0}
 .nk-dock.lb-collapsed>.tr-src{overflow:hidden;padding:0;opacity:0;border:0}
 html:is([data-nk-motion=full],[data-nk-motion=balanced]) .nk-dock.nk-slide:not(.lb-resizing){
   transition:grid-template-columns calc(245ms * var(--nk-rate,1)) cubic-bezier(.22,.74,.24,1)
 }
 .nk-dock:not(.nk-slide)>:is(.tool-left,.tool-right,.tr-src){transition:none}
 .nk-dock.nk-slide>:is(.tool-left,.tool-right,.tr-src):not(.nk-floating){transition:opacity calc(195ms * var(--nk-rate,1)) ease}
 .nk-dock.nk-focus{--left-slot:0px;--right-slot:0px}
 .tool-bar .nk-layout-open{display:inline-flex}
 .tool:fullscreen{height:100vh;background:var(--surface-2)}
}
.nk-layout-menu{background:var(--panel);border:1px solid var(--border);color:var(--ink);border-radius:14px;padding:14px;max-width:90vw}
.nk-layout-menu::backdrop{background:#0003}
.nk-layout-menu button{display:block;width:100%;margin:5px 0}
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
  tool.querySelector('.tool-bar')!.append(open)
  const menu=document.createElement('dialog')
  menu.className='nk-layout-menu'
  menu.dataset.i18nSkip=''
  body.append(menu)
  open.onclick=()=>{
    menu.replaceChildren()
    const item=(id:string,label:string,fn:()=>void)=>{
      const b=document.createElement('button')
      b.type='button'
      b.className='btn btn--sm'
      b.textContent=label
      b.dataset.dock=id
      b.onclick=()=>{menu.close();fn();update()}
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
    item('close',t('Close','Chiudi','关闭'),()=>{})
    menu.setAttribute('aria-label',open.textContent!)
    menu.showModal()
  }
  handles.push(()=>{
    const compact=innerWidth<=1024
    if(compact&&menu.open)menu.close()
    body.classList.toggle('nk-focus',!compact&&focus)
    body.classList.toggle('nk-swapped',!compact&&!!layout.swapped)
    open.textContent=focus&&!compact?t('Leave focus mode','Esci dalla modalità concentrazione','退出专注模式'):t('Panels','Pannelli','面板')
  })
  for(const side of sides){
    const panel=body.querySelector<HTMLElement>(split?'.tr-src':'.tool-'+side)!
    const grip=document.createElement('button')
    grip.type='button'
    grip.className='nk-grab'
    grip.dataset.i18nSkip=''
    panel.prepend(grip)
    const place=(p:Position,width:number)=>{
      panel.style.setProperty('--float-x',clamp(p.x,body.clientWidth-width)+'px')
      panel.style.setProperty('--float-y',clamp(p.y,body.clientHeight-158)+'px')
    }
    const width=()=>Number(body.querySelector('.divider-'+side)?.getAttribute('aria-valuenow'))||300
    function sync(){
      const float=innerWidth>1024&&!desktop[side]?layout[side]:undefined
      body.classList.toggle('nk-float-'+side,!!float)
      panel.classList.toggle('nk-floating',!!float)
      if(float)place(float,width())
      const hint=t('Drag to either edge to dock. Click to float or dock.','Trascina su un bordo per ancorare. Clic per sganciare o ancorare.','拖到任一侧停靠，点击切换浮动和停靠。')
      grip.title=hint
      grip.setAttribute('aria-label',hint)
      grip.setAttribute('aria-pressed',String(!!float))
    }
    handles.push(sync)
    let drag:{id:number,x:number,y:number,left:number,top:number,w:number,moved:boolean}|undefined
    let suppress=false
    panel.addEventListener('pointerdown',()=>{
      for(const sibling of body.querySelectorAll('.nk-front'))sibling.classList.remove('nk-front')
      panel.classList.add('nk-front')
    })
    grip.onpointerdown=e=>{
      if(drag||e.button!==0)return
      const box=body.getBoundingClientRect(),r=panel.getBoundingClientRect()
      suppress=false
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left-box.left,top:r.top-box.top,w:r.width,moved:false}
      grip.setPointerCapture(e.pointerId)
    }
    grip.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId)return
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y
      if(!drag.moved&&Math.hypot(dx,dy)<6)return
      drag.moved=true
      panel.classList.add('nk-floating')
      body.classList.add('nk-float-'+side)
      const box=body.getBoundingClientRect()
      const x=e.clientX-box.left
      if(x<box.width*.05)body.dataset.target='left'
      else if(x>box.width*.95)body.dataset.target='right'
      else delete body.dataset.target
      place({x:drag.left+dx,y:drag.top+dy},drag.w)
    }
    function finish(e:PointerEvent,commit:boolean){
      if(!drag||drag.id!==e.pointerId)return
      const d=drag
      drag=undefined
      suppress=d.moved
      if(commit&&d.moved){
        if(body.dataset.target){
          delete layout[side]
          layout.swapped=side!==body.dataset.target
        }else layout[side]={x:panel.offsetLeft,y:panel.offsetTop}
      }
      delete body.dataset.target
      if(d.moved)update()
    }
    grip.onpointerup=e=>finish(e,true)
    grip.onlostpointercapture=grip.onpointercancel=e=>finish(e,false)
    grip.onclick=e=>{
      if(suppress&&e.detail)return
      if(layout[side])delete layout[side]
      else layout[side]={x:(side==='left')!==!!layout.swapped?46:body.clientWidth-width()-46,y:48}
      update()
    }
    grip.onkeydown=e=>{
      if(!layout[side]||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'].includes(e.key))return
      e.preventDefault();e.stopPropagation()
      if(e.key==='Escape')delete layout[side]
      else{
        const step=e.shiftKey?32:8
        layout[side]={x:panel.offsetLeft+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),
          y:panel.offsetTop+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)}
      }
      update()
    }
  }
}
