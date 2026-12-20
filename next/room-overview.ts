import type {Overview} from '../tools/collab/overview'
import type {Translate} from './projects'

// A separate, read-only view over the canvas while the editor is inert.
// Its camera and coordinates are not part of an editor draft or room state.
export function roomOverview(model:Overview,t:Translate,request:(x:number,y:number,requestId?:number)=>void){
  const area=document.querySelector<HTMLElement>('#erCanvas')
  if(!area)return
  const panel=document.createElement('section')
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  if(!ctx)return
  const bar=document.createElement('div'), label=document.createElement('span')
  const title=t('Read-only preview','Anteprima in sola lettura','只读预览')
  panel.className='nk-room-preview'
  panel.dataset.i18nSkip=''
  panel.setAttribute('aria-label',title)
  panel.style.cssText='position:fixed;z-index:90;overflow:hidden;background:var(--canvas);color:var(--ink);border:1px solid var(--border);border-radius:12px;display:flex;flex-direction:column'
  bar.style.cssText='padding:8px 12px;display:flex;gap:6px;align-items:center;background:var(--panel);border-bottom:1px solid var(--border)'
  label.style.cssText='flex:1;min-width:0;font:500 13px/1.45 system-ui'
  label.setAttribute('role','status')
  label.textContent=title+' · '+model.nodes.length+' / '+model.total+' '+t('entities','entità','个实体')+' · '+t('Syncing…','Sincronizzazione…','正在同步…')
  bar.append(label)
  canvas.tabIndex=0
  canvas.setAttribute('aria-label',t('Drag to pan, scroll to zoom','Trascina per spostare, scorri per ingrandire','拖动平移，滚动缩放'))
  canvas.style.cssText='width:100%;height:0;flex:1;cursor:grab;touch-action:none'
  panel.append(bar,canvas)
  let x=0,y=0,z=1,scale=1,width=0,height=0,frame=0
  let xs=model.nodes.map(n=>n[0]),ys=model.nodes.map(n=>n[1])
  const left=Math.min(...xs),top=Math.min(...ys),right=Math.max(...xs),bottom=Math.max(...ys)
  const draw=()=>{
    frame=0
    const style=getComputedStyle(panel)
    const color=(key:string)=>style.getPropertyValue('--'+key).trim()
    ctx.clearRect(0,0,width,height)
    ctx.save()
    ctx.translate(x,y)
    ctx.scale(z,z)
    ctx.strokeStyle=color('accent')
    ctx.lineWidth=1.5/z
    ctx.beginPath()
    for(const [a,b] of model.edges){
      ctx.moveTo(xs[a],ys[a])
      ctx.lineTo(xs[b],ys[b])
    }
    ctx.stroke()
    ctx.font='600 18px system-ui'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    const bg=color('panel'),ink=color('ink')
    for(const [u,v,name] of model.nodes){
      if((u+94)*z+x<0||(u-94)*z+x>width||(v+24)*z+y<0||(v-24)*z+y>height)continue
      ctx.fillStyle=bg
      ctx.beginPath()
      ctx.roundRect(u-94,v-24,188,48,8)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle=ink
      ctx.fillText(name,u,v,168)
    }
    ctx.restore()
  }
  const schedule=()=>{frame ||= requestAnimationFrame(draw)}
  let timer=0,retry=0,serial=0
  const initial=model
  const cache=new Map<string,Overview>()
  let target:{key:string,id:number,at:number,loaded:boolean}|undefined
  let tagged=false,legacyInFlight=0
  function key(){return Math.round((width/2-x)/z)+','+Math.round((height/2-y)/z)}
  function show(tile:Overview){
    model=tile
    xs=tile.nodes.map(n=>n[0]);ys=tile.nodes.map(n=>n[1])
    schedule()
  }
  function ask(){
    clearTimeout(timer)
    timer=window.setTimeout(()=>{
      const now=performance.now(),centre=key()
      if(target&&target.key===centre&&(target.loaded||now-target.at<1000))return
      clearTimeout(retry)
      const id=++serial
      target={key:centre,id,at:now,loaded:false}
      delete panel.dataset.region
      const cached=cache.get(centre)
      if(cached){
        target.loaded=true
        panel.dataset.region='loaded'
        show(cached)
        return
      }
      const u=Math.round((width/2-x)/z),v=Math.round((height/2-y)/z)
      request(u,v,id)
      // Older hosts ignore extended requests. Never have two untagged
      // requests in flight, as their replies cannot be distinguished.
      retry=window.setTimeout(()=>{
        if(target?.id!==id||target.loaded||key()!==centre)return
        if(tagged)request(u,v,id)
        else if(!legacyInFlight){legacyInFlight=id;request(u,v)}
      },800)
    },220)
  }
  function update(tile:Overview){
    const id=tile.requestId??legacyInFlight
    if(tile.requestId!==undefined)tagged=true
    else legacyInFlight=0
    // Also reject late replies during the debounce window before the
    // next request has been sent, and after Fit, resize or dismissal.
    if(!target||target.loaded||target.id!==id||target.key!==key())return
    clearTimeout(retry)
    target.loaded=true
    if(cache.size>=8)cache.delete(cache.keys().next().value!)
    cache.set(target.key,tile)
    panel.dataset.region='loaded'
    show(tile)
  }
  let fitted:DOMRect|undefined
  const fit=()=>{
    clearTimeout(timer)
    clearTimeout(retry)
    target=undefined
    show(initial)
    delete panel.dataset.region
    const bounds=area.getBoundingClientRect()
    fitted=bounds
    Object.assign(panel.style,{left:bounds.x+'px',top:bounds.y+'px',width:bounds.width+'px',height:bounds.height+'px'})
    width=canvas.clientWidth
    height=canvas.clientHeight
    const pixel=Math.min(devicePixelRatio||1,2,4096/Math.max(1,width,height))
    canvas.width=Math.round(width*pixel)
    canvas.height=Math.round(height*pixel)
    ctx.setTransform(pixel,0,0,pixel,0,0)
    scale=z=Math.max(.00001,Math.min(1.25,width/(right-left+252),height/(bottom-top+120)))
    x=(width-z*(right+left))/2
    y=(height-z*(top+bottom))/2
    cancelAnimationFrame(frame)
    draw()
  }
  function zoom(amount:number,u=width/2,v=height/2){
    const target=Math.max(scale*.6,Math.min(z*amount,4))
    x=u+(x-u)*target/z
    y=v+(y-v)*target/z
    z=target
    if(u!==width/2||v!==height/2)ask()
    schedule()
  }
  const controls:[string,string,()=>void][]=[
    ['−',t('Zoom out','Riduci','缩小'),()=>zoom(.75)],
    ['+',t('Zoom in','Ingrandisci','放大'),()=>zoom(1.33)],
    [t('Fit','Adatta','适应'),t('Fit preview','Adatta anteprima','适应预览'),fit]
  ]
  for(const [text,hint,click] of controls){
    const button=document.createElement('button')
    button.className='btn'
    button.type='button'
    button.style.minWidth='32px'
    button.textContent=text
    button.setAttribute('aria-label',hint)
    button.onclick=click
    bar.append(button)
  }
  canvas.onwheel=e=>{
    e.preventDefault()
    zoom(Math.exp(-Math.sign(e.deltaY)*.18),e.offsetX,e.offsetY)
  }
  let drag:{id:number,x:number,y:number}|undefined
  canvas.onpointerdown=e=>{
    if(drag||e.button!==0)return
    drag={id:e.pointerId,x:e.clientX-x,y:e.clientY-y}
    canvas.setPointerCapture(e.pointerId)
    canvas.style.cursor='grabbing'
  }
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    x=e.clientX-drag.x
    y=e.clientY-drag.y
    schedule()
  }
  canvas.onlostpointercapture=()=>{if(drag)ask();drag=undefined;canvas.style.cursor='grab'}
  panel.onkeydown=e=>{
    e.stopPropagation()
    if(e.target!==canvas)return
    if(e.key==='+'||e.key==='=')zoom(1.33)
    else if(e.key==='-')zoom(.75)
    else if(e.key==='0')fit()
    else if(e.key==='ArrowRight')x-=40
    else if(e.key==='ArrowLeft')x+=40
    else if(e.key==='ArrowDown')y-=40
    else if(e.key==='ArrowUp')y+=40
    else return
    e.preventDefault()
    if(e.key.startsWith('Arrow'))ask()
    schedule()
  }
  document.body.append(panel)
  const resize=new ResizeObserver(()=>{
    // Its initial notification must not undo the first pan or zoom.
    const b=area.getBoundingClientRect()
    if(fitted && b.width===fitted.width && b.height===fitted.height &&
       b.x===fitted.x && b.y===fitted.y)return
    fit()
  })
  resize.observe(area)
  fit()
  return Object.assign(()=>{
    clearTimeout(timer)
    clearTimeout(retry)
    target=undefined
    resize.disconnect()
    cancelAnimationFrame(frame)
    panel.remove()
  },{update})
}
