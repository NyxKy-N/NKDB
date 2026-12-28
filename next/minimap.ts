import {frame as shareFrame} from './shared-frame'
import {budget} from './frame-budget'
import {pendingPose} from './marker-position'
import {currentProfile,economical} from './performance-profile'
import {markerPass} from './marker-pass'
import {translation} from './translation'
/* Each instance belongs to one editor. Camera and preferences stay local. */
type Rect={x:number,y:number,w:number,h:number}
type Marker=Rect&{selected:boolean,minor:boolean,locked:boolean}
type Camera={x:number,y:number,s:number}
type Preferences={size:number,corner:number,collapsed:boolean,opacity:number,edge?:'left'|'right'|'top'|'bottom',fraction?:number}
declare const WS:{
  t:(en:string,it:string,zh:string)=>string
  json:(key:string,base:object)=>Partial<Preferences>
  set:(key:string,value:Preferences)=>void
}
export function minimap(canvas:HTMLElement, world:HTMLElement, state:{view:Camera}, applyView:()=>void, fit:()=>void, kind:string, enabled = () => true, moving = () => false,fly?:(view:Camera)=>void,resizeView=applyView) {
  const t = WS.t, small = matchMedia('(max-width:640px)').matches;
  const key = 'map:'+kind+(small?':compact':':wide');
  const prefs = {size:1,corner:3,collapsed:small,opacity:95,...WS.json(key,{})};
  const box = document.createElement('aside');
  box.className='nk-map'; box.hidden=true; box.dataset.i18nSkip='';
  const title=t('Minimap','Minimappa','小地图');
  box.setAttribute('aria-label',title);
  const bar=document.createElement('div'), map=document.createElement('canvas');
  bar.className='nk-map-head';
  let over=false
  map.style.cursor='grab'
  map.onpointerenter=()=>{over=true;paintedView='';schedule()}
  map.onpointerleave=()=>{over=false;paintedView='';schedule()}
  map.tabIndex=0;
  map.setAttribute('aria-label',title+' · '+t('Arrows to pan, + or − to zoom, Home to fit','Frecce per spostare, + o − per zoom, Home per adattare','方向键平移，加减缩放，Home 适应全图'));
  box.append(bar,map); canvas.append(box);
  let frame=0, transform:({x:number,y:number} & {k:number,view:Rect})|undefined, drag:{id:number,x:number,y:number}|null=null
  const nodes=new Map<Element,Marker>(), paths=new Map<Element,Path2D>()
  const layer=document.createElement('canvas')
  let profile=currentProfile()
  let gpu:ReturnType<typeof markerPass>|undefined
  let retryGPU=0,losses=0
  const release=()=>{
    clearTimeout(retryGPU)
    retryGPU=0
    gpu?.dispose()
    gpu=null
  }
  function recoverGPU(){
    // Discard all stale GL handles. Keep painting with Canvas while the
    // driver recovers, and bound retries if it keeps dropping contexts.
    release()
    dirty=true
    schedule()
    if(++losses<=2)retryGPU=window.setTimeout(()=>{
      retryGPU=0
      if(!canvas.isConnected||profile!=='fast')return
      gpu=undefined
      dirty=true
      schedule()
    },1000*losses)
  }
  type StemLayer=Record<string,{p1:{x:number,y:number},p2:{x:number,y:number}}>
  let stems:StemLayer|null=null,routes:StemLayer[string][]|undefined
  let scene:{d:string}[]|undefined
  let paintedView='',previous='',dirty=true,lastScan=0,lastChange=0,deferred=0
  let rasterPose:{x:number,y:number,k:number}|undefined,settle=0
  const changed=new Set<Element>()
  const selector='.er-node,.noer-node,.ra-node,[data-attr-node],.ws-note,.er-attr'
  const shapes=selector+',svg path[d],svg line'
  const collect=(el:Element)=>{
    if(el.matches(shapes)||paths.has(el)||nodes.has(el))changed.add(el)
    // Attribute captions contain text only. Paths and lines are leaves,
    // too. Do not query their descendants once per mounted primitive.
    if(!el.childElementCount||el.hasAttribute('data-attr-node'))return
    for(const child of el.querySelectorAll(shapes))changed.add(child)
  }
  collect(world)
  const schedule=()=>{if(!frame) frame=budget.add(drag?0:2,draw)};
  function configure(){
    box.dataset.corner=String(prefs.corner);
    box.style.setProperty('--map-width',[144,212,296][prefs.size]+'px');
    box.style.setProperty('--map-opacity',String(prefs.opacity/100));
    map.hidden=prefs.collapsed;
    box.classList.toggle('nk-map-ball',prefs.collapsed)
    fold.textContent=prefs.collapsed?'':title
    fold.setAttribute('aria-expanded',String(!prefs.collapsed));
    for(const child of bar.children) if(child instanceof HTMLElement&&child!==fold) child.hidden=prefs.collapsed;
    schedule();
  }
  function button(label:string,text:string,fn:()=>void){
    const b=document.createElement('button');
    b.type='button'; b.title=label;b.setAttribute('aria-label',label);b.textContent=text;
    b.onclick=()=>{
      const start=box.getBoundingClientRect()
      fn();configure();dock();WS.set(key,prefs)
      shareFrame(box,start,'minimap')
    };
    bar.append(b);return b;
  }
  const fold=button(title,title,()=>prefs.collapsed=!prefs.collapsed);
  button(t('Size','Dimensione','大小'),'▣',()=>prefs.size=(prefs.size+1)%3);
  const collapse=button(t('Collapse','Riduci','收起'),'−',()=>prefs.collapsed=true)
  button(t('Opacity','Opacità','透明度'),'◐',()=>prefs.opacity=prefs.opacity===95?65:prefs.opacity===65?40:95);
  bar.append(collapse)
  type Edge=NonNullable<Preferences['edge']>
  const host=canvas.closest<HTMLElement>('.tool-canvas')??canvas
  const legend=host.querySelector<HTMLElement>('.canvas-legend')
  const help=document.createElement('button')
  if(legend&&!legend.closest('.qt-key')){
    help.type='button'
    help.className='nk-legend-toggle'
    help.textContent='?'
    help.dataset.i18nSkip=''
    help.setAttribute('aria-expanded','false')
    help.setAttribute('aria-label',t('Diagram key','Legenda','图例'))
    help.onclick=()=>{
      const open=host.classList.toggle('nk-show-key')
      help.setAttribute('aria-expanded',String(open))
      dock()
    }
    help.onkeydown=e=>{
      if(e.key==='Escape'&&host.classList.contains('nk-show-key')){
        e.stopPropagation()
        help.click()
      }
    }
    host.append(help)
    help.addEventListener('keydown',e=>e.stopPropagation())
    help.addEventListener('pointerdown',e=>e.stopPropagation())
  }
  const controls='.zoom-chip,.canvas-legend,.qt-key>summary,.nk-legend-toggle,.side-toggle,.m-quick,.canvas-tools>button,.canvas-hint button'
  let obstacles:Element[]=[]
  function dockBounds(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    const l=10,t=Math.min(h<340?8:42,Math.max(0,h-box.offsetHeight))
    return {l,t,r:Math.max(l,w-box.offsetWidth-10),b:Math.max(t,h-box.offsetHeight-54)}
  }
  const place=(x:number,y:number)=>{
    box.style.inset=y+'px auto auto '+x+'px'
  }
  // Project the requested anchor onto the nearest free interval. Only read
  // chrome rectangles on layout changes, never during camera animation.
  function dock(defer=false){
    if(box.hidden||pull||!canvas.clientWidth)return
    const {l,t,r,b}=dockBounds(),f=prefs.fraction??0
    const edge=prefs.edge
    const x=edge?(edge==='left'?l:edge==='right'?r:l+(r-l)*f):prefs.corner%2?r:l
    const y=edge?(edge==='top'?t:edge==='bottom'?b:t+(b-t)*f):prefs.corner<2?t:b
    const origin=canvas.getBoundingClientRect(),width=box.offsetWidth,height=box.offsetHeight
    const xs=[x,l,r],ys=[y,t,b]
    const blocked=[]
    for(const el of obstacles){
      const rect=el.getBoundingClientRect()
      if(!rect.width||!rect.height)continue
      const left=Math.floor(rect.left-origin.left-width-9),right=Math.ceil(rect.right-origin.left+9)
      const top=Math.floor(rect.top-origin.top-height-9),bottom=Math.ceil(rect.bottom-origin.top+9)
      if(left>r||right<l||top>b||bottom<t)continue
      blocked.push({left,right,top,bottom})
      xs.push(left,right)
      ys.push(top,bottom)
    }
    let distance=Infinity,bestX=x,bestY=y
    for(const a of xs)for(const d of ys){
      if(a<l||a>r||d<t||d>b)continue
      const score=(a-x)**2+(d-y)**2
      if(score>=distance||blocked.some(v=>a>v.left&&a<v.right&&d>v.top&&d<v.bottom))continue
      distance=score;bestX=a;bestY=d
    }
    if(defer)return ()=>place(bestX,bestY)
    place(bestX,bestY)
  }
  let pull:{id:number,x:number,y:number,left:number,top:number,moved:boolean}|undefined
  let block=false
  bar.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||e.target!==fold&&e.target!==bar)return
    block=false
    pull={id:e.pointerId,x:e.clientX,y:e.clientY,left:box.offsetLeft,top:box.offsetTop,moved:false}
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }
  bar.onpointermove=e=>{
    if(!pull||pull.id!==e.pointerId)return
    const dx=e.clientX-pull.x,dy=e.clientY-pull.y
    if(!pull.moved&&Math.hypot(dx,dy)<4)return
    pull.moved=true
    const {l,r,t,b}=dockBounds()
    place(Math.max(l,Math.min(r,pull.left+dx)),Math.max(t,Math.min(b,pull.top+dy)))
  }
  bar.onpointerup=bar.onpointercancel=bar.onlostpointercapture=(e:PointerEvent)=>{
    if(!pull||pull.id!==e.pointerId)return
    block=pull.moved;pull=undefined
    if(!block)return
    const {l,r,t,b}=dockBounds(),x=box.offsetLeft,y=box.offsetTop
    const distances={left:x-l,right:r-x,top:y-t,bottom:b-y}
    const edge=(Object.keys(distances) as Edge[]).sort((a,b)=>distances[a]-distances[b])[0]
    const vertical=edge==='left'||edge==='right'
    const pos=vertical?y-t:x-l,len=vertical?b-t:r-l
    prefs.edge=edge
    prefs.fraction=pos<26?0:len-pos<26?1:pos/len
    const start=box.getBoundingClientRect()
    dock();WS.set(key,prefs);shareFrame(box,start,'minimap')
  }
  bar.addEventListener('click',e=>{if(block&&e.detail){e.stopImmediatePropagation();block=false}},true)
  fold.onkeydown=e=>{
    const edge=({ArrowUp:'top',ArrowDown:'bottom',ArrowLeft:'left',ArrowRight:'right'} as Record<string,Edge>)[e.key]
    if(!edge)return
    e.preventDefault();prefs.edge=edge;prefs.fraction=.5;dock();WS.set(key,prefs)
  }
  for(const name of ['pointerdown','pointermove','pointerup','mousedown','touchstart','click','dblclick','keydown','wheel'])
    box.addEventListener(name,e=>e.stopPropagation());
  function scan(limit=Infinity){
    let processed=0
    for(const el of changed){
      if(processed>=limit||(limit!==Infinity&&processed>=256&&processed%128===0&&budget.remaining()<1))break
      processed++
      changed.delete(el)
      if(!world.contains(el)){nodes.delete(el);paths.delete(el);continue}
      if(el instanceof HTMLElement&&el.matches(selector)){
        const minor=el.matches('[data-attr-node],.er-attr')
        const pose=el.style.transform?translation(el.style.transform):pendingPose(el)
        const x=pose?.e??(parseFloat(el.style.left)||0), y=pose?.f??(parseFloat(el.style.top)||0)
        const diameter=el.dataset.ownerKind==='attr'?12:18
        // Dynamic cards and comments can wrap. Only read their border box
        // when their own content changes, never on a camera update.
        const deferred=pendingPose(el)
        const w=minor?(el.classList.contains('is-composite')?34:diameter):deferred?.w||parseFloat(el.style.width)||el.offsetWidth
        const h=minor?diameter:deferred?.h||parseFloat(el.style.height)||el.offsetHeight
        if(!w||!h)nodes.delete(el)
        else nodes.set(el,{x,y,w,h,minor,selected:el.matches('.selected,.ws-selected,.is-selected'),locked:el.classList.contains('ws-locked')})
      }else if((el instanceof SVGPathElement||el instanceof SVGLineElement)&&!el.closest('defs,button,[data-node],.noer-node')){
        // Editor edges are in world units. Compose only SVG-local transforms.
        let path:Path2D
        if(el instanceof SVGLineElement){
          path=new Path2D()
          path.moveTo(el.x1.baseVal.value,el.y1.baseVal.value)
          path.lineTo(el.x2.baseVal.value,el.y2.baseVal.value)
        }else path=new Path2D(el.getAttribute('d')||'')
        for(let g:Element|null=el;g instanceof SVGGraphicsElement;g=g.parentElement){
          if(!g.hasAttribute('transform'))continue
          const matrix=new DOMMatrix()
          for(const op of g.transform.baseVal)matrix.multiplySelf(op.matrix)
          const next=new Path2D()
          next.addPath(path,matrix);path=next
        }
        paths.set(el,path)
      }else{nodes.delete(el);paths.delete(el)}
    }
    dirty=true
  }
  let firstDenseFrame=true, rebuildOverview=false, initialScan=false
  let bounds:Rect|undefined
  function draw(){
    frame=0;
    if(!canvas.isConnected)return;
    if(!enabled()){
      if(gpu||retryGPU){release();gpu=undefined}
      box.hidden=true
      changed.clear();nodes.clear();paths.clear()
      bounds=undefined
      return
    }
    if(firstDenseFrame&&(rebuildOverview||changed.size>1000)&&document.documentElement.dataset.roomStatic==='1'){
      firstDenseFrame=false
      initialScan=true
      schedule()
      return
    }
    if(rebuildOverview){
      // A full mount supersedes individual mutation records. Rescan the
      // current tree once, including any edits that arrived before paint.
      rebuildOverview=false
      changed.clear();nodes.clear();paths.clear();bounds=undefined
      collect(world)
    }else if(box.hidden&&!changed.size&&!nodes.size)collect(world)
    if(initialScan){
      // Keep input responsive while the first overview is being indexed.
      scan(2048)
      if(changed.size){schedule();return}
      initialScan=false
      lastScan=performance.now()
    }
    // Keep the last complete overview while a pointer owns a dense graph.
    // Repainting every stroke for a transient pose costs more than a frame.
    // The timer also catches cancellation without a final geometry mutation.
    if((changed.size||dirty) && nodes.size>10000 && rasterPose && !drag && moving()){
      if(!deferred)deferred=window.setTimeout(()=>{deferred=0;schedule()},100)
      return
    }
    if(changed.size){
      // Many thousands of subpixel strokes should not compete with dragging.
      // Keep camera updates live, and always flush the final batch on idle.
      const now=performance.now()
      // Wait for a brief pause before redrawing dense minimaps. Bound the
      // delay during continuous motion and keep camera updates independent.
      const delay=nodes.size>10000
        ? Math.min(lastChange+110,lastScan+1000)-now
        : lastScan+125-now
      if(nodes.size>1000&&changed.size<128&&delay>0&&!drag){
        if(!deferred)deferred=window.setTimeout(()=>{deferred=0;schedule()},delay)
      }else{
        clearTimeout(deferred);deferred=0
        scan();lastScan=now
      }
    }
    box.hidden=!nodes.size;
    if(nodes.size<512&&(gpu||retryGPU)){release();gpu=undefined;dirty=true}
    if(box.hidden||prefs.collapsed){
      if(gpu||retryGPU){release();gpu=undefined;dirty=true}
      return
    }
    const w=map.clientWidth,h=map.clientHeight,d=economical(profile)?1:devicePixelRatio||1;
    if(!w||!h)return;
    if(map.width!==Math.round(w*d)||map.height!==Math.round(h*d)){map.width=Math.round(w*d);map.height=Math.round(h*d)}
    const v=state.view,view={x:-v.x/v.s,y:-v.y/v.s,w:canvas.clientWidth/v.s,h:canvas.clientHeight/v.s};
    let x=view.x,y=view.y,r=x+view.w,b=y+view.h;
    if(dirty||!bounds){
      let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity
      for(const n of nodes.values()){x=Math.min(x,n.x);y=Math.min(y,n.y);r=Math.max(r,n.x+n.w);b=Math.max(b,n.y+n.h)}
      bounds={x,y,w:r-x,h:b-y}
    }
    x=Math.min(x,bounds.x);y=Math.min(y,bounds.y)
    r=Math.max(r,bounds.x+bounds.w);b=Math.max(b,bounds.y+bounds.h)
    const k=Math.min((w-14)/(r-x),(h-14)/(b-y));
    if(!drag)transform={k,x:w/2-(x+r)*k/2,y:h/2-(y+b)*k/2,view};
    const a=transform,ctx=map.getContext('2d')
    if(!a||!ctx)return
    const key=[map.width,map.height,d,a.x,a.y,a.k].join(',')
    const viewport=[key,view.x,view.y,view.w,view.h].join('|')
    if(!dirty&&paintedView===viewport)return
    const css=getComputedStyle(box),accent=css.getPropertyValue('--accent').trim()
    // When the viewport extends outside the diagram, the minimap transform
    // also changes on every wheel tick. Project its cached layer briefly and
    // keep the live viewport and hit testing in the exact current coordinates.
    const scale=rasterPose?a.k/rasterPose.k:1
    // The overview raster always covers the entire model. Reproject it
    // through large preset jumps as well, then rebuild once on settle.
    const reuse=!dirty&&key!==previous&&nodes.size>1000&&rasterPose&&
      (nodes.size>10000||scale>=.75&&scale<=1.33)&&layer.width===map.width&&layer.height===map.height
    clearTimeout(settle)
    if(reuse){
      settle=window.setTimeout(()=>{dirty=true;schedule()},120)
    }else if(dirty||key!==previous){
      if(layer.width!==map.width)layer.width=map.width
      if(layer.height!==map.height)layer.height=map.height
      const bg=layer.getContext('2d')
      if(!bg)return
      bg.resetTransform()
      bg.clearRect(0,0,layer.width,layer.height)
      bg.setTransform(d*a.k,0,0,d*a.k,d*a.x,d*a.y)
      const ink=css.getPropertyValue('--ink').trim()
      bg.strokeStyle=css.getPropertyValue('--muted').trim()||ink
      bg.lineWidth=1/a.k;bg.globalAlpha=.6
      // At overview scale a full ER can contain tens of thousands of
      // overlapping line segments. Batch them in bounded paths for raster.
      if(stems||routes){
        // Avoid one unbounded stroke on the UI thread after a dense edit.
        let count=0
        bg.beginPath()
        if(stems)for(const id in stems){
          const {p1,p2}=stems[id]
          bg.moveTo(p1.x,p1.y)
          bg.lineTo(p2.x,p2.y)
          if(++count===256){bg.stroke();bg.beginPath();count=0}
        }
        if(routes)for(const {p1,p2} of routes){
          bg.moveTo(p1.x,p1.y)
          bg.lineTo(p2.x,p2.y)
          if(++count===256){bg.stroke();bg.beginPath();count=0}
        }
        if(count)bg.stroke()
      }
      if(scene)for(const path of scene)bg.stroke(new Path2D(path.d))
      if(paths.size<1000){
        for(const p of paths.values())bg.stroke(p)
      }else{
        let batch=new Path2D(),count=0
        for(const p of paths.values()){
          batch.addPath(p)
          if(++count===256){bg.stroke(batch);batch=new Path2D();count=0}
        }
        if(count)bg.stroke(batch)
      }
      let batched=false
      // Opt in until comparable runs show a gain over the cached Canvas layer.
      if(profile==='fast'&&nodes.size>=512){
        try{
          if(gpu===undefined)gpu=markerPass(recoverGPU)
          batched=!!gpu?.paint(bg,nodes,a,d,accent,ink)
          if(!batched&&gpu){
            if(gpu.lost())recoverGPU()
            else release()
          }
        }catch{if(gpu?.lost())recoverGPU();else release()}
      }
      map.dataset.markers=batched?'webgl2':'canvas'
      for(const n of nodes.values()){
        if(batched&&!n.locked)continue
        bg.globalAlpha=n.minor?.48:1
        bg.fillStyle=n.selected?ink:accent
        if(!batched)bg.fillRect(n.x,n.y,Math.max(2/a.k,n.w),Math.max(2/a.k,n.h))
        if(n.locked)bg.strokeRect(n.x,n.y,n.w,n.h)
      }
      rasterPose={x:a.x,y:a.y,k:a.k}
      previous=key;dirty=false
    }
    paintedView=viewport
    ctx.resetTransform();ctx.globalAlpha=1
    ctx.clearRect(0,0,map.width,map.height)
    if(reuse&&rasterPose)ctx.setTransform(scale,0,0,scale,d*(a.x-rasterPose.x*scale),d*(a.y-rasterPose.y*scale))
    ctx.drawImage(layer,0,0)
    ctx.setTransform(d*a.k,0,0,d*a.k,d*a.x,d*a.y)
    ctx.globalAlpha=.12;ctx.fillStyle=accent;ctx.fillRect(view.x,view.y,view.w,view.h);
    ctx.globalAlpha=1;ctx.strokeStyle=accent;ctx.lineWidth=(drag?2.6:over?2.2:1.6)/a.k;ctx.strokeRect(view.x,view.y,view.w,view.h);
  }
  function point(e:MouseEvent){
    const r=map.getBoundingClientRect(),a=transform!;
    return {x:(e.clientX-r.left-a.x)/a.k,y:(e.clientY-r.top-a.y)/a.k};
  }
  function center(x:number,y:number,jump=false){
    const v=state.view
    if(jump&&fly)return fly({x:canvas.clientWidth/2-x*v.s,y:canvas.clientHeight/2-y*v.s,s:v.s})
    v.x=canvas.clientWidth/2-x*v.s;v.y=canvas.clientHeight/2-y*v.s;
    applyView();schedule();
  }
  function zoom(x:number,y:number,ratio:number){
    const v=state.view,s=Math.max(.2,Math.min(2.2,v.s*ratio));
    v.x+=x*(v.s-s);v.y+=y*(v.s-s);v.s=s;applyView();schedule();
  }
  map.onpointerdown=e=>{
    if(!transform||drag||e.button!==0)return;
    const p=point(e),v=transform.view,inView=p.x>=v.x&&p.x<=v.x+v.w&&p.y>=v.y&&p.y<=v.y+v.h;
    drag={id:e.pointerId,x:inView?v.x+v.w/2-p.x:0,y:inView?v.y+v.h/2-p.y:0};
    map.setPointerCapture(e.pointerId)
    map.style.cursor='grabbing';paintedView='';schedule()
    if(!inView)center(p.x,p.y,true);
  };
  map.onpointermove=e=>{if(drag?.id===e.pointerId){const p=point(e);center(p.x+drag.x,p.y+drag.y)}};
  map.onlostpointercapture=map.onpointercancel=map.onpointerup=e=>{if(drag?.id===e.pointerId){drag=null;map.style.cursor='grab';paintedView='';schedule()}};
  map.ondblclick=e=>{
    if(!transform)return
    const p=point(e),n=[...nodes.values()].find(n=>p.x>=n.x&&p.x<=n.x+n.w&&p.y>=n.y&&p.y<=n.y+n.h);
    if(n)center(n.x+n.w/2,n.y+n.h/2,true);else fit();
  };
  map.onwheel=e=>{e.preventDefault();if(!transform)return;const p=point(e);zoom(p.x,p.y,Math.exp(-Math.max(-120,Math.min(120,e.deltaY))*.002))};
  map.onkeydown=e=>{
    const v=state.view,delta={ArrowLeft:[50,0],ArrowRight:[-50,0],ArrowUp:[0,50],ArrowDown:[0,-50]}[e.key];
    if(delta){v.x+=delta[0];v.y+=delta[1];applyView()}
    else if(e.key==='Home')fit();
    else if(['+','=','-'].includes(e.key))zoom((canvas.clientWidth/2-v.x)/v.s,(canvas.clientHeight/2-v.y)/v.s,e.key==='-'?.85:1.18);
    else return;
    e.preventDefault();schedule();
  };
  const observer=new MutationObserver(records=>{
    if(rebuildOverview)return
    if(firstDenseFrame&&records.length>1000&&document.documentElement.dataset.roomStatic==='1'){
      rebuildOverview=true
      schedule()
      return
    }
    for(const r of records){
      const el=r.target instanceof Element?r.target:r.target.parentElement
      if(!el)continue
      if(r.type==='childList'){
        // Both keyed layers have a flat list of anchors. React fragment
        // delimiters carry no geometry, and captions are not extra shapes.
        if(el.id==='erNodes'||el.id==='erAttrNodes'||el.classList.contains('nk-field-page')){
          for(const n of r.removedNodes)if(n instanceof HTMLElement){if(n.classList.contains('nk-field-page')){for(const child of n.children)changed.add(child)}else changed.add(n)}
          for(const n of r.addedNodes)if(n instanceof HTMLElement){if(n.classList.contains('nk-field-page')){for(const child of n.children)changed.add(child)}else changed.add(n)}
          continue
        }
        for(const n of r.removedNodes)if(n instanceof Element)collect(n)
        for(const n of r.addedNodes)if(n instanceof Element)collect(n)
      }
      if(el===world)continue
      // Selection highlighting never changes world
      // geometry or which markers are selected on the overview.
      if(r.attributeName==='class'&&nodes.has(el)&&el.matches('.er-node,[data-attr-node]')){
        const old=nodes.get(el)!
        if(old.selected===el.matches('.selected,.ws-selected,.is-selected')&&
           old.locked===el.classList.contains('ws-locked')&&
           (!old.minor||(old.w===34)===el.classList.contains('is-composite')))continue
      }
      if(r.attributeName==='transform'&&el instanceof SVGGElement)collect(el)
      if(el instanceof SVGPathElement||el instanceof SVGLineElement||nodes.has(el))changed.add(el)
      const node=el.closest(selector)
      if(node)changed.add(node)
    }
    if(changed.size)lastChange=performance.now()
    schedule()
  });
  observer.observe(world,{subtree:true,childList:true,attributes:true,characterData:true,attributeFilter:['class','style','d','transform','x1','y1','x2','y2']});
  const refreshProfile=()=>{
    profile=currentProfile()
    losses=0
    release()
    gpu=undefined
    dirty=true
    schedule()
  }
  window.addEventListener('nk:performance',refreshProfile)
  let last:DOMRect|undefined
  function retainView(){
    const rect=canvas.getBoundingClientRect(),prev=last
    last=rect.width&&rect.height?rect:undefined
    if(!prev||!last||moving()||prev.width===rect.width&&prev.height===rect.height)return
    const active=world.querySelector('.er-node.selected,.ra-node.selected,.noer-card.selected,.noer-field.f-sel,[data-attr-node].selected')
    let dx=(rect.width-prev.width)/2,dy=(rect.height-prev.height)/2
    if(active){
      const node=active.getBoundingClientRect()
      const pin=(at:number,size:number,delta:number,space:number)=>{
        const padding=Math.min(16,Math.max(0,(space-size)/2))
        return size>space?(space-size)/2-at:Math.max(padding-at,Math.min(space-padding-size-at,delta))
      }
      dx=pin(node.left-rect.left,node.width,prev.left-rect.left,rect.width)
      dy=pin(node.top-rect.top,node.height,prev.top-rect.top,rect.height)
    }
    if(dx||dy){state.view.x+=dx;state.view.y+=dy;resizeView()}
  }
  const resize=new ResizeObserver(entries=>{
    const changed=entries.some(entry=>entry.target===canvas)
    if(changed&&!obstacles.some(el=>el.matches('.side-toggle')))watchLayout()
    if(changed&&host.classList.contains('nk-show-key')&&!help.offsetWidth){
      host.classList.remove('nk-show-key')
      help.setAttribute('aria-expanded','false')
    }
    // Read the obstacles before changing the world transform. A legend
    // opening or closing does not imply a camera or a model change.
    const position=dock(true)
    if(changed)retainView()
    position?.()
    // Changing only the viewport cannot change model bounds. The raster key
    // includes size, DPR and transform, even when the scene is clean.
    if(entries.some(entry=>entry.target===map))dirty=true
    schedule()
  })
  function watchLayout(){
    resize.observe(box);resize.observe(canvas);resize.observe(map)
    obstacles=Array.from(host.querySelectorAll(controls))
    for(const el of obstacles)resize.observe(el)
  }
  watchLayout()
  // The router caches editors, so a detached canvas can return on the next visit.
  const theme=new MutationObserver(()=>{dirty=true;schedule()});
  const lifecycle=new MutationObserver(()=>{
    if(canvas.isConnected){
      theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','class','data-accent']});
      watchLayout();collect(world);dirty=true;schedule();
    }else{
      release()
      gpu=undefined
      last=undefined;theme.disconnect();resize.disconnect();clearTimeout(settle);clearTimeout(deferred);deferred=0;budget.cancel(frame);frame=0;drag=null;
    }
  });
  lifecycle.observe(document.getElementById('view')!,{childList:true});
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','class','data-accent']});
  configure();
  return Object.assign(schedule,{setStems(next:StemLayer|null,segments?:StemLayer[string][],special?:{d:string}[]){
    if(stems===next&&routes===segments&&special===scene)return
    scene=special
    routes=segments
    stems=next
    dirty=true
    schedule()
  },destroy(){
    release()
    help.remove();host.classList.remove('nk-show-key')
    stems=null;routes=undefined;scene=undefined
    window.removeEventListener('nk:performance',refreshProfile)
    observer.disconnect();resize.disconnect();theme.disconnect();lifecycle.disconnect()
    clearTimeout(settle);clearTimeout(deferred);deferred=0;budget.cancel(frame);frame=0
    changed.clear();nodes.clear();paths.clear()
    layer.width=layer.height=0
    box.remove()
  }});
};

Object.assign(window,{nkMap:minimap})
