import type {Overview} from '../tools/collab/overview'
import type {Translate} from './projects'

// A separate, read-only view over the canvas while the editor is inert.
// Its camera and coordinates are not part of an editor draft or room state.
export function roomOverview(model:Overview,t:Translate,request:(x:number,y:number)=>void){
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
    for(const [u,v,name] of model.nodes){
      ctx.fillStyle=color('panel')
      ctx.beginPath()
      ctx.roundRect(u-94,v-24,188,48,8)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle=color('ink')
      ctx.fillText(name,u,v,168)
    }
    ctx.restore()
  }
  const schedule=()=>{frame ||= requestAnimationFrame(draw)}
  let timer=0
  const initial=model
  // The host limits region requests. Avoid spending the quota on repeated
  // pointer-up events at the same centre. Permit retries after packet loss.
  let target:{x:number,y:number,at:number,loaded:boolean}|undefined
  function ask(){
    clearTimeout(timer)
    timer=window.setTimeout(()=>{
      const u=Math.round((width/2-x)/z),v=Math.round((height/2-y)/z)
      const now=performance.now()
      if(target&&target.x===u&&target.y===v&&(target.loaded||now-target.at<1000))return
      target={x:u,y:v,at:now,loaded:false}
      request(u,v)
    },220)
  }
  function show(tile:Overview){
    model=tile
    xs=tile.nodes.map(n=>n[0]);ys=tile.nodes.map(n=>n[1])
    schedule()
  }
  function update(tile:Overview){
    // Fit, resize and dismissal invalidate replies still in transit.
    if(!target)return
    target.loaded=true
    panel.dataset.region='loaded'
    show(tile)
  }
  const fit=()=>{
    clearTimeout(timer)
    target=undefined
    show(initial)
    delete panel.dataset.region
    const bounds=area.getBoundingClientRect()
    Object.assign(panel.style,{left:bounds.x+'px',top:bounds.y+'px',width:bounds.width+'px',height:bounds.height+'px'})
    width=canvas.clientWidth
    height=canvas.clientHeight
    const pixel=Math.min(devicePixelRatio||1,2)
    canvas.width=Math.round(width*pixel)
    canvas.height=Math.round(height*pixel)
    ctx.setTransform(pixel,0,0,pixel,0,0)
    scale=z=Math.max(.00001,Math.min(1.25,width/(right-left+252),height/(bottom-top+120)))
    x=(width-z*(right+left))/2
    y=(height-z*(top+bottom))/2
    schedule()
  }
  function zoom(amount:number,u=width/2,v=height/2){
    const target=Math.max(scale*.6,Math.min(z*amount,4))
    x=u+(x-u)*target/z
    y=v+(y-v)*target/z
    z=target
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
  const resize=new ResizeObserver(fit)
  resize.observe(area)
  fit()
  return Object.assign(()=>{
    clearTimeout(timer)
    target=undefined
    resize.disconnect()
    cancelAnimationFrame(frame)
    panel.remove()
  },{update})
}
