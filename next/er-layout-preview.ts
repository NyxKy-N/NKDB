import {currentProfile} from './performance-profile'
import type {Geometry,Model,Translate} from './er-types'
import {arrange} from './er-layout'

type Job={model:Model,geo:Geometry,mode:string,selected:string[],spacing:number}
type Position={id:string,x:number,y:number}
function plan({model,geo,mode,selected,spacing}:Job,layout:typeof arrange,kernel?:WebAssembly.Instance){
  const only=new Set(selected),pinned=new Set((model.locked||[]).map(n=>n.id))
  const fixed=(id:string)=>pinned.has(id)||!!only.size&&!only.has(id)
  const nodes=[...model.entities,...model.relationships]
  const starts=new Map(nodes.map(n=>[n.id,{x:n.x,y:n.y}]))
  if(mode==='smart'||mode==='hierarchy')layout(model,geo,fixed,()=>160,kernel)
  const moving=nodes.filter(n=>!fixed(n.id))
  if(mode==='hierarchy')for(const n of moving)[n.x,n.y]=[n.y,n.x]
  const step=Math.round(460*spacing),height=Math.round(320*spacing)
  const cols=mode==='vertical'?1:mode==='horizontal'?moving.length:Math.ceil(Math.sqrt(moving.length))
  const origin=starts.get(moving[0]?.id)??{x:0,y:0}
  const positions:Position[]=[]
  const occupied=new Map<string,{x:number,y:number,w:number,h:number}[]>()
  function place(id:string,x:number,y:number,strict:boolean){
    if(!Number.isSafeInteger(Math.floor(x))||!Number.isSafeInteger(Math.floor(y)))return y
    const shape=geo[id]
    const w=shape.w+Math.round(170*spacing),h=shape.h+Math.round(148*spacing)
    // Index every covered cell so collisions with large fixed shapes are included.
    let top=y
    for(;;){
      const x0=Math.floor(x/400),x1=Math.floor((x+w)/400),y0=Math.floor(top/400),y1=Math.floor((top+h)/400)
      let bottom=top
      if(!strict){
        for(let i=x0;i<=x1;i++)for(let j=y0;j<=y1;j++)
          for(const other of occupied.get(i+':'+j)||[])
            if(other.x<x+w&&x<other.x+other.w&&other.y<top+h&&top<other.y+other.h)
              bottom=Math.max(bottom,other.y+other.h)
      }
      if(bottom>top){top=bottom;continue}
      const item={x,y:top,w,h}
      for(let i=x0;i<=x1;i++)for(let j=y0;j<=y1;j++){
        const key=i+':'+j
        if(!occupied.has(key))occupied.set(key,[])
        occupied.get(key)!.push(item)
      }
      return top
    }
  }
  for(const n of nodes)if(fixed(n.id))place(n.id,n.x,n.y,true)
  const first=moving[0]
  const sx=first?first.x:0,sy=first?first.y:0
  for(const [i,n] of moving.entries()){
    let x,y
    if(mode==='smart'||mode==='hierarchy'){
      x=origin.x+(n.x-sx)*spacing;y=origin.y+(n.y-sy)*spacing
    }else if(mode==='radial'){
      const phase=i*Math.PI*2/moving.length,r=step*moving.length/(Math.PI*2)
      x=origin.x+Math.sin(phase)*r;y=origin.y+(1-Math.cos(phase))*r
    }else{
      x=origin.x+(i%cols)*step;y=origin.y+Math.floor(i/cols)*height
    }
    x=Math.round(x);y=place(n.id,x,Math.round(y),false)
    positions.push({id:n.id,x,y})
  }
  return positions
}
export function preview(model:Model,current:()=>Model,geo:Geometry,selected:string[],t:Translate,apply:()=>void,signal:AbortSignal){
  const dialog=document.createElement('dialog')
  dialog.className='ws-dialog nk-layout-preview'
  dialog.dataset.i18nSkip=''
  const header=document.createElement('h2')
  header.textContent=t('Layout preview','Anteprima disposizione','布局预览')
  const controls=document.createElement('div')
  controls.className='ws-row'
  const mode=document.createElement('select')
  mode.ariaLabel=t('Layout','Disposizione','布局')
  const names=[t('Smart','Intelligente','智能'),t('Hierarchy','Gerarchica','层级'),t('Horizontal','Orizzontale','横向'),t('Vertical','Verticale','纵向'),t('Compact','Compatta','紧凑'),t('Radial','Radiale','放射')]
  ;['smart','hierarchy','horizontal','vertical','compact','radial'].forEach((value,i)=>mode.add(new Option(names[i],value)))
  const selection=document.createElement('label'),only=document.createElement('input')
  only.type='checkbox';only.disabled=!selected.length
  selection.append(only,t('Selection only','Solo selezione','仅选区'))
  const range=document.createElement('input'),label=document.createElement('label')
  range.type='range';range.min='75';range.max='200';range.step='5';range.value='100'
  label.append(t('Spacing','Spaziatura','间距'),range)
  const sheet=document.createElement('canvas')
  sheet.width=940;sheet.height=500;sheet.style.cssText='display:block;width:100%;margin:1em 0;background:var(--canvas)'
  const summary=document.createElement('p'),ok=document.createElement('button'),cancel=document.createElement('button')
  ok.className=cancel.className='btn';ok.textContent=t('Apply','Applica','应用');cancel.textContent=t('Cancel','Annulla','取消')
  controls.append(mode,label,selection)
  dialog.append(header,controls,sheet,summary,ok,cancel)
  document.body.append(dialog)
  let worker:Worker|undefined,proposal:Position[]=[]
  const signature=JSON.stringify(model)
  let frame=0
  function stop(){cancelAnimationFrame(frame);frame=0;worker?.terminate();worker=undefined}
  function draw(rows:Position[]){
    proposal=rows
    const map=new Map(rows.map(n=>[n.id,n]))
    ok.disabled=!map.size
    summary.textContent=t('Movable nodes','Nodi mobili','可移动节点')+' · '+map.size
    const ctx=sheet.getContext('2d')
    if(!ctx)return
    const nodes=[...model.entities,...model.relationships]
    const bounds=nodes.map(n=>({...geo[n.id],x:map.get(n.id)?.x??n.x,y:map.get(n.id)?.y??n.y,id:n.id}))
    let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity
    for(const n of bounds){x1=Math.min(x1,n.x);y1=Math.min(y1,n.y);x2=Math.max(x2,n.x+n.w);y2=Math.max(y2,n.y+n.h)}
    const scale=Math.min(900/(x2-x1),460/(y2-y1))
    const motion=window.nkMotion
    const ms=motion?.enabled('layout')&&nodes.length<220?motion.ms(420):0
    const start=performance.now()
    const style=getComputedStyle(dialog),accent=style.getPropertyValue('--accent')||style.color
    const ink=style.color
    const tick=(now:number)=>{
    const remaining=ms&&now-start<ms&&motion?.enabled('layout')?(1-Math.max(0,now-start)/ms)**3:0
    for(let i=0;i<bounds.length;i++){
      const n=bounds[i],source=nodes[i],target=map.get(n.id)
      if(!target)continue
      n.x=target.x+(source.x-target.x)*remaining
      n.y=target.y+(source.y-target.y)*remaining
    }
    ctx.resetTransform();ctx.clearRect(0,0,940,500)
    ctx.translate(470,250);ctx.scale(scale,scale);ctx.translate(-(x1+x2)/2,-(y1+y2)/2)
    const byId=new Map(bounds.map(n=>[n.id,n]))
    ctx.strokeStyle=ink;ctx.globalAlpha=.4;ctx.lineWidth=1/scale
    ctx.beginPath()
    for(const rel of model.relationships){
      const a=byId.get(rel.id)!
      for(const field of rel.participants){
        const b=byId.get(field.entityId)
        if(b){ctx.moveTo(a.x+a.w/2,a.y+a.h/2);ctx.lineTo(b.x+b.w/2,b.y+b.h/2)}
      }
    }
    ctx.stroke();ctx.globalAlpha=1
    for(const n of bounds){
      ctx.fillStyle=map.has(n.id)?accent:ink
      ctx.fillRect(n.x,n.y,Math.max(1/scale,n.w),Math.max(1/scale,n.h))
    }
    if(remaining&&dialog.open)frame=requestAnimationFrame(tick)
    }
    tick(start)
  }
  function calculate(){
    stop();ok.disabled=true;summary.textContent=t('Calculating…','Calcolo…','计算中…')
    const job={model,geo,mode:mode.value,selected:only.checked?selected:[],spacing:Number(range.value)/100}
    const fallback=()=>{stop();draw(plan(structuredClone(job),arrange))}
    try{
      const source=`onmessage=async({data})=>{
        let kernel
        if(data.wasm){
          try{
            const res=await fetch(data.wasm,{signal:AbortSignal.timeout(1500)})
            if(res.ok)kernel=(await WebAssembly.instantiate(await res.arrayBuffer())).instance
          }catch{}
        }
        postMessage((${plan.toString()})(data.job,(${arrange.toString()}),kernel))
      }`
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
      try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
      const active=worker
      worker.onmessage=e=>{if(worker===active){stop();draw(e.data)}}
      worker.onerror=e=>{e.preventDefault();if(worker===active)fallback()}
      const large=model.entities.length+model.relationships.length>=512
      const wasm=large&&currentProfile()!=='compatibility'&&['smart','hierarchy'].includes(job.mode)
        ? new URL('assets/js/relax.wasm',document.baseURI).href : undefined
      worker.postMessage({job,wasm})
    }catch{fallback()}
  }
  mode.onchange=range.onchange=only.onchange=calculate
  cancel.onclick=()=>dialog.close()
  const abort=()=>dialog.close()
  signal.addEventListener('abort',abort,{once:true})
  dialog.onclose=()=>{stop();signal.removeEventListener('abort',abort);dialog.remove()}
  ok.onclick=()=>{
    if(!proposal.length||ok.disabled||signal.aborted)return
    if(current()!==model||JSON.stringify(model)!==signature){
      ok.disabled=true;summary.textContent=t('Model changed. Reopen the preview.','Modello modificato. Riapri l’anteprima.','模型已更改，请重新预览。')
      return
    }
    const nodes=new Map([...model.entities,...model.relationships].map(n=>[n.id,n]))
    for(const p of proposal){const n=nodes.get(p.id)!;n.x=p.x;n.y=p.y}
    dialog.close();apply()
  }
  dialog.showModal();calculate()
}
