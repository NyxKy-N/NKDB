import {rasterWorker} from './edge-raster'
import {currentProfile} from './performance-profile'
import {size} from './dimensions'
import {edgePoint} from './geometry'
import {commandBounds} from './path-geometry'
type View={x:number,y:number,s:number}
type Point={x:number,y:number}
type Box=Point&{w:number,h:number}
type Field={id:string,key?:boolean,children?:Field[],x?:number|null,y?:number|null}
type Entity=Point&{id:string,name:string,attributes:Field[],fks?:unknown[]}
type Drag={ntype:string,id:string,model:Entity}
type Participant={id:string,entityId:string,bendX?:number,bendY?:number,labelX?:number,labelY?:number}
export type RouteSegment={p1:Point,p2:Point,from:string,field:Participant,total:boolean,fromBox:Box,toBox:Box,external?:boolean}
type Branch={owners:string[],count:number,move:(id:string,center:Point)=>boolean}
export type ScenePath={
  branch?:Branch,
  d:string,role:'keychain'|'cross'|'dot'|'triangle'|'isa'|'route'|'total'|'constraint'|'slot'|'reference'|'active'|'algebra',
  from?:string,to?:string,box?:{x:number,y:number,width:number,height:number}
}
type Relation=Point&{id:string,name:string,participants:Participant[]}
type Model={entities:Entity[],relationships:Relation[],isas:{parentId:string|null,childIds:string[]}[]}
type Row=Box&{attrId:string,el:HTMLElement,model:Field}
type Layout=Point&{rows:Row[]}
type Stem={p1:Point,p2:Point,cls:string,parent:Box,attr:Box,line?:{isConnected?:boolean,setAttribute:(name:string,value:string)=>void}}
type Ink={stroke:string,width:number,alpha:number,dash?:number[]}
export type Vector={bounds:number[],path:string,stroke:string,fill:string,width:number,dash:number[],alpha:number,
  fillAlpha:number,strokeAlpha:number,cap:CanvasLineCap,join:CanvasLineJoin,arrow?:number[]}
export type Job={pairedRoutes?:boolean,fast:boolean,changedVectors?:[number,Vector][],patch?:Float64Array,vectors?:Vector[],seq:number,revision:number,lines?:Float64Array,view:View,ratio:number,w:number,h:number,ink:Ink[]}

// ER paths originate from the same world geometry used for hit testing
// and export. The only style dependency is the active theme's CSS palette.
function scenePaint(host:HTMLElement,paths:ScenePath[],hover?:string){
  const css=getComputedStyle(host)
  const color=(key:string)=>css.getPropertyValue(key).trim()||css.color
  const soft=color('--edge-soft'),strong=color('--edge-strong'),ink=color('--ink')
  const strokes:Ink[]=[
    {stroke:soft,width:1.7,alpha:1},{stroke:soft,width:1.6,alpha:1,dash:[5,4]},
    {stroke:color('--edge'),width:1.65,alpha:1},{stroke:strong,width:1.45,alpha:1},
    {stroke:color('--accent'),width:3,alpha:1},{stroke:color('--accent'),width:1.85,alpha:1}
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
    if(role==='constraint'){
      return {bounds,path:d,fill:'none',stroke:strong,width:1.4,dash:[5,4],alpha:.8,strokeAlpha:1,fillAlpha:1,cap:'round',join:'round'}
    }
    const dot=role==='dot'||role==='cross'
    const route=role==='route'||role==='total'
    const hovered=!!(hover&&(from===hover||to===hover))
    const style=strokes[hovered?(role==='total'?5:4):role==='total'?3:2]
    return {path:d,bounds,dash:[],alpha:1,strokeAlpha:1,fillAlpha:1,cap:'round',join:'round',
      stroke:dot?'none':route?style.stroke:role==='keychain'?ink:strong,
      fill:dot?ink:role==='triangle'?color('--panel'):'none',width:route?style.width:1.9}
  })
  return {strokes,vectors}
}

export function mountEdges(host:HTMLElement,edges:SVGElement,getView:()=>View,gesture?:()=>object|null){
  if(!window.Path2D)return
  function newLayer(){
    const layer=document.createElement('canvas')
    layer.style.cssText='position:absolute;inset:0;pointer-events:none;transform-origin:0 0'
    layer.setAttribute('aria-hidden','true')
    layer.addEventListener('contextlost',failWorker)
    return layer
  }
  let fast=currentProfile()==='fast'
  function profileChange(){
    fast=currentProfile()==='fast'
    schedule()
  }
  let canvas=newLayer()
  let presenter:ImageBitmapRenderingContext|null=null
  // Gecko can destroy an imported PTexture while the old editor is being
  // detached after resize (OpRemoveTexture). Copy the same worker bitmap at
  // native resolution into a canvas-owned backing store on that compositor.
  const gecko=CSS.supports('-moz-appearance','none')
  if(window.Worker&&window.OffscreenCanvas&&!gecko){
    try{presenter=canvas.getContext('bitmaprenderer')}catch{}
  }
  let ctx=presenter?null:canvas.getContext('2d')
  if(!ctx&&!presenter)return
  let local:ReturnType<typeof rasterWorker>|undefined
  let timeout=0
  let worker:Worker|undefined,seq=0,revision=0,busy=false,dirty=false,frame=0,disabled=false
  let stems:Record<string,Stem>={},active=false
  // Slot ownership changes only when the stem set changes. Coalesce multiple
  // pointer moves while a worker job is in flight.
  const slots=new Map<string,number>(), pending=new Set<string>()
  let ink:Ink[]|undefined
  let scene:ScenePath[]=[]
  const branches=new Map<string,number[]>()
  const curved=new Set<string>()
  let routes:RouteSegment[]=[],hover:string|undefined
  const byNode=new Map<string,number[]>(),pendingRoutes=new Set<number>()
  const routeSlots:number[]=[]
  // Participants are editable objects. Snapshot the destination ID when
  // indexing so an in-place retarget cannot leave a stale adjacency list.
  const destinations:string[]=[]
  function sameSegment(a:{p1:Point,p2:Point},b:{p1:Point,p2:Point}){
    return a.p1.x===b.p1.x&&a.p1.y===b.p1.y&&a.p2.x===b.p2.x&&a.p2.y===b.p2.y
  }
  function routeInk({from,field,total}:RouteSegment){
    const hovered=!!(hover&&(hover===from||hover===field.entityId))
    return hovered?(total?5:4):total?3:2
  }
  function hoverRoutes(e:Event){
    const id=e.type==='pointerover'&&e.target instanceof Element&&(host.id!=='erCanvas'||!gesture?.()&&window.nkMotion?.enabled('hover')&&!document.documentElement.dataset.roomStatic)?e.target.closest<HTMLElement>('[data-node]')?.dataset.node:undefined
    if(id===hover)return
    if((hover&&curved.has(hover))||(id&&curved.has(id)))vectorDirty=true
    if(hover)for(const i of byNode.get(hover)||[])pendingRoutes.add(i)
    hover=id
    if(host.id==='erCanvas'){
      const related=new Set<string>()
      if(id&&routes.length+scene.length<=180){
        for(const i of byNode.get(id)||[]){
          const r=routes[i]
          related.add(r.from===id?r.field.entityId:r.from)
        }
        for(const p of scene){
          if(p.from===id&&p.to)related.add(p.to)
          if(p.to===id&&p.from)related.add(p.from)
        }
      }
      host.dispatchEvent(new CustomEvent('nk:er-neighbors',{detail:[...related]}))
    }
    if(id)for(const i of byNode.get(id)||[])pendingRoutes.add(i)
    if(pendingRoutes.size||vectorDirty){revision++;patchFrame()}
  }
  host.addEventListener('pointerover',hoverRoutes)
  if(host.id==='erCanvas'){
    host.addEventListener('pointerleave',hoverRoutes)
    host.addEventListener('pointerdown',hoverRoutes)
    window.addEventListener('nk:room-motion',hoverRoutes)
    window.addEventListener('nk:motion',hoverRoutes)
  }
  window.addEventListener('nk:performance',profileChange)
  const changedVectors=new Map<number,Vector>()
  let vectorDirty=true
  const style=document.createElement('style')
  // Screen geometry arrives exclusively through update(). The fallback
  // surface is populated by the owning editor only on worker failure.
  style.textContent=`#${edges.id}[data-raster]{opacity:0!important}
    @media screen {#${edges.id}[data-raster]>line.attr{display:none!important}}`
  type Frame={view:View,w:number,h:number,padX:number,padY:number,revision:number}
  let requested:Frame|undefined,presented:Frame|undefined
  let moving:object|null|undefined
  let invalidated=0
  function position(frame:Frame,partial=false){
    const v=getView(),scale=v.s/frame.view.s
    const x=v.x-(frame.view.x+frame.padX)*scale,y=v.y-(frame.view.y+frame.padY)*scale
    const right=x+frame.w*scale,bottom=y+frame.h*scale
    const width=frame.w-2*frame.padX,height=frame.h-2*frame.padY
    if(partial){
      // Reproject only the intersection. Newly revealed margins are filled
      // by the next worker frame, never by stretching the old edge geometry.
      if(x>=width||y>=height||right<=0||bottom<=0)return false
    }else if(x>0||y>0||right<width||bottom<height)return false
    canvas.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
    return true
  }
  function fallback(){
    presented=undefined
    canvas.hidden=true
    edges.removeAttribute('data-raster')
  }
  let recover:(()=>void)|undefined
  function decodeFailed(event:Event){
    if(event.currentTarget===worker)failWorker()
  }
  function releaseWorker(){
    clearTimeout(timeout)
    moving=null
    worker?.removeEventListener('messageerror',decodeFailed)
    worker?.terminate()
    worker=undefined
    requested=undefined
    busy=false
  }
  function releaseCanvas(){
    canvas.removeEventListener('contextlost',failWorker)
    canvas.remove()
    canvas.width=canvas.height=0
    presenter=null
    ctx=null
  }
  function failWorker(){
    if(disabled)return
    if(!local&&host.isConnected){
      try{
        // A transferred buffer is detached. Rebuild all slots from scene
        // geometry before accepting patches on the replacement layer.
        releaseWorker()
        fallback()
        releaseCanvas()
        canvas=newLayer()
        ctx=canvas.getContext('2d')
        if(!ctx)throw Error('No Canvas2D')
        local=rasterWorker(canvas)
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
    if(disabled)return
    disabled=true
    resize.disconnect()
    theme.disconnect()
    releaseWorker()
    clearTimeout(cameraTimer)
    host.removeEventListener('pointerover',hoverRoutes)
    if(host.id==='erCanvas'){
      host.removeEventListener('pointerleave',hoverRoutes)
      host.removeEventListener('pointerdown',hoverRoutes)
      window.removeEventListener('nk:room-motion',hoverRoutes)
      window.removeEventListener('nk:motion',hoverRoutes)
    }
    window.removeEventListener('nk:performance',profileChange)
    fallback()
    cancelAnimationFrame(frame)
    releaseCanvas()
    local=undefined
    routes=[];scene=[];stems={}
    slots.clear();pending.clear();pendingRoutes.clear();changedVectors.clear();routeSlots.length=0
    byNode.clear();destinations.length=0;branches.clear();curved.clear()
    style.remove()
  }
  function schedule(){
    if(!active||disabled)return
    // Theme and renderer changes invalidate even a frame
    // whose model revision is still current.
    invalidated=++seq
    fallback()
    if(!busy&&!frame)frame=requestAnimationFrame(draw)
  }
  function camera(){
    if(!active||disabled)return
    clearTimeout(cameraTimer)
    cameraTimer=window.setTimeout(function trimOverscan(){
      // Reallocating both backing stores during a drag interrupts the
      // stream of small incident-edge updates. Keep the same bounded pad
      // until capture ends, even when the last wheel event was long ago.
      if(gesture?.()&&active&&!disabled){
        cameraTimer=window.setTimeout(trimOverscan,120)
        return
      }
      cameraTimer=0
      // Return to a viewport-sized backing store without exposing the SVG.
      if(presented?.padX||requested?.padX){++seq;patchFrame()}
    },180)
    // The raster path has no live SVG fallback. A zoom-out beyond the
    // overscan must retain the shared area instead of blinking every edge.
    if(presented&&!position(presented,presented.revision===revision))fallback()
    ++seq
    patchFrame()
  }
  // pointerMove has already coalesced input into a single animation frame.
  // Dispatch now instead of waiting for a second frame. Busy workers consume
  // the accumulated patches on completion.
  function flushDrag(){
    if(!frame||busy||disabled||!active)return
    cancelAnimationFrame(frame)
    draw()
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
  let width=0,height=0,inflight=0
  function draw(){
    frame=0
    if(!active||disabled||!host.isConnected)return
    try{
      if(!worker&&!local&&(!window.Worker||!window.OffscreenCanvas))local=rasterWorker(canvas)
      if(!worker&&!local){
        worker=new Worker(new URL('assets/js/edge-worker.js',document.baseURI))
        const source=worker
        worker.onerror=e=>{e.preventDefault();if(worker===source)failWorker()}
        worker.addEventListener('messageerror',decodeFailed)
        worker.onmessage=({data:{seq:id,revision:version,batched,bitmap}})=>{
          // Only the outstanding job may release the in-flight slot. A
          // duplicate late reply must not cancel a newer request's watchdog.
          try{
            if(worker!==source||disabled||!busy||id!==inflight)return
            clearTimeout(timeout)
            busy=false
            // Complex routes are rebuilt every pointer frame. A worker that
            // takes longer than one frame would otherwise discard every bitmap.
            // Gesture frames remain bound to the exact pointer owner. A
            // camera-only reprojection may lag, but never cross a revision,
            // theme invalidation, or a new gesture.
            const current=id===seq&&version===revision
            const intermediate=moving && moving===gesture?.()
            const reproject=!current&&!moving&&!gesture?.()&&id>invalidated&&version===revision
            moving=null
            if((current||intermediate||reproject)&&active&&requested&&position(requested,reproject)){
              if(canvas.width!==bitmap.width)canvas.width=bitmap.width
              if(canvas.height!==bitmap.height)canvas.height=bitmap.height
              if(presenter)presenter.transferFromImageBitmap(bitmap)
              else{
                ctx!.globalCompositeOperation='copy'
                ctx!.drawImage(bitmap,0,0)
              }
              const mode=batched?'webgl2':'canvas'
              if(canvas.dataset.stems!==mode)canvas.dataset.stems=mode
              show(requested)
              if(!current||vectorDirty||pending.size||pendingRoutes.size||changedVectors.size){
                // Send the latest small patch while the worker is free.
                // Full scene rebuilds still coalesce at the next paint.
                if(gesture?.()&&!dirty&&!vectorDirty&&
                   (pending.size||pendingRoutes.size||changedVectors.size)&&
                   pending.size+pendingRoutes.size+changedVectors.size<=64){
                  if(frame)cancelAnimationFrame(frame)
                  draw()
                }
                else patchFrame()
              }
            }else if(active&&gesture?.()&&!disabled){
              // A pre-gesture reply cannot be shown over a moved node.
              // Dispatch the newest geometry without a second RAF delay.
              if(frame)cancelAnimationFrame(frame)
              draw()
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
      requested={view,w,h,padX,padY,revision}
      const paint=(!ink||vectorDirty)?scenePaint(host,scene,hover):undefined
      if(paint)ink=paint.strokes
      const job:Job={pairedRoutes:true,fast,seq:++seq,revision,w,h,view:{x:view.x+padX,y:view.y+padY,s:view.s},ink:ink||[],ratio:Math.min(devicePixelRatio,2,4096/w,4096/h)}
      if(vectorDirty){
        job.vectors=paint!.vectors
        vectorDirty=false
      }else if(changedVectors.size)job.changedVectors=[...changedVectors]
      changedVectors.clear()
      if(dirty){
        const keys=Object.keys(stems)
        slots.clear()
        routeSlots.length=routes.length
        job.lines=new Float64Array((keys.length+routes.length)*5)
        let offset=0
        for(const key of keys){
          const {p1,p2,cls}=stems[key]
          slots.set(key,offset)
          job.lines[offset++]=p1.x;job.lines[offset++]=p1.y
          job.lines[offset++]=p2.x;job.lines[offset++]=p2.y
          job.lines[offset++]=Number(cls==='attr child')
        }
        for(let i=0;i<routes.length;i++){
          const route=routes[i]
          routeSlots[i]=offset
          const style=routeInk(route)
          job.lines[offset++]=route.p1.x;job.lines[offset++]=route.p1.y
          job.lines[offset++]=route.p2.x;job.lines[offset++]=route.p2.y
          job.lines[offset++]=style
        }
        dirty=false
      }else if(pending.size||pendingRoutes.size){
        job.patch=new Float64Array((pending.size+pendingRoutes.size)*6)
        let offset=0
        for(const key of pending){
          const {p1,p2,cls}=stems[key]
          job.patch[offset++]=slots.get(key)!
          job.patch[offset++]=p1.x;job.patch[offset++]=p1.y
          job.patch[offset++]=p2.x;job.patch[offset++]=p2.y
          job.patch[offset++]=Number(cls==='attr child')
        }
        for(const i of pendingRoutes){
          const route=routes[i],{p1,p2}=route
          const slot=routeSlots[i],style=routeInk(route)
          job.patch[offset++]=slot
          job.patch[offset++]=p1.x;job.patch[offset++]=p1.y
          job.patch[offset++]=p2.x;job.patch[offset++]=p2.y
          job.patch[offset++]=style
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
      moving=gesture?.()
      inflight=job.seq
      const transfer=job.lines||job.patch
      // A terminated or stalled worker may never fire onerror.
      timeout=window.setTimeout(failWorker,5000)
      worker!.postMessage(job,transfer?[transfer.buffer]:[])
    }catch{failWorker()}
  }
  const resize=new ResizeObserver(([{contentRect}])=>{
    // The drawing surface has no padding. Read the observed size without
    // forcing layout after another observer has changed the projection.
    const w=Math.round(contentRect.width),h=Math.round(contentRect.height)
    if(width===w&&height===h)return
    width=w;height=h
    // A splitter changes the clipping rectangle, not the world coordinates.
    // Keep the previous bitmap at its own CSS size and let same-scene replies
    // fill uncovered margins until the worker reaches the newest dimensions.
    if(!active||disabled||!w||!h)return
    ++seq
    patchFrame()
  })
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
  // Verify membership in constant time throughout an active drag. A
  // deletion, reorder or remote replacement invalidates the slot.
  const dragSlots=new WeakMap<Drag,number>()
  function currentOwner(drag:Drag,rows:Point[]){
    const slot=dragSlots.get(drag)
    if(slot!==undefined&&rows[slot]===drag.model)return true
    const found=rows.indexOf(drag.model)
    if(found<0)return false
    dragSlots.set(drag,found)
    return true
  }
  type MoveCard=(relId:string,pid:string,x:number,y:number)=>void
  function reroute(links:number[],box:Box,relationDrag:boolean,moveCard:MoveCard){
    for(const route of links){
      const {fromBox,toBox,field}=routes[route]
      const relation={...(relationDrag?box:fromBox),ntype:'relationship'}
      const entity={...(relationDrag?toBox:box),ntype:'entity'}
      const a=edgePoint(relation,entity,relation)
      const b=edgePoint(entity,relation,entity)
      const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1
      routes[route].p1=a;routes[route].p2=b
      pendingRoutes.add(route)
      moveCard(routes[route].from,field.id,a.x+.58*dx-14*dy/len+(field.labelX||0),a.y+.58*dy+14*dx/len+(field.labelY||0))
    }
  }
  return {
    // An owner with automatic fields is a rigid group. Translate
    // its existing geometry and leave routing, layout and other owners alone.
    // Complex keys, manual anchors and special routes need the general layout.
    flushDrag,
    get nativeStems(){return !disabled},
    onFailure(callback:()=>void){recover=callback},
    moveEntity(drag:Drag,model:Model,layout:Record<string,Layout>,drawn:WeakMap<Element,unknown>,config:{lines?:string,bridges?:boolean},moveCard:MoveCard,clip:(name:string,limit:number)=>string,mark:(el:HTMLElement,x:number,y:number,w:number,h:number,translationOnly:boolean)=>void){
      const entity=drag.model
      const relationDrag=drag.ntype==='relationship'
      if(disabled||!active||(!relationDrag&&drag.ntype!=='entity')||!entity||entity.id!==drag.id||
         !currentOwner(drag,relationDrag?model.relationships:model.entities)||entity.fks?.length||
         config.bridges||(config.lines&&config.lines!=='straight'))return false
      // Reuse the current paint's adjacency index. Arbitrary curves and
      // identifying keys have extra geometry that must move with the edge.
      if(curved.has(drag.id))return false
      const links=byNode.get(drag.id)||[]
      for(const i of links){
        const {field,external}=routes[i]
        if(field.bendX||field.bendY||(relationDrag&&external))return false
      }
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
      const ownerKey=drag.ntype+':'+entity.id
      if(entity.attributes.length){
        if(!collect(ownerKey,entity.attributes))return false
      }else if(layout[ownerKey]?.rows.length)return false
      const group=groups[0]
      // A plain owner without attributes has no stem carrying its box.
      const dimensions=group?stems[group.rows[0].attrId].parent:size(drag.ntype,clip(entity.name,14))
      const {w,h}=dimensions
      const box={x:entity.x+w/2,y:entity.y+h/2,w,h}
      const dx=group?box.x-group.x:0,dy=group?box.y-group.y:0
      if(group&&!dx&&!dy)return true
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
      reroute(links,box,relationDrag,moveCard)
      // Each ISA owns consecutive vector slots for its triangle, trunk and drops.
      // Only hit geometry waits for pointer-up, when capture ends.
      for(const index of branches.get(entity.id)||[]){
        const branch=scene[index].branch!
        if(!branch.move(entity.id,box))return false
        if(vectorDirty)continue
        const local=scenePaint(host,scene.slice(index,index+branch.count),hover)
        local.vectors.forEach((v,i)=>changedVectors.set(index+i,v))
      }
      // A drag is a stream of ordered deltas against the same model.
      // Keep presenting intermediate positions even if input outruns the worker.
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
      if(routes.length||segments.length){
        // A release recomputes authoritative placement. If the dense graph
        // has the same topology, send only the corrections since preview.
        let reuse=!dirty&&routes.length>=512&&routes.length===segments.length
        if(reuse)for(let i=0;i<routes.length;i++){
          const a=routes[i],b=segments[i]
          if(a.from!==b.from||destinations[i]!==b.field.entityId){reuse=false;break}
          if(a.total!==b.total||!sameSegment(a,b))pendingRoutes.add(i)
        }
        routes=segments
        if(!reuse){
          dirty=true
          ink=undefined
          byNode.clear();pendingRoutes.clear();destinations.length=0
          for(const [i,route] of routes.entries()){
            destinations.push(route.field.entityId)
            for(const id of [route.from,route.field.entityId]){
              const incident=byNode.get(id)
              if(incident)incident.push(i)
              else byNode.set(id,[i])
            }
          }
        }
      }
      const keys=Object.keys(next)
      if(!dirty&&keys.length===slots.size){
        for(const key of keys){
          if(!slots.has(key)){dirty=true;break}
          const a=next[key],b=stems[key]
          if(a!==b&&(a.cls!==b.cls||!sameSegment(a,b)))pending.add(key)
        }
      }else dirty=true
      stems=next
      if(dirty||vectorDirty||pending.size||pendingRoutes.size)revision++
      if(dirty||vectorDirty||!active)geometry()
      else if(pending.size||pendingRoutes.size)patchFrame()
    },
    view:camera,
    destroy(){recover=undefined;stop()}
  }
}
