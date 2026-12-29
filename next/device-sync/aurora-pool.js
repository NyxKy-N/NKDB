// A window can cross displays without changing its CSS dimensions.
export function watchDensity(cancel,signal){
  const density=matchMedia('(resolution: '+window.devicePixelRatio+'dppx)')
  density.addEventListener('change',cancel,{once:true,signal})
}

// Both the account and workspace IIFEs lease the same document-local worker.
// A lease has one in-flight frame and one replacement timestamp, never a FIFO.
const poolKey=Symbol.for('nkdb.aurora.gpu')
const sweepKey=Symbol.for('nkdb.aurora.sweep')
const prepKey=Symbol.for('nkdb.aurora.prepare')
const scriptKey=Symbol.for('nkdb.aurora.script')
const makeWorker=()=>new Worker(new URL('assets/js/aurora-gpu.js',document.baseURI))

// The optional 1px context compiles only the two static GPU programs.
// The same worker and GL context are adopted by the first real save.
export function prepareWorkerScript(primeContext=false){
  if(window[poolKey]||window[scriptKey]||!window.OffscreenCanvas||!window.WebGL2RenderingContext||
     !window.Worker||navigator.deviceMemory<=4||document.hidden)return
  const worker=makeWorker()
  const life=new AbortController()
  const {signal}=life
  const timeout=setTimeout(dispose,12000)
  function release(){
    clearTimeout(timeout)
    life.abort()
    if(window[scriptKey]?.worker===worker)delete window[scriptKey]
    return worker
  }
  function dispose(){release().terminate()}
  window[scriptKey]={worker,route:location.hash,release,dispose}
  worker.addEventListener('error',dispose,{once:true,signal})
  if(primeContext){
    const prefs=matchMedia('(forced-colors:active),(prefers-reduced-motion:reduce),(prefers-reduced-transparency:reduce)')
    if(prefs.matches){dispose();return}
    prefs.addEventListener('change',dispose,{once:true,signal})
    try{worker.postMessage({primeContext:true})}catch{dispose();return}
  }
  for(const name of ['pagehide','hashchange','nk:motion','nk:room-motion'])
    window.addEventListener(name,dispose,{once:true,signal})
  document.addEventListener('visibilitychange',dispose,{once:true,signal})
}
// Only a detached renderer can cross a tool boundary. Its lease timer is
// already running; navigation alone must neither extend it nor retain a
// presenter, a pending compilation or a document outside the workspace.
function reusableOnRoute(pool){
  return pool?.info.state==='IDLE'&&!pool.current&&!document.hidden&&
    document.documentElement?.dataset.roomStatic!=='1'&&
    /^#\/tools\/(?:projects|er|noer|ra|translater|report)(?:[/?]|$)/.test(window.location?.hash)
}
// Both entry bundles can outlive a route. Release the live presenter (and
// its CPU standby) before terminating GL, so loss cannot restart a canvas.
export function stopAurora(navigating=false){
  // A direct load primes the destination before the router tears down the
  // initial empty view. Only that same route may take the unconfigured worker.
  const pendingScript=window[scriptKey]
  if(pendingScript&&(!navigating||pendingScript.route!==location.hash))pendingScript.dispose()
  const pending=window[prepKey],sweep=window[sweepKey],pool=window[poolKey]
  const reuse=navigating&&reusableOnRoute(pool)
  try{
    if(typeof pending==='function')pending()
  }finally{
    try{sweep?.()}finally{if(!reuse)pool?.close()}
  }
}
export function ownSweep(dispose,signal){
  window[sweepKey]?.()
  window[sweepKey]=dispose
  signal.addEventListener('abort',()=>{
    if(window[sweepKey]===dispose)window[sweepKey]=null
  },{once:true})
}
export function acquireGPU(config,receive){
  if(!window.Worker||!window.OffscreenCanvas||!window.WebGL2RenderingContext)return
  const key=[config.w,config.h,config.width,config.height,config.dark,config.colors,
    config.purple,config.radius,config.depth,config.halfArc].join('/')
  let pool=window[poolKey]
  // A speculative request must not replace a real lease or touch the
  // timeout of an already primed renderer on every workspace navigation.
  if(!receive&&(pool?.current?.receive||pool?.key===key&&pool.info.state==='IDLE'))return
  if(pool&&(pool.key!==key||pool.info.state==='DISPOSING')){
    pool.close()
    // A replacement installed by the loss callback already owns this window.
    if(window[poolKey])return
    pool=null
  }
  if(!pool){
    const events=new AbortController()
    const {signal}=events
    const worker=window[scriptKey]?.release()??makeWorker()
    const info={state:'SCHEDULED',created:performance.now(),frames:0,losses:0,discarded:0}
    let timer,active
    function close(){
      if(signal.aborted)return
      events.abort()
      clearTimeout(timer)
      worker.onmessage=worker.onerror=worker.onmessageerror=null
      worker.terminate()
      if(info.state!=='FALLBACK')info.state='DISPOSED'
      // Detach before notifying. A receiver can synchronously acquire a
      // replacement, release its own lease or throw during fallback.
      const previous=active
      active=null
      // A shared idle flag can outlive a worker after DPR changes, idle
      // expiry or navigation. Invalidate the profile without interrupting
      // the active optical sweep or canceling another preparation callback.
      if(window[poolKey]===pool){
        window[Symbol.for('nkdb.aurora.preparedFor')]=null
        window[poolKey]=null
      }
      try{previous?.lost()}catch{info.reason??='receiver'}
    }
    function expire(){
      // A worker from a previous offline installation may not implement
      // disposal. Never send it an unrecognised message as a draw request.
      if(!info.canDispose||!['READY','IDLE'].includes(info.state))return close()
      active=null
      info.state='DISPOSING'
      window[Symbol.for('nkdb.aurora.preparedFor')]=null
      // Keep the worker visible to lifecycle cleanup until acknowledgement.
      // A new lease may synchronously terminate it without awaiting the GPU.
      timer=setTimeout(close,250)
      try{worker.postMessage({dispose:true,generation:pool.generation})}
      catch{close()}
    }
    function idle(){
      clearTimeout(timer)
      timer=setTimeout(expire,navigator.deviceMemory<=4?15000:60000)
    }
    pool=window[poolKey]={key,info,close,generation:0,
      set current(value){active=value;if(value?.receive)clearTimeout(timer);else idle()},
      get current(){return active},
      send:(message)=>worker.postMessage(message)}
    window[Symbol.for('nkdb.aurora.stats')]=info
    worker.onmessage=({data})=>{
      if(signal.aborted){data.bitmap?.close();return}
      if(info.state==='DISPOSING'){
        data.bitmap?.close()
        if(data.state==='DISPOSED'&&data.generation===pool.generation)close()
        return
      }
      if((data.bitmap||data.generation!==undefined||data.state==='READY')&&data.generation!==pool.generation){
        if(data.bitmap){data.bitmap.close();info.discarded++}
        return
      }
      if(data.state){
        info.state=data.state
        if(data.state==='FALLBACK'){info.reason=data.reason;close();return}
        if(data.state==='CONTEXT_LOST'){
          info.losses++
          window[Symbol.for('nkdb.aurora.preparedFor')]=null
          active?.lost()
        }
        if(data.state==='READY'&&data.generation===pool.generation){
          if(info.epoch!==data.stats.epoch)info.readyAt=performance.now()
          Object.assign(info,data.stats)
          active?.ready()
        }
      }else if(active?.receive&&active.available){
        info.state='PLAYING'
        if(data.gpuMs!==undefined)info.gpuMs=data.gpuMs
        active.receive(data)
      }else if(data.bitmap){data.bitmap.close();info.discarded++}
    }
    worker.onerror=event=>{
      event.preventDefault()
      info.state='FALLBACK'
      info.reason=event.type==='messageerror'?'messageerror':'worker'
      close()
    }
    // Input can cancel speculative compilation. A save gesture takes over
    // the existing work instead of paying for a second context.
    const interrupt=e=>{
      if(active?.receive||info.state==='READY'||info.state==='IDLE')return
      if(e.key==='Control'||e.key==='Meta'||(e.ctrlKey||e.metaKey)&&e.key?.toLowerCase()==='s'||
         e.target?.closest?.('#nk-save'))return
      close()
    }
    // Installation precedes the first lease and its idle timer. If a browser
    // rejects any listener, retire the partial pool before the CPU takes over.
    try{
      // An unsupported IDL attribute is just an expando in Chromium.
      if('onmessageerror' in worker)worker.onmessageerror=worker.onerror
      else worker.addEventListener('messageerror',worker.onerror,{signal})
      watchDensity(close,signal)
      window.addEventListener('hashchange',()=>{if(!reusableOnRoute(pool))close()},{signal})
      for(const event of ['pagehide','blur','nk:motion','nk:room-motion'])
        window.addEventListener(event,close,{signal})
      // Docking can dispatch resize without changing the backing store.
      // A real change, including a DPR-only transition, still expires it.
      const {w,h}=config
      window.addEventListener('resize',()=>{
        if(window.innerWidth!==w||window.innerHeight!==h)close()
      },{signal})
      document.addEventListener('visibilitychange',close,{signal})
      const media=matchMedia('(forced-colors:active),(prefers-reduced-motion:reduce),(prefers-reduced-transparency:reduce)')
      media.addEventListener('change',close,{signal})
      for(const event of ['keydown','pointerdown','wheel','touchmove'])
        window.addEventListener(event,interrupt,{capture:true,passive:true,signal})
    }catch{
      info.state='FALLBACK'
      info.reason='listener'
      close()
      return
    }
  }
  return leaseGPU(pool,config,receive)
}

// Keep the first presenter's callback and DOM out of the worker listeners'
// closure. The worker may stay warm long after pool.current is released.
function leaseGPU(pool,config,receive){
  const generation=++pool.generation
  let available=false
  const lease={
    warm:pool.info.state==='READY'||pool.info.state==='IDLE',
    receive,ready(){available=true},lost(){available=false;receive?.({lost:true})},
    // A cold worker can still take over from a CPU bitmap before READY.
    // A rejected, closed or superseded worker no longer owns that surface.
    get current(){return pool.current===lease},
    get available(){return available&&pool.current===lease},
    send(id,t){
      if(!lease.available)return false
      try{pool.send({id,t,generation});return true}
      catch{pool.close();return false}
    },
    release(){
      if(pool.current!==lease)return
      pool.current=null
      if(available)pool.info.state='IDLE'
    },
    presented(presenter){
      if(!lease.available)return
      pool.info.frames++
      pool.info.presenter=presenter
    }
  }
  pool.current=lease
  try{pool.send({config:{...config,generation}})}
  catch{pool.close();return}
  return lease
}
