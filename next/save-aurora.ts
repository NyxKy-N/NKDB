import {readPreferences} from './motion-policy'
import {currentProfile} from './performance-profile'
import {saveAurora as classic,prepareAurora as prepareClassic,prepareRefraction,beginSaveGPU,primeAuroraMap as primeClassic} from './device-sync/aurora.js'
import {ownSweep,prepareWorkerScript} from './device-sync/aurora-pool.js'
import type {SaveTiming} from './save-controls'

type Origin={x:number,y:number,centered?:boolean}
// The 4.5 renderer already has 5.0's transparent surfaces, loss recovery
// and pooled worker. Keep the lightweight effect for constrained devices.
function usesAurora(){
  const choice=window.nkMotion?.read().saveEffect
  if(choice)return choice==='aurora'
  const root=document.documentElement
  return root.dataset.nkMotion==='full'&&!root.hasAttribute('data-nk-economy')
}

// The shell already has the lightweight refraction code. Start the
// compositor's filter pass alongside the editor download, before its
// first interactive frame. Only a confirmed write starts the save clock.
export function prepareEditorSurface(){
  if(!/^#\/tools\/(er|ra|noer|translater|projects|report)$/.test(location.hash)||
    document.body.dataset.route||!('chrome' in window)||navigator.hardwareConcurrency<=4||
    matchMedia('(pointer:coarse),(max-width:760px)').matches)return
  const p=readPreferences()
  if(p.mode!=='auto'||p.saveEffect||p.disabled.includes('decoration')||p.disabled.includes('hover')||
     !['auto','fast'].includes(currentProfile())||((navigator as Navigator&{deviceMemory?:number}).deviceMemory??8)<=4)return
  prepareRefraction(true)
  // After policy setup, compile the fixed shaders alongside the editor mount.
  // No project data or viewport-sized surface is needed until a real save.
  const hash=location.hash
  window.addEventListener('nk:editor-motion-ready',()=>{
    if(location.hash!==hash||!usesAurora()||!window.nkMotion?.enabled('decoration')||
      !window.nkMotion.enabled('hover')||document.documentElement.classList.contains('ws-contrast')||
      matchMedia('(prefers-reduced-transparency:reduce),(prefers-reduced-motion:reduce),(forced-colors:active)').matches)return
    if(Math.min(innerWidth,innerHeight)<600||!CSS.supports('backdrop-filter','url("#nk-wave-filter")'))return
    try{prepareWorkerScript(true)}catch{/* A normal save can still acquire its own worker. */}
  },{once:true})
}

export function prepareAurora(){
  // Only an explicit preference precompiles the full renderer on entry.
  const prefs=window.nkMotion?.read()
  if(!prefs||!usesAurora())return
  if(prefs.mode==='full'||prefs.saveEffect==='aurora')prepareClassic()
  else prepareRefraction()
}
export function prepareSaveFeedback(source:Origin){
  if(!usesAurora())return
  beginSaveGPU(source)
  primeClassic(source)
}

// A single local wavefront with a softer trailing ring. Both rings are
// painted once, then scaled together by one compositor animation. No page
// capture, document transform, idle work, per-frame JS or GPU worker.
export function saveAurora(source:Origin,timing:SaveTiming,button:HTMLElement){
  const m=window.nkMotion
  if(document.hidden||!m?.enabled('decoration')||!m.enabled('hover'))return
  if(usesAurora())return classic(source,timing)
  const route=m.signal()
  const media=matchMedia('(forced-colors:active),(prefers-reduced-motion:reduce),(prefers-reduced-transparency:reduce)')
  if(media.matches||route?.aborted||document.documentElement.classList.contains('ws-contrast')||
    document.querySelector('.nk-save-aurora'))return
  const duration=m.ms(940)
  if(!duration)return
  const layer=document.createElement('div')
  const bounds=source.centered&&button.isConnected?button.getBoundingClientRect():null
  const x=bounds?.width?bounds.left+bounds.width/2:source.x
  const y=bounds?.height?bounds.top+bounds.height/2:source.y
  layer.className='nk-save-aurora nk-save-echo'
  layer.dataset.backend='echo'
  layer.setAttribute('aria-hidden','true')
  layer.style.left=x+'px'
  layer.style.top=y+'px'
  const life=new AbortController()
  const {signal}=life
  // The travelling rim shares the same lifetime as the two local ripples.
  // Normalized path units keep its speed uniform along all four edges.
  const svg='http://www.w3.org/2000/svg'
  const rim=document.createElementNS(svg,'svg')
  const path=document.createElementNS(svg,'rect')
  rim.classList.add('nk-save-rim')
  rim.setAttribute('aria-hidden','true')
  path.setAttribute('x','3');path.setAttribute('y','3')
  path.setAttribute('width',String(Math.max(1,innerWidth-6)))
  path.setAttribute('height',String(Math.max(1,innerHeight-6)))
  path.setAttribute('rx','18');path.setAttribute('pathLength','100')
  rim.append(path)
  let wave:Animation|undefined,sweep:Animation|undefined
  function clear(){
    if(signal.aborted)return
    life.abort()
    const finished=wave?.playState==='finished'
    sweep?.cancel();rim.remove()
    wave?.cancel()
    layer.remove()
    Object.assign(timing,{released:performance.now(),finished})
  }
  try{
    ownSweep(clear,signal)
    route?.addEventListener('abort',clear,{once:true,signal})
    for(const type of ['pagehide','blur','resize','hashchange','nk:motion','nk:room-motion','nkdb:write-failed'])
      window.addEventListener(type,clear,{signal})
    document.addEventListener('visibilitychange',clear,{signal})
    media.addEventListener('change',clear,{signal})
    document.body.append(layer,rim)
    Object.assign(timing,{mounted:performance.now()})
    wave=layer.animate([
      {transform:'scale(.16)',opacity:.16,easing:'cubic-bezier(.18,.47,.49,.59)'},
      {transform:'scale(.55)',opacity:1,offset:.21,easing:'cubic-bezier(.22,.6,.35,1)'},
      {transform:'scale(1)',opacity:0}
    ],{id:'nk-save-echo',duration,fill:'both'})
    m.track(wave)
    sweep=m.track(path.animate([
      {strokeDashoffset:0,opacity:0},{opacity:.86,offset:.18},
      {opacity:.78,offset:.72},{strokeDashoffset:-50,opacity:0}
    ],{id:'nk-save-rim',duration,easing:'cubic-bezier(.22,.55,.42,1)'}))
    wave.finished.then(clear,clear)
  }catch{clear()}
}
