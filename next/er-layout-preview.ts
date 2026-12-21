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
  range.oninput=showSpacing
  label.append(percent)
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
  const signature=JSON.stringify(model)
  let frame=0
  let watchdog=0
  function stop(){clearTimeout(watchdog);cancelAnimationFrame(frame);frame=0;worker?.terminate();worker=undefined}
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
    ctx.strokeStyle=ink;ctx.globalAlpha=.5;ctx.lineWidth=2/scale
    ctx.beginPath()
    for(const rel of model.relationships){
      const a=byId.get(rel.id)!
      for(const field of rel.participants){
        const b=byId.get(field.entityId)
        if(b){ctx.moveTo(a.x+a.w/2,a.y+a.h/2);ctx.lineTo(b.x+b.w/2,b.y+b.h/2)}
      }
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
    if(remaining&&dialog.open)frame=requestAnimationFrame(tick)
    }
    tick(start)
  }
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
      worker.onmessage=e=>{if(worker===active){stop();draw(e.data)}}
      worker.onerror=e=>{e.preventDefault();if(worker===active)fallback()}
      worker.onmessageerror=()=>{if(worker===active)fallback()}
      const large=model.entities.length+model.relationships.length>=512
      const wasm=large&&currentProfile()!=='compatibility'&&job.mode==='smart'
        ? new URL('assets/js/relax.wasm',document.baseURI).href : undefined
      watchdog=window.setTimeout(()=>{
        if(worker!==active)return
        stop()
        summary.textContent=t('Layout timed out. Try another layout.','Tempo scaduto. Prova un’altra disposizione.','布局计算超时，请尝试其他布局。')
      },30000)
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
