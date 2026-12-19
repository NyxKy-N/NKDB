type View={x:number,y:number,s:number}
type Point={x:number,y:number}
type Stem={p1:Point,p2:Point,cls:string}
type Ink={stroke:string,width:number,alpha:number}
type Job={seq:number,lines?:Float64Array,view:View,ratio:number,w:number,h:number,ink:Ink[]}

// This function is serialized into an isolated worker, so it has no external dependencies.
function rasterWorker(){
  let lines:Float64Array=new Float64Array(0)
  self.onmessage=({data}:MessageEvent<Job>)=>{
    const {view:{x,y,s},seq,ratio,w,h,ink}=data
    if(data.lines) lines=data.lines
    const surface=new OffscreenCanvas(Math.ceil(w*ratio),Math.ceil(h*ratio))
    const ctx=surface.getContext('2d')!
    ctx.setTransform(s*ratio,0,0,s*ratio,x*ratio,y*ratio)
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
    const bitmap=surface.transferToImageBitmap()
    ;(self as unknown as {postMessage:(v:unknown,t:Transferable[])=>void}).postMessage({seq,bitmap},[bitmap])
  }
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
  const style=document.createElement('style')
  style.textContent='#erEdges[data-raster] > line.e-line.attr{visibility:hidden!important}'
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
            canvas.width=bitmap.width
            canvas.height=bitmap.height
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
      const first=edges.querySelector('line.attr')
      if(!first)return
      const ink=['line.attr:not(.child)','line.attr.child'].map(selector=>{
        const css=getComputedStyle(edges.querySelector(selector)||first)
        return {stroke:css.stroke,width:parseFloat(css.strokeWidth),alpha:Number(css.opacity)*Number(css.strokeOpacity)}
      })
      const job:Job={seq,w,h,view:{...getView()},ink,ratio:Math.min(devicePixelRatio,2,4096/w,4096/h)}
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
  const theme=new MutationObserver(schedule)
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','class','style']})
  return {
    update(next:Record<string,Stem>){
      stems=next
      active=Object.keys(next).length>=400
      dirty=true
      if(active)schedule()
      else {seq++;fallback()}
    },
    view:schedule,
    destroy(){resize.disconnect();theme.disconnect();stop()}
  }
}
