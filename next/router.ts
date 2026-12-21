// Rebuild the static site's loader from next/ with:
// node_modules/.bin/esbuild router.ts --bundle --define:__NEXT__=false --outfile=../assets/js/router.js
declare const __NEXT__:boolean
declare const __EXAM__:boolean
type Route={key:string,nav:string,title:string,scripts:string[]}
type Runtime=Window & {
  NKDB_EDITION?:string,DDB_HOMEALT?:unknown, boardTools?:unknown, nkMap?:unknown,mountChangelog?:unknown,
  DDB?:{tools?:Record<string,unknown>}
}
export function createRouter(modules:Record<string,()=>string>){
  const runtime=window as Runtime
  const exam=__NEXT__?__EXAM__:runtime.NKDB_EDITION==='exam'
  const routes=new Map<string,Route>()
  const register=(key:string,title:string,scripts:string[],tool=false)=>{
    routes.set(tool?'tools/'+key:key==='home'?'':key,{
      key,title,nav:tool||key==='home'?key:'',scripts:exam?scripts.filter(s=>s!=='er-schema'):scripts
    })
  }
  register('home','NKDB · Database design teaching tools',['home-alt'])
  register('about','About · NKDB',[])
  register('changelog','Changelog · NKDB',['changelog'])
  register('er','designER · Relational design',__NEXT__?['minimap','er-schema','er']:['minimap','board','er-schema','er'],true)
  register('noer','noER · Document database design',['minimap','noer'],true)
  register('ra','designQT basic · Relational algebra',['minimap','ra'],true)
  register('translater','translatER · ER → relational schema',['er-schema','er','translater'],true)
  for(const [key,label] of Object.entries(modules)){
    register(key,label()+' · NKDB',['er-schema','recovery','studio'],true)
  }

  function parseRoute(hash=location.hash){
    const raw=hash.split('?join=')[0].replace(/^#\/?/,'').replace(/\/+$/,'')
    if(__NEXT__&&raw==='tools/settings')return routes.get('tools/projects')!
    const path=/^tools\/(sql|normalize|documents|learn|bridge|preferences)$/.test(raw)?'tools/projects':
      /^changelog(?:\/\d+\.\d+\.\d+)?$/.test(raw)?'changelog':raw
    return routes.get(path)??routes.get('')!
  }
  function routeReady({key}:Route){
    if(key==='home')return (__NEXT__&&location.hash!=='#/classic')||!!runtime.DDB_HOMEALT
    if(key==='about')return true
    if(key==='changelog')return !!runtime.mountChangelog
    if(key==='er'&&(!runtime.boardTools||!runtime.nkMap))return false
    return !!runtime.DDB?.tools?.[key]
  }

  // Cache successes across retries and concurrent modal/route loads. Do not
  // evaluate dependants after a prerequisite failed, even on a warm cache.
  const scripts=new Map<string,Promise<void>>()
  function load(name:string):Promise<void>{
    const cached=scripts.get(name)
    if(cached)return cached
    const task=new Promise<void>((resolve,reject)=>{
      const route=location.hash
      const invite=/^#\/tools\/er\?join=[a-f0-9]{32}\.[a-f0-9]{32}$/.test(route)
      function request(retry:boolean){
        const el=document.createElement('script')
        el.src='assets/js/'+name+'.js'+(retry?'?retry=1':'')
        el.async=false
        el.onload=()=>resolve()
        el.onerror=()=>{
          el.remove()
          if(invite&&!retry&&location.hash===route&&navigator.onLine){
            // Keep a single promise per script. Never include the invitation
            // in the resource URL, even when bypassing a failed preload.
            window.setTimeout(()=>{
              if(location.hash===route)request(true)
              else reject(Error('Navigation cancelled'))
            },150+Math.floor(Math.random()*100))
          }else reject(Error('Failed to load '+name))
        }
        document.head.append(el)
      }
      request(false)
    }).catch(error=>{
      scripts.delete(name)
      throw error
    })
    scripts.set(name,task)
    return task
  }
  // The landing route never needs animation dependencies. A blocked or stale
  // optional asset must not prevent a workspace from opening offline.
  const loadMotion=()=>load('motion').catch(()=>undefined)
  const loadRecovery=()=>load('recovery')
  async function loadStudio(){
    await Promise.all([loadRecovery(),...(__NEXT__?[loadMotion()]:[]),...(__NEXT__?[load('next')]:[])])
    await load('studio')
  }
  async function ensureRoute(route:Route){
    const dependencies:Promise<void>[]=[]
    if(__NEXT__&&route.key!=='home')dependencies.push(loadMotion())
    if(__NEXT__&&route.key!=='home'&&route.key!=='changelog'&&route.key!=='about')dependencies.push(load('next'))
    for(const name of route.scripts){
      if(['minimap','board','er-schema','recovery'].includes(name))dependencies.push(load(name))
    }
    await Promise.all(dependencies)
    for(const name of route.scripts){
      if(name==='er'&&runtime.DDB?.tools?.er)continue
      await load(name)
    }
    if(!routeReady(route)){
      const entry=route.scripts.at(-1)
      if(entry)scripts.delete(entry)
      throw Error('Missing registration for '+route.key)
    }
  }
  function retry(view:HTMLElement,label:string,action:()=>void){
    const button=document.createElement('button')
    button.type='button'
    button.className='btn'
    button.textContent=label
    button.addEventListener('click',action,{once:true})
    view.append(button)
  }
  return {parseRoute,ensureRoute,routeReady,loadStudio,loadRecovery,retry}
}
Object.assign(window,{createNkRouter:createRouter})
