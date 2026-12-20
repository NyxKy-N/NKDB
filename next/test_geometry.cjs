const fs=require("node:fs"),assert=require("node:assert/strict")
const path=require("node:path")
const source=require("esbuild").buildSync({entryPoints:[path.join(__dirname,"er-layout.ts")],write:false,format:"cjs"}).outputFiles[0].text
const {arrange}=new Function("module",source+";return module.exports")({})
const wasm=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path.join(__dirname,"geometry/relax.wasm"))))
for(const n of [512,2500,5000]){
  const entities=Array.from({length:n},(_,i)=>({id:"e"+i,x:i,y:i,name:"Table",attributes:[]}))
  const relationships=entities.slice(1).map((e,i)=>({id:"r"+i,name:"R",attributes:[],participants:[{entityId:e.id},{entityId:entities[i].id}]}))
  const geo=Object.fromEntries([...entities,...relationships].map(e=>[e.id,{w:160,h:92}]))
  const run=k=>{
    const model=structuredClone({entities,relationships,isas:[]})
    const t=performance.now()
    arrange(model,geo,id=>id==="e0",()=>160,k)
    return [model,performance.now()-t]
  }
  const [a,t]=run(),[b,u]=run(wasm)
  assert.deepEqual(a,b)
  assert.deepEqual(run({exports:{}})[0],a)
  console.log(n,"TS/WASM ms",Math.round(t),Math.round(u))
}

