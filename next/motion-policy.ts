import {currentProfile,economical} from './performance-profile'
import {categories,modes,motionKey,speeds,type Category,type Preferences} from './motion-api'
const legacy='designerdb:v1:motion'
export function preferences(value:unknown):Preferences{
  const p=value as Partial<Preferences>|null
  return {mode:p?.mode&&modes.includes(p.mode)?p.mode:'auto',speed:p?.speed&&speeds.includes(p.speed)?p.speed:1,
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
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  const small=matchMedia('(pointer:coarse), (max-width:760px)')
  let config=readPreferences(),mounted=false,weight=0,pressure=false
  let old:string|undefined
  let effective='off'
  let profile=currentProfile()
  const refresh=()=>{profile=currentProfile();apply()}
  const weak=navigator.hardwareConcurrency<=4||((navigator as Navigator&{deviceMemory?:number}).deviceMemory??8)<=4
  function apply(){
    if(!mounted)return
    const auto=economical(profile)||weight>=2500?'reduced':pressure||weight>=500||profile==='balanced'||small.matches||weak&&profile!=='fast'?'balanced':'full'
    const mode=config.mode==='off'?'off':reduce.matches?'reduced':config.mode==='auto'?auto:config.mode
    if(mode!==effective)cancel()
    effective=mode
    root.dataset.motion=mode
    root.dataset.nkMotion=mode
    root.style.setProperty('--nk-rate',String(1/config.speed))
    root.toggleAttribute('data-nk-hover',mode!=='off'&&mode!=='reduced'&&!config.disabled.includes('hover'))
    root.toggleAttribute('data-nk-details',mode==='full'&&weight<1000&&!config.disabled.includes('decoration'))
  }
  function enabled(feature:Category){
    if(!mounted||document.hidden||effective==='off'||config.disabled.includes(feature))return false
    if(effective==='reduced')return ['toast','dialog','collaboration'].includes(feature)
    if((effective==='balanced'||weight>=1000)&&feature==='decoration')return false
    if(weight>=2500&&['layout','nodes','edges','camera'].includes(feature))return false
    if(config.mode==='auto'&&weight>=1000&&['layout','edges'].includes(feature))return false
    return true
  }
  function mount(){
    if(mounted)return
    old=root.dataset.motion
    mounted=true
    profile=currentProfile()
    window.addEventListener('nk:performance',refresh)
    config=readPreferences()
    reduce.addEventListener('change',apply)
    small.addEventListener('change',apply)
    apply()
  }
  function unmount(){
    if(!mounted)return
    mounted=false
    window.removeEventListener('nk:performance',refresh)
    reduce.removeEventListener('change',apply)
    small.removeEventListener('change',apply)
    delete root.dataset.nkMotion
    if(old===undefined)delete root.dataset.motion
    else root.dataset.motion=old
    root.removeAttribute('data-nk-hover')
    root.removeAttribute('data-nk-details')
    root.style.removeProperty('--nk-rate')
    effective='off'
  }
  return {enabled,mount,unmount,read:()=>({...config,disabled:[...config.disabled]}),
    ms:(ms:number)=>effective==='off'?0:Math.round((effective==='reduced'?Math.min(ms,95):effective==='balanced'?ms*.8:ms)/config.speed),
    scene(n:number,fields=0,edges=0){
      const size=Math.max(n,Math.ceil(fields/5),Math.ceil(edges/2))
      if(size!==weight){weight=size;apply()}
    },
    slow(){if(!pressure){pressure=true;apply()}},
    reset(){weight=0;pressure=false;apply()},
    configure(pref:Preferences){
      cancel()
      config=preferences(pref)
      try{localStorage.setItem(motionKey,JSON.stringify(config))}catch{/* Session only. */}
      apply()
      window.dispatchEvent(new Event('nk:motion'))
    }
  }
}
