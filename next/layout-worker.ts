import {plan,type Job} from './layout-plan'
import {arrange} from './er-layout'

self.onmessage=async({data}:MessageEvent<{job:Job,wasm?:string}>)=>{
  let kernel:WebAssembly.Instance|undefined
  if(data.wasm){
    try{
      const response=await fetch(data.wasm,{signal:AbortSignal.timeout(1500)})
      if(response.ok)kernel=(await WebAssembly.instantiate(await response.arrayBuffer())).instance
    }catch{ /* The TypeScript solver accepts the same model. */ }
  }
  try{
    self.postMessage(plan(data.job,arrange,kernel))
  }catch(err){
    setTimeout(()=>{throw err},0)
  }
}
