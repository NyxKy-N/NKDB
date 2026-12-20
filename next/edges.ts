import {size} from './dimensions'
import {edgePoint} from './geometry'
import {commandBounds} from './path-geometry'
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
function rasterWorker(target?:HTMLCanvasElement){
  let vectors:(Vector&{shape?:Path2D})[]=[]
  let lines:Float64Array=new Float64Array(0)
  let surface:OffscreenCanvas|undefined
  // A stationary camera needs only patched offsets retested against the
  // viewport. Never rescan tens of thousands of offscreen stems per drag.
  const visible=new Set<number>()
  let lastRatio=0
  let l=NaN,r=NaN,t=NaN,b=NaN
  function classify(i:number){
    const x=lines[i],y=lines[i+1],u=lines[i+2],v=lines[i+3]
    if(Math.max(x,u)<l||Math.min(x,u)>r||Math.max(y,v)<t||Math.min(y,v)>b)visible.delete(i)
    else visible.add(i)
  }
  const arrow=new Path2D('M-9,-5 L1,0 L-9,5 Z')
  return (data:Job)=>{
    const {view:{x,y,s},seq,ratio,w,h,ink}=data
    const width=Math.ceil(w*ratio),height=Math.ceil(h*ratio)
    const left=(-x-4)/s,right=(w-x+4)/s,top=(-y-4)/s,bottom=(h-y+4)/s
    const reset=data.lines||l!==left||r!==right||t!==top||b!==bottom
    // A worker transfers ownership of its whole bitmap after each paint.
    // Only the persistent main-thread layer can safely retain untouched pixels.
    let region=!!(target&&!reset&&data.patch&&data.patch.length<=144&&
      !data.changedVectors&&!data.vectors&&lastRatio===ratio&&
      target.width===width&&target.height===height)
    lastRatio=ratio
    let x0=width,y0=height,x1=0,y1=0
    if(data.lines)lines=data.lines
    if(data.patch){
      const patch=data.patch
      for(let i=0;i<patch.length;i+=6){
        const j=patch[i]
        if(region){
          // Include both stroke footprints, with rounded device-pixel edges.
          const pad=2+2*s*ratio
          x0=Math.min(x0,Math.floor((x+s*Math.min(lines[j],lines[j+2],patch[i+1],patch[i+3]))*ratio-pad))
          y0=Math.min(y0,Math.floor((y+s*Math.min(lines[j+1],lines[j+3],patch[i+2],patch[i+4]))*ratio-pad))
          x1=Math.max(x1,Math.ceil((x+s*Math.max(lines[j],lines[j+2],patch[i+1],patch[i+3]))*ratio+pad))
          y1=Math.max(y1,Math.ceil((y+s*Math.max(lines[j+1],lines[j+3],patch[i+2],patch[i+4]))*ratio+pad))
        }
        lines[j]=patch[i+1];lines[j+1]=patch[i+2];lines[j+2]=patch[i+3]
        lines[j+3]=patch[i+4];lines[j+4]=patch[i+5]
      }
    }
    if(data.vectors)vectors=data.vectors
    if(data.changedVectors)for(const [i,v] of data.changedVectors)vectors[i]=v
    if(target){
      if(target.width!==width)target.width=width
      if(target.height!==height)target.height=height
    }else if(!surface||surface.width!==width||surface.height!==height)surface=new OffscreenCanvas(width,height)
    const ctx=target?target.getContext('2d'):surface!.getContext('2d')
    if(!ctx||ctx.isContextLost?.())throw Error('Canvas context lost')
    if(target){
      ctx.resetTransform()
      x0=Math.max(0,x0);y0=Math.max(0,y0)
      x1=Math.min(width,x1);y1=Math.min(height,y1)
      region=region&&x1>x0&&y1>y0&&(x1-x0)*(y1-y0)<width*height*.4
      if(region){
        ctx.save()
        ctx.beginPath();ctx.rect(x0,y0,x1-x0,y1-y0);ctx.clip()
        ctx.clearRect(x0,y0,x1-x0,y1-y0)
      }else ctx.clearRect(0,0,width,height)
    }
    ctx.setTransform(s*ratio,0,0,s*ratio,x*ratio,y*ratio)
    ctx.setLineDash([])
    ctx.lineCap='round'
    const paths=ink.map(()=>new Path2D())
    if(reset){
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
    if(target){if(region)ctx.restore();return}
    const bitmap=surface!.transferToImageBitmap()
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

export function mountEdges(host:HTMLElement,edges:SVGElement,getView:()=>View){
  if(!window.Path2D)return
  function newLayer(){
    const layer=document.createElement('canvas')
    layer.style.cssText='position:absolute;inset:0;pointer-events:none;transform-origin:0 0'
    layer.setAttribute('aria-hidden','true')
    layer.addEventListener('contextlost',failWorker)
    return layer
  }
  let canvas=newLayer()
  let presenter:ImageBitmapRenderingContext|null=null
  if(window.Worker&&window.OffscreenCanvas){
    try{presenter=canvas.getContext('bitmaprenderer')}catch{}
  }
  let ctx=presenter?null:canvas.getContext('2d')
  if(!ctx&&!presenter)return
  let local:ReturnType<typeof rasterWorker>|undefined
  let timeout=0
  let worker:Worker|undefined,seq=0,busy=false,dirty=false,frame=0,disabled=false
  let stems:Record<string,Stem>={},active=false
  // Slot ownership changes only when the stem set changes. Coalesce multiple
  // pointer moves while a worker job is in flight.
  const slots=new Map<string,number>(), pending=new Set<string>()
  let ink:Ink[]|undefined
  let scene:ScenePath[]=[]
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
  let vectorDirty=true
  const style=document.createElement('style')
  // Screen geometry arrives exclusively through update(). The fallback
  // surface is populated by the owning editor only on worker failure.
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
    if(!local&&host.isConnected){
      try{
        // A transferred buffer is detached. Rebuild all slots from scene
        // geometry before accepting patches on the replacement layer.
        clearTimeout(timeout)
        worker?.terminate()
        worker=undefined
        busy=false
        const fresh=newLayer()
        ctx=fresh.getContext('2d')
        if(!ctx)throw Error('No Canvas2D')
        local=rasterWorker(fresh)
        presenter=null
        canvas.removeEventListener('contextlost',failWorker)
        canvas.remove()
        canvas=fresh
        dirty=vectorDirty=true
        schedule()
        return
      }catch{}
    }
    stop()
    // Both raster paths failed. Reconcile SVG from the current model.
    if(host.isConnected)recover?.()
  }
  let cameraTimer=0
  function stop(){
    clearTimeout(timeout)
    canvas.removeEventListener('contextlost',failWorker)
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
  function show(frame:Frame){
    if(!canvas.dataset.edgeRenderer)canvas.dataset.edgeRenderer=local?"local":"worker"
    presented=frame
    canvas.style.width=frame.w+'px'
    canvas.style.height=frame.h+'px'
    canvas.hidden=false
    if(!edges.hasAttribute('data-raster'))edges.setAttribute('data-raster','')
  }
  let width=0,height=0
  function draw(){
    frame=0
    if(!active||disabled||!host.isConnected)return
    try{
      if(!worker&&!local&&(!window.Worker||!window.OffscreenCanvas))local=rasterWorker(canvas)
      if(!worker&&!local){
        const url=URL.createObjectURL(new Blob(['const draw=('+rasterWorker.toString()+')();self.onmessage=e=>draw(e.data)'],{type:'text/javascript'}))
        try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
        const source=worker
        worker.onerror=e=>{e.preventDefault();if(worker===source)failWorker()}
        worker.onmessageerror=()=>{if(worker===source)failWorker()}
        worker.onmessage=({data:{seq:id,bitmap}})=>{
          try{
            if(worker!==source||disabled)return
            clearTimeout(timeout)
            busy=false
            if(id===seq&&active&&!disabled&&requested&&position(requested)){
              if(canvas.width!==bitmap.width)canvas.width=bitmap.width
              if(canvas.height!==bitmap.height)canvas.height=bitmap.height
              if(presenter)presenter.transferFromImageBitmap(bitmap)
              else{
                ctx!.globalCompositeOperation='copy'
                ctx!.drawImage(bitmap,0,0)
              }
              show(requested)
              if(vectorDirty||pending.size||pendingRoutes.size||changedVectors.size)patchFrame()
            }else patchFrame()
          }catch{failWorker()}finally{bitmap.close()}
        }
      }
      if(!canvas.parentNode)host.prepend(canvas)
      if(!style.parentNode)host.append(style)
      if(!width||!height){width=host.clientWidth;height=host.clientHeight}
      if(!width||!height)return
      const padX=cameraTimer?Math.min(128,Math.ceil(width*.1)):0
      const padY=cameraTimer?Math.min(96,Math.ceil(height*.1)):0
      const w=width+2*padX,h=height+2*padY
      const view={...getView()}
      requested={view,w,h,padX,padY}
      const paint=(!ink||vectorDirty)?scenePaint(host,scene,hover):undefined
      if(paint)ink=paint.strokes
      const job:Job={seq,w,h,view:{x:view.x+padX,y:view.y+padY,s:view.s},ink:ink||[],ratio:Math.min(devicePixelRatio,2,4096/w,4096/h)}
      if(vectorDirty){
        job.vectors=paint!.vectors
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
      if(local){
        local(job)
        if(position(requested))show(requested)
        return
      }
      busy=true
      const transfer=job.lines||job.patch
      // A terminated or stalled worker may never fire onerror.
      timeout=window.setTimeout(failWorker,5000)
      worker!.postMessage(job,transfer?[transfer.buffer]:[])
    }catch{failWorker()}
  }
  const resize=new ResizeObserver(()=>{width=host.clientWidth;height=host.clientHeight;schedule()})
  resize.observe(host)
  function geometry(){
    active=!!(scene.length||routes.length||Object.keys(stems).length)
    vectorDirty=true
    if(active&&presented&&position(presented)){++seq;patchFrame()}
    else if(active)schedule()
    else {seq++;fallback()}
  }
  const theme=new MutationObserver(()=>{vectorDirty=true;schedule()})
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-accent','class','style']})
  // During a gesture only simple straight links can be re-routed locally.
  // Cache references for this gesture only. Reconciliation, remote updates
  // and a different drag invalidate them before the next pointer frame.
  type Link={route:number,field:Participant,relation:Box}
  let localLinks=new WeakMap<Drag,Link[]>()
  function incident(drag:Drag,model:Model,clip:(name:string,limit:number)=>string){
    const known=localLinks.get(drag)
    if(known)return known
    const links:Link[]=[]
    for(const rel of model.relationships){
      let field:Participant|undefined
      for(const participant of rel.participants){
        if(participant.entityId!==drag.id)continue
        if(field||participant.bendX||participant.bendY)return
        field=participant
      }
      if(!field)continue
      const route=byParticipant.get(field)
      if(route===undefined)return
      const {w,h}=size('relationship',clip(rel.name,14))
      links.push({field,route,relation:{x:rel.x+w/2,y:rel.y+h/2,w,h}})
    }
    localLinks.set(drag,links)
    return links
  }
  type MoveCard=(relId:string,pid:string,x:number,y:number)=>void
  function reroute(links:Link[],box:Box,moveCard:MoveCard){
    const entity={...box,ntype:'entity'}
    for(const {route,field,relation} of links){
      const a=edgePoint(relation,entity,{...relation,ntype:'relationship'})
      const b=edgePoint(entity,relation,entity)
      const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1
      routes[route].p1=a;routes[route].p2=b
      pendingRoutes.add(route)
      moveCard(routes[route].from,field.id,a.x+.58*dx-14*dy/len+(field.labelX||0),a.y+.58*dy+14*dx/len+(field.labelY||0))
    }
  }
  return {
    // An entity with automatic fields is a rigid group. Translate
    // its existing geometry and leave routing, layout and other owners alone.
    // Complex keys, manual anchors and special routes need the general layout.
    get nativeStems(){return !disabled},
    onFailure(callback:()=>void){recover=callback},
    moveEntity(drag:Drag,model:Model,layout:Record<string,Layout>,drawn:WeakMap<Element,unknown>,config:{lines?:string,bridges?:boolean},moveCard:MoveCard,clip:(name:string,limit:number)=>string,mark:(el:HTMLElement,x:number,y:number,w:number,h:number,translationOnly:boolean)=>void){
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
      const links=incident(drag,model,clip)
      if(!links)return false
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
        mark(row.el,x,y,row.w,row.h,true)
        drawn.delete(row.el)
        for(const point of [stem.p1,stem.p2]){point.x+=dx;point.y+=dy}
        pending.add(row.attrId)
      }
      reroute(links,box,moveCard)
      // Each ISA owns consecutive vector slots for its triangle, trunk and drops.
      // Only hit geometry waits for pointer-up, when capture ends.
      for(const index of branches.get(entity.id)||[]){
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
      if(scene.length||special.length)vectorDirty=true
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
    destroy(){recover=undefined;resize.disconnect();theme.disconnect();stop()}
  }
}
