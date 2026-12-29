import {createRim,type RimConfig} from './device-sync/aurora.js'

let render:ReturnType<typeof createRim>
self.onmessage=({data}:MessageEvent<{config:RimConfig}|{id:number,t:number}>)=>{
  if('config' in data){
    render=createRim(data.config)
    self.postMessage({ready:true})
    return
  }
  const {id,t}=data
  const bitmap=render(t)
  try{self.postMessage({id,t,bitmap},{transfer:[bitmap]})}
  catch(error){bitmap.close();throw error}
}
