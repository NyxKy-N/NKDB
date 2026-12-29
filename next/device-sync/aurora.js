import {acquireGPU,ownSweep,watchDensity} from './aurora-pool.js'
// Sample one continuous outline once per viewport. The corner parameter is a
// superellipse, with zero limiting curvature where it meets a straight edge.
let lastContour
function outline(w,h,r,step,cache){
  if(lastContour&&lastContour.w===w&&lastContour.h===h&&lastContour.r===r&&lastContour.step===step)return lastContour
  const points=[]
  let length=0
  function add(x,y,dx,dy){
    const prev=points.at(-1)
    if(prev)length+=Math.hypot(x-prev.x,y-prev.y)
    points.push({x,y,dx,dy,s:length,width:0,light:0})
  }
  function line(x,y,endX,endY,dx,dy){
    const n=Math.ceil(Math.hypot(endX-x,endY-y)/step)
    for(let i=0;i<n;i++)add(x+(endX-x)*i/n,y+(endY-y)*i/n,dx,dy)
  }
  function corner(cx,cy,sx,sy,reverse){
    for(let i=0;i<20;i++){
      const a=(reverse?20-i:i)*Math.PI/40
      const x=sx*Math.cos(a)**.72,y=sy*Math.sin(a)**.72
      add(cx+r*x,cy+r*y,-x,-y)
    }
  }
  line(w/2,h,w-r,h,0,-1)
  corner(w-r,h-r,1,1,true)
  line(w,h-r,w,r,-1,0)
  corner(w-r,r,1,-1,false)
  line(w-r,0,w/2,0,0,1)
  add(w/2,0,0,1)
  const right=points.length
  for(let i=right-2;i>0;i--){
    const p=points[i]
    points.push({...p,x:w-p.x,dx:-p.dx})
  }
  for(const p of points){
    p.s/=length
    p.insetX=1-2*p.x/w
    p.insetY=1-2*p.y/h
  }
  // One bounded, geometry-only cache. No canvas, project, pointer or theme.
  const result={w,h,r,step,points,halfArc:length}
  // The small compositor primer must not evict the real viewport contour.
  if(cache)lastContour=result
  return result
}
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
const bell=x=>Math.exp(-x*x)
const palettes={
  purple:['#39e1ff','#476fff','#8e50ff','#fa5ac1','#ff9562','#ff537f','#975dff','#3eb5ff'],
  blue:['#60e7ee','#568aff','#8465fc','#72beff','#66f2e8'],
  green:['#58baff','#27cdc8','#61e8a7','#74dbff','#76a2ff'],
  orange:['#ff697d','#ff9156','#ffc462','#ff8d8a','#ef72bb']
}
// The colour band and its refracting ridge share a gently asymmetric curve.
function bend(u){
  const x=2*u-1
  return .128*x*x+.031*Math.sin(7*u+.55)+.014*Math.sin(14*u-.65)+.042
}

// Only the narrow crest samples the live backdrop. The map contains analytic
// normals, never editor pixels; neutral margins prevent seams at either end.
// Encode only the analytic map. Even putImageData on an unattached
// HTML canvas can wait for the GPU process to allocate its first backing.
// RGB8, one uncompressed DEFLATE block, no profile or alpha conversion.
// This module also runs directly in the offline Android WebView.
let crcTable
function normalsURL(rgb,width,height){
  const n=rgb.length
  if(n>65535)throw new RangeError('normal map block')
  crcTable??=Uint32Array.from({length:256},(_,c)=>{
    for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)
    return c
  })
  const bytes=new Uint8Array(68+n)
  const view=new DataView(bytes.buffer)
  bytes.set([137,80,78,71,13,10,26,10])
  let at=8
  function chunk(type,data){
    view.setUint32(at,data.length)
    at+=4
    view.setUint32(at,type)
    bytes.set(data,at+4)
    let crc=0xffffffff
    const end=at+4+data.length
    for(;at<end;at++)crc=crcTable[(crc^bytes[at])&255]^(crc>>>8)
    view.setUint32(at,~crc)
    at+=4
  }
  chunk(0x49484452,[0,0,width>>>8,width&255,0,0,height>>>8,height&255,8,2,0,0,0])
  const block=new Uint8Array(11+n)
  block.set([120,1,1,n&255,n>>>8,~n&255,(~n>>>8)&255])
  block.set(rgb,7)
  let a=1,b=0
  for(let i=0;i<n;i++){a+=rgb[i];b+=a}
  new DataView(block.buffer).setUint32(n+7,((b%65521)<<16)|(a%65521))
  chunk(0x49444154,block)
  chunk(0x49454e44,[])
  if(typeof bytes.toBase64==='function')return 'data:image/png;base64,'+bytes.toBase64()
  let binary=''
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return 'data:image/png;base64,'+btoa(binary)
}
// The top toolbar and the keyboard launch in opposite directions. Keep
// at most one pair at the current aspect ratio, with no editor content.
let cachedNormals,oppositeNormals
function displacement(w,height,down){
  const ratio=(down?-height:height)/w
  if(cachedNormals?.ratio===ratio)return cachedNormals
  if(oppositeNormals?.ratio===ratio){
    const previous=cachedNormals
    cachedNormals=oppositeNormals
    oppositeNormals=previous
    return cachedNormals
  }
  oppositeNormals=cachedNormals?.ratio===-ratio?cachedNormals:undefined
  const width=192,rows=96,stride=1+3*width
  const rgb=new Uint8ClampedArray(stride*rows)
  // The vertical taper is identical in each column of the normals map.
  const taper=Float64Array.from({length:rows},(_,j)=>smooth(10*Math.min(j,95-j)/96))
  for(let i=0;i<width;i++){
    const u=i/(width-1)
    const center=.30+bend(u)*1.55
    const slope=(bend(u+.01)-bend(u-.01))*65*height/w+.23*Math.sin(10*u)
    const edge=smooth(10*Math.min(u,1-u))
    for(let j=0;j<rows;j++){
      const v=(j/rows-center)*6.5
      const normal=(2.13*v*bell(v)-.59*bell((v-1.82)/.62)+.19*bell((v-2.65)/.49))*edge*taper[j]
      const k=(down?rows-1-j:j)*stride+1+i*3
      rgb[k]=128-125*normal*slope
      rgb[k+1]=128+(down?-121:121)*normal
    }
  }
  return cacheMap(rgb,width,rows,stride,ratio)
}
// Keep the cached source independent of the incremental work and presenter.
function cacheMap(rgb,width,rows,stride,ratio){
  // The drawable path alone needs a CanvasImageSource. Create it inside
  // its sliced preparation, never in the save acknowledgement task.
  let bitmap
  cachedNormals={ratio,url:normalsURL(rgb,width,rows),source(){
    if(bitmap)return bitmap
    const map=document.createElement('canvas')
    map.width=width
    map.height=rows
    const ctx=map.getContext('2d',{willReadFrequently:true})
    const frame=ctx.createImageData(width,rows)
    for(let y=0,d=0;y<rows;y++){
      for(let x=0,k=y*stride+1;x<width;x++,k+=3,d+=4){
        frame.data[d]=rgb[k]
        frame.data[d+1]=rgb[k+1]
        frame.data[d+3]=255
      }
    }
    ctx.putImageData(frame,0,0)
    return bitmap=map
  }}
  return cachedNormals
}

// Cold Chromium can block the compositor compiling feDisplacementMap.
// Avoid flattening editor canvases and their glass headers into a CPU
// drawable. They retain live SVG displacement, as do large pixel surfaces.
function drawableSize(width,height){
  return ['projects','report'].includes(document.body.dataset.route)&&
    Math.round(width*devicePixelRatio)*Math.round(height*devicePixelRatio)<=4200000
}
const coldRoutes=['projects','report','er','translater','noer','ra']
function workspaceCrest(lens,width,height,crestHeight,strength,normals){
  const route=document.body.dataset.route
  const view=document.querySelector('body > #view')
  const ratio=devicePixelRatio
  const w=Math.round(width*ratio),h=Math.round(height*ratio)
  const rows=Math.ceil(crestHeight*ratio)
  if(!drawableSize(width,height)||!view||view.offsetWidth!==width||
    !HTMLCanvasElement.prototype.moveBefore||!CanvasRenderingContext2D.prototype.drawElementImage)return
  if(view.offsetTop||view.offsetHeight!==height||view.hasAttribute('drawable')||view.style.width)return
  const unsuitable=()=>document.body.dataset.route!==route||
    document.querySelector('dialog[open],iframe,video,[contenteditable=true]')||
    [...view.querySelectorAll('input[type=password],.modal')].some(el=>el.checkVisibility())
  if(unsuitable())return
  const surface=document.createElement('canvas')
  surface.content='drawable'
  if(surface.content!=='drawable'||!('onpaint' in surface))return
  surface.className='nk-wave-surface'
  surface.width=w
  surface.height=h
  surface.style.cssText='display:block;width:100%;height:100vh;contain:strict;isolation:isolate'
  const band=document.createElement('canvas')
  band.width=w
  band.height=rows
  band.style.cssText='position:absolute;inset:0;display:block;width:100%;height:'+rows/ratio+'px;will-change:filter'
  // The view becomes a drawable child before the first paint callback.
  // An opaque canvas exposes a full black frame while its backing is empty
  // (and under any transparent parts of the workspace on later paints).
  const scene=surface.getContext('2d',{alpha:true,willReadFrequently:true})
  const ctx=band.getContext('2d',{willReadFrequently:true})
  if(!scene||!ctx)return
  let frame,pixels,offsets,prepared=0,job=0
  let source,sourceY,painted=false,closed=false,firstPaintCheck,pendingRow
  const displacement=strength*ratio
  // Build offsets in slices during the press. A seek finishes synchronously.
  function prepare(limit=Infinity){
    if(closed||prepared===w*rows)return
    if(!frame){
      ctx.drawImage(normals.source(),0,0,w,rows)
      frame=ctx.getImageData(0,0,w,rows)
      offsets=new Int32Array(w*rows)
      pixels=new Uint32Array(frame.data.buffer)
      ctx.clearRect(0,0,w,rows)
    }
    const end=Math.min(offsets.length,prepared+limit)
    for(let i=prepared;i<end;i++){
      const dx=Math.round((frame.data[4*i]/255-.5)*displacement)
      const dy=Math.round((frame.data[4*i+1]/255-.5)*displacement)
      offsets[i]=i+dx+dy*w
    }
    prepared=end
  }
  function slice(){
    try{
      prepare(180000)
      if(!closed&&prepared<w*rows)job=requestAnimationFrame(slice)
    }catch{fallback()}
  }
  function remove(){
    if(closed)return
    closed=true
    cancelAnimationFrame(job)
    if(firstPaintCheck!==undefined)cancelAnimationFrame(firstPaintCheck)
    surface.removeEventListener('contextlost',fallback)
    band.removeEventListener('contextlost',fallback)
    surface.onpaint=null
    view.removeAttribute('drawable')
    if(view.style.width===width+'px')view.style.removeProperty('width')
    if(surface.parentNode===document.body&&view.parentNode===surface)
      document.body.moveBefore(view,surface)
    lens.style.removeProperty('will-change')
    surface.remove()
    band.remove()
    pixels?.fill(0)
    source=frame=pixels=offsets=null
    surface.width=band.width=0
  }
  function fallback(){
    if(closed)return
    remove()
    lens.style.backdropFilter='url("#nk-wave-filter")'
  }
  surface.addEventListener('contextlost',fallback)
  band.addEventListener('contextlost',fallback)
  surface.onpaint=()=>{
    if(closed)return
    try{
      if(unsuitable()||scene.isContextLost?.())return fallback()
      // Each paint replaces the previous DOM sample, including transparency.
      scene.globalCompositeOperation='copy'
      scene.drawElementImage(view,0,0)
      painted=true
      source=null
      if(pendingRow!==undefined)draw(pendingRow)
    }catch{fallback()}
  }
  view.before(surface)
  try{
    view.style.width=width+'px'
    view.setAttribute('drawable','')
    surface.moveBefore(view,null)
  }catch{remove();return}
  // Even during the press there may be no draw() request for many frames.
  // Restore the live DOM if native paint did not arrive by the next frame.
  firstPaintCheck=requestAnimationFrame(()=>{
    firstPaintCheck=undefined
    if(!painted)fallback()
  })
  lens.style.willChange='filter'
  lens.append(band)
  function draw(y){
    if(closed)return
    if(!painted){
      pendingRow=y
      return
    }
    try{
      pendingRow=undefined
      prepare()
      // The crest moves over the same pixels for several frames. Invalidate
      // on every paint and read only a sliding window, never a page history.
      const row=Math.round(y*ratio)
      if(!source||row<sourceY||row>sourceY+rows){
        sourceY=row-Math.floor(rows/2)
        source=new Uint32Array(scene.getImageData(0,sourceY,w,2*rows).data.buffer)
      }
      const base=(row-sourceY)*w
      for(let i=0;i<pixels.length;i++)pixels[i]=source[base+offsets[i]]
      ctx.putImageData(frame,0,0)
    }catch{fallback()}
  }
  return {remove,draw,prepare(){if(!job&&!closed)job=requestAnimationFrame(slice)}}
}

// Keep only the geometry and completion time, never a layer or page data.
let recentBackdrop
function refraction(w,h,small,backdrop,host,down,first){
  if(!window.SVGFEDisplacementMapElement)return
  // Gecko and WebKit parse backdrop-filter URLs but do not displace pixels.
  const target=backdrop?null:document.querySelector('#view,main[data-companion]')
  if(!backdrop&&(!target||getComputedStyle(target).filter!=='none'))return
  // Keep the displacement in screen pixels while reducing the number
  // of rows that desktop WebKit's software SVG filter has to sample.
  const compact=!backdrop&&!small&&navigator.vendor==='Apple Computer, Inc.'
  const height=Math.min(backdrop?300:compact?104:152,h*.38)
  // A prepared surface still must not attach an invisible SVG render pass
  // under the rebound. Resolve on prime or on an explicit seek instead.
  const deferred=first||backdrop&&!host&&!small
  const normals=deferred?null:displacement(w,height,down)
  if(!deferred&&!normals)return
  function svg(tag,attrs){
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value))
    return node
  }
  const lens=document.createElement('div')
  lens.className=host?'nk-wave-sample':'nk-wave-lens'
  lens.setAttribute('aria-hidden','true')
  lens.style.height=height+'px'
  const defs=svg('svg',{width:0,height:0})
  const filter=svg('filter',{id:'nk-wave-filter',x:0,y:0,width:'100%',height:'100%','color-interpolation-filters':'sRGB'})
  const image=svg('feImage',{preserveAspectRatio:'none',result:'normals'})
  const strength=Math.min((compact?152:height)*.086,small?13:19)
  const warp=svg('feDisplacementMap',{in:'SourceGraphic',in2:'normals',scale:strength,xChannelSelector:'R',yChannelSelector:'G'})
  if(target){
    // On an opaque workspace the crest already replaces every pixel in
    // the strip. Avoid allocating a separate full-viewport cutout there.
    for(const primitive of [image,warp]){
      primitive.setAttribute('width',w)
      primitive.setAttribute('height',height)
    }
    const shell=target.querySelector('.view-tool > .ws-shell')
    const style=shell&&getComputedStyle(shell)
    const opaque=style?.backgroundColor.startsWith('rgb(')&&style.opacity==='1'&&
      style.borderRadius==='0px'&&style.transform==='none'&&
      shell.offsetLeft===0&&shell.offsetTop===0&&
      shell.offsetWidth===target.offsetWidth&&shell.offsetHeight===target.offsetHeight
    const bounds={x:0,y:0,width:'100%',height:'100%'}
    filter.append(image,warp)
    if(opaque){
      // Normal source-over blend keeps the crest local without constructing
      // a second full-frame cutout. The primitive order matters here.
      filter.append(compact
        ?svg('feComposite',{in2:'SourceGraphic',operator:'over',...bounds})
        :svg('feBlend',{in2:'SourceGraphic',mode:'normal',...bounds}))
    }else{
      warp.setAttribute('result','crest')
      const merge=svg('feMerge',bounds)
      merge.append(svg('feMergeNode',{in:'rest'}),svg('feMergeNode',{in:'crest'}))
      filter.append(svg('feComposite',{in:'SourceGraphic',in2:'normals',operator:'out',result:'rest'}),merge)
    }
  }else filter.append(image,warp)
  defs.append(filter)
  lens.append(defs)
  // Separate first commit, the live surface, and the offsets across the
  // existing press frames. A direct seek must also work without a primer.
  // A route, resize or density change disposes the sweep. The choice of
  // sampling path is therefore stable for the lifetime of this lens.
  const drawable=!host&&backdrop&&!small&&drawableSize(w,h)
  let pending=deferred,crest,displayed=false,paused=false
  const key=[document.body.dataset.route,w,h,devicePixelRatio].join('/')
  const replay=recentBackdrop?.key===key&&performance.now()-recentBackdrop.at<5000||
    !host&&primedStrip===[w,h,devicePixelRatio].join('/')
  // The live editor strip moves and fades. Hinting a backdrop change
  // instead forces Chromium to rebuild its effect pass as the page starts
  // scaling, even with a cached shader. Keep the stationary seek path separate.
  if(backdrop&&!host&&!small&&!drawable)lens.style.willChange='transform, opacity'
  else if(replay&&deferred)lens.style.willChange='backdrop-filter'
  const rowAt=center=>down?h-center-.70*height:center-.30*height
  function attach(){
    if(!lens.style.backdropFilter)lens.style.backdropFilter='url("#nk-wave-filter")'
  }
  function mount(){
    if(!pending)return
    pending=false
    const map=displacement(w,height,down)
    if(!map)return
    image.setAttribute('href',map.url)
    // Only a stationary seek can wait for drawElementImage. During playback
    // keep the live view in place: reparenting can expose the bare page
    // background for several compositor frames before the first paint.
    if(drawable&&paused)crest=workspaceCrest(lens,w,h,height,strength,map)
  }
  if(!target){
    if(!pending)lens.style.backdropFilter='url("#nk-wave-filter")'
    // The normal map already tapers to zero at the edges. A second
    // gradient mask forces another compositing pass on desktop Chrome.
    if(!small)lens.style.maskImage='none'
  }
  if(normals)image.setAttribute('href',normals.url)
  // A nested, clipped backdrop compiles a different shader in Chromium.
  // Exercise the fixed layer against the same root during idle time.
  const top=target?target.getBoundingClientRect().top+window.scrollY:0
  document.body.append(lens)
  let previousY,previousAmplitude,flight
  const strengthAt=t=>smooth((t-.04)/.065)*(1-(compact?smooth((t-.32)/.115):smooth((t-.345)/.14)))
  function releaseFlight(){
    if(!flight)return
    flight.cancel()
    flight=undefined
    previousY=previousAmplitude=undefined
    lens.style.opacity='0'
    lens.style.removeProperty('backdrop-filter')
  }
  // An editor has a live canvas under the lens. Bind its movement directly
  // to the document timeline, independent of bitmap messages and JS stalls.
  // Keep the same filter graph from the primer through the last visible row.
  function follow(animation,position,elapsed,delay,duration,track){
    paused=animation.playState==='paused'
    if(crest&&!paused){
      crest.remove()
      crest=undefined
      previousY=previousAmplitude=undefined
      return true
    }
    if(!backdrop||host||small||drawable||!delay)return
    const end=delay+.485*duration
    if(animation.playState!=='running'||animation.playbackRate!==1||elapsed>=end){
      const detached=!!flight
      releaseFlight()
      return detached
    }
    if(flight){
      if(animation.startTime!=null&&flight.startTime!==animation.startTime)flight.startTime=animation.startTime
      return
    }
    // Submit both animations before the first paint. Waiting for ready
    // can miss the whole press when a cold GPU stalls the next JS frame.
    // Pending animations created in one task share the document timeline.
    mount()
    if(crest)return
    const frames=[]
    const key=(ms,y,opacity)=>frames.push({offset:ms/end,transform:'translate3d(0,'+y+'px,0)',opacity})
    const strip=h-height-16
    // Submit the filter on the first compositor transaction. Moving it
    // into the press can trigger a GPU stall at the visible crest.
    if(first&&!replay&&elapsed===0){
      key(0,strip,.004)
      key(delay*.035,strip,.004)
      key(delay*.036,strip,0)
    }else key(0,strip,0)
    for(let i=0;i<=180;i++){
      const t=i===180 ? .485 : .04+.445*i/180
      const {y,span}=position(t)
      key(i===180?end:delay+duration*t,rowAt(y+.37*span),strengthAt(t))
    }
    try{
      attach()
      flight=track(lens.animate(frames,{id:'nk-save-refraction',duration:end,fill:'both'}))
      if(animation.startTime!=null)flight.startTime=animation.startTime
      displayed=true
    }catch{releaseFlight()}
  }
  return {follow,drawable,complete(){
    if(displayed)recentBackdrop={key,at:performance.now()}
  },move(t,center){
    if(flight)return
    const y=host?innerHeight-height-16:rowAt(center)
    // Fade the last low-amplitude displacement sooner on desktop WebKit.
    // Keep the crest width, peak displacement and full rim timeline.
    const amplitude=strengthAt(t)
    if(target){
      const position=amplitude?Math.round(y-top+window.scrollY):0
      if(target.classList.contains('nk-refracting')!==(amplitude>0)){
        target.classList.toggle('nk-refracting',amplitude>0)
        if(compact)target.classList.toggle('nk-wave-composite',amplitude>0)
      }
      if(!amplitude)return
      if(position!==previousY){
        image.setAttribute('y',position)
        warp.setAttribute('y',position)
        previousY=position
      }
      if(amplitude!==previousAmplitude){
        warp.setAttribute('scale',strength*amplitude)
        previousAmplitude=amplitude
      }
    }else{
      // A fully faded lens needs no further compositor updates. A reverse
      // seek still repositions and restores the original displacement.
      if(!host&&amplitude===0&&previousAmplitude===0)return
      if(amplitude){
        mount()
        if(!crest&&!host){
          attach()
          displayed=true
        }
      }else if(!host&&previousAmplitude>0&&!crest)lens.style.removeProperty('backdrop-filter')
      const row=crest?Math.round(y*devicePixelRatio)/devicePixelRatio:y
      if(amplitude&&crest)crest.draw(row)
      if(y!==previousY)lens.style.transform='translate3d(0,'+row+'px,0)'
      if(amplitude!==previousAmplitude)lens.style.opacity=host?'.004':String(amplitude)
      previousY=y;previousAmplitude=amplitude
    }
  },prime(active){
    if(target||host||flight)return
    if(active)mount()
    if(crest){
      if(!active)crest.prepare()
      return
    }
    previousAmplitude=previousY=undefined
    // A hidden filter can still rebuild a render pass under root scaling.
    if(active&&!replay){
      attach()
      lens.style.transform='translate3d(0,'+(innerHeight-height-16)+'px,0)'
      lens.style.opacity='.004'
    }else{
      lens.style.opacity='0'
      lens.style.removeProperty('backdrop-filter')
    }
  },remove(){
    releaseFlight()
    crest?.remove()
    target?.classList.remove('nk-refracting','nk-wave-composite')
    lens.style.removeProperty('will-change')
    lens.remove()
  }}
}

// A single bounded palette texture is shared by idle preparation and saves.
let cachedWash
export function washTexture(dark,colors,offscreen,purple=colors===palettes.purple){
  if(cachedWash?.dark===dark&&cachedWash.colors===colors)return cachedWash.wash
  // The reference is a broad, curved wash travelling across the viewport.
  // Bake its colour profile once. Scale one small texture rather than blur
  // the editor or build full-size gradients on every animation frame.
  const wash=offscreen?new OffscreenCanvas(256,128):document.createElement('canvas')
  wash.width=256
  wash.height=128
  const brush=wash.getContext('2d',{willReadFrequently:true})
  if(brush){
    // Blend the currents across a broad chromatic crest. Vary their
    // separation across the width, with a quiet return wave behind it.
    const hues=purple?['#ff945d','#ff5eae','#8a59ff','#459dff']:colors.slice(0,4).reverse()
    for(let i=0;i<256;i++){
      const u=i/255,offset=bend(u)*128
      const g=brush.createLinearGradient(0,offset,0,offset+96)
      const ridge=.48+.025*Math.sin(u*9+.5)
      const echo=.62+.047*Math.sin(u*8-1)
      g.addColorStop(0,hues[0]+'00')
      g.addColorStop(.21,hues[0]+'2b')
      g.addColorStop(ridge-.12,hues[1]+'64')
      g.addColorStop(ridge-.045,hues[1]+'83')
      g.addColorStop(ridge+.035,hues[2]+(dark?'95':'84'))
      g.addColorStop(echo+.04,hues[3]+'69')
      g.addColorStop(.83,hues[3]+'28')
      g.addColorStop(1,hues[3]+'00')
      brush.fillStyle=g
      brush.fillRect(i,0,1,128)
    }
  }
  if(brush)cachedWash={dark,colors,wash}
  return wash
}

function renderer(canvas,root,host,cold=false,source,config,geometryOnly=false,timings){
  // Submission to the surface is observable here. Actual presentation
  // requires the browser's compositor trace and cannot be inferred from rAF.
  function submittedField(t,backend){
    if(t<=0||t>=1)return
    if(!config&&!host&&canvas.dataset.backend!==backend)canvas.dataset.backend=backend
    if(!timings)return
    if(timings.firstFieldSubmit===undefined){
      timings.firstFieldSubmit=performance.now()
      timings.firstFieldBackend=backend
      timings.firstFieldProgress=t
      timings.firstFieldPresenter=sink?'bitmaprenderer':'2d'
    }
    if(backend==='three'&&timings.firstGpuSubmit===undefined)timings.firstGpuSubmit=performance.now()
  }
  const w=config?.w??(host?768:innerWidth),h=config?.h??(host?432:innerHeight)
  if(host)source={x:w/2,y:h/2}
  const small=Math.min(w,h)<600
  const full=!config&&window.nkMotion?.read?.().mode==='full'
  const economy=!config&&!full&&(root.hasAttribute('data-nk-economy')||navigator.hardwareConcurrency<=4)
  const backdrop=!!config||!!window.chrome && CSS.supports('backdrop-filter','url("#nk-wave-filter")')
  // The press and the replay share a single quality profile. The main
  // surface only presents worker frames and handles seeks or recovery.
  const first=cold&&backdrop&&!small&&!economy
  const budget=backdrop?(economy?1150000:2100000):260000
  const scale=Math.min(config?.ratio??devicePixelRatio,backdrop?2:small?1:.8,Math.sqrt(budget/(w*h)))
  canvas.width=Math.round(w*scale)
  canvas.height=Math.round(h*scale)
  // WebKit's software SVG pass reads back the composited layer. Keep its
  // small 2D surface CPU-backed to avoid a GPU round trip per frame.
  const webkit=!backdrop&&!small&&navigator.vendor==='Apple Computer, Inc.'
  // Match CPU Canvas workers with CPU backing. Three frames stay GPU-backed.
  const software=webkit||backdrop&&!small&&!economy&&!host
  // The press contains no colour. Do not initialise a drawing context or
  // allocate its backing until a frame is actually presented.
  let ctx,soft,flare,gpu,gpuPending=false,gpuQueued,gpuId=0,gpuTime=0
  let sink,seekSurface,hasImage=false
  function replaceImage(bitmap){
    if(bitmap===null&&!hasImage)return
    sink.transferFromImageBitmap(bitmap)
    hasImage=bitmap!==null
  }
  function display(){
    // After committing to bitmaprenderer, seeks and driver loss still
    // use exactly the same Canvas rasteriser at the presentation size.
    if(sink)seekSurface??=new OffscreenCanvas(canvas.width,canvas.height)
    return ctx??=(seekSurface||canvas).getContext('2d',{alpha:true,willReadFrequently:software&&!gpu})
  }
  function presentBitmap(bitmap,useTransfer){
    if(useTransfer&&!sink&&!ctx&&typeof ImageBitmapRenderingContext!=='undefined'&&
       typeof OffscreenCanvas.prototype.transferToImageBitmap==='function'){
      try{sink=canvas.getContext('bitmaprenderer',{alpha:true})}catch{/* 2D fallback */}
    }
    if(sink){
      replaceImage(bitmap)
      return true
    }
    if(!display())return false
    ctx.save()
    ctx.resetTransform()
    ctx.globalCompositeOperation='copy'
    ctx.globalAlpha=1
    try{ctx.drawImage(bitmap,0,0)}finally{ctx.restore()}
    return true
  }
  // Composite the rim separately from WebKit's software displacement pass.
  if(webkit)canvas.style.transform='translateZ(0)'
  const dark=config?config.dark:root.dataset.theme==='dark'||(!root.dataset.theme&&matchMedia('(prefers-color-scheme:dark)').matches)
  const accent=config?config.accent:root.dataset.accent
  const colors=palettes[accent]||(['red','yellow'].includes(accent)?palettes.orange:accent==='cyan'?palettes.green:palettes.purple)
  const radius=Math.min(w/8,h/8,small?28:21)
  const contour=outline(w,h,radius,Math.max(!backdrop?13:economy?11:7,(w+h)/420),!host)
  const {halfArc}=contour
  let points=contour.points
  // Project a pointer onto the actual sampled contour, including its corners.
  // Keep the keyboard's central launch independent of the last pointer event.
  const x0=source?.x??w/2,y0=source?.y??h
  const central=source&&(source.centered||x0===w/2&&y0===h/2)
  const half=points.length/2
  const distance=p=>(x0-p.x)**2+(y0-p.y)**2
  const start=source&&!central?points.reduce((a,b)=>distance(a)<distance(b)?a:b):points[0]
  const arc=p=>p.x<w/2?2-p.s:p.s
  const offset=arc(start)
  const down=y0<h/2
  const depth=(small ? .78 : 1)*(economy ? .8 : 1)
  if(geometryOnly)return gpuConfig()
  const mirrored=start===points[0]
  // The Three path only needs the origin and contour length. Allocate
  // mutable CPU samples once, when a real CPU draw or seek first needs them.
  function cpuContour(){
    points=points.map(point=>{
      const delta=Math.abs(arc(point)-offset)
      const s=Math.min(delta,2-delta)
      return {...point,s,phase:(point.x/w-.5)*Math.sin(Math.PI*s),impact:bell((1-s)/.18)}
    })
    activePoints=new Uint32Array(points.length)
  }
  const lens=config||economy||host&&!backdrop?null:refraction(host?innerWidth:w,host?innerHeight:h,small,backdrop,host,down,first)
  // Separate diffuse light from the sharp edge. Its texture is sampled
  // bilinearly, so wide glows do not need full-resolution overdraw.
  let bloom
  const ratio=Math.min(scale*.5,Math.sqrt((economy?46000:92000)/(w*h)))
  const bw=Math.max(1,Math.round(w*ratio)),bh=Math.max(1,Math.round(h*ratio))

  let scaled=false
  const bands=!backdrop||economy?5:8
  let previous=0,healthy=0,clipBloom=software
  // The footprint of the rim is bounded even when the viewport is large.
  // Keep the exact full-viewport sampling transform with four rectangular
  // blits instead of rasterising a compound clipping mask on the CPU.
  const pad=Math.ceil(144+radius+2/ratio)
  const padX=Math.ceil(pad*canvas.width/w)*w/canvas.width
  const padY=Math.ceil(pad*canvas.height/h)*h/canvas.height
  const strips=[
    [0,0,w,padY],[0,h-padY,w,padY],
    [0,padY,padX,h-2*padY],[w-padX,padY,padX,h-2*padY]
  ].map(([x,y,width,height])=>[
    x*bw/w,y*bh/h,width*bw/w,height*bh/h,
    x,y,width,height
  ])
  const weights=Array.from({length:bands},(_,index)=>{
    const i=bands-index,f=(i/bands)**2
    return [f,(dark?3.4:3.1)*Math.exp(-3.55*f)*(2*i-1)/(bands*bands)]
  })
  // The press has no colour layer. Defer the gradient atlas until the
  // first paint pass so it never competes with the initial page layout.
  let wash
  // Single launch and convergence caustics, driven by the sweep clock.
  function initialiseBrushes(){
    bloom=config?new OffscreenCanvas(bw,bh):document.createElement('canvas')
    if(!config){bloom.width=bw;bloom.height=bh}
    soft=bloom.getContext('2d',{alpha:true,willReadFrequently:software})
    flare=ctx.createRadialGradient(0,0,0,0,0,1)
    flare.addColorStop(0,dark?'#fffaff':'#ffffff')
    flare.addColorStop(.12,colors[0]+'dc')
    flare.addColorStop(.32,colors[2]+'aa')
    flare.addColorStop(.64,colors[3]+'4f')
    flare.addColorStop(1,colors[3]+'00')
  }
  function burst(x,y,power,width,height=Math.min(190,h*.23)*(.4+.6*power)){
    if(power<.005)return
    ctx.save()
    ctx.translate(x,y)
    ctx.scale(w*width,height)
    ctx.globalAlpha=power
    ctx.fillStyle=flare
    ctx.fillRect(-1,-1,2,2)
    ctx.restore()
  }
  // Inset the horizontal and vertical parts together when a halo is wider
  // than the corner radius. This avoids self-intersection at all four turns.
  let outer
  function buildOutline(){
    cpuContour()
    outer=new Path2D()
  // Keep the full corner and wave samples. A straight side needs only
  // its endpoints in the immutable path copied for every colour band.
    points.forEach((p,i)=>{
      const a=points[i-1],b=points[i+1]
      p.straight=!!(a&&b&&((a.x===p.x&&b.x===p.x)||(a.y===p.y&&b.y===p.y)))
      if(!i)outer.moveTo(p.x,p.y)
      else if(!p.straight)outer.lineTo(p.x,p.y)
    })
    outer.closePath()
  }
  let activePoints
  let activeCount=0
  const cornerDepth=radius*.78
  function fill(surface,factor,alpha,core=false){
    surface.globalAlpha=alpha
    const path=new Path2D(outer)
    for(let i=0;i<activeCount;i++){
      const p=points[activePoints[i]]
      const d=core?p.light*2.8:p.width*factor
      const inner=Math.min(d,cornerDepth),extra=d-inner
      const x=p.x+p.dx*inner+extra*p.insetX
      const y=p.y+p.dy*inner+extra*p.insetY
      if(i)path.lineTo(x,y)
      else path.moveTo(x,y)
    }
    path.closePath()
    surface.fill(path,'evenodd')
  }
  function position(t){
    const rise=central?0:1-(1-t)**3.06-.065*bell((t-.095)/.09)+.031*bell((t-.315)/.11)
    // Keyboard saves split the wash at the viewport centre. The refracting
    // crest follows the upper branch; pointer saves retain their direction.
    const spread=central?smooth(t/.22):1
    const span=h*(.42+.20*bell((t-.245)/.145))*(.2+.8*spread)
    const y=central?h*(.5-.43*smooth(t/.65))-.43*span:h*(1.09-1.01*rise)-.5*span
    return {y,span}
  }
  function draw(t,warm=false){
    raster(t,warm)
    if(!sink){
      if(!warm&&ctx)submittedField(t,'canvas')
      return
    }
    if(t<=0||t>=1)replaceImage(null)
    else if(seekSurface){
      const bitmap=seekSurface.transferToImageBitmap()
      try{replaceImage(bitmap);if(!warm)submittedField(t,'canvas')}finally{bitmap.close()}
    }
  }
  function prepareBrushes(){
    if(scaled)return true
    if(!display())return false
    buildOutline()
    initialiseBrushes()
    ctx.scale(canvas.width/w,canvas.height/h)
    soft?.scale(bloom.width/w,bloom.height/h)
    scaled=true
    return true
  }
  function raster(t,warm){
    if(!warm&&t>0&&t<1){
      const now=performance.now(),gap=now-previous
      // When under pressure, restrict the bloom blit to nontransparent
      // bounds. Keep every colour pass, sample and presentation time.
      if(previous&&gap>33.3){clipBloom=true;healthy=0}
      else if(gap<20&&++healthy>=8&&!first)clipBloom=false
      else if(gap>=20)healthy=0
      previous=now
    }
    // Even scale() can synchronously allocate the first backing store.
    // The Worker supplies device-sized bitmaps, so initialise transforms
    // only when this context actually has to rasterise the rim itself.
    if(!scaled&&t>0&&t<1&&!prepareBrushes())return
    if(scaled)ctx.clearRect(0,0,w,h)
    else if(ctx&&(serial>1||t>=1))ctx.clearRect(0,0,canvas.width,canvas.height)
    const {y,span}=position(t)
    if(!warm)lens?.move(t,y+.37*span)
    if(t<=0||t>=1)return
    wash??=washTexture(dark,colors,config)
    const launch=central?smooth((t-.105)/.07):1
    ctx.globalAlpha=(dark ? .96:.92)*smooth(t/.115)*(1-smooth((t-.42)/.51))
    // Avoid full-width alpha-zero blits while only the local flare is visible.
    if(central&&t>.10){
      // Move the existing curved texture outwards without clipping its
      // sides at the expanding boundary. Its vertical ends are transparent.
      ctx.globalAlpha*=smooth((t-.10)/.08)
      ctx.drawImage(wash,0,y,w,span)
      if(t<.57){
        ctx.save()
        ctx.translate(0,h)
        ctx.scale(1,-1)
        ctx.globalAlpha*=1-smooth((t-.32)/.25)
        ctx.drawImage(wash,0,y,w,span)
        ctx.restore()
      }
    }else if(down){
      ctx.save()
      ctx.translate(0,h)
      ctx.scale(1,-1)
      ctx.drawImage(wash,0,y,w,span)
      ctx.restore()
    }else if(!central)ctx.drawImage(wash,0,y,w,span)
    // The local bloom hands off to two fronts meeting opposite the launch.
    // The asymmetric trailing lobes keep the two sides from pulsing in lockstep.
    const front=(t-.012)/.766+.026*Math.sin(t*8)-(central ? .19*(1-smooth((t-.14)/.32)) : 0)
    const impact=bell((t-.77)/.075)
    if(source&&t<.18){
      const size=central ? .04+.60*smooth(t/.165) : .04+.58*smooth(t/.15)
      burst(x0,y0,1-smooth((t-.026)/.154),size,h*size)
    }
    if(!launch)return
    if(central){
      const contact=launch*bell((t-.175)/.068)
      burst(w/2,0,contact,.17+.47*smooth((t-.09)/.21))
      burst(w/2,h,contact,.17+.47*smooth((t-.09)/.21))
    }else burst(start.x,start.y,bell((t-.088)/.064),.17+.47*smooth(t/.21))
    burst(w-start.x,h-start.y,impact*.94,.55-.31*smooth((t-.66)/.16))
    const count=mirrored?half+1:points.length
    const reflection=central?1-smooth((t-.37)/.14):0
    const drift=.12+.055*smooth((t-.15)/.68)
    for(let i=0;i<count;i++){
      const p=points[i],s=p.s
      // The top and bottom meet the same expanding front. Rejoin the
      // original return sweep once the two pairs reach the side edges.
      const gap=front-s
      const reflected=front-(1-s)
      const join=s>.5?reflection:0
      const phase=p.phase
      const crest=Math.max(bell(gap/.091),join&&join*bell(reflected/.091))
      const wake=Math.max(bell((gap-.18)/.19),join&&join*bell((reflected-.18)/.19))
      const pulse=impact*p.impact
      const primary=17*s-13*t+1.35*Math.sin(10*s+4*t)
      const secondary=33*s-19*t+Math.sin(8*s-5*t)
      const tail=12*wake*Math.sin(44*s-23*t)
      const body=Math.max(smooth((gap+.125)/.145)*(gap>0?Math.exp(-gap*2.5):1),
        join&&join*smooth((reflected+.125)/.145)*(reflected>0?Math.exp(-reflected*2.5):1))
      const echo=Math.max(bell((gap-drift)/.038),join&&join*bell((reflected-drift)/.038))
      const current=wake*(.075*echo+.035*bell((gap-drift-.062)/.055))*Math.sin(Math.PI*s)
      const light=launch*(.72*body+.76*crest+.32*wake+.44*pulse+current)
      p.light=light<.008?0:Math.min(1,light*1.55)+launch*(1.15*Math.max(bell(gap/.044),join&&join*bell(reflected/.044))+.8*pulse)
      p.width=Math.min(144,depth*light*(77+24*Math.sin(primary+phase)+14*Math.sin(secondary-2*phase)+tail))
      // Arc length is symmetric, but the phase reverses across the centre.
      if(mirrored&&i&&i<half){
        const other=points[points.length-i]
        other.light=p.light
        other.width=Math.min(144,depth*light*(77+24*Math.sin(primary-phase)+14*Math.sin(secondary+2*phase)+tail))
      }
    }
    // Compact the shared outline once per frame. Keep both ends of each
    // unlit straight run for identical interpolation across all bands.
    activeCount=0
    for(let i=0;i<points.length;i++){
      const p=points[i]
      if(p.straight&&p.width<.001&&points[i-1].width<.001&&points[i+1].width<.001&&
        !p.light&&!points[i-1].light&&!points[i+1].light)continue
      activePoints[activeCount++]=i
    }
    // Advect the spectrum in one direction. The opposing wavelets
    // compress near the corners and converge into the top highlight.
    const offset=.68*smooth(t)-.34
    const gradient=ctx.createLinearGradient(-w*(.18+offset),h*1.14,w*(1.18-offset),-h*.14)
    for(let i=0;i<=12;i++)gradient.addColorStop(i/12,colors[i%colors.length])
    const haze=soft||ctx
    if(soft)soft.clearRect(0,0,w,h)
    haze.fillStyle=gradient
    for(const [factor,alpha] of weights)fill(haze,factor,alpha)
    if(soft){
      ctx.globalAlpha=1
      // Width is bounded to 144 CSS pixels. Include the corner inset
      // and two bilinear texels; clip the destination, never rescale it.
      if(software&&w>padX*2&&h>padY*2){
        for(const strip of strips)ctx.drawImage(bloom,...strip)
      }else if(clipBloom&&Math.min(w,h)>pad*2){
        ctx.save()
        ctx.beginPath()
        ctx.rect(0,0,w,h)
        ctx.rect(pad,pad,w-2*pad,h-2*pad)
        ctx.clip('evenodd')
        ctx.drawImage(bloom,0,0,w,h)
        ctx.restore()
      }else ctx.drawImage(bloom,0,0,w,h)
    }
    ctx.fillStyle=gradient
    fill(ctx,.092,.52)
    ctx.fillStyle=dark?'#f2edff':'#fff8ff'
    fill(ctx,0,dark ? .81:.54,true)
  }
  // Keep the DOM, optical sampling and the WAAPI clock on the UI thread.
  // Only geometry and palette go to the worker. Never send page pixels.
  let standby,worker,ready=false,inFlight=false,serial=0,submitted=0,queued
  function stopWorker(){
    if(standby!==undefined){clearTimeout(standby);standby=undefined}
    queued=undefined
    if(worker){
      worker.removeEventListener('messageerror',stopWorker)
      worker.onmessage=worker.onerror=null
      worker.terminate()
    }
    worker=null
    ready=inFlight=false
  }
  function gpuConfig(){
    return {w,h,width:canvas.width,height:canvas.height,dark,colors,purple:colors===palettes.purple,
      depth,radius,halfArc,origin:offset,start:[start.x,start.y],point:[x0,y0],
      center:Number(!!central),down:Number(down),pointer:Number(!!source)}
  }
  let delayMs,durationMs
  function currentSample(animation,t){
    // A seek can overtake a reply without changing its id or wall-clock
    // age. Never upload a future frame or replay an obsolete queued sample.
    const elapsed=animation.currentTime
    if(elapsed==null||!Number.isFinite(t)||t<0||t>=1)return false
    if(t===0)return elapsed<delayMs
    const age=elapsed-delayMs-t*durationMs
    return age>=-Number.EPSILON*Math.max(1,elapsed)*4&&age<=50*animation.playbackRate
  }
  function gpuSubmit(t){
    gpuPending=++gpuId
    gpuQueued=undefined
    gpuTime=performance.now()
    if(!gpu.send(gpuId,t)){
      gpuPending=false
      gpu.release()
      gpu=null
      draw(t)
    }
  }
  function startWorker(animation){
    const timing=animation.effect.getTiming()
    delayMs=timing.delay
    durationMs=timing.duration
    if(!config&&!host&&!economy&&backdrop&&!document.querySelector('[data-companion]')){
      try{
        gpu=acquireGPU(gpuConfig(),({id,t,bitmap,lost})=>{
          if(lost){
            ++gpuId;gpuPending=false;gpuQueued=undefined
            if(standby!==undefined){
              clearTimeout(standby);standby=undefined
              if(canvas.isConnected&&animation.playState!=='idle')startCPU(animation)
            }
            return
          }
          if(id!==gpuPending){bitmap.close();return}
          gpuPending=false
          try{
            if(!gpu?.available||id!==gpuId||animation.playState!=='running'||animation.playbackRate<=0||
               !canvas.isConnected||performance.now()-gpuTime>50||!currentSample(animation,t))return
            if(!presentBitmap(bitmap,true))return
            submittedField(t,'three')
            gpu.presented(sink?'bitmaprenderer':'2d')
          }catch{gpu?.release();gpu=null;draw(t)}
          finally{
            bitmap.close()
            if(gpu?.available&&gpuQueued!==undefined&&animation.playState==='running'&&animation.playbackRate>0&&
               canvas.isConnected&&currentSample(animation,gpuQueued))gpuSubmit(gpuQueued)
          }
        })
        // A cold GL driver may still be allocating its first context when
        // the crest arrives. Prepare the CPU worker, never GPU-backed 2D
        // paths and gradients on the foreground thread during that gap.
        if(gpu?.warm)return
      }catch{/* A blocked worker or unsupported WebGL retains the original renderer. */}
    }
    if(worker||!backdrop||economy||small||host||config||!window.OffscreenCanvas||!window.Worker||!coldRoutes.includes(document.body.dataset.route))return
    const delay=delayMs
    // An idle callback often fires immediately, starting both workers on
    // the same cold frame. Give GL the first third of the press, reserving
    // the rest for CPU startup. Context loss starts the fallback immediately.
    // The write, animation and GPU work are already running.
    if(gpu&&delay>=360){
      standby=setTimeout(()=>{
        standby=undefined
        if(!gpu?.available&&canvas.isConnected&&animation.playState!=='idle')startCPU(animation)
      },Math.min(280,delay/3))
    }else startCPU(animation)
  }
  function startCPU(animation){
    try{
      worker=new Worker(new URL('assets/js/aurora-worker.js',document.baseURI))
      if(timings)timings.cpuStarted=performance.now()
      worker.onerror=stopWorker
      // Some Chromium Workers accept an onmessageerror expando without
      // ever invoking it. Listen on EventTarget directly.
      worker.addEventListener('messageerror',stopWorker)
      worker.onmessage=({data})=>{
        if(data.ready){
          if(timings)timings.cpuReady=performance.now()
          if(gpu?.available){stopWorker();return}
          ready=true
          // Back the presentation canvas with a transparent worker bitmap
          // while the press is still in progress. Never cover a live frame
          // or alter a paused seek, even if worker startup was delayed.
          if(!gpu&&animation.playState==='running'&&animation.currentTime<animation.effect.getTiming().delay*.65)submit(0)
          return
        }
        const {id,t,bitmap}=data
        inFlight=false
        try{
          if(id!==serial||!worker||animation.playState!=='running'||animation.playbackRate<=0||!canvas.isConnected||
             performance.now()-submitted>50||!currentSample(animation,t)){
            if(queued!==undefined&&ready&&!gpu?.available&&animation.playState==='running'&&animation.playbackRate>0&&
               canvas.isConnected&&currentSample(animation,queued))submit(queued)
            return
          }
          if(!t&&gpu){
            if(queued!==undefined&&!gpu.available&&currentSample(animation,queued))submit(queued)
            return
          }
          // Committing to a 2D context on the first standby frame would
          // force every subsequent WebGL bitmap through drawImage. Transfer
          // both producers' real frames when a live GPU lease can take over.
          if(!presentBitmap(bitmap,!!t&&gpu?.current))return
          submittedField(t,'canvas-worker')
          // The live displacement clock is sampled in render(), never
          // from a delayed worker response.
        }catch{stopWorker();draw(t)}
        finally{bitmap.close()}
        if(queued!==undefined&&ready&&!gpu?.available&&currentSample(animation,queued))submit(queued)
      }
      worker.postMessage({config:{w,h,dark,accent,source,standby:!!gpu,ratio:devicePixelRatio}})
    }catch{stopWorker()}
  }
  function submit(t){
    queued=undefined
    inFlight=true
    submitted=performance.now()
    try{worker.postMessage({id:++serial,t})}
    catch{stopWorker();draw(t)}
  }
  function render(t,running){
    if(gpu?.available&&running&&t>0&&t<1){
      // Invalidate the CPU producer before the first GL request so a
      // delayed bitmap cannot overwrite a newer shader frame.
      if(worker||standby!==undefined)stopWorker()
      const {y,span}=position(t)
      lens?.move(t,y+.37*span)
      if(!gpuPending)return gpuSubmit(t)
      if(performance.now()-gpuTime<50){gpuQueued=t;return}
    }
    if(gpu){
      gpuQueued=undefined
      ++gpuId
    }
    // One submitted frame and a replaceable latest sample. Never rasterise
    // the same sweep on two threads just because a frame missed vsync.
    if(ready&&running&&t>0&&t<1){
      const {y,span}=position(t)
      lens?.move(t,y+.37*span)
      if(!inFlight)return submit(t)
      if(performance.now()-submitted<50){queued=t;return}
      // A stalled worker must not leave the lens pinned to an old position.
      stopWorker()
    }
    queued=undefined
    ++serial
    draw(t)
  }
  return {draw,render,startWorker,first,drawable:lens?.drawable,
    prepareStandby(){
      // Only the fallback worker uses this. No page-sized display or
      // synthetic frame is sent to the foreground before a real sample.
      if(prepareBrushes())wash??=washTexture(dark,colors,config)
    },
    follow:(animation,elapsed,delay,duration,track)=>lens?.follow(animation,position,elapsed,delay,duration,track),
    complete:()=>lens?.complete(),
    dispose:()=>{
      gpu?.release()
      gpu=null
      stopWorker()
      lens?.remove()
      if(bloom)bloom.width=bloom.height=0
      if(seekSurface)seekSurface.width=seekSurface.height=0
      try{replaceImage(null)}catch{/* An invalidated context may already be detached. */}
      sink=seekSurface=ctx=null
    },
    prime:backdrop&&lens&&!small&&!host?lens.prime:null}
}

// The worker uses the exact same paths, textures, samples and raster size.
export function createRim(config){
  const canvas=new OffscreenCanvas(1,1)
  const paint=renderer(canvas,null,null,true,config.source,config)
  if(config.standby)paint.prepareStandby()
  else paint.draw(.18,true)
  return t=>{
    paint.draw(t)
    return canvas.transferToImageBitmap()
  }
}

// The workspace and account bundles can load independently. Share a single
// idle pass per document. No screenshots, save events or user content.
const preparation=Symbol.for('nkdb.aurora.prepare')
const preparedFor=Symbol.for('nkdb.aurora.preparedFor')
function surfaceSignature(shared=true){
  const root=document.documentElement
  const route=document.body.dataset.route
  // The primer renders a synthetic surface. Only the live lens depends on
  // the editor DOM, and that is created afresh on every confirmation.
  // Pool shutdown invalidates preparedFor, even between two workspace routes.
  const surface=shared&&coldRoutes.includes(route)&&window[Symbol.for('nkdb.aurora.gpu')]?'workspace':route
  return [innerWidth,innerHeight,devicePixelRatio,surface,root.dataset.theme,
    root.dataset.accent,root.hasAttribute('data-nk-economy')].join('/')
}
function validPreparation(){
  if(window[preparation]===true&&window[preparedFor]!==surfaceSignature())window[preparation]=null
  return window[preparation]
}
function markPrepared(){
  window[preparedFor]=surfaceSignature()
  window[preparation]=true
}
const mediaQuery='(forced-colors:active),(prefers-reduced-motion:reduce),(prefers-reduced-transparency:reduce)'
// Called only after the real save has been dispatched. Start worker
// compilation while the transaction is in flight. No canvas is mounted,
// no project data is sent, and a failed write cannot publish a success.
export function beginSaveGPU(source){
  try{
    if(!window.chrome||!window.OffscreenCanvas||!window.Worker||document.hidden||
       window[Symbol.for('nkdb.aurora.gpu')]||!coldRoutes.includes(document.body.dataset.route)||
       Math.min(innerWidth,innerHeight)<600||navigator.hardwareConcurrency<=4||
       navigator.deviceMemory<=4||!window.nkMotion?.enabled('decoration')||
       !window.nkMotion.enabled('hover')||matchMedia(mediaQuery).matches)return
    const root=document.documentElement
    if(root.hasAttribute('data-nk-economy')||root.hasAttribute('data-room-static')||
      root.classList.contains('ws-contrast')||!CSS.supports('backdrop-filter','url("#nk-wave-filter")'))return
    acquireGPU(renderer({},root,undefined,true,source,undefined,true))
  }catch{/* The confirmed save retains its normal GPU and CPU fallbacks. */}
}
// Prepare numeric data during idle time or after issuing a write. No DOM, paint,
// animation clock, observer, GL context or save acknowledgement is started.
// The renderer checks the exact ratio again after confirmation (including
// resize or a change of launch direction during the write).
export function primeAuroraMap(source){
  try{
    const m=window.nkMotion
    if(document.hidden||!window.chrome||!window.SVGFEDisplacementMapElement||
      !m?.enabled('decoration')||!m.enabled('hover'))return
    const root=document.documentElement
    const w=innerWidth,h=innerHeight
    if(Math.min(w,h)<600||root.dataset.roomStatic==='1'||root.classList.contains('ws-contrast')||
      (m.read?.().mode!=='full'&&(root.hasAttribute('data-nk-economy')||navigator.hardwareConcurrency<=4)))return
    const height=Math.min(300,h*.38)
    const down=!source?.centered&&source?.y<h/2
    if(cachedNormals?.ratio===(down?-height:height)/w||matchMedia(mediaQuery).matches||
      !CSS.supports('backdrop-filter','url("#nk-wave-filter")'))return
    displacement(w,height,down)
  }catch{/* Speculative preparation must never turn a successful write into a failure. */}
}
// The SVG displacement pass is compiled by the browser compositor, not
// by the WebGL worker. A tiny, nested preview compiles a different pass.
// Submit one real-size strip on an idle editor, without a WebGL context,
// a page snapshot or a transform on the live workspace.
let primedStrip='',cancelStrip
export function prepareRefraction(loading=false){
  const m=window.nkMotion
  if(!window.chrome||!window.requestIdleCallback||!window.cancelIdleCallback||
    (!loading&&(!m||!coldRoutes.includes(document.body.dataset.route)))||Math.min(innerWidth,innerHeight)<600||
    navigator.hardwareConcurrency<=4||!CSS.supports('backdrop-filter','url("#nk-wave-filter")'))return
  const key=[innerWidth,innerHeight,devicePixelRatio].join('/')
  const signal=loading?undefined:m?.signal()
  if(signal?.aborted||primedStrip===key||cancelStrip||validPreparation())return
  const allowed=()=>!document.hidden&&!document.documentElement.hasAttribute('data-nk-economy')&&
    !document.documentElement.classList.contains('ws-contrast')&&!matchMedia(mediaQuery).matches&&
    !document.documentElement.hasAttribute('data-room-static')&&
    (loading||m.enabled('decoration')&&m.enabled('hover'))&&!document.querySelector('.nk-save-aurora,#nk-wave-filter,.nk-morph,dialog[open]')
  if(!allowed())return
  const life=new AbortController()
  let idle,frame,strip
  function stop(){
    life.abort()
    cancelIdleCallback(idle)
    cancelAnimationFrame(frame)
    strip?.remove()
    cancelStrip=undefined
  }
  cancelStrip=stop
  signal?.addEventListener('abort',stop,{signal:life.signal,once:true})
  for(const name of ['pagehide','hashchange','blur','nk:room-motion','pointerdown','keydown','wheel','touchstart'])
    window.addEventListener(name,stop,{signal:life.signal,passive:true,capture:true})
  window.addEventListener('nk:motion',()=>{
    if(!loading||!window.nkMotion?.enabled('decoration')||!window.nkMotion.enabled('hover'))stop()
  },{signal:life.signal})
  document.addEventListener('visibilitychange',stop,{signal:life.signal})
  function schedule(){
    if(!life.signal.aborted)idle=requestIdleCallback(prepare)
  }
  function prepare(deadline){
    if(!allowed()||key!==[innerWidth,innerHeight,devicePixelRatio].join('/'))return stop()
    const entering=document.getAnimations().filter(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))
    if(entering.length){Promise.allSettled(entering.map(a=>a.finished)).then(schedule);return}
    if(document.documentElement.hasAttribute('data-nk-page')||deadline.timeRemaining()<3){
      frame=requestAnimationFrame(schedule)
      return
    }
    submit()
  }
  function submit(){
    // Prepare numeric geometry alongside the optical primer. This cache
    // contains no drawing surface and survives motion-policy initialization.
    if(allowed()&&(loading||m?.read?.().mode==='auto')){
      try{
        const w=innerWidth,h=innerHeight
        outline(w,h,Math.min(w/8,h/8,21),Math.max(7,(w+h)/420),true)
      }catch{/* acquireGPU creates its own worker when needed. */}
    }
    try{
      strip=refraction(innerWidth,innerHeight,false,true,true,false,false)
      if(!strip)return stop()
      strip.move(.17,0)
      // A filter program survives its element. Release before input and
      // let the actual sweep reuse the shader, without another hidden pass.
      function painted(){
        // Callbacks before first contentful paint may run without committing
        // a compositor frame. They cannot establish a warm filter program.
        if(loading&&!performance.getEntriesByType('paint').length&&performance.now()<2200){
          frame=requestAnimationFrame(painted)
          return
        }
        frame=requestAnimationFrame(()=>{primedStrip=key;stop()})
      }
      frame=requestAnimationFrame(painted)
    }catch{stop()}
  }
  // A direct editor load can be interactive before Chromium presents its
  // first frame. Include the strip in that transaction instead of competing
  // with the first keystroke. In-app navigation waits for a quiet frame.
  if(loading||performance.getEntriesByType('paint').length===0&&!document.documentElement.hasAttribute('data-nk-page'))submit()
  else schedule()
}
export function prepareAurora(retry=true){
  cancelStrip?.()
  if(validPreparation()||!window.chrome||!window.requestIdleCallback||navigator.hardwareConcurrency<=4)return
  const root=document.documentElement
  const media=matchMedia(mediaQuery)
  // A hash can change before the old workspace's hashchange cleanup runs.
  // Never start compiling a speculative backdrop for a departing document.
  const source=location.hash
  const initialSurface=surfaceSignature(false)
  const eligible=()=>location.hash===source&&!/^#\/(login|account|devices)(?:[/?]|$)/.test(source)&&!document.hidden&&!media.matches&&!root.hasAttribute('data-nk-economy')&&
    !root.classList.contains('ws-contrast')&&root.dataset.roomStatic!=='1'&&
    window.nkMotion?.enabled('decoration')&&window.nkMotion.enabled('hover')
  if(!eligible())return
  const life=new AbortController()
  let idle=0,frame=0,quiet=0,host,paint,pass=0,timeouts=0,attempted=false
  function stop(event){
    if(life.signal.aborted)return
    // Docking announces a synthetic resize during first mount, before
    // route-ready. Keep this job if its actual rendering surface is unchanged.
    if(event?.type==='resize'&&surfaceSignature(false)===initialSurface&&eligible())return
    life.abort()
    clearTimeout(quiet)
    cancelIdleCallback(idle)
    cancelAnimationFrame(frame)
    paint?.dispose()
    // Drop the primer backing store even when input interrupts its RAF.
    const sample=host?.firstElementChild
    if(sample)sample.width=sample.height=0
    host?.remove()
    if(pass>=9&&eligible())markPrepared()
    else window[preparation]=null
    // Typing after an initial click used to cancel the only retry forever.
    // Coalesce the entire burst into one quiet opportunity on this route.
    if(retry&&pass<9&&inputEvents.includes(event?.type)&&eligible()){
      const wait=new AbortController()
      let timer
      function defer(){
        clearTimeout(timer)
        timer=setTimeout(()=>{
          clear()
          if(eligible())prepareAurora(false)
        },650)
      }
      function clear(){
        clearTimeout(timer)
        wait.abort()
        if(window[preparation]===clear)window[preparation]=null
      }
      window[preparation]=clear
      defer()
      for(const type of inputEvents)
        window.addEventListener(type,defer,{capture:true,passive:true,signal:wait.signal})
      for(const type of ['pagehide','hashchange','blur','nk:motion','nk:room-motion'])
        window.addEventListener(type,clear,{capture:true,signal:wait.signal})
      document.addEventListener('visibilitychange',clear,{signal:wait.signal})
      window.nkMotion.signal()?.addEventListener('abort',clear,{signal:wait.signal,once:true})
    }
  }
  const inputEvents=['pointerdown','keydown','input','wheel','touchmove']
  window[preparation]=stop
  watchDensity(stop,life.signal)
  for(const name of ['nk:motion','nk:room-motion','pagehide','hashchange','blur','resize',...inputEvents])
    window.addEventListener(name,stop,{signal:life.signal,capture:true,passive:true})
  for(const [target,event] of [[media,'change'],[document,'visibilitychange']])
    target.addEventListener(event,stop,{signal:life.signal})
  window.nkMotion.signal()?.addEventListener('abort',stop,{signal:life.signal,once:true})
  function schedule(){
    // Busy startup may exhaust all timed attempts. Leave one cancellable
    // idle request instead of polling or compiling in a deadline task.
    if(!life.signal.aborted)idle=timeouts>=3?requestIdleCallback(prepare):requestIdleCallback(prepare,{timeout:320})
  }
  function prepare(deadline){
    if(!eligible()||document.querySelector('.nk-project-menu[open],.nk-export[open],.nk-morph,dialog[open],.modal-backdrop,.dd-file-menu[open]'))return stop()
    // Never force speculative composition into a busy frame on timeout.
    if(deadline.didTimeout){
      timeouts++
      quiet=setTimeout(schedule,160)
      return
    }
    if(deadline.timeRemaining()<4){quiet=setTimeout(schedule,120);return}
    // A worker still shares the compositor's GPU. Avoid compiling between
    // foreground frames, including native transition pseudo-elements on html.
    const entering=document.getAnimations().filter(a=>
      a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))
    if(entering.length){
      Promise.allSettled(entering.map(a=>a.finished)).then(schedule)
      return
    }
    if(root.hasAttribute('data-nk-page')){quiet=setTimeout(schedule,80);return}
    try{
      if(!attempted&&CSS.supports('backdrop-filter','url("#nk-wave-filter")')){
        attempted=true
        const center={x:innerWidth/2,y:innerHeight/2}
        acquireGPU(renderer({},root,undefined,true,center,undefined,true))
        // While the driver compiles, use a genuinely quiet slot for the
        // keyboard launch. Leave short frames and the opposite launch alone.
        if(!cachedNormals&&deadline.timeRemaining()>=16)primeAuroraMap(center)
      }
    }catch{/* speculative work is optional */}
    if(deadline.timeRemaining()<4){schedule();return}
    host=document.createElement('div')
    host.className='nk-wave-warm'
    // Match the composited scale pipeline without transforming the page.
    host.style.transform='scale(.985)'
    host.setAttribute('aria-hidden','true')
    const sample=document.createElement('canvas')
    host.append(sample)
    try{
      // Exercise both the isolated radial launch and the full outline.
      // A rim-only sample leaves the first keyboard burst uncompiled.
      paint=renderer(sample,root,host)
      paint?.draw(.016)
      document.body.append(host)
      // The sampled pixels already change on each pass. A second animation
      // here would restart motion after the foreground route has settled.
      // Let the compositor present the clipped canvas and displaced strip
      // together before releasing them. A single RAF can precede first paint.
      function present(){
        if(++pass===9)return stop()
        paint?.draw(pass<3 ? .019 : .065+pass*.025)
        frame=requestAnimationFrame(present)
      }
      frame=requestAnimationFrame(present)
    }catch{stop()}
  }
  // Let the first interaction on any tool interrupt speculative warmup.
  quiet=setTimeout(schedule,retry?360:240)
}

/** Repeated confirmations share one bounded sweep. */
export function saveAurora(source,timings){
  cancelStrip?.()
  if(document.hidden||document.querySelector('.nk-save-aurora'))return
  const m=window.nkMotion??(document.querySelector('[data-companion]')?{
    enabled:()=>true,ms:value=>value,track:animation=>animation,signal:()=>null
  }:null)
  const root=document.documentElement
  const media=matchMedia(mediaQuery)
  const allowed=()=>m?.enabled('decoration')&&m.enabled('hover')&&!media.matches&&
    root.dataset.roomStatic!=='1'&&!root.classList.contains('ws-contrast')
  if(!allowed())return
  if(typeof window[preparation]==='function')window[preparation]()
  const cold=validPreparation()!==true
  markPrepared()
  const canvas=document.createElement('canvas')
  canvas.className='nk-save-aurora'
  canvas.setAttribute('aria-hidden','true')
  // Read the scroll anchor before attaching either layer. A synchronous
  // scrollX read after append would flush styles on the entire editor.
  const viewport=window.visualViewport
  const width=innerWidth,height=innerHeight
  const cx=viewport?viewport.offsetLeft+viewport.width/2:width/2
  const cy=viewport?viewport.offsetTop+viewport.height/2:height/2
  const origin=(cx+scrollX)+'px '+(cy+scrollY)+'px'
  if(source?.centered)source={x:cx,y:cy,centered:true}
  const paint=renderer(canvas,root,undefined,cold,source,undefined,false,timings)
  if(!paint){window[preparation]=null;return}
  // Chromium otherwise builds a second render pass when the cold
  // canvas first becomes visible under the animated root scale. Reserve
  // that compositing boundary for this sweep only. No pixel filter is applied.
  if(paint.first&&m.enabled('page'))canvas.style.willChange='filter'
  document.body.append(canvas)
  if(timings)timings.mounted=performance.now()
  // The rim and water share one clock for the last 275 ms of the return.
  // Saving and input never wait for the animation.
  const press=750,release=375
  const rebound=m.enabled('page')?m.ms(press+release):0
  const delay=rebound?m.ms(850):0
  const duration=m.ms(1200)
  const scale=String(1-Math.min(.024,24/Math.max(width,height)))
  const pulse=rebound?m.track(root.animate([
    {scale:'1',transformOrigin:origin,easing:'cubic-bezier(.45,0,.68,1)'},
    {scale,transformOrigin:origin,offset:press/(press+release),easing:'cubic-bezier(.18,.72,.24,1)'},
    {scale:'1',transformOrigin:origin}
  ],{id:'nk-save-rebound',duration:rebound})):null
  const glow=m.track(canvas.animate([
    {opacity:0,easing:'cubic-bezier(.3,0,.26,1)'},{opacity:1,offset:.095},
    {opacity:.98,offset:.70},{opacity:1,offset:.77,easing:'cubic-bezier(.4,0,.46,1)'},{opacity:0}
  ],{duration,delay,easing:'linear',fill:'both'}))
  const events=new AbortController()
  let frame=0,last=-1,primeFrames=0,wasPlaying=false
  // Reuse the sweep clock. No background sampler, raw events or project data.
  const intervals=()=>({count:0,slow:0,max:0})
  const pressFrames=intervals(),sweepFrames=intervals()
  if(timings)Object.assign(timings,{pressFrames,sweepFrames})
  let lastFrame
  // An immediate save can interrupt the idle pass before the compositor has
  // presented anything. Reuse the live filter, never create a second SVG ID.
  // Keep the native displacement primer on the same timeline as the rim.
  let warming=!!(cold&&delay&&paint.prime),passes=0
  // The drawable path allocates a page-sized backing store. Keep its
  // original worker-first schedule independent of SVG shader preparation.
  const drawable=warming&&paint.drawable
  const track=animation=>m.track(animation)
  // The compositor can advance for hundreds of milliseconds before JS
  // observes ready. Queue both producers now, while the press is pending.
  // Neither worker requests a presentation surface until it has real pixels.
  paint.startWorker(glow)
  if(timings)timings.workers=performance.now()
  function endPreview(){
    if(!warming)return
    warming=false
    paint.prime(false)
    paint.draw(0)
    last=0
  }
  function clear(){
    if(events.signal.aborted)return
    events.abort()
    cancelAnimationFrame(frame)
    pulse?.cancel()
    warming=false
    if(glow.playState==='finished')paint.complete()
    paint.dispose()
    canvas.style.removeProperty('will-change')
    canvas.remove()
    const finished=glow.playState==='finished'
    glow.cancel()
    canvas.width=canvas.height=0
    // A completed full-quality sweep has already prepared the live paths.
    // Never submit a second speculative sweep between two manual saves.
    if(timings){
      timings.released=performance.now()
      timings.finished=finished
    }
    if(!finished&&cold)window[preparation]=null
    // Replacing an incompatible pool invalidates its old profile. Only
    // restore the profile if the new lease actually survived the sweep.
    if(finished&&window[preparation]===true&&window[Symbol.for('nkdb.aurora.gpu')])markPrepared()
  }
  function tick(timestamp){
    if(!canvas.isConnected||!allowed()||glow.playState==='idle')return clear()
    const elapsed=Number(glow.currentTime)
    const time=Math.max(0,elapsed-delay)
    if(timings&&timestamp!==undefined){
      if(lastFrame!==undefined){
        const stats=time>0?sweepFrames:pressFrames
        const dt=timestamp-lastFrame
        stats.count++
        if(dt>33)stats.slow++
        stats.max=Math.max(stats.max,dt)
      }else timings.firstCallback=performance.now()
      lastFrame=timestamp
    }
    if(timings&&elapsed>0&&timings.positiveClock===undefined)timings.positiveClock=performance.now()
    if(paint.follow(glow,elapsed,delay,duration,track))last=-1
    if(timings&&timings.firstFollow===undefined)timings.firstFollow=performance.now()
    if(warming){
      // If the compositor skipped the early press entirely, use the
      // remaining press for the real SVG primer. Never delay the crest.
      if(!passes&&!drawable&&elapsed>=delay*.55&&elapsed<delay*.90&&glow.playState==='running'){
        ++passes
        paint.prime(true)
      }else if(elapsed>=delay*.55)endPreview()
      else if(elapsed>=delay*.16){
        ++passes
        if(drawable){
          if(passes===3)paint.prime(true)
          else if(passes>7)endPreview()
        }else if(passes===1)paint.prime(true)
        else if(passes>=4)endPreview()
      }
    }
    // A prepared shader can still need to allocate the real backdrop
    // surface. Prime it during the press, away from both the first frame
    // and the live crest. Leave the timeline entirely under WAAPI control.
    // Bound a prepared surface check by actual frames. During the press
    // the backdrop changes on every tick, even at near-zero opacity.
    if(!cold&&paint.prime&&delay&&elapsed>=delay*.22&&primeFrames<5){
      if(elapsed>=delay*.45||primeFrames===4){
        if(primeFrames)paint.prime(false)
        primeFrames=5
      }else if(++primeFrames===1)paint.prime(true)
    }
    if(time>0&&timings&&!timings.firstSweepTick)timings.firstSweepTick=performance.now()
    // Pausing on the exact tick submitted to a worker invalidates its
    // reply. Rasterise that instant once instead of freezing the prior frame.
    const playing=glow.playState==='running'&&glow.playbackRate>0
    if(!warming&&(time!==last||(time>0&&wasPlaying&&!playing))){
      paint.render(time/duration,playing)
      last=time
    }
    wasPlaying=playing
    frame=requestAnimationFrame(tick)
  }
  ownSweep(clear,events.signal)
  watchDensity(clear,events.signal)
  document.addEventListener('visibilitychange',clear,{signal:events.signal})
  media.addEventListener('change',clear,{signal:events.signal})
  m.signal()?.addEventListener('abort',clear,{signal:events.signal,once:true})
  for(const event of ['nk:motion','nk:room-motion','pagehide','hashchange','blur','resize','nkdb:write-failed'])
    window.addEventListener(event,clear,{signal:events.signal})
  for(const name of ['pointerdown','wheel','touchstart'])
    window.addEventListener(name,()=>pulse?.cancel(),{signal:events.signal,passive:true,once:true})
  glow.finished.then(clear,clear)
  tick()
}
