importScripts('lens.js')
let renderer
const display={dpr:1}
self.onmessage=({data})=>{
 const {kind,args,dpr}=data
 display.dpr=dpr
 if(kind==='init'){
  renderer=makeRenderer(data.bitmaps,data.surface,display)
  self.postMessage(renderer?'ready':'failed')
  return
 }
 self.postMessage(renderer[kind](...args)?kind:'failed')
}
