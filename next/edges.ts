import {size} from './dimensions'
import {edgePoint} from './geometry'
import {commandBounds,pathBounds} from './path-geometry'
type View={x:number,y:number,s:number}
type Point={x:number,y:number}
type Box=Point&{w:number,h:number}
type Field={id:string,key?:boolean,children?:Field[],x?:number|null,y?:number|null}
type Entity=Point&{id:string,attributes:Field[],fks?:unknown[]}
type Drag={ntype:string,id:string,model:Entity}
type Participant={id:string,entityId:string,bendX?:number,bendY?:number,labelX?:number,labelY?:number}
export type RouteSegment={p1:Point,p2:Point,from:string,field:Participant,total:boolean}
type Branch={owners:string[],count:number,move:(id:string,center:Point)=>boolean}
export type ScenePath={
  branch?:Branch,
  d:string,role:'keychain'|'cross'|'dot'|'triangle'|'isa'|'route'|'total'|'slot'|'reference'|'active'|'algebra',
  from?:string,to?:string,box?:{x:number,y:number,width:number,height:number}
}
type Relation=Point&{id:string,name:string,participants:Participant[]}
type Model={entities:Entity[],relationships:Relation[],isas:{parentId:string|null,childIds:string[]}[]}
type Row=Box&{attrId:string,el:HTMLElement,model:Field}
type Layout=Point&{rows:Row[]}
type Stem={p1:Point,p2:Point,cls:string,parent:Box,attr:Box,line?:{isConnected?:boolean,setAttribute:(name:string,value:string)=>void}}
type Ink={stroke:string,width:number,alpha:number,dash?:number[]}
type Vector={bounds:number[],path:string,stroke:string,fill:string,width:number,dash:number[],alpha:number,
  fillAlpha:number,strokeAlpha:number,cap:CanvasLineCap,join:CanvasLineJoin,arrow?:number[]}
type Job={changedVectors?:[number,Vector][],patch?:Float64Array,vectors?:Vector[],seq:number,lines?:Float64Array,view:View,ratio:number,w:number,h:number,ink:Ink[]}

// This function is serialized into an isolated worker, so it has no external dependencies.
function rasterWorker(){
  let vectors:(Vector&{shape?:Path2D})[]=[]
  let lines:Float64Array=new Float64Array(0)
  let surface:OffscreenCanvas|undefined
  // A stationary camera needs only patched offsets retested against the
  // viewport. Never rescan tens of thousands of offscreen stems per drag.
  const visible=new Set<number>()
  let l=NaN,r=NaN,t=NaN,b=NaN
  function classify(i:number){
    const x=lines[i],y=lines[i+1],u=lines[i+2],v=lines[i+3]
    if(Math.max(x,u)<l||Math.min(x,u)>r||Math.max(y,v)<t||Math.min(y,v)>b)visible.delete(i)
    else visible.add(i)
  }
  const arrow=new Path2D('M-9,-5 L1,0 L-9,5 Z')
  self.onmessage=({data}:MessageEvent<Job>)=>{
    const {view:{x,y,s},seq,ratio,w,h,ink}=data
    if(data.lines) lines=data.lines
    if(data.patch){
      const patch=data.patch
      for(let i=0;i<patch.length;i+=6)lines.set(patch.subarray(i+1,i+6),patch[i])
    }
    if(data.vectors)vectors=data.vectors
    if(data.changedVectors)for(const [i,v] of data.changedVectors)vectors[i]=v
    const width=Math.ceil(w*ratio),height=Math.ceil(h*ratio)
    if(!surface||surface.width!==width||surface.height!==height)surface=new OffscreenCanvas(width,height)
    const ctx=surface.getContext('2d')!
    ctx.setTransform(s*ratio,0,0,s*ratio,x*ratio,y*ratio)
    ctx.setLineDash([])
    ctx.lineCap='round'
    const left=(-x-4)/s,right=(w-x+4)/s,top=(-y-4)/s,bottom=(h-y+4)/s
    const paths=ink.map(()=>new Path2D())
    if(data.lines||l!==left||r!==right||t!==top||b!==bottom){
      l=left;r=right;t=top;b=bottom
      visible.clear()
      for(let i=0;i<lines.length;i+=5)classify(i)
    }else if(data.patch){
      for(let i=0;i<data.patch.length;i+=6)classify(data.patch[i])
    }
    for(const i of visible){
      const a=lines[i],b=lines[i+1],c=lines[i+2],d=lines[i+3]
      const path=paths[lines[i+4]]
      path.moveTo(a,b)
      path.lineTo(c,d)
    }
    paths.forEach((path,i)=>{
      ctx.setLineDash(ink[i].dash||[])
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

// ER paths originate from the same world geometry used for hit testing
// and export. The only style dependency is the active theme's CSS palette.
function scenePaint(host:HTMLElement,paths:ScenePath[],hover?:string){
  const css=getComputedStyle(host)
  const color=(key:string)=>css.getPropertyValue(key).trim()||css.color
  const soft=color('--edge-soft'),strong=color('--edge-strong'),ink=color('--ink')
  const strokes:Ink[]=[
    {stroke:soft,width:1.7,alpha:1},{stroke:soft,width:1.6,alpha:1,dash:[5,4]},
    {stroke:color('--edge'),width:1.65,alpha:1},{stroke:strong,width:1.75,alpha:1},
    {stroke:color('--accent'),width:3,alpha:1}
  ]
  const vectors=paths.map(({d,role,from,to,box}):Vector=>{
    const geo=box||commandBounds(d)
    const {x,y,width,height}=geo
    const ref=role==='reference'||role==='active'
    const pad=ref?20:4
    const bounds=[x-pad,y-pad,x+width+pad,y+height+pad]
    if(ref||role==='algebra'||role==='slot'){
      return {bounds,path:d,fill:'none',stroke:role==='active'?strokes[4].stroke:strokes[2].stroke,
        width:ref?1.65:1.8,dash:role==='slot'?[5,4]:[],alpha:1,strokeAlpha:1,fillAlpha:1,
        cap:'butt',join:'miter',arrow:ref&&'arrow' in geo?geo.arrow as number[]:undefined}
    }
    const dot=role==='dot'||role==='cross'
    const route=role==='route'||role==='total'
    const style=strokes[hover&&(from===hover||to===hover)?4:role==='total'?3:2]
    return {path:d,bounds,dash:[],alpha:1,strokeAlpha:1,fillAlpha:1,cap:'round',join:'round',
      stroke:dot?'none':route?style.stroke:role==='keychain'?ink:strong,
      fill:dot?ink:role==='triangle'?color('--panel'):'none',width:route?style.width:1.9}
  })
  return {strokes,vectors}
}

function vectorsFor(edges:SVGElement,cache:WeakMap<Element,Vector>,indices:WeakMap<Element,number>){
  const vectors:Vector[]=[]
  // Plain relationship paths share a stylesheet and an SVG parent. Resolve
  // their paint once per class for this pass only. Keep special/inline
  // strokes independent and rebuild the palette on the next theme pass.
  const palette=new Map<string,Omit<Vector,'bounds'|'path'|'arrow'>>()
  for(const node of edges.querySelectorAll<SVGGeometryElement>(':scope > :not(.attr):not(defs):not([data-route-ink])')){
    indices.set(node,vectors.length)
    const known=cache.get(node)
    if(known){vectors.push(known);continue}
    const num=(key:string)=>Number(node.getAttribute(key))
    const cls=node.getAttribute('class')||''
    const uniform=node.localName==='path'&&node.hasAttribute('data-from')&&
      (cls==='e-line '||cls==='e-line total')&&node.getAttribute('fill')==='none'&&
      !node.matches('[style],[stroke],[stroke-width],[marker-end],[opacity],[stroke-dasharray],:hover')
    let paint=uniform?palette.get(cls):undefined
    if(!paint){
      const css=getComputedStyle(node)
      if(css.display==='none'||css.visibility==='hidden'){indices.delete(node);continue}
      paint={stroke:css.stroke,fill:css.fill,width:parseFloat(css.strokeWidth),
        dash:css.strokeDasharray==='none'?[]:css.strokeDasharray.split(/[, ]+/).map(v=>parseFloat(v)),
        cap:css.strokeLinecap as CanvasLineCap,join:css.strokeLinejoin as CanvasLineJoin,
        alpha:Number(css.opacity),strokeAlpha:Number(css.strokeOpacity),fillAlpha:Number(css.fillOpacity)}
      if(uniform)palette.set(cls,paint)
    }
    let path:string
    if(node.localName==='path')path=node.getAttribute('d')||''
    else if(node.localName==='line')path='M'+num('x1')+','+num('y1')+'L'+num('x2')+','+num('y2')
    else if(node.localName==='polygon')path='M'+node.getAttribute('points')+'Z'
    else if(node.localName==='circle'){
      const x=num('cx'),y=num('cy'),r=num('r')
      path='M'+(x-r)+','+y+'a'+r+','+r+' 0 1,0 '+(2*r)+',0a'+r+','+r+' 0 1,0 '+(-2*r)+',0'
    }else throw Error('Unsupported shape')
    const box=pathBounds(node,path),width=paint.width
    const arrow=node.hasAttribute('marker-end')?box.arrow:undefined
    const pad=Math.max(2,width*(arrow?10:2))
    const bounds=[box.x-pad,box.y-pad,box.x+box.width+pad,box.y+box.height+pad]
    const vector={bounds,path,arrow,...paint}
    cache.set(node,vector)
    vectors.push(vector)
  }
  return vectors
}
export function mountEdges(host:HTMLElement,edges:SVGElement,getView:()=>View){
  if(!window.Worker||!window.OffscreenCanvas)return
  const canvas=document.createElement('canvas')
  canvas.style.cssText='position:absolute;inset:0;pointer-events:none;transform-origin:0 0'
  canvas.setAttribute('aria-hidden','true')
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  let worker:Worker|undefined,seq=0,busy=false,dirty=false,frame=0,disabled=false
  let stems:Record<string,Stem>={},active=false
  // Slot ownership changes only when the stem set changes. Coalesce multiple
  // pointer moves while a worker job is in flight.
  const slots=new Map<string,number>(), pending=new Set<string>()
  let ink:Ink[]|undefined
  let scene:ScenePath[]|undefined
  const branches=new Map<string,number[]>()
  const curved=new Set<string>()
  let routes:RouteSegment[]=[],hover:string|undefined
  const byParticipant=new Map<Participant,number>()
  const byNode=new Map<string,number[]>(),pendingRoutes=new Set<number>()
  function routeInk({from,field,total}:RouteSegment){
    return hover&&(hover===from||hover===field.entityId)?4:total?3:2
  }
  function hoverRoutes(e:PointerEvent){
    const id=e.target instanceof Element?e.target.closest<HTMLElement>('[data-node]')?.dataset.node:undefined
    if(id===hover)return
    if((hover&&curved.has(hover))||(id&&curved.has(id)))vectorDirty=true
    if(hover)for(const i of byNode.get(hover)||[])pendingRoutes.add(i)
    hover=id
    if(id)for(const i of byNode.get(id)||[])pendingRoutes.add(i)
    if(pendingRoutes.size||vectorDirty)patchFrame()
  }
  host.addEventListener('pointerover',hoverRoutes)
  const changedVectors=new Map<number,Vector>()
  let indices=new WeakMap<Element,number>()
  let vectorDirty=true,cache=new WeakMap<Element,Vector>()
  const style=document.createElement('style')
  // Keep the geometry and interaction paths mounted, but skip layout of
  // attribute strokes once the worker bitmap covers them. Removing the
  // raster flag immediately restores all strokes during fallback.
  style.textContent=`#${edges.id}[data-raster]{opacity:0!important}
    @media screen {#${edges.id}[data-raster]>line.attr{display:none!important}}`
  type Frame={view:View,w:number,h:number,padX:number,padY:number}
  let requested:Frame|undefined,presented:Frame|undefined
  function position(frame:Frame){
    const v=getView(),scale=v.s/frame.view.s
    const x=v.x-(frame.view.x+frame.padX)*scale,y=v.y-(frame.view.y+frame.padY)*scale
    if(x>0||y>0||x+frame.w*scale<frame.w-2*frame.padX||y+frame.h*scale<frame.h-2*frame.padY)return false
    canvas.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
    return true
  }
  function fallback(){
    presented=undefined
    canvas.hidden=true
    edges.removeAttribute('data-raster')
  }
  let recover:(()=>void)|undefined
  function failWorker(){
    if(disabled)return
    stop()
    // Reconcile visible SVG only if the worker has actually failed.
    if(host.isConnected)recover?.()
  }
  let cameraTimer=0
  function stop(){
    clearTimeout(cameraTimer)
    disabled=true
    host.removeEventListener('pointerover',hoverRoutes)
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
  function camera(){
    if(!active||disabled)return
    clearTimeout(cameraTimer)
    cameraTimer=window.setTimeout(()=>{
      cameraTimer=0
      // Return to a viewport-sized backing store without exposing the SVG.
      if(presented?.padX||requested?.padX){++seq;patchFrame()}
    },180)
    // Reproject a complete frame while the worker catches up. A small margin
    // also covers short pans and zoom-outs. Never expose a clipped bitmap.
    if(!presented||!position(presented))return schedule()
    ++seq
    patchFrame()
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
        worker.onerror=failWorker
        worker.onmessage=({data:{seq:id,bitmap}})=>{
          busy=false
          if(id===seq&&active&&!disabled&&requested&&position(requested)){
            if(canvas.width!==bitmap.width)canvas.width=bitmap.width
            if(canvas.height!==bitmap.height)canvas.height=bitmap.height
            ctx!.clearRect(0,0,canvas.width,canvas.height)
            ctx!.drawImage(bitmap,0,0)
            presented=requested
            canvas.style.width=presented.w+'px'
            canvas.style.height=presented.h+'px'
            canvas.hidden=false
            if(!edges.hasAttribute('data-raster'))edges.setAttribute('data-raster','')
            if(pending.size||pendingRoutes.size||changedVectors.size)patchFrame()
          }else patchFrame()
          bitmap.close()
        }
        host.prepend(canvas)
        host.append(style)
      }
      const width=host.clientWidth,height=host.clientHeight
      if(!width||!height)return
      const padX=cameraTimer?Math.min(128,Math.ceil(width*.1)):0
      const padY=cameraTimer?Math.min(96,Math.ceil(height*.1)):0
      const w=width+2*padX,h=height+2*padY
      const view={...getView()}
      requested={view,w,h,padX,padY}
      const paint=scene&&(!ink||vectorDirty)?scenePaint(host,scene,hover):undefined
      if(paint)ink=paint.strokes
      const job:Job={seq,w,h,view:{x:view.x+padX,y:view.y+padY,s:view.s},ink:ink||[],ratio:Math.min(devicePixelRatio,2,4096/w,4096/h)}
      if(vectorDirty){
        indices=new WeakMap()
        job.vectors=paint?.vectors??vectorsFor(edges,cache,indices)
        vectorDirty=false
      }else if(changedVectors.size)job.changedVectors=[...changedVectors]
      changedVectors.clear()
      if(dirty){
        const keys=Object.keys(stems)
        slots.clear()
        job.lines=new Float64Array((keys.length+routes.length)*5)
        let offset=0
        for(const key of keys){
          const {p1,p2,cls}=stems[key]
          slots.set(key,offset)
          job.lines[offset++]=p1.x;job.lines[offset++]=p1.y
          job.lines[offset++]=p2.x;job.lines[offset++]=p2.y
          job.lines[offset++]=Number(cls==='attr child')
        }
        for(const route of routes){
          job.lines[offset++]=route.p1.x;job.lines[offset++]=route.p1.y
          job.lines[offset++]=route.p2.x;job.lines[offset++]=route.p2.y
          job.lines[offset++]=routeInk(route)
        }
        dirty=false
      }else if(pending.size||pendingRoutes.size){
        job.patch=new Float64Array((pending.size+pendingRoutes.size)*6)
        let offset=0
        for(const key of pending){
          const {p1,p2,cls}=stems[key]
          job.patch.set([slots.get(key)!,p1.x,p1.y,p2.x,p2.y,Number(cls==='attr child')],offset)
          offset+=6
        }
        for(const i of pendingRoutes){
          const route=routes[i],{p1,p2}=route
          job.patch.set([(slots.size+i)*5,p1.x,p1.y,p2.x,p2.y,routeInk(route)],offset)
          offset+=6
        }
      }
      pending.clear()
      pendingRoutes.clear()
      busy=true
      const transfer=job.lines||job.patch
      worker.postMessage(job,transfer?[transfer.buffer]:[])
    }catch{failWorker()}
  }
  const resize=new ResizeObserver(schedule)
  resize.observe(host)
  function geometry(){
    active=scene?!!(scene.length||routes.length||Object.keys(stems).length):edges.childElementCount>0&&!!edges.querySelector(':scope > :not(defs)')
    vectorDirty=true
    if(active&&scene&&presented&&position(presented)){++seq;patchFrame()}
    else if(active)schedule()
    else {seq++;fallback()}
  }
  const changes=new MutationObserver(records=>{
    let rebuild=false
    for(const record of records){
      const node=record.target
      if(record.type!=='attributes'||!(node instanceof SVGElement)){rebuild=true;continue}
      const attr=record.attributeName
      if(node instanceof SVGLineElement&&node.classList.contains('attr')&&
        ['x1','x2','y1','y2'].includes(attr!))continue
      const slot=indices.get(node),old=cache.get(node)
      if(!vectorDirty&&attr==='d'&&node instanceof SVGPathElement&&slot!==undefined&&old&&!old.arrow){
        const path=node.getAttribute('d')||''
        const box=pathBounds(node,path),pad=Math.max(2,old.width*2)
        const bounds=[box.x-pad,box.y-pad,box.x+box.width+pad,box.y+box.height+pad]
        const updated={...old,path,bounds}
        cache.set(node,updated)
        changedVectors.set(slot,updated)
      }else{cache.delete(node);rebuild=true}
    }
    if(rebuild)geometry()
    else if(changedVectors.size)patchFrame()
  })
  changes.observe(edges,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','d','points','x1','y1','x2','y2','cx','cy','r','stroke','stroke-width','fill','marker-end']})
  const theme=new MutationObserver(()=>{cache=new WeakMap();vectorDirty=true;schedule()})
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-accent','class','style']})
  // During a gesture only simple straight links can be re-routed locally.
  // Cache references for this gesture only. Reconciliation, remote updates
  // and a different drag invalidate them before the next pointer frame.
  type Link={route:number,label:HTMLElement,field:Participant,relation:Box}
  let localLinks=new WeakMap<Drag,Link[]>()
  function incident(drag:Drag,model:Model,overlay:HTMLElement,clip:(name:string,limit:number)=>string){
    const known=localLinks.get(drag)
    if(known)return known
    const links:Link[]=[]
    for(const rel of model.relationships){
      const endpoints=rel.participants.filter(p=>p.entityId===drag.id)
      if(!endpoints.length)continue
      const field=endpoints[0]
      if(endpoints.length!==1||field.bendX||field.bendY)return
      const from=CSS.escape(rel.id)
      const route=byParticipant.get(field)
      const label=overlay.querySelector<HTMLElement>('[data-rel-id="'+from+'"][data-pid="'+CSS.escape(field.id)+'"]')
      if(route===undefined||!label)return
      const {w,h}=size('relationship',clip(rel.name,14))
      links.push({field,route,label,relation:{x:rel.x+w/2,y:rel.y+h/2,w,h}})
    }
    localLinks.set(drag,links)
    return links
  }
  function reroute(links:Link[],box:Box){
    const entity={...box,ntype:'entity'}
    for(const {route,label,field,relation} of links){
      const a=edgePoint(relation,entity,{...relation,ntype:'relationship'})
      const b=edgePoint(entity,relation,entity)
      const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1
      routes[route].p1=a;routes[route].p2=b
      pendingRoutes.add(route)
      label.style.left=(a.x+.58*dx-14*dy/len+(field.labelX||0))+'px'
      label.style.top=(a.y+.58*dy+14*dx/len+(field.labelY||0))+'px'
    }
  }
  return {
    // An entity with automatic fields is a rigid group. Translate
    // its existing geometry and leave routing, layout and other owners alone.
    // Complex keys, manual anchors and special routes need the general layout.
    get nativeStems(){return !disabled},
    onFailure(callback:()=>void){recover=callback},
    moveEntity(drag:Drag,model:Model,layout:Record<string,Layout>,drawn:WeakMap<Element,unknown>,config:{lines?:string,bridges?:boolean},overlay:HTMLElement,clip:(name:string,limit:number)=>string,mark:(el:HTMLElement,x:number,y:number,w:number,h:number)=>void){
      const entity=drag.model
      if(disabled||!active||drag.ntype!=='entity'||!entity||entity.id!==drag.id||
         !model.entities.includes(entity)||entity.fks?.length||
         config.bridges||(config.lines&&config.lines!=='straight'))return false
      // Validate the entire subtree before changing any cached coordinates.
      const groups:Layout[]=[]
      function collect(key:string,attrs:Field[]):boolean{
        const layer=layout[key]
        if(!layer?.rows.length||layer.rows.length!==attrs.length)return false
        groups.push(layer)
        for(const [i,row] of layer.rows.entries()){
          const a=attrs[i],stem=stems[row.attrId]
          if(row.model!==a||a.key||a.x!=null||a.y!=null||
             !stem||stem.attr!==row||!row.el.isConnected)return false
          if(a.children?.length&&!collect('attr:'+a.id,a.children))return false
        }
        return true
      }
      if(!collect('entity:'+entity.id,entity.attributes))return false
      const group=groups[0]
      const links=incident(drag,model,overlay,clip)
      if(!links||links.some(l=>!l.label.isConnected))return false
      const box=stems[group.rows[0].attrId].parent
      const dx=entity.x+box.w/2-group.x,dy=entity.y+box.h/2-group.y
      if(!dx&&!dy)return true
      for(const layer of groups){
        layer.x+=dx;layer.y+=dy
      }
      for(const layer of groups)for(const row of layer.rows){
        const stem=stems[row.attrId]
        stem.parent.x=layer.x;stem.parent.y=layer.y
        row.x+=dx;row.y+=dy
        const x=Math.round(row.x-row.w/2),y=Math.round(row.y-row.h/2)
        row.el.style.transform='translate('+x+'px,'+y+'px)'
        mark(row.el,x,y,row.w,row.h)
        drawn.delete(row.el)
        for(const point of [stem.p1,stem.p2]){point.x+=dx;point.y+=dy}
        pending.add(row.attrId)
      }
      reroute(links,box)
      // Each ISA owns consecutive vector slots for its triangle, trunk and drops.
      // Only hit geometry waits for pointer-up, when capture ends.
      if(scene)for(const index of branches.get(entity.id)||[]){
        const branch=scene[index].branch!
        if(!branch.move(entity.id,box))return false
        if(vectorDirty)continue
        const local=scenePaint(host,scene.slice(index,index+branch.count),hover)
        local.vectors.forEach((v,i)=>changedVectors.set(index+i,v))
      }
      patchFrame()
      return true
    },
    update(next:Record<string,Stem>,segments:RouteSegment[]=[],special:ScenePath[]=[]){
      if(disabled)return
      if(scene?.length||special.length)vectorDirty=true
      scene=special
      branches.clear()
      for(const [i,path] of special.entries()){
        for(const owner of path.branch?.owners||[]){
          const indices=branches.get(owner)
          if(indices)indices.push(i)
          else branches.set(owner,[i])
        }
      }
      curved.clear()
      for(const path of scene){
        if(path.from)curved.add(path.from)
        if(path.to)curved.add(path.to)
      }
      localLinks=new WeakMap()
      if(routes.length||segments.length){
        dirty=true
        ink=undefined
        routes=segments
        byNode.clear();byParticipant.clear();pendingRoutes.clear()
        for(const [i,route] of routes.entries()){
          byParticipant.set(route.field,i)
          for(const id of [route.from,route.field.entityId]){
            const incident=byNode.get(id)
            if(incident)incident.push(i)
            else byNode.set(id,[i])
          }
        }
      }
      const keys=Object.keys(next)
      if(!dirty&&keys.length===slots.size){
        for(const key of keys){
          if(!slots.has(key)){dirty=true;break}
          if(next[key]!==stems[key])pending.add(key)
        }
      }else dirty=true
      stems=next
      if(dirty||vectorDirty||!active)geometry()
      else if(pending.size)patchFrame()
    },
    view:camera,
    destroy(){recover=undefined;changes.disconnect();resize.disconnect();theme.disconnect();stop()}
  }
}
