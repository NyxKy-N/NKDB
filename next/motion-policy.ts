import {currentProfile,economical} from './performance-profile'
import {categories,modes,motionKey,speeds,type Category,type Preferences} from './motion-api'
const legacy='designerdb:v1:motion'
export function preferences(value:unknown):Preferences{
  const p=value as Partial<Preferences>|null
  return {mode:p?.mode&&modes.includes(p.mode)?p.mode:'auto',speed:p?.speed&&speeds.includes(p.speed)?p.speed:1,
    ...(p?.saveEffect==='aurora'||p?.saveEffect==='echo'?{saveEffect:p.saveEffect}:{}),
    disabled:categories.filter(k=>Array.isArray(p?.disabled)&&p.disabled.includes(k))}
}
export function readPreferences(){
  try{
    const pref=localStorage.getItem(motionKey)
    if(pref)return preferences(JSON.parse(pref))
    if(localStorage.getItem(legacy)==='off')return preferences({mode:'off'})
  }catch{/* Blocked storage or invalid settings should not block a tool. */}
  return preferences(null)
}

export function policy(cancel:()=>void){
  const root=document.documentElement
  const reduce=matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)')
  const forced=matchMedia('(forced-colors:active)')
  const small=matchMedia('(pointer:coarse), (max-width:760px)')
  let config=readPreferences(),mounted=false,weight=0,pressure=false
  let old:string|undefined
  let effective='off',lastRate=0
  let profile=currentProfile()
  const refresh=()=>{profile=currentProfile();apply()}
  const weak=navigator.hardwareConcurrency<=4||((navigator as Navigator&{deviceMemory?:number}).deviceMemory??8)<=4
  function apply(){
    if(!mounted)return
    const auto=economical(profile)||weight>=2500?'reduced':pressure||weight>=500||profile==='balanced'||small.matches||weak&&profile!=='fast'?'balanced':'full'
    const mode=root.dataset.roomStatic==='1'||config.mode==='off'?'off':reduce.matches?'reduced':config.mode==='auto'?auto:config.mode
    if(mode!==effective)cancel()
    effective=mode
    // Scene counts change during editing. Avoid invalidating the entire tree
    // when the effective motion budget is unchanged.
    if(root.dataset.motion!==mode)root.dataset.motion=mode
    if(root.dataset.nkMotion!==mode)root.dataset.nkMotion=mode
    const rate=(mode==='balanced'?.8:1)/config.speed
    if(lastRate!==rate){
      lastRate=rate
      root.style.setProperty('--nk-rate',String(rate))
    }
    root.toggleAttribute('data-nk-economy',weak||pressure||weight>=2500||economical(profile))
    root.toggleAttribute('data-nk-fold',enabled('page'))
    root.toggleAttribute('data-nk-menu-motion',!root.hasAttribute('data-nk-economy')&&
      (mode==='full'||mode==='balanced')&&!config.disabled.includes('dialog')&&!config.disabled.includes('shared'))
    root.toggleAttribute('data-nk-hover',mode!=='off'&&mode!=='reduced'&&!config.disabled.includes('hover'))
    root.toggleAttribute('data-nk-details',mode==='full'&&(weight<1000||config.mode==='full')&&!config.disabled.includes('decoration'))
  }
  function enabled(feature:Category){
    if(root.dataset.roomStatic==='1'||forced.matches||!mounted||document.hidden||effective==='off'||config.disabled.includes(feature))return false
    if(effective==='reduced')return ['toast','dialog','collaboration'].includes(feature)
    if((effective==='balanced'||(weight>=1000&&config.mode!=='full'))&&feature==='decoration')return false
    if(weight>=2500&&['layout','nodes','edges','camera'].includes(feature))return false
    if(config.mode==='auto'&&weight>=1000&&['layout','edges'].includes(feature))return false
    return true
  }
  // Back off immediately, but only restore detail after a quiet interval
  // followed by consecutive healthy frames. Never run a permanent rAF loop.
  let timer=0,probe=0
  function stopProbe(){
    clearTimeout(timer)
    cancelAnimationFrame(probe)
    timer=probe=0
  }
  function probeLater(){
    stopProbe()
    if(root.dataset.roomStatic==='1'||forced.matches||!mounted||document.hidden||!pressure||config.mode!=='auto')return
    timer=window.setTimeout(()=>{
      let previous=0,frames=0
      const sample=(now:number)=>{
        if(document.hidden||!mounted||!pressure)return
        if(previous&&now-previous>34){probeLater();return}
        previous=now
        if(++frames<24){probe=requestAnimationFrame(sample);return}
        pressure=false
        apply()
      }
      probe=requestAnimationFrame(sample)
    },3000)
  }
  function sync(e:StorageEvent){
    if(e.key===motionKey||e.key===legacy||e.key===null){
      config=readPreferences()
      pressure=false
      stopProbe()
      cancel()
      apply()
      window.dispatchEvent(new Event('nk:motion'))
    }
    if(e.key==='nkdb.performance.v1'||e.key===null)refresh()
  }
  function roomChanged(){
    stopProbe()
    pressure=false
    apply()
  }
  function mount(){
    if(mounted)return
    old=root.dataset.motion
    mounted=true
    profile=currentProfile()
    window.addEventListener('nk:room-motion',roomChanged)
    window.addEventListener('nk:performance',refresh)
    window.addEventListener('storage',sync)
    document.addEventListener('visibilitychange',probeLater)
    config=readPreferences()
    reduce.addEventListener('change',apply)
    small.addEventListener('change',apply)
    apply()
  }
  function unmount(){
    if(!mounted)return
    mounted=false
    pressure=false
    stopProbe()
    window.removeEventListener('storage',sync)
    document.removeEventListener('visibilitychange',probeLater)
    window.removeEventListener('nk:room-motion',roomChanged)
    window.removeEventListener('nk:performance',refresh)
    reduce.removeEventListener('change',apply)
    small.removeEventListener('change',apply)
    root.removeAttribute('data-nk-menu-motion')
    delete root.dataset.nkMotion
    if(old===undefined)delete root.dataset.motion
    else root.dataset.motion=old
    root.removeAttribute('data-nk-fold')
    root.removeAttribute('data-nk-hover')
    root.removeAttribute('data-nk-details')
    lastRate=0
    root.style.removeProperty('--nk-rate')
    effective='off'
  }
  return {enabled,mount,unmount,read:()=>({...config,disabled:[...config.disabled]}),
    ms:(ms:number)=>effective==='off'?0:Math.round((effective==='reduced'?Math.min(ms,95):effective==='balanced'?ms*.8:ms)/config.speed),
    scene(n:number,fields=0,edges=0){
      const size=Math.max(n,Math.ceil(fields/5),Math.ceil(edges/2))
      if(size!==weight){
        // Only these boundaries change CSS detail or animation budgets.
        const band=(n:number)=>n>=2500?3:n>=1000?2:n>=500?1:0
        const changed=band(size)!==band(weight)
        weight=size
        if(changed&&root.dataset.roomStatic!=='1')apply()
      }
    },
    slow(){if(mounted&&root.dataset.roomStatic!=='1'&&config.mode==='auto'){if(!pressure){pressure=true;apply()}probeLater()}},
    reset(keepScene=false){
      stopProbe()
      if(!keepScene)weight=0
      pressure=false
      apply()
    },
    configure(pref:Preferences){
      cancel()
      stopProbe()
      pressure=false
      config=preferences(pref)
      try{localStorage.setItem(motionKey,JSON.stringify(config))}catch{/* Session only. */}
      apply()
      window.dispatchEvent(new Event('nk:motion'))
    }
  }
}
