type Node={id:string,x:number,y:number,name:string}
type Entry={ntype:string,node:Node}
// Keep a full 5k entity pass warm when fields and captions compete for
// space. Rotate bounded generations instead of dropping every width at once.
let sizes=new Map<string,number>(), previousSizes=new Map<string,number>()
let ctx:CanvasRenderingContext2D|null
function textWidth(text:string,font:string){
  const key=font+'|'+text
  let value=sizes.get(key)
  if(value!==undefined)return value
  value=previousSizes.get(key)
  if(value===undefined){
    ctx??=document.createElement('canvas').getContext('2d')
    if(!ctx)return text.length*8
    ctx.font=font
    value=Math.ceil(ctx.measureText(text).width)
    if(key.length>512)return value
  }
  if(sizes.size>=8192){
    previousSizes=sizes
    sizes=new Map()
  }
  sizes.set(key,value)
  return value
}
document.fonts?.addEventListener('loadingdone',()=>{sizes.clear();previousSizes.clear()})
const family='"Space Grotesk",Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif'
function size(kind:string,label:string){
  if(kind==='entity')return {w:Math.max(156,Math.min(280,textWidth(label,'700 14px '+family)+34)),h:48}
  if(kind==='relationship'){
    let width=68
    for(const ch of label)width+=/[一-鿿]/.test(ch)?13:7.6
    return {w:Math.max(160,Math.min(340,Math.round(width))),h:92}
  }
  return {w:0,h:0}
}
function geometry(items:Entry[],clip:(name:string,n:number)=>string){
  const geo:Record<string,{x:number,y:number,w:number,h:number,ntype:string}>=Object.create(null)
  for(const {node,ntype} of items){
    const {w,h}=size(ntype,clip(node.name,14))
    geo[node.id]={x:node.x+w/2,y:node.y+h/2,w,h,ntype}
  }
  return geo
}
function elementSize(el:HTMLElement){
  if(el.hasAttribute('data-attr-node')){
    const h=el.dataset.ownerKind==='attr'?12:18
    return {w:el.classList.contains('is-composite')?34:h,h}
  }
  return {w:parseFloat(el.style.width)||156,h:parseFloat(el.style.height)||48}
}
const attributeWidth=(s:string)=>textWidth(s,'600 12px '+family)
// Variable-height cards include wrapped text, badges and translated labels.
// Resolve their border boxes once per Vue layout pass. The canvas reuses
// its measured card during pan/zoom instead of forcing synchronous reflow.
function card(el:HTMLElement){
  const style=getComputedStyle(el)
  const w=parseFloat(style.width),h=parseFloat(style.height)
  if(Number.isFinite(w)&&Number.isFinite(h)&&style.boxSizing==='border-box')
    return {w:Math.round(w),h:Math.round(h)}
  return {w:el.offsetWidth,h:el.offsetHeight}
}
const nkSize={size,geometry,elementSize,attributeWidth,card}
export type { nkSize }
Object.assign(window,{nkSize})
export {size,elementSize}

// Offsets from the marker centre, independent of camera scale. Dragging
// the name does not displace its cardinality badge.
export function captionAnchor(dir:string,w:number,h:number,badge:boolean,height:number,border:number){
  const down=dir==='down'
  if(badge)return {x:0,y:(down?-1:1)*(h/2-border+14-height/2),align:'middle'}
  if(dir==='left'||dir==='right'){
    const left=dir==='left'
    return {x:(left?-1:1)*(w/2-border+5),y:0,align:left?'end':'start'}
  }
  return {x:0,y:(down?1:-1)*(h/2-border+3+height/2),align:'middle'}
}
export {textWidth}
