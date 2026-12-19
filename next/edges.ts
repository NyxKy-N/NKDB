import {pathBounds} from './path-geometry'
type View={x:number,y:number,s:number}
type Point={x:number,y:number}
type Box=Point&{w:number,h:number}
type Field={id:string,key?:boolean,children?:Field[],x?:number,y?:number}
type Entity=Point&{id:string,attributes:Field[],fks?:unknown[]}
type Drag={ntype:string,id:string,model:Entity}
type Model={entities:Entity[],relationships:{participants:{entityId:string}[]}[],isas:{parentId:string,childIds:string[]}[]}
type Row=Box&{attrId:string,el:HTMLElement,model:Field}
type Layout=Point&{rows:Row[]}
type Stem={p1:Point,p2:Point,cls:string,parent:Box,attr:Row,line:SVGLineElement}
type Ink={stroke:string,width:number,alpha:number}
type Vector={bounds:number[],path:string,stroke:string,fill:string,width:number,dash:number[],alpha:number,
  fillAlpha:number,strokeAlpha:number,cap:CanvasLineCap,join:CanvasLineJoin,arrow?:number[]}
type Job={patch?:Float64Array,vectors?:Vector[],seq:number,lines?:Float64Array,view:View,ratio:number,w:number,h:number,ink:Ink[]}

// This function is serialized into an isolated worker, so it has no external dependencies.
function rasterWorker(){
  let vectors:(Vector&{shape?:Path2D})[]=[]
  let lines:Float64Array=new Float64Array(0)
  let surface:OffscreenCanvas|undefined
  const arrow=new Path2D('M-9,-5 L1,0 L-9,5 Z')
  self.onmessage=({data}:MessageEvent<Job>)=>{
    const {view:{x,y,s},seq,ratio,w,h,ink}=data
    if(data.lines) lines=data.lines
    if(data.patch){
      const patch=data.patch
      for(let i=0;i<patch.length;i+=6)lines.set(patch.subarray(i+1,i+6),patch[i])
    }
    if(data.vectors)vectors=data.vectors
    const width=Math.ceil(w*ratio),height=Math.ceil(h*ratio)
    if(!surface||surface.width!==width||surface.height!==height)surface=new OffscreenCanvas(width,height)
    const ctx=surface.getContext('2d')!
    ctx.setTransform(s*ratio,0,0,s*ratio,x*ratio,y*ratio)
    ctx.setLineDash([])
    ctx.lineCap='round'
    const left=(-x-4)/s,right=(w-x+4)/s,top=(-y-4)/s,bottom=(h-y+4)/s
    const paths=[new Path2D(),new Path2D()]
    for(let i=0;i<lines.length;i+=5){
      const a=lines[i],b=lines[i+1],c=lines[i+2],d=lines[i+3]
      if(Math.max(a,c)<left||Math.min(a,c)>right||Math.max(b,d)<top||Math.min(b,d)>bottom)continue
      const path=paths[lines[i+4]]
      path.moveTo(a,b)
      path.lineTo(c,d)
    }
    paths.forEach((path,i)=>{
      ctx.strokeStyle=ink[i].stroke
      ctx.lineWidth=ink[i].width
      ctx.globalAlpha=ink[i].alpha
      ctx.stroke(path)
    })
    for(const v of vectors){
      const [x0,y0,x1,y1]=v.bounds
      if(x1<left||x0>right||y1<top||y0>bottom)continue
      v.shape??=new Path2D(v.path)
      ctx.lineWidth=v.width
      ctx.lineCap=v.cap
      ctx.lineJoin=v.join
      ctx.setLineDash(v.dash)
      if(v.fill!=='none'){
        ctx.fillStyle=v.fill
        ctx.globalAlpha=v.alpha*v.fillAlpha
        ctx.fill(v.shape)
      }
      if(v.stroke!=='none'&&v.width>0){
        ctx.strokeStyle=v.stroke
        ctx.globalAlpha=v.alpha*v.strokeAlpha
        ctx.stroke(v.shape)
        if(v.arrow){
          const [x,y,a]=v.arrow
          ctx.save()
          ctx.translate(x,y)
          ctx.rotate(a)
          ctx.scale(.7*v.width,.7*v.width)
          ctx.fillStyle=v.stroke
          ctx.fill(arrow)
          ctx.restore()
        }
      }
    }
    const bitmap=surface.transferToImageBitmap()
    ;(self as unknown as {postMessage:(v:unknown,t:Transferable[])=>void}).postMessage({seq,bitmap},[bitmap])
  }
}

function vectorsFor(edges:SVGElement,cache:WeakMap<Element,Vector>){
  const vectors:Vector[]=[]
  for(const node of edges.querySelectorAll<SVGGeometryElement>(':scope > :not(.attr):not(defs):not(.e-keyhit)')){
    const known=cache.get(node)
    if(known){vectors.push(known);continue}
    const num=(key:string)=>Number(node.getAttribute(key))
    const css=getComputedStyle(node)
    if(css.display==='none'||css.visibility==='hidden')continue
    let path:string
    if(node.localName==='path')path=node.getAttribute('d')||''
    else if(node.localName==='line')path='M'+num('x1')+','+num('y1')+'L'+num('x2')+','+num('y2')
    else if(node.localName==='polygon')path='M'+node.getAttribute('points')+'Z'
    else if(node.localName==='circle'){
      const x=num('cx'),y=num('cy'),r=num('r')
      path='M'+(x-r)+','+y+'a'+r+','+r+' 0 1,0 '+(2*r)+',0a'+r+','+r+' 0 1,0 '+(-2*r)+',0'
    }else throw Error('Unsupported shape')
    const box=pathBounds(node,path),width=parseFloat(css.strokeWidth)
    const arrow=node.hasAttribute('marker-end')?box.arrow:undefined
    const pad=Math.max(2,width*(arrow?10:2))
    const bounds=[box.x-pad,box.y-pad,box.x+box.width+pad,box.y+box.height+pad]
    const vector={bounds,path,arrow,stroke:css.stroke,fill:css.fill,width,
      dash:css.strokeDasharray==='none'?[]:css.strokeDasharray.split(/[, ]+/).map(v=>parseFloat(v)),
      cap:css.strokeLinecap as CanvasLineCap,join:css.strokeLinejoin as CanvasLineJoin,
      alpha:Number(css.opacity),strokeAlpha:Number(css.strokeOpacity),fillAlpha:Number(css.fillOpacity)}
    cache.set(node,vector)
    vectors.push(vector)
  }
  return vectors
}
export function mountEdges(host:HTMLElement,edges:SVGElement,getView:()=>View){
  if(!window.Worker||!window.OffscreenCanvas)return
  const canvas=document.createElement('canvas')
  canvas.style.cssText='position:absolute;inset:0;pointer-events:none;width:100%;height:100%'
  canvas.setAttribute('aria-hidden','true')
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  let worker:Worker|undefined,seq=0,busy=false,dirty=false,frame=0,disabled=false
  let stems:Record<string,Stem>={},active=false
  // Slot ownership changes only when the stem set changes. Coalesce multiple
  // pointer moves while a worker job is in flight.
  const slots=new Map<string,number>(), pending=new Set<string>()
  let ink:Ink[]|undefined
  let vectorDirty=true,cache=new WeakMap<Element,Vector>()
  const style=document.createElement('style')
  style.textContent='#'+edges.id+'[data-raster]{opacity:0!important}'
  function fallback(){
    canvas.hidden=true
    edges.removeAttribute('data-raster')
  }
  function stop(){
    disabled=true
    fallback()
    worker?.terminate()
    cancelAnimationFrame(frame)
    canvas.remove()
    style.remove()
  }
  function schedule(){
    if(!active||disabled)return
    ++seq
    fallback()
    if(!busy&&!frame)frame=requestAnimationFrame(draw)
  }
  function patchFrame(){
    // Keep the last bitmap while a single stem group is moving. Re-enabling
    // thousands of hidden SVG lines between consecutive frames forces a repaint.
    if(!disabled&&active&&!busy&&!frame)frame=requestAnimationFrame(draw)
  }
  function draw(){
    frame=0
    if(!active||disabled||!host.isConnected)return
    try{
      if(!worker){
        const url=URL.createObjectURL(new Blob(['('+rasterWorker.toString()+')()'],{type:'text/javascript'}))
        try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
        worker.onerror=stop
        worker.onmessage=({data:{seq:id,bitmap}})=>{
          busy=false
          if(id===seq&&active&&!disabled){
            if(canvas.width!==bitmap.width)canvas.width=bitmap.width
            if(canvas.height!==bitmap.height)canvas.height=bitmap.height
            ctx!.clearRect(0,0,canvas.width,canvas.height)
            ctx!.drawImage(bitmap,0,0)
            canvas.hidden=false
            if(!edges.hasAttribute('data-raster'))edges.setAttribute('data-raster','')
            if(pending.size)patchFrame()
          }else schedule()
          bitmap.close()
        }
        host.prepend(canvas)
        host.append(style)
      }
      const w=host.clientWidth,h=host.clientHeight
      if(!w||!h)return
      // A camera move cannot change the layer's palette. Avoid rescanning
      // thousands of stems for an absent subtype on every zoom frame.
      if(!ink||vectorDirty){
        const first=edges.querySelector('line.attr')||edges
        ink=['line.attr:not(.child)','line.attr.child'].map(selector=>{
          const css=getComputedStyle(edges.querySelector(selector)||first)
          return {stroke:css.stroke,width:parseFloat(css.strokeWidth),alpha:Number(css.opacity)*Number(css.strokeOpacity)}
        })
      }
      const job:Job={seq,w,h,view:{...getView()},ink,ratio:Math.min(devicePixelRatio,2,4096/w,4096/h)}
      if(vectorDirty){job.vectors=vectorsFor(edges,cache);vectorDirty=false}
      if(dirty){
        const keys=Object.keys(stems)
        slots.clear()
        job.lines=new Float64Array(keys.length*5)
        for(const [index,key] of keys.entries()){
          const {p1,p2,cls}=stems[key]
          slots.set(key,index*5)
          job.lines.set([p1.x,p1.y,p2.x,p2.y,Number(cls==='attr child')],index*5)
        }
        dirty=false
      }else if(pending.size){
        job.patch=new Float64Array(pending.size*6)
        let offset=0
        for(const key of pending){
          const {p1,p2,cls}=stems[key]
          job.patch.set([slots.get(key)!,p1.x,p1.y,p2.x,p2.y,Number(cls==='attr child')],offset)
          offset+=6
        }
      }
      pending.clear()
      busy=true
      const transfer=job.lines||job.patch
      worker.postMessage(job,transfer?[transfer.buffer]:[])
    }catch{stop()}
  }
  const resize=new ResizeObserver(schedule)
  resize.observe(host)
  function geometry(){
    active=edges.childElementCount>0&&!!edges.querySelector(':scope > :not(defs)')
    vectorDirty=true
    if(active)schedule()
    else {seq++;fallback()}
  }
  const changes=new MutationObserver(records=>{
    if(records.every(r=>r.type==='attributes'&&r.target instanceof SVGLineElement&&
      r.target.classList.contains('attr')&&['x1','x2','y1','y2'].includes(r.attributeName!)))return
    for(const r of records)if(r.type==='attributes')cache.delete(r.target as Element)
    geometry()
  })
  changes.observe(edges,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','d','points','x1','y1','x2','y2','cx','cy','r','stroke','stroke-width','fill','marker-end']})
  const theme=new MutationObserver(()=>{cache=new WeakMap();vectorDirty=true;schedule()})
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','class','style']})
  return {
    // A disconnected entity with automatic fields is a rigid group. Translate
    // its existing geometry and leave routing, layout and other owners alone.
    // Complex keys, manual anchors and relationships need the general layout.
    moveEntity(drag:Drag,model:Model,layout:Record<string,Layout>,drawn:WeakMap<Element,unknown>){
      const entity=drag.model
      if(disabled||!active||drag.ntype!=='entity'||!entity||entity.id!==drag.id||
         !model.entities.includes(entity)||entity.fks?.length||
         model.relationships.some(r=>r.participants.some(p=>p.entityId===entity.id))||
         model.isas.some(i=>i.parentId===entity.id||i.childIds.includes(entity.id)))return false
      const group=layout['entity:'+entity.id]
      if(!group||!group.rows.length||group.rows.length!==entity.attributes.length)return false
      for(const [i,row] of group.rows.entries()){
        const a=entity.attributes[i],stem=stems[row.attrId]
        if(row.model!==a||a.key||a.children?.length||a.x!=null||a.y!=null||
          !stem||stem.attr!==row||!stem.line.isConnected||!row.el.isConnected)return false
      }
      const box=stems[group.rows[0].attrId].parent
      const dx=entity.x+box.w/2-group.x,dy=entity.y+box.h/2-group.y
      group.x+=dx;group.y+=dy
      for(const row of group.rows){
        const stem=stems[row.attrId]
        stem.parent.x=group.x;stem.parent.y=group.y
        row.x+=dx;row.y+=dy
        const x=Math.round(row.x-row.w/2),y=Math.round(row.y-row.h/2)
        row.el.style.transform='translate('+x+'px,'+y+'px)'
        drawn.delete(row.el)
        for(const point of [stem.p1,stem.p2]){point.x+=dx;point.y+=dy}
        const line=stem.line
        line.setAttribute('x1',String(stem.p1.x));line.setAttribute('y1',String(stem.p1.y))
        line.setAttribute('x2',String(stem.p2.x));line.setAttribute('y2',String(stem.p2.y))
        pending.add(row.attrId)
      }
      patchFrame()
      return true
    },
    update(next:Record<string,Stem>){
      const keys=Object.keys(next)
      if(!dirty&&keys.length===slots.size){
        for(const key of keys){
          if(!slots.has(key)){dirty=true;break}
          if(next[key]!==stems[key])pending.add(key)
        }
      }else dirty=true
      stems=next
      if(dirty||!active)geometry()
      else if(pending.size)schedule()
    },
    view:schedule,
    destroy(){changes.disconnect();resize.disconnect();theme.disconnect();stop()}
  }
}
