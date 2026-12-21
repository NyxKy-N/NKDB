importScripts('covers.js','lens.js')
let renderer
const display={dpr:1,upgrade:()=>self.postMessage('upgrade'),refined:()=>self.postMessage('refined')}
self.onmessage=({data})=>{
 const {kind,args,dpr}=data
 if(kind==='hd'){renderer.refine(data.shots,data.labels);return}
 display.dpr=dpr
 if(kind==='init'){
  display.economy=data.economy
  renderer=makeRenderer(data.bitmaps,data.surface,display)
  self.postMessage(renderer?'ready':'failed')
  return
 }
 self.postMessage(renderer[kind](...args)?kind:'failed')
}
