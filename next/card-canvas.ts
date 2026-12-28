import {cardPresentation} from '../packages/renderer/card-presentation'
type View={x:number,y:number,s:number}
type Radii=[number,number,number,number]
type Shape={x:number,y:number,w:number,h:number,bg:string,r:Radii,line:string,width:number,
            top?:string,bottom?:string,dash:boolean,clip?:boolean}
type TextRun={x:number,y:number,w:number,text:string,font:string,color:string}
type Card={x:number,y:number,w:number,h:number,boxes:Shape[],runs:TextRun[]}

function cornerRadius(val:string,w:number,h:number){
  return val.includes('%')?Math.min(w,h)/2:parseFloat(val)||0
}

// Capture layout once per changed React card. Keep its original DOM for
// accessibility, hit testing, drag, text editing, and rich/multiline content.
function measure(node:HTMLElement,s:number):Card|undefined{
  const origin=node.getBoundingClientRect()
  if(!origin.width||!origin.height)return
  const boxes:Shape[]=[],runs:TextRun[]=[]
  const range=new Range()
  for(const item of [node,...node.querySelectorAll<HTMLElement>('*')]){
    const rect=item.getBoundingClientRect()
    if(!rect.width||!rect.height)continue
    const style=getComputedStyle(item)
    if(style.backgroundImage!=='none'||style.visibility!=='visible'||style.textDecorationLine!=='none')return
    const width=parseFloat(style.borderLeftWidth)
    const w=rect.width/s,h=rect.height/s
    const r:Radii=[
      cornerRadius(style.borderTopLeftRadius,w,h),
      cornerRadius(style.borderTopRightRadius,w,h),
      cornerRadius(style.borderBottomRightRadius,w,h),
      cornerRadius(style.borderBottomLeftRadius,w,h)
    ]
    const clip=style.overflow==='hidden'||style.overflow==='clip'||style.overflowX==='hidden'||style.overflowX==='clip'
    if(width||style.backgroundColor!=='rgba(0, 0, 0, 0)'||parseFloat(style.borderTopWidth)||parseFloat(style.borderBottomWidth)){
      boxes.push({x:(rect.left-origin.left)/s,y:(rect.top-origin.top)/s,w,h,r,
        bg:style.backgroundColor,width,line:style.borderLeftColor,
        top:!width&&parseFloat(style.borderTopWidth)?style.borderTopColor:undefined,
        bottom:!width&&parseFloat(style.borderBottomWidth)?style.borderBottomColor:undefined,
        dash:style.borderTopStyle==='dashed'||style.borderLeftStyle==='dashed',clip})
    }
    for(const text of item.childNodes){
      if(text.nodeType!==Node.TEXT_NODE||!text.nodeValue?.trim())continue
      range.selectNodeContents(text)
      const bounds=range.getClientRects()
      if(bounds.length!==1||bounds[0].width>rect.width+1)return
      const line=bounds[0]
      const raw=text.nodeValue
      const label=style.textTransform==='uppercase'?raw.toUpperCase():style.textTransform==='lowercase'?raw.toLowerCase():raw
      runs.push({x:(line.left-origin.left)/s,y:(line.top+line.height/2-origin.top)/s,w:line.width/s,
        text:label,font:style.fontWeight+' '+style.fontSize+' '+style.fontFamily,color:style.color})
    }
  }
  return {x:parseFloat(node.style.left)||0,y:parseFloat(node.style.top)||0,w:origin.width/s,h:origin.height/s,boxes,runs}
}
function paint(ctx:CanvasRenderingContext2D,card:Card){
  ctx.save()
  ctx.translate(card.x,card.y)
  const clipIdx=card.boxes.findIndex(b=>b.clip&&b.r.some(v=>v>0))
  const outer=clipIdx>=0?card.boxes[clipIdx]:undefined
  function drawBox(box:Shape){
    const {x,y,w,h,r,bg,line,width,top,bottom}=box
    const d=width/2
    ctx.beginPath()
    ctx.roundRect(x+d,y+d,w-width,h-width,r)
    ctx.fillStyle=bg
    ctx.fill()
    ctx.setLineDash(box.dash?[3,3]:[])
    if(width){
      ctx.strokeStyle=line;ctx.lineWidth=width;ctx.stroke()
    }else if(top||bottom){
      ctx.strokeStyle=(top||bottom)!;ctx.lineWidth=1;ctx.beginPath()
      const yy=top?y+.5:y+h-.5
      ctx.moveTo(x,yy);ctx.lineTo(x+w,yy);ctx.stroke()
    }
  }
  for(let i=0;i<(outer?clipIdx:0);i++)drawBox(card.boxes[i])
  if(outer){
    const d=outer.width/2
    ctx.beginPath()
    ctx.roundRect(outer.x+d,outer.y+d,outer.w-outer.width,outer.h-outer.width,outer.r)
    ctx.fillStyle=outer.bg
    ctx.fill()
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(outer.x+d,outer.y+d,outer.w-outer.width,outer.h-outer.width,outer.r)
    ctx.clip()
  }
  for(let i=outer?clipIdx+1:0;i<card.boxes.length;i++)drawBox(card.boxes[i])
  ctx.textBaseline='middle'
  for(const {text,x,y,w,font,color} of card.runs){
    ctx.fillStyle=color
    ctx.font=font
    ctx.fillText(text,x,y,w)
  }
  if(outer){
    ctx.restore()
    if(outer.width){
      const d=outer.width/2
      ctx.setLineDash(outer.dash?[3,3]:[])
      ctx.beginPath()
      ctx.roundRect(outer.x+d,outer.y+d,outer.w-outer.width,outer.h-outer.width,outer.r)
      ctx.strokeStyle=outer.line;ctx.lineWidth=outer.width;ctx.stroke()
    }
  }
  ctx.restore()
}

function mount(host:HTMLElement,nodes:HTMLElement,view:()=>View){
  const sheet=document.createElement('canvas'),ctx=sheet.getContext('2d')
  if(!ctx||!ctx.roundRect)return
  sheet.setAttribute('aria-hidden','true')
  sheet.className='nk-card-sheet'
  sheet.style.cssText='position:absolute;left:0;top:0;pointer-events:none;transform-origin:0 0;z-index:1'
  nodes.before(sheet)
  const renderer=cardPresentation(sheet)
  const css=document.createElement('style')
  css.textContent='@media screen {#noerNodes>[data-raster],#raNodes>[data-raster]{opacity:0!important}}'
  host.append(css)
  let cache=new WeakMap<HTMLElement,Card|undefined>(),frame=0
  let drawn=new Set<HTMLElement>()
  function reveal(){
    for(const n of drawn)n.removeAttribute('data-raster')
    drawn.clear()
    renderer.hide()
  }
  function draw(){
    const w=host.clientWidth,h=host.clientHeight
    // Keep readable document cards in a single text renderer across hover.
    if(!w||!h||(nodes.id==='noerNodes'&&(nodes.childElementCount<=80||view().s>=.55)))return reveal()
    const {x,y,s}=view(),ratio=Math.min(devicePixelRatio,2,4096/w,4096/h)
    const a=Math.ceil(w*ratio),b=Math.ceil(h*ratio)
    if(sheet.width!==a||sheet.height!==b){
      sheet.width=a;sheet.height=b
    }
    sheet.style.width=w+'px';sheet.style.height=h+'px'
    sheet.style.transform='translate('+(-x/s)+'px,'+(-y/s)+'px) scale('+1/s+')'
    const c=ctx!
    c.resetTransform();c.clearRect(0,0,a,b)
    c.setTransform(ratio*s,0,0,ratio*s,x*ratio,y*ratio)
    const now=new Set<HTMLElement>()
    for(const node of nodes.children){
      if(!(node instanceof HTMLElement)||node.classList.length>1||node.style.translate||node.hasAttribute('data-nk-entering'))continue
      const left=parseFloat(node.style.left),top=parseFloat(node.style.top)
      if(left*s+x>w||top*s+y>h)continue
      const cached=cache.get(node)
      if(cached&&((left+cached.w)*s+x<0||(top+cached.h)*s+y<0))continue
      if(node.matches(':hover,:focus-within')||node.querySelector('.selected,.f-sel,[contenteditable=true]'))continue
      if(!cache.has(node))cache.set(node,measure(node,s))
      const card=cache.get(node)
      if(!card)continue
      card.x=left;card.y=top
      paint(c,card);now.add(node)
    }
    for(const n of drawn)if(!now.has(n))n.removeAttribute('data-raster')
    for(const n of now)if(!drawn.has(n))n.setAttribute('data-raster','')
    drawn=now;renderer.present()
  }
  function schedule(){
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;try{draw()}catch{reveal()}})
  }
  function reset(){cache=new WeakMap();schedule()}
  const observer=new MutationObserver(records=>{
    for(const rec of records){
      const target=rec.target instanceof Element?rec.target:rec.target.parentElement
      const n=target?.closest<HTMLElement>('.noer-node,.ra-node')
      if(n&&!(n===target&&rec.attributeName==='style'))cache.delete(n)
    }
    schedule()
  })
  observer.observe(nodes,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','style','contenteditable']})
  const theme=new MutationObserver(reset)
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['class','style','data-theme','lang']})
  const size=new ResizeObserver(reset)
  size.observe(host)
  document.fonts.addEventListener('loadingdone',reset)
  for(const type of ['pointerover','pointerout','focusin','focusout'])nodes.addEventListener(type,schedule)
  return {view:schedule,destroy(){
    observer.disconnect();theme.disconnect();size.disconnect();cancelAnimationFrame(frame)
    document.fonts.removeEventListener('loadingdone',reset)
    for(const type of ['pointerover','pointerout','focusin','focusout'])nodes.removeEventListener(type,schedule)
    reveal();renderer.dispose();sheet.remove();css.remove()
  }}
}
export {mount as nkCardCanvas}
