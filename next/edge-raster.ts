import type {stemPass} from './stem-pass'
import type {Job,Vector} from './edges'
export function rasterWorker(target?:HTMLCanvasElement,createPass?:typeof stemPass){
  let gpu:ReturnType<typeof stemPass>|undefined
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
    let region=!!(target&&!reset&&(data.patch||data.changedVectors)&&
      (data.patch?.length??0)<=144&&(data.changedVectors?.length??0)<=32&&!data.vectors&&lastRatio===ratio&&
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
          const pad=2+(data.pairedRoutes?4:2)*s*ratio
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
    function include(bounds:number[]){
      const [a,b,c,d]=bounds
      x0=Math.min(x0,Math.floor((x+s*a)*ratio)-2)
      y0=Math.min(y0,Math.floor((y+s*b)*ratio)-2)
      x1=Math.max(x1,Math.ceil((x+s*c)*ratio)+2)
      y1=Math.max(y1,Math.ceil((y+s*d)*ratio)+2)
    }
    if(data.changedVectors)for(const [i,v] of data.changedVectors){
      // Scene bounds already include width, arrowheads and selection padding.
      if(region&&vectors[i]){
        include(vectors[i].bounds)
        include(v.bounds)
      }else region=false
      vectors[i]=v
    }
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
    let batched=false
    if(!data.fast&&gpu){gpu.dispose();gpu=undefined}
    const batches=data.fast&&createPass&&visible.size>=512
      ?ink.map(style=>style.alpha===1&&!style.dash?new Set<number>():null):null
    // Match the device-pixel clip in world space. Keep crossing segments
    // even when both endpoints lie outside, and include the widest stroke.
    const minX=region?(x0/ratio-x)/s-4:left,maxX=region?(x1/ratio-x)/s+4:right
    const minY=region?(y0/ratio-y)/s-4:top,maxY=region?(y1/ratio-y)/s+4:bottom
    for(const i of visible){
      // One transport slot per relation. Only expand visible double strokes.
      const total=data.pairedRoutes&&(lines[i+4]===3||lines[i+4]===5)
      const group=total?null:batches?.[lines[i+4]]
      if(group){group.add(i);continue}
      const a=lines[i],b=lines[i+1],c=lines[i+2],d=lines[i+3]
      if(region&&(Math.max(a,c)<minX||Math.min(a,c)>maxX||Math.max(b,d)<minY||Math.min(b,d)>maxY))continue
      const path=paths[lines[i+4]]
      if(total){
        const len=Math.hypot(c-a,d-b)||1
        const ox=2*(b-d)/len,oy=2*(c-a)/len
        path.moveTo(a-ox,b-oy);path.lineTo(c-ox,d-oy)
        path.moveTo(a+ox,b+oy);path.lineTo(c+ox,d+oy)
        continue
      }
      path.moveTo(a,b)
      path.lineTo(c,d)
    }
    paths.forEach((path,i)=>{
      const group=batches?.[i]
      if(group?.size){
        if(group.size>=128&&createPass){
          try{
            if(gpu===undefined)gpu=createPass()
            if(gpu&&gpu.paint(ctx as OffscreenCanvasRenderingContext2D,lines,group,x*ratio,y*ratio,s*ratio,ink[i].stroke,ink[i].width,i)){
              batched=true
              return
            }
          }catch{
            gpu?.dispose()
            gpu=null
          }
        }
        // Keep original order, including dashed lines between solid groups.
        for(const j of group){
          path.moveTo(lines[j],lines[j+1])
          path.lineTo(lines[j+2],lines[j+3])
        }
      }
      ctx.setLineDash(ink[i].dash||[])
      ctx.strokeStyle=ink[i].stroke
      ctx.lineWidth=ink[i].width
      ctx.globalAlpha=ink[i].alpha
      ctx.stroke(path)
    })
    for(const v of vectors){
      const [x0,y0,x1,y1]=v.bounds
      if(x1<minX||x0>maxX||y1<minY||y0>maxY)continue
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
    ;(self as unknown as {postMessage:(v:unknown,t:Transferable[])=>void}).postMessage({seq,revision:data.revision,batched,bitmap},[bitmap])
  }
}
