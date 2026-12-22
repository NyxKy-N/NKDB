import {springOpen} from './container-motion'
import {allows} from './surface-effect'
import css from './project-feedback.css?inline'
const active=()=>allows('layout')
// The workspace and the motion shell may be built as separate entries.
declare global { interface Window {nkProjectAnimations?:Set<Animation>} }
const running=window.nkProjectAnimations??=new Set<Animation>()
function animate(el:HTMLElement,frames:Keyframe[],ms:number,done?:()=>void){
  if(!active()||!el.isConnected){done?.();return}
  const a=window.nkMotion!.track(el.animate(frames,{duration:window.nkMotion!.ms(ms),easing:springOpen}))
  running.add(a)
  const finish=()=>{running.delete(a);done?.()}
  a.finished.then(finish,finish)
}
export function bindProjectFeedback(signal:AbortSignal){
  const style=document.createElement('style')
  style.textContent=css
  document.head.append(style)
  const cancel=()=>{for(const a of running)a.cancel()}
  for(const name of ['nk:room-motion','nk:motion','nk:performance','hashchange','pagehide'])
    window.addEventListener(name,cancel,{signal})
  document.addEventListener('visibilitychange',cancel,{signal})
  signal.addEventListener('abort',()=>{cancel();style.remove()},{once:true})
}

function card(grid:HTMLElement,pid:string){
  return Array.from(grid.querySelectorAll<HTMLElement>('[data-card]')).find(el=>el.dataset.card===pid)
}
// A transient preview never duplicates form controls, hooks, ids or saved data.
export function receipt(grid:HTMLElement,pid:string,target:HTMLElement|null,restore=false){
  if(!active()||!target)return
  const el=card(grid,pid)
  if(!el)return
  const a=el.getBoundingClientRect(),b=target.getBoundingClientRect()
  if(!a.width||!b.width)return
  if(restore){
    animate(el,[{boxShadow:'0 0 0 3px var(--accent)'},{}],770)
    window.nkMotion?.move(el,b.x-a.x,b.y-a.y)
    return
  }
  const ghost=document.createElement('div')
  ghost.className='nk-transfer'
  ghost.ariaHidden='true'
  ghost.textContent=el.querySelector('h2')?.textContent||''
  Object.assign(ghost.style,{left:a.left+'px',top:a.top+'px',width:a.width+'px',height:Math.min(120,a.height)+'px'})
  document.body.append(ghost)
  const dx=b.left+b.width/2-a.left-a.width/2,dy=b.top+b.height/2-a.top-Math.min(120,a.height)/2
  animate(ghost,[{transform:'scale(.94)'},{transform:'translate('+dx+'px,'+dy+'px) scale(.12)',opacity:0}],335,()=>ghost.remove())
}
export function folderDrops(grid:HTMLElement,signal:AbortSignal,move:(pid:string,dest:string,target:HTMLElement)=>void){
  let source:HTMLElement|undefined,over:HTMLElement|undefined
  const clear=()=>{over?.classList.remove('nk-drop');over=undefined}
  const reset=()=>{clear();source?.classList.remove('nk-drag');source=undefined}
  const target=(e:DragEvent)=>e.target instanceof Element?e.target.closest<HTMLElement>('[data-folder-target]'):null
  grid.addEventListener('dragstart',e=>{
    if(!e.dataTransfer||!(e.target instanceof Element)||!e.target.matches('.ws-preview[draggable=true]'))return
    source=e.target.closest<HTMLElement>('[data-card]')||undefined
    if(!source)return
    e.dataTransfer.effectAllowed='move'
    e.dataTransfer.setData('application/x-nkdb-folder','move')
    source.classList.add('nk-drag')
  },{signal})
  grid.addEventListener('dragover',e=>{
    if(!source)return
    const to=target(e)
    if(to!==over)clear()
    if(!to||!to.dataset.folderTarget||source.querySelector<HTMLElement>('[data-folder-target]')?.dataset.folderTarget===to.dataset.folderTarget){
      if(e.dataTransfer)e.dataTransfer.dropEffect='none'
      return
    }
    e.preventDefault()
    if(e.dataTransfer)e.dataTransfer.dropEffect='move'
    over=to;to.classList.add('nk-drop')
  },{signal})
  grid.addEventListener('dragleave',e=>{if(over&&!over.contains(e.relatedTarget as Node|null))clear()},{signal})
  grid.addEventListener('dragend',reset,{signal})
  signal.addEventListener('abort',reset,{once:true})
  grid.addEventListener('drop',e=>{
    if(!source)return
    e.preventDefault();e.stopPropagation()
    const to=over,pid=source.dataset.card
    reset()
    if(pid&&to&&to===target(e)&&to.dataset.folderTarget)move(pid,to.dataset.folderTarget,to)
  },{signal})
}
