import {plan,type Job} from './layout-plan'
import {arrange} from './er-layout'
import {sameJob,validBoxes,type Batch,type Stamp,type Solver} from './geometry-protocol'

type Request=Stamp&{job:Job,wasm?:string,native?:boolean}
let pending:Request|undefined
async function run(request:Request,reply?:Batch){
  const {protocol,id,modelVersion,job,wasm}=request
  const stamp={protocol,id,modelVersion}
  const transfer=Symbol()
  let kernel:Solver|undefined
  if(request.native){
    kernel=boxes=>{
      if(!reply){
        pending=request
        self.postMessage({...stamp,boxes})
        throw transfer
      }
      if(!validBoxes(boxes,reply.boxes))throw Error('invalid native response')
      return reply.boxes
    }
  }else if(wasm){
    try{
      const response=await fetch(wasm,{signal:AbortSignal.timeout(1500)})
      if(response.ok)kernel=(await WebAssembly.instantiate(await response.arrayBuffer())).instance
    }catch{ /* Keep the same TS algorithm for offline or unsupported clients. */ }
  }
  try{
    const positions=plan(request.native?structuredClone(job):job,arrange,kernel)
    self.postMessage({...stamp,positions})
  }catch(error){
    if(error!==transfer)self.postMessage({...stamp,failed:true})
  }
}
self.onmessage=({data}:MessageEvent<Request|Batch>)=>{
  if(data.protocol!==1)return
  if('job' in data){void run(data);return}
  if(!pending||!sameJob(pending,data))return
  const request=pending
  pending=undefined
  void run(request,data)
}
