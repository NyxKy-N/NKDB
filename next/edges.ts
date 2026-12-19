import {pathBounds} from './path-geometry'
type View={x:number,y:number,s:number}
type Point={x:number,y:number}
type Stem={p1:Point,p2:Point,cls:string}
type Ink={stroke:string,width:number,alpha:number}
type Vector={bounds:number[],path:string,stroke:string,fill:string,width:number,dash:number[],alpha:number,
  fillAlpha:number,strokeAlpha:number,cap:CanvasLineCap,join:CanvasLineJoin,arrow?:number[]}
type Job={vectors?:Vector[],seq:number,lines?:Float64Array,view:View,ratio:number,w:number,h:number,ink:Ink[]}

// This function is serialized into an isolated worker, so it has no external dependencies.
function rasterWorker(){
  let vectors:(Vector&{shape?:Path2D})[]=[]
  let lines:Float64Array=new Float64Array(0)
  let surface:OffscreenCanvas|undefined
  const arrow=new Path2D('M-9,-5 L1,0 L-9,5 Z')
  self.onmessage=({data}:MessageEvent<Job>)=>{
    const {view:{x,y,s},seq,ratio,w,h,ink}=data
    if(data.lines) lines=data.lines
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
            edges.setAttribute('data-raster','')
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
        const values=Object.values(stems)
        job.lines=new Float64Array(values.length*5)
        let i=0
        for(const {p1,p2,cls} of values){
          job.lines[i++]=p1.x; job.lines[i++]=p1.y
          job.lines[i++]=p2.x; job.lines[i++]=p2.y
          job.lines[i++]=Number(cls==='attr child')
        }
        dirty=false
      }
      busy=true
      worker.postMessage(job,job.lines?[job.lines.buffer]:[])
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
    for(const r of records)if(r.type==='attributes')cache.delete(r.target as Element)
    geometry()
  })
  changes.observe(edges,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','d','points','x1','y1','x2','y2','cx','cy','r','stroke','stroke-width','fill','marker-end']})
  const theme=new MutationObserver(()=>{cache=new WeakMap();vectorDirty=true;schedule()})
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','class','style']})
  return {
    update(next:Record<string,Stem>){
      stems=next
      dirty=true
      geometry()
    },
    view:schedule,
    destroy(){changes.disconnect();resize.disconnect();theme.disconnect();stop()}
  }
}
