import {h,isVNode,type VNodeChild} from 'vue'
import {springOpen,springClose} from './container-motion'
import {effect,stopEffect} from './surface-effect'
import type {Translate} from './projects'
declare const WS:{t:Translate}

// Separate help copy from current values, statuses and active instructions.
export const advice=(text:string)=>h('span',{class:'nk-advice'},text)
let active:{source:HTMLElement,close:(now?:boolean)=>void}|undefined

function toggle(source:HTMLElement,content:string[]){
  if(active?.source===source&&source.getAttribute('aria-expanded')==='true'){active.close();return}
  active?.close(true)
  const box=document.createElement('aside')
  box.className='nk-inspector-help'
  box.id='nk-inspector-help'
  box.setAttribute('popover','manual')
  box.dataset.i18nSkip=''
  box.setAttribute('aria-label',source.ariaLabel||'')
  for(const copy of content){
    const p=document.createElement('p')
    p.textContent=copy
    box.append(p)
  }
  const life=new AbortController(),signal=life.signal
  const anchor=source.getBoundingClientRect()
  document.body.append(box)
  box.showPopover?.()
  const b=box.getBoundingClientRect()
  const title=source.parentElement!.getBoundingClientRect()
  const x=Math.max(8,Math.min(innerWidth-b.width-8,title.left+(title.width-b.width)/2))
  const up=anchor.bottom+b.height+16>innerHeight&&anchor.top>innerHeight-anchor.bottom
  const y=Math.max(8,Math.min(innerHeight-b.height-8,up?anchor.top-b.height-7:anchor.bottom+7))
  Object.assign(box.style,{left:x+'px',top:y+'px',transformOrigin:(anchor.left+anchor.width/2-x)+'px '+(up?'100%':'0')})
  source.setAttribute('aria-expanded','true')
  source.setAttribute('aria-controls',box.id)
  source.setAttribute('aria-describedby',box.id)
  const folded={opacity:0,transform:'translateY('+(up?6:-6)+'px) scale(.93)'}
  effect(box,'dialog',[folded,{opacity:1,transform:'none'}],205,springOpen)
  function remove(){
    if(active?.source===source)active=undefined
    stopEffect(box)
    box.remove()
  }
  function close(now=false){
    if(signal.aborted){if(now)remove();return}
    life.abort()
    source.setAttribute('aria-expanded','false')
    source.removeAttribute('aria-controls')
    source.removeAttribute('aria-describedby')
    if(now)return remove()
    const style=getComputedStyle(box)
    effect(box,'dialog',[{opacity:style.opacity,transform:style.transform},folded],145,springClose,remove)
  }
  active={source,close}
  function outside(e:Event){
    if(e.target instanceof Node&&!source.contains(e.target)&&!box.contains(e.target))close()
  }
  document.addEventListener('pointerdown',outside,{capture:true,signal})
  document.addEventListener('focusin',outside,{capture:true,signal})
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();source.focus({preventScroll:true})}
  },{capture:true,signal})
  document.addEventListener('scroll',e=>{if(e.target!==box)close()},{capture:true,passive:true,signal})
  const clear=()=>close(true)
  window.nkMotion?.signal()?.addEventListener('abort',clear,{signal})
  for(const name of ['resize','hashchange','pagehide','visibilitychange','ddb:lang'])window.addEventListener(name,clear,{signal})
}

export function inspectorSection(title:string,body:VNodeChild[],badge?:string|number){
  const copy:string[]=[]
  const rows=body.filter(node=>{
    if(isVNode(node)&&node.props?.class==='nk-advice'){
      copy.push(String(node.children));return false
    }
    return !!node
  })
  const help=copy.length?h('button',{
    type:'button',class:'nk-advice-button','aria-expanded':'false',
    'aria-label':WS.t('Help','Aiuto','帮助')+' · '+title,
    onClick:(e:MouseEvent)=>{e.stopPropagation();toggle(e.currentTarget as HTMLElement,copy)},
    onVnodeBeforeUnmount:({el}:import("vue").VNode)=>{if(active&&active.source===el)active.close(true)}
  },'!'):null
  return h('div',{class:['insp-section',{'nk-compact-section':!rows.length}]},[
    h('div',{class:'insp-title'},[
      h('span',{class:'nk-insp-name'},title),help,
      badge!=null?h('span',{class:typeof badge==='string'?'badge':'hint'},String(badge)):null
    ]),...rows
  ])
}
