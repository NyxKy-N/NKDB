/** Capture edits before router teardown or page suspension, including BFCache. */
export function bindDraft(flush:()=>void){
  const events=new AbortController()
  for(const name of ['pagehide','nkdb:flush','hashchange']){
    window.addEventListener(name,flush,{capture:true,signal:events.signal})
  }
  document.addEventListener('freeze',flush,{capture:true,signal:events.signal})
  return ()=>events.abort()
}
