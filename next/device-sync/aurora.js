// Sample one continuous outline once per viewport. The corner parameter is a
// superellipse, with zero limiting curvature where it meets a straight edge.
function outline(w,h,r,step){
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
  for(const p of points)p.s/=length
  return points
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
let cachedNormals
function displacement(w,height,down){
  // One analytic texture, shared by idle preparation and playback. No page data.
  const ratio=(down?-height:height)/w
  if(cachedNormals?.ratio===ratio)return cachedNormals.url
  const map=document.createElement('canvas')
  map.width=192
  map.height=96
  const ctx=map.getContext('2d',{willReadFrequently:true})
  if(!ctx)return
  const data=ctx.createImageData(map.width,map.height)
  // The vertical taper is identical in each column of the normals map.
  const taper=Float64Array.from({length:map.height},(_,j)=>smooth(10*Math.min(j,95-j)/96))
  for(let i=0;i<map.width;i++){
    const u=i/(map.width-1)
    const center=.30+bend(u)*1.55
    const slope=(bend(u+.01)-bend(u-.01))*65*height/w+.23*Math.sin(10*u)
    const edge=smooth(10*Math.min(u,1-u))
    for(let j=0;j<map.height;j++){
      const v=(j/map.height-center)*6.5
      const normal=(2.13*v*bell(v)-.59*bell((v-1.82)/.62)+.19*bell((v-2.65)/.49))*edge*taper[j]
      const k=((down?map.height-1-j:j)*map.width+i)*4
      data.data[k]=128-125*normal*slope
      data.data[k+1]=128+(down?-121:121)*normal
      data.data[k+3]=255
    }
  }
  ctx.putImageData(data,0,0)
  cachedNormals={ratio,map,url:map.toDataURL()}
  return cachedNormals.url
}

// Cold Chromium can block the compositor compiling feDisplacementMap.
// Avoid flattening editor canvases and their glass headers into a CPU
// drawable. They retain live SVG displacement, as do large pixel surfaces.
function drawableSize(width,height){
  return ['projects','report'].includes(document.body.dataset.route)&&
    Math.round(width*devicePixelRatio)*Math.round(height*devicePixelRatio)<=4200000
}
const coldRoutes=['projects','report','er','translater','noer','ra']
function workspaceCrest(lens,width,height,crestHeight,strength){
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
  const scene=surface.getContext('2d',{alpha:false,willReadFrequently:true})
  const ctx=band.getContext('2d',{willReadFrequently:true})
  if(!scene||!ctx)return
  let frame,pixels,offsets,prepared=0,job=0
  let source,sourceY,painted=false,closed=false,waiting=0,pendingRow
  const displacement=strength*ratio
  // Build offsets in slices during the press. A seek finishes synchronously.
  function prepare(limit=Infinity){
    if(closed||prepared===w*rows)return
    if(!frame){
      ctx.drawImage(cachedNormals.map,0,0,w,rows)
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
    remove()
    lens.style.backdropFilter='url("#nk-wave-filter")'
  }
  surface.onpaint=()=>{
    try{
      if(unsuitable())return fallback()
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
  lens.style.willChange='filter'
  lens.append(band)
  function draw(y){
    if(closed)return
    if(!painted){
      pendingRow=y
      if(++waiting>2)fallback()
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
  const normals=first?null:displacement(w,height,down)
  if(!first&&!normals)return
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
  let pending=first,crest,displayed=false
  const key=[document.body.dataset.route,w,h,devicePixelRatio].join('/')
  const replay=recentBackdrop?.key===key&&performance.now()-recentBackdrop.at<5000
  const rowAt=center=>down?h-center-.70*height:center-.30*height
  function attach(){
    if(!lens.style.backdropFilter)lens.style.backdropFilter='url("#nk-wave-filter")'
  }
  function mount(){
    if(!pending)return
    pending=false
    const map=displacement(w,height,down)
    if(!map)return
    image.setAttribute('href',map)
    crest=workspaceCrest(lens,w,h,height,strength)
  }
  if(!target){
    if(!pending)lens.style.backdropFilter='url("#nk-wave-filter")'
    // The normal map already tapers to zero at the edges. A second
    // gradient mask forces another compositing pass on desktop Chrome.
    if(!small)lens.style.maskImage='none'
  }
  if(normals)image.setAttribute('href',normals)
  // A nested, clipped backdrop compiles a different shader in Chromium.
  // Exercise the fixed layer against the same root during idle time.
  document.body.append(lens)
  const top=(target?.getBoundingClientRect().top||0)+window.scrollY
  let previousY,previousAmplitude
  return {complete(){
    if(displayed)recentBackdrop={key,at:performance.now()}
  },move(t,center){
    const y=host?innerHeight-height-16:rowAt(center)
    // Fade the last low-amplitude displacement sooner on desktop WebKit.
    // Keep the crest width, peak displacement and full rim timeline.
    const amplitude=smooth((t-.04)/.065)*(1-(compact?smooth((t-.32)/.115):smooth((t-.345)/.14)))
    if(target){
      if(target.classList.contains('nk-refracting')!==(amplitude>0)){
        target.classList.toggle('nk-refracting',amplitude>0)
        if(compact)target.classList.toggle('nk-wave-composite',amplitude>0)
      }
      if(!amplitude)return
      const position=Math.round(y-top+window.scrollY)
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
    if(target||host)return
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
  },remove(){crest?.remove();target?.classList.remove('nk-refracting','nk-wave-composite');lens.remove()}}
}

// A single bounded palette texture is shared by idle preparation and saves.
let cachedWash
function washTexture(dark,colors,offscreen){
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
    const hues=colors===palettes.purple?['#ff945d','#ff5eae','#8a59ff','#459dff']:colors.slice(0,4).reverse()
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

function renderer(canvas,root,host,cold=false,source,config){
  const w=config?.w??(host?768:innerWidth),h=config?.h??(host?432:innerHeight)
  if(host)source={x:w/2,y:h/2}
  const small=Math.min(w,h)<600
  const economy=!config&&(root.hasAttribute('data-nk-economy')||navigator.hardwareConcurrency<=4)
  const backdrop=!!config||!!window.chrome && CSS.supports('backdrop-filter','url("#nk-wave-filter")')
  // A cold GPU context can stall while compiling path shaders. Only
  // the first unprepared desktop sweep uses the bounded CPU canvas.
  const first=cold&&backdrop&&!small&&!economy
  const budget=first?850000:backdrop?(economy?1150000:2100000):260000
  const scale=Math.min(config?.ratio??devicePixelRatio,backdrop?2:small?1:.8,Math.sqrt(budget/(w*h)))
  canvas.width=Math.round(w*scale)
  canvas.height=Math.round(h*scale)
  // WebKit's software SVG pass reads back the composited layer. Keep its
  // small 2D surface CPU-backed to avoid a GPU round trip per frame.
  const software=!backdrop&&!small&&navigator.vendor==='Apple Computer, Inc.'
  const ctx=canvas.getContext('2d',{alpha:true,willReadFrequently:software||first})
  if(!ctx)return
  // Composite the rim separately from WebKit's software displacement pass.
  if(software)canvas.style.transform='translateZ(0)'
  const dark=config?config.dark:root.dataset.theme==='dark'||(!root.dataset.theme&&matchMedia('(prefers-color-scheme:dark)').matches)
  const accent=config?config.accent:root.dataset.accent
  const colors=palettes[accent]||(['red','yellow'].includes(accent)?palettes.orange:accent==='cyan'?palettes.green:palettes.purple)
  const radius=Math.min(w/8,h/8,small?28:21)
  const points=outline(w,h,radius,Math.max(!backdrop?13:economy?11:7,(w+h)/420))
  // Project a pointer onto the actual sampled contour, including its corners.
  // Keep the keyboard's central launch independent of the last pointer event.
  const x0=source?.x??w/2,y0=source?.y??h
  const central=source&&x0===w/2&&y0===h/2
  const half=points.length/2
  const distance=p=>(x0-p.x)**2+(y0-p.y)**2
  const start=source&&!central?points.reduce((a,b)=>distance(a)<distance(b)?a:b):points[0]
  const arc=p=>p.x<w/2?2-p.s:p.s
  const offset=arc(start)
  for(const p of points){
    const delta=Math.abs(arc(p)-offset)
    p.s=Math.min(delta,2-delta)
    p.insetX=1-2*p.x/w
    p.insetY=1-2*p.y/h
    p.phase=(p.x/w-.5)*Math.sin(Math.PI*p.s)
    p.impact=bell((1-p.s)/.18)
  }
  const down=y0<h/2
  const lens=config||economy||host&&!backdrop?null:refraction(host?innerWidth:w,host?innerHeight:h,small,backdrop,host,down,first)
  const depth=(small ? .78 : 1)*(economy ? .8 : 1)
  // Separate diffuse light from the sharp edge. Its texture is sampled
  // bilinearly, so wide glows do not need full-resolution overdraw.
  const bloom=config?new OffscreenCanvas(1,1):document.createElement('canvas')
  const ratio=Math.min(scale*.5,Math.sqrt((economy?46000:92000)/(w*h)))
  bloom.width=Math.max(1,Math.round(w*ratio))
  bloom.height=Math.max(1,Math.round(h*ratio))
  const soft=bloom.getContext('2d',{alpha:true,willReadFrequently:software||first})
  let scaled=false
  const bands=!backdrop||economy?5:first?6:8
  let previous=0,healthy=0,clipBloom=first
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
    x*bloom.width/w,y*bloom.height/h,width*bloom.width/w,height*bloom.height/h,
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
  const flare=ctx.createRadialGradient(0,0,0,0,0,1)
  flare.addColorStop(0,dark?'#fffaff':'#ffffff')
  flare.addColorStop(.12,colors[0]+'dc')
  flare.addColorStop(.32,colors[2]+'aa')
  flare.addColorStop(.64,colors[3]+'4f')
  flare.addColorStop(1,colors[3]+'00')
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
  const outer=new Path2D()
  // Keep the full corner and wave samples. A straight side needs only
  // its endpoints in the immutable path copied for every colour band.
  points.forEach((p,i)=>{
    const a=points[i-1],b=points[i+1]
    p.straight=!!(a&&b&&((a.x===p.x&&b.x===p.x)||(a.y===p.y&&b.y===p.y)))
    if(!i)outer.moveTo(p.x,p.y)
    else if(!p.straight)outer.lineTo(p.x,p.y)
  })
  outer.closePath()
  const activePoints=new Uint32Array(points.length)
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
    if(!scaled&&t>0&&t<1){
      ctx.scale(canvas.width/w,canvas.height/h)
      soft?.scale(bloom.width/w,bloom.height/h)
      scaled=true
    }
    if(scaled)ctx.clearRect(0,0,w,h)
    else if(serial>1||t>=1)ctx.clearRect(0,0,canvas.width,canvas.height)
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
    const mirrored=start===points[0]
    const count=mirrored?half+1:points.length
    const reflection=central?1-smooth((t-.37)/.14):0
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
      const light=launch*(.72*body+.76*crest+.32*wake+.44*pulse)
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
      if(first&&w>padX*2&&h>padY*2){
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
  let worker,ready=false,inFlight=false,serial=0
  function stopWorker(){
    worker?.terminate()
    worker=null
    ready=inFlight=false
  }
  function startWorker(animation){
    if(!first||config||!window.OffscreenCanvas||!window.Worker||!coldRoutes.includes(document.body.dataset.route))return
    try{
      worker=new Worker(new URL('assets/js/aurora-worker.js',document.baseURI))
      worker.onerror=()=>stopWorker()
      worker.onmessage=({data})=>{
        if(data.ready){ready=true;return}
        const {id,t,bitmap}=data
        inFlight=false
        try{
          if(id!==serial||!worker||animation.playState!=='running'||!canvas.isConnected)return
          ctx.save()
          ctx.resetTransform()
          ctx.globalCompositeOperation='copy'
          ctx.globalAlpha=1
          ctx.drawImage(bitmap,0,0)
          ctx.restore()
          const {y,span}=position(t)
          lens?.move(t,y+.37*span)
        }finally{bitmap.close()}
      }
      worker.postMessage({config:{w,h,dark,accent,source,ratio:devicePixelRatio}})
    }catch{stopWorker()}
  }
  function render(t,running){
    const id=++serial
    // At most one outstanding frame. A late worker, a seek or a paused
    // timeline renders locally; stale replies cannot overwrite it.
    if(ready&&!inFlight&&running&&t>0&&t<1){
      inFlight=true
      worker.postMessage({id,t})
    }else draw(t)
  }
  return {draw,render,startWorker,first,complete:()=>lens?.complete(),
    dispose:()=>{stopWorker();lens?.remove();bloom.width=bloom.height=0},
    prime:backdrop&&lens&&!small&&!host?lens.prime:null}
}

// The worker uses the exact same paths, textures, samples and raster size.
export function createRim(config){
  const canvas=new OffscreenCanvas(1,1)
  const paint=renderer(canvas,null,null,true,config.source,config)
  paint.draw(.18,true)
  return t=>{
    paint.draw(t)
    return canvas.transferToImageBitmap()
  }
}

// The workspace and account bundles can load independently. Share a single
// idle pass per document. No screenshots, save events or user content.
const preparation=Symbol.for('nkdb.aurora.prepare')
const mediaQuery='(forced-colors:active),(prefers-reduced-motion:reduce),(prefers-reduced-transparency:reduce)'
export function prepareAurora(retry=true){
  if(window[preparation]||!window.chrome||!window.requestIdleCallback||navigator.hardwareConcurrency<=4)return
  const root=document.documentElement
  const media=matchMedia(mediaQuery)
  // A hash can change before the old workspace's hashchange cleanup runs.
  // Never start compiling a speculative backdrop for a departing document.
  const source=location.hash
  const project=source.split('?')[0]==='#/tools/projects'||document.body.dataset.route==='projects'
  const eligible=()=>location.hash===source&&!/^#\/(login|account|devices)(?:[/?]|$)/.test(source)&&!document.hidden&&!media.matches&&!root.hasAttribute('data-nk-economy')&&
    !root.classList.contains('ws-contrast')&&root.dataset.roomStatic!=='1'&&
    window.nkMotion?.enabled('decoration')&&window.nkMotion.enabled('hover')
  if(!eligible())return
  const life=new AbortController()
  let idle=0,frame=0,quiet=0,host,paint,pass=0,timeouts=0
  function stop(event){
    if(life.signal.aborted)return
    life.abort()
    clearTimeout(quiet)
    cancelIdleCallback(idle)
    cancelAnimationFrame(frame)
    paint?.dispose()
    host?.remove()
    window[preparation]=pass>=9?true:null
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
  for(const name of ['nk:motion','nk:room-motion','pagehide','hashchange','blur',...inputEvents])
    window.addEventListener(name,stop,{signal:life.signal,capture:true,passive:true})
  for(const [target,event] of [[media,'change'],[document,'visibilitychange']])
    target.addEventListener(event,stop,{signal:life.signal})
  window.nkMotion.signal()?.addEventListener('abort',stop,{signal:life.signal,once:true})
  function schedule(){
    if(!life.signal.aborted)idle=requestIdleCallback(prepare,{timeout:320})
  }
  function prepare(deadline){
    if(!eligible()||document.querySelector('.nk-project-menu[open],.nk-export[open],.nk-morph,dialog[open],.modal-backdrop,.dd-file-menu[open]'))return stop()
    // Never force speculative composition into a busy frame on timeout.
    if(deadline.didTimeout){
      if(++timeouts>2)return stop()
      quiet=setTimeout(schedule,160)
      return
    }
    if(deadline.timeRemaining()<4){quiet=setTimeout(schedule,120);return}
    // Idle callbacks can run between frames of the login hero or a route
    // transition. Don't compete with those finite foreground animations.
    const entering=document.querySelector('#view')?.getAnimations({subtree:true}).filter(a=>
      a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))
    if(entering?.length){
      Promise.allSettled(entering.map(a=>a.finished)).then(schedule)
      return
    }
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
  // Opening the account menu often immediately follows project mount.
  // Leave the first interaction free of speculative GPU context creation.
  if(project)quiet=setTimeout(schedule,retry?360:240)
  else schedule()
}

/** Repeated confirmations share one bounded sweep. */
export function saveAurora(source){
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
  const cold=window[preparation]!==true
  window[preparation]=true
  const canvas=document.createElement('canvas')
  canvas.className='nk-save-aurora'
  canvas.setAttribute('aria-hidden','true')
  const paint=renderer(canvas,root,undefined,cold,source)
  if(!paint){window[preparation]=null;return}
  // Chromium otherwise builds a second render pass when the cold CPU
  // canvas first becomes visible under the animated root scale. Reserve
  // that compositing boundary for this sweep only. No pixel filter is applied.
  if(paint.first&&m.enabled('page'))canvas.style.willChange='filter'
  document.body.append(canvas)
  // The rim and water share one clock for the last 275 ms of the return.
  // Saving and input never wait for the animation.
  const press=750,release=375
  const rebound=m.enabled('page')?m.ms(press+release):0
  const delay=rebound?m.ms(850):0
  const duration=m.ms(1200)
  const origin=(innerWidth/2+scrollX)+'px '+(innerHeight/2+scrollY)+'px'
  const scale=String(1-Math.min(.024,24/Math.max(innerWidth,innerHeight)))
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
  let frame=0,last=-1,primeFrames=0
  // An immediate save can interrupt the idle pass before the compositor has
  // presented anything. Reuse the live filter, never create a second SVG ID.
  // While the live canvas is fully transparent, warm its actual backing
  // store. Do not allocate a second canvas, gradient atlas or outline.
  let warming=!!(cold&&delay&&paint.prime),passes=0
  // The drawable path allocates a page-sized backing store. Keep its
  // original worker-first schedule independent of SVG shader preparation.
  const drawable=warming&&drawableSize(innerWidth,innerHeight)
  let workerStarted=false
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
    // A CPU-backed first sweep never compiled the normal GPU paths.
    // Re-arm the idle pass only after completion, never on teardown.
    if(paint.first){
      window[preparation]=null
      if(finished&&allowed()&&!m.signal()?.aborted)prepareAurora(false)
    }
  }
  function tick(){
    if(!canvas.isConnected||!allowed()||glow.playState==='idle')return clear()
    const time=Math.max(0,Number(glow.currentTime)-delay)
    const elapsed=Number(glow.currentTime)
    // Keep shader submission separate from worker boot and the first
    // bitmap. Slow compositor frames must not skip worker creation.
    if(warming){
      if(elapsed>=delay*.55)endPreview()
      else if(elapsed>=delay*.16){
        ++passes
        if(drawable){
          if(passes===1)paint.startWorker(glow)
          else if(passes===3)paint.prime(true)
          else if(passes>7)endPreview()
        }else if(passes===1)paint.prime(true)
        else if(passes>=4)endPreview()
      }
    }
    if(!drawable&&!workerStarted&&paint.first&&delay&&elapsed>=delay*.29&&elapsed<delay){
      workerStarted=true
      paint.startWorker(glow)
    }
    // A prepared shader can still need to allocate the real backdrop
    // surface. Prime it during the press, away from both the first frame
    // and the live crest. Leave the timeline entirely under WAAPI control.
    // Bound a prepared surface check by actual frames. During the press
    // the backdrop changes on every tick, even at near-zero opacity.
    if(!cold&&paint.prime&&delay&&glow.currentTime>=delay*.22&&primeFrames<5){
      if(glow.currentTime>=delay*.45||primeFrames===4){
        if(primeFrames)paint.prime(false)
        primeFrames=5
      }else if(++primeFrames===1)paint.prime(true)
    }
    // A CPU-backed cold sweep can receive several callbacks per display
    // interval on high-refresh screens. Always honor explicit seeks.
    const due=!paint.first||last<=0||time<last||time-last>=14||time>=duration||
      glow.playState==='paused'||glow.playbackRate===0
    if(!warming&&time!==last&&due){paint.render(time/duration,glow.playState==='running'&&glow.playbackRate>0);last=time}
    frame=requestAnimationFrame(tick)
  }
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
