import {currentProfile,economical} from './performance-profile'
// Files and immutable Blobs are shared by structured clone, without first
// allocating the complete input string on the UI thread.
type Job={file:Blob,priority:number,run:(worker?:Worker)=>void}
const pooledBytes=32*1024*1024
function pool(){

  const queue:Job[]=[]
  const idle=new Map<Worker,number>()
  let count=0,bytes=0,blocked=false
  function release(worker:Worker){
    clearTimeout(idle.get(worker))
    idle.delete(worker)
    worker.terminate()
    count--
  }
  function pump(){
    const profile=currentProfile()
    const limit=economical(profile)||navigator.hardwareConcurrency<8?1:profile==='fast'?3:2
    while(queue.length){
      const job=queue[0]
      if(blocked){queue.shift();job.run();continue}
      // A downgrade must also bound previously created idle workers.
      if(count-idle.size>=limit)return
      if(bytes&&bytes+job.file.size>pooledBytes)return
      let worker=idle.keys().next().value
      if(worker){
        clearTimeout(idle.get(worker))
        idle.delete(worker)
      }else{
        if(count>=limit)return
        try{
          worker=new Worker(new URL('assets/js/json-worker.js',document.baseURI))
          count++
        }catch{blocked=true;continue}
      }
      queue.shift()
      bytes+=job.file.size
      job.run(worker)
    }
  }
  return (file:Blob,priority=1,signal?:AbortSignal):Promise<any>=>{
    const local=async()=>{
      const text=await file.text()
      signal?.throwIfAborted()
      return JSON.parse(text)
    }
    if(signal?.aborted)return Promise.reject(signal.reason)
    if(currentProfile()==='compatibility'||file.size<524288||blocked||!window.Worker)return local()
    return new Promise((resolve,reject)=>{
      let active:Worker|undefined,done=false,timer=0
      function end(reuse:boolean){
        done=true
        clearTimeout(timer)
        signal?.removeEventListener('abort',cancel)
        if(active){
          bytes-=file.size
          const w=active
          w.onerror=w.onmessage=null
          w.removeEventListener('messageerror',fallback)
          if(reuse)idle.set(w,window.setTimeout(()=>release(w),8000))
          else release(w)
        }
        queueMicrotask(pump)
      }
      function cancel(){
        if(done)return
        const idx=queue.indexOf(job)
        if(idx>=0)queue.splice(idx,1)
        end(false)
        reject(signal?.reason)
      }
      function fallback(){
        if(done)return
        end(false)
        resolve(local())
      }
      const job:Job={file,priority,run(worker){
        if(!worker)return fallback()
        active=worker
        worker.onmessage=({data})=>{
          if(done)return
          // A large parsed backup can occupy several times its size as text,
          // worker objects and a structured clone. Release that worker heap
          // immediately before verifying or decrypting on the caller's side.
          end(file.size<=pooledBytes)
          if(data.ok)resolve(data.value)
          else reject(new SyntaxError('Invalid JSON'))
        }
        worker.onerror=e=>{e.preventDefault();blocked=true;fallback()}
        worker.addEventListener('messageerror',fallback)
        timer=window.setTimeout(fallback,30000)
        try{worker.postMessage(file)}catch{fallback()}
      }}
      signal?.addEventListener('abort',cancel,{once:true})
      queue.push(job)
      queue.sort((a,b)=>b.priority-a.priority)
      pump()
    })
  }
}
declare global { interface Window {nkReadJson?:ReturnType<typeof pool>} }
export const readJson:ReturnType<typeof pool>=typeof window==='undefined'
  ? async (file,_priority,signal)=>{
      signal?.throwIfAborted()
      const text=await file.text()
      signal?.throwIfAborted()
      return JSON.parse(text)
    }
  : window.nkReadJson??=pool()
