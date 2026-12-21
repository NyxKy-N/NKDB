import type {Category} from './motion-api'

type Effects={
  enabled:(name:Category)=>boolean
  play:(el:HTMLElement,frames:Keyframe[],time:number,easing?:string)=>void
  cancel:(el:HTMLElement)=>void
}

// A single, decorative underline follows the focused action within each group.
// It never moves the target, changes scroll offsets, or intercepts a pointer.
export function desktopMotion(view:HTMLElement,signal:AbortSignal,{enabled,play,cancel}:Effects){
  const precise=matchMedia('(hover:hover) and (pointer:fine) and (min-width:1025px)')
  const controls='.tool-bar > button,.tool-bar > details > summary,.ws-shell > aside a,.nk-project-actions button,.tabbar button,.tr-out-tabs button,.app-header .ddq'
  const canPlay=()=>precise.matches&&enabled('hover')&&enabled('decoration')
  let last:HTMLElement|undefined,frame=0,reveal=0
  const mark=document.createElement('span')
  mark.className='nk-action-mark'
  mark.ariaHidden='true'
  function clear(){
    cancelAnimationFrame(frame)
    last=undefined
    cancel(mark)
    mark.remove()
  }
  function focus(target:EventTarget|null){
    const button=target instanceof Element?target.closest<HTMLElement>(controls):null
    if(!button||button.matches(':disabled')||!canPlay())return clear()
    if(last===button)return
    cancelAnimationFrame(frame)
    last=button
    frame=requestAnimationFrame(()=>{
      if(!button.isConnected||!canPlay())return clear()
      const next=button.getBoundingClientRect()
      if(!next.width||!next.height)return clear()
      const prev=mark.isConnected?mark.getBoundingClientRect():null
      const w=Math.min(46,next.width*.56),x=next.x+(next.width-w)/2,y=next.bottom-3
      Object.assign(mark.style,{left:x+'px',top:y+'px',width:w+'px'})
      if(!mark.isConnected)document.body.append(mark)
      const nearby=prev&&Math.hypot(prev.y-y,prev.x-x)<210
      play(mark,nearby?[{translate:(prev.x+prev.width/2-x-w/2)+'px '+(prev.y-y)+'px',scale:prev.width/w+' 1'},{}]:
        [{opacity:0,scale:'.35 1'},{}],nearby?220:155)
    })
  }
  function show(e:Event){focus(e.target)}
  function leave(e:PointerEvent){
    if(last?.contains(e.target as Node)&&!(e.relatedTarget instanceof Node&&last.contains(e.relatedTarget)))focus(e.relatedTarget)
  }
  for(const name of ['pointerover','focusin'])document.addEventListener(name,show,{signal})
  document.addEventListener('pointerout',leave,{signal})
  document.addEventListener('focusout',clear,{signal})
  document.addEventListener('scroll',clear,{capture:true,passive:true,signal})
  document.addEventListener('visibilitychange',clear,{signal})
  window.addEventListener('resize',clear,{signal})
  window.addEventListener('blur',clear,{signal})
  for(const name of ['nk:room-motion','nk:motion','nk:performance','hashchange','pagehide'])window.addEventListener(name,clear,{signal})
  precise.addEventListener('change',clear,{signal})
  signal.addEventListener('abort',clear,{once:true})

  function cancelReveal(){cancelAnimationFrame(reveal);reveal=0}
  for(const event of ['nk:room-motion','nk:performance','nk:motion','pagehide','hashchange','blur'])
    window.addEventListener(event,cancelReveal,{signal})
  signal.addEventListener('abort',cancelReveal,{once:true})
  // Once a panel is visible, reveal only its small heading and current group.
  view.addEventListener('click',e=>{
    if(!canPlay()||!enabled('page')||!(e.target instanceof Element))return
    const handle=e.target.closest<HTMLElement>('.st-right,.st-left,.tabbar [data-tab],.tr-out-tab,.m-acc-head')
    if(!handle)return
    cancelAnimationFrame(reveal)
    reveal=requestAnimationFrame(()=>{
      if(signal.aborted||!handle.isConnected||document.hidden||!canPlay()||!enabled('page'))return
      const panel=handle.matches('.m-acc-head')?handle.nextElementSibling:
        handle.matches('.tr-out-tab')?view.querySelector('.tr-out-wrap .tr-out-schema:not(.hidden),.tr-out-wrap .tr-out-sql:not(.hidden)'):
        handle.matches('.st-left')?view.querySelector('.tool-left .panel-title'):
        view.querySelector('.tool-right .tab-panel:not(.hidden) .insp-section')
      if(panel instanceof HTMLElement&&panel.offsetWidth)play(panel,[{opacity:.55,translate:'0 4px'},{}],185)
    })
  },{signal,capture:true})
}
