import {moveBatch} from '../packages/core/layout-command'
import {invoke,isTauri} from '@tauri-apps/api/core'
import {sameJob,type Batch,type Stamp} from './geometry-protocol'
import {scrub,approach} from './scrub'
// Include nested edits as well as coordinates, without allocating a serialized model.
function fingerprint(model:unknown){
  let a=2166136261,b=0
  function feed(s:string){
    a=Math.imul(a^s.length,16777619)
    for(let i=0;i<s.length;i++){
      a=Math.imul(a^s.charCodeAt(i),16777619)
      b=Math.imul(b,31)+a|0
    }
  }
  function visit(o:unknown){
    if(o&&typeof o==='object'){
      feed(Array.isArray(o)?'[':'{')
      for(const key in o)if(Object.hasOwn(o,key)){feed(key);visit((o as Record<string,unknown>)[key])}
      feed('}')
    }else{feed(typeof o);feed(String(o))}
  }
  visit(model)
  return a+':'+b
}
import {showDialog,closeDialog} from './dialog-motion'
import {currentProfile} from './performance-profile'
import type {Geometry,Model,Translate} from './er-types'
import {arrange} from './er-layout'

import {plan,type Position} from './layout-plan'
export function preview(model:Model,current:()=>Model,geo:Geometry,selected:string[],t:Translate,apply:()=>void,signal:AbortSignal){
  const dialog=document.createElement('dialog')
  dialog.className='ws-dialog nk-layout-preview'
  dialog.dataset.i18nSkip=''
  const header=document.createElement('h2')
  header.textContent=t('Layout preview','Anteprima disposizione','布局预览')
  dialog.setAttribute('aria-label',header.textContent)
  const controls=document.createElement('div')
  controls.className='nk-layout-controls'
  const mode=document.createElement('select')
  mode.ariaLabel=t('Layout','Disposizione','布局')
  const names=[t('Smart','Intelligente','智能'),t('Hierarchy','Gerarchica','层级'),t('Horizontal','Orizzontale','横向'),t('Vertical','Verticale','纵向'),t('Compact','Compatta','紧凑'),t('Radial','Radiale','放射')]
  ;['smart','hierarchy','horizontal','vertical','compact','radial'].forEach((value,i)=>mode.add(new Option(names[i],value)))
  const selection=document.createElement('label'),only=document.createElement('input')
  only.type='checkbox';only.disabled=!selected.length
  selection.className='nk-selection'
  selection.append(only,t('Selection only','Solo selezione','仅选区'))
  const range=document.createElement('input'),label=document.createElement('label')
  range.type='range';range.min='75';range.max='200';range.step='5';range.value='100'
  label.className='nk-spacing'
  label.append(t('Spacing','Spaziatura','间距'),range)
  const sheet=document.createElement('canvas')
  sheet.width=940;sheet.height=500;sheet.className='nk-plan'
  const summary=document.createElement('p'),ok=document.createElement('button'),cancel=document.createElement('button')
  ok.className=cancel.className='btn';ok.textContent=t('Apply','Applica','应用');cancel.textContent=t('Cancel','Annulla','取消')
  const percent=document.createElement('output')
  const showSpacing=()=>{
    percent.textContent=range.value+'%'
    range.setAttribute('aria-valuetext',percent.textContent)
  }
  showSpacing()
  range.oninput=()=>{
    showSpacing();ok.disabled=true
    clearTimeout(timer)
    if(model.entities.length+model.relationships.length<220)timer=window.setTimeout(calculate,80)
  }
  label.append(percent)
  scrub(percent,range)
  summary.setAttribute('role','status')
  summary.id='nk-layout-status'
  dialog.setAttribute('aria-describedby',summary.id)
  sheet.setAttribute('aria-hidden','true')
  controls.append(mode,label,selection)
  const actions=document.createElement('div')
  actions.className='nk-layout-actions'
  ok.classList.add('nk-confirm')
  actions.append(summary,cancel,ok)
  dialog.append(header,controls,sheet,actions)
  document.body.append(dialog)
  let worker:Worker|undefined,proposal:Position[]=[]
  const signature=fingerprint(model)
  let stopMotion:((settle?:boolean)=>void)|undefined
  let camera:{x:number,y:number,scale:number}|undefined
  let displayed=new Map<string,{x:number,y:number}>()
  let timer=0
  let watchdog=0
  let decodeFailed:(()=>void)|undefined
  function stop(){
    clearTimeout(watchdog)
    clearTimeout(timer)
    stopMotion?.(false)
    stopMotion=undefined
    if(decodeFailed)worker?.removeEventListener('messageerror',decodeFailed)
    decodeFailed=undefined
    worker?.terminate()
    worker=undefined
  }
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
    const goal={x:(x1+x2)/2,y:(y1+y2)/2,scale:Math.min(900/(x2-x1),460/(y2-y1))}
    if(!Number.isFinite(goal.scale)||!nodes.length)return
    const origin=camera||goal
    const start=bounds.map((n,i)=>displayed.get(n.id)||nodes[i])
    displayed=new Map(bounds.map(n=>[n.id,n]))
    const motion=window.nkMotion
    const style=getComputedStyle(dialog),accent=style.getPropertyValue('--accent')||style.color
    const ink=style.color
    // Resolve endpoints once per proposal, not on every preview frame.
    const byId=new Map(bounds.map(n=>[n.id,n]))
    const links=model.relationships.flatMap(rel=>{
      const a=byId.get(rel.id)!
      return rel.participants.flatMap(field=>{
        const b=byId.get(field.entityId)
        return b?[[a,b] as const]:[]
      })
    })
    const tick=(progress:number)=>{
    const remaining=1-approach(progress)
    const scale=goal.scale+(origin.scale-goal.scale)*remaining
    camera={scale,x:goal.x+(origin.x-goal.x)*remaining,y:goal.y+(origin.y-goal.y)*remaining}
    for(let i=0;i<bounds.length;i++){
      const n=bounds[i],source=start[i],target=map.get(n.id)||nodes[i]
      n.x=target.x+(source.x-target.x)*remaining
      n.y=target.y+(source.y-target.y)*remaining
    }
    ctx.resetTransform();ctx.clearRect(0,0,940,500)
    ctx.translate(470,250);ctx.scale(scale,scale);ctx.translate(-camera.x,-camera.y)
    ctx.strokeStyle=ink;ctx.globalAlpha=.5;ctx.lineWidth=2/scale
    ctx.beginPath()
    for(const [a,b] of links){
      ctx.moveTo(a.x+a.w/2,a.y+a.h/2)
      ctx.lineTo(b.x+b.w/2,b.y+b.h/2)
    }
    ctx.stroke();ctx.globalAlpha=1
    for(let i=0;i<bounds.length;i++){
      const n=bounds[i]
      ctx.fillStyle=map.has(n.id)?accent:ink
      const w=Math.max(2/scale,n.w),h=Math.max(2/scale,n.h)
      if(i>=model.entities.length){
        ctx.beginPath()
        ctx.moveTo(n.x+w/2,n.y);ctx.lineTo(n.x+w,n.y+h/2)
        ctx.lineTo(n.x+w/2,n.y+h);ctx.lineTo(n.x,n.y+h/2)
        ctx.closePath();ctx.fill()
      }else if(ctx.roundRect){
        ctx.beginPath();ctx.roundRect(n.x,n.y,w,h,Math.min(w/6,h/5));ctx.fill()
      }else ctx.fillRect(n.x,n.y,w,h)
    }
    }
    if(nodes.length<220&&motion?.enabled('shared')&&motion.enabled('layout'))stopMotion=motion.tween('layout',330,tick,true)
    else tick(1)
  }
  let serial=0
  function calculate(){
    stop();showSpacing();ok.disabled=true;summary.textContent=t('Calculating…','Calcolo…','计算中…')
    const job={model,geo,mode:mode.value,selected:only.checked?selected:[],spacing:Number(range.value)/100}
    const fallback=()=>{
      stop()
      if(signal.aborted||!dialog.open)return
      try{draw(plan(structuredClone(job),arrange))}
      catch{
        ok.disabled=true
        summary.textContent=t('Cannot calculate this layout.','Impossibile calcolare la disposizione.','无法计算此布局。')
      }
    }
    try{
      worker=new Worker(new URL('assets/js/layout-worker.js',document.baseURI))
      const active=worker
      const stamp:Stamp={protocol:1,id:++serial,modelVersion:String(signature)}
      const currentJob=()=>worker===active&&!signal.aborted&&dialog.open
      worker.onmessage=async({data})=>{
        if(!currentJob()||!sameJob(stamp,data))return
        if(current()!==model||fingerprint(model)!==signature){stop();return}
        if(data.boxes&&native){
          try{
            const reply=await invoke<Batch>('layout_batch',{batch:data})
            if(currentJob()&&sameJob(stamp,reply))active.postMessage(reply)
          }catch{if(currentJob())fallback()}
          return
        }
        if(!Array.isArray(data.positions)){fallback();return}
        stop();draw(data.positions)
      }
      worker.onerror=e=>{e.preventDefault();if(worker===active)fallback()}
      decodeFailed=()=>{if(worker===active)fallback()}
      worker.addEventListener('messageerror',decodeFailed)
      const large=model.entities.length+model.relationships.length>=512
      const accelerate=large&&currentProfile()!=='compatibility'&&job.mode==='smart'
      const native=accelerate&&isTauri()&&sessionStorage.getItem('nkdb:5:geometry')==='native'
      const wasm=accelerate&&!native
        ? new URL('assets/js/relax.wasm',document.baseURI).href : undefined
      watchdog=window.setTimeout(()=>{
        if(worker!==active)return
        stop()
        summary.textContent=t('Layout timed out. Try another layout.','Tempo scaduto. Prova un’altra disposizione.','布局计算超时，请尝试其他布局。')
      },30000)
      worker.postMessage({...stamp,job,wasm,native})
    }catch{fallback()}
  }
  mode.onchange=range.onchange=only.onchange=calculate
  cancel.onclick=()=>{stop();closeDialog(dialog)}
  const abort=()=>{stop();closeDialog(dialog)}
  signal.addEventListener('abort',abort,{once:true})
  dialog.onclose=()=>{stop();signal.removeEventListener('abort',abort);dialog.remove()}
  ok.onclick=()=>{
    if(!proposal.length||ok.disabled||signal.aborted)return
    if(current()!==model||fingerprint(model)!==signature){
      ok.disabled=true;summary.textContent=t('Model changed. Reopen the preview.','Modello modificato. Riapri l’anteprima.','模型已更改，请重新预览。')
      return
    }
    try{moveBatch([...model.entities,...model.relationships],proposal)}
    catch{
      ok.disabled=true
      summary.textContent=t('Invalid layout. Model unchanged.','Layout non valido. Modello invariato.','布局无效，模型未改动。')
      return
    }
    closeDialog(dialog);apply()
  }
  showDialog(dialog);calculate()
}
