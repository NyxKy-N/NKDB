import {nkRecords} from './records'
import {nkGeometry} from './geometry'
import {nkSize} from './dimensions'
import {nkIsa} from './isa'
import {nkHits} from './hits'
import {boardTools} from './board'
import {nkModels,nkFields,nkMutations} from './models'
import {mountEdges as nkEdges} from './edges'
type Minimap=typeof import('./minimap').minimap
import {installKeymap,bindBoardKeys,bindEditorKeys,isImeEvent} from './keymap'
import {mountZoom} from './editor-zoom'
import {nkTools,mountPanels as nkPanels} from './panels'
import {nkNodes} from './nodes'
import {nkSchema} from './schema'
import {nodeCanvas} from './node-canvas'
import {nkCardCanvas} from './card-canvas'
import {nkInteraction,nkPointer} from './interaction'
import {nkMenus} from './menus'
import {nkExport} from './export'
import {editorTransfer,type Delivery} from './editor-transfer'
import {nkInspector} from './inspector'
import {nkCommands,chipAction} from './commands'
import {createElement,useLayoutEffect,type MouseEvent as ReactMouseEvent} from 'react'
import {useAnimate} from 'motion/react-mini'
import {mount} from './react-ui'
import layouts from 'virtual:layouts'
import {provideLayout,setEditorTab} from './editor-layout'
declare const DDB:{room?:{active:boolean,guest:boolean},ui:{toast:(s:string,status:string)=>void}}
declare const WS:{id:string,t:(en:string,it:string,zh:string)=>string}
function SharedTools({active}:{active:string}){
  const t=WS.t
  return createElement('nav',{className:'room-switch',hidden:true,'data-i18n-skip':'',
      'aria-label':t('Shared tools','Strumenti condivisi','共享工具'),onClick:(e:ReactMouseEvent)=>e.stopPropagation()},
      Object.entries({er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}).map(([key,name])=>
        createElement('a',{key,href:'#/tools/'+key,'aria-current':key===active?'page':undefined},name)),
      active==='translater'&&createElement('button',{'data-history':'undo'},t('Undo','Annulla','撤销')),
      active==='translater'&&createElement('button',{'data-history':'redo'},t('Redo','Ripeti','重做')))
}
function toggleSource(event:ReactMouseEvent<HTMLButtonElement>){
  const button=event.currentTarget as HTMLElement
  const source=button.closest('.tr-body')?.querySelector('.tr-src')
  if(source)button.setAttribute('aria-expanded',String(source.classList.toggle('show-source')))
}

function bindTabKeys(host:HTMLElement){
  const bar=host.querySelector('.tabbar,.tr-out-tabs')
  if(bar){
    bar.setAttribute('role','tablist')
    const panels=bar.closest('.tool-right,.tr-out-wrap')?.querySelectorAll(':scope > :is(.tab-panel,.tr-out-schema,.tr-out-sql)')
    bar.querySelectorAll<HTMLButtonElement>(':scope > button').forEach((tab,i)=>{
      const panel=panels?.[i]
      if(!panel?.id)return
      tab.id=panel.id+'-tab'
      tab.setAttribute('role','tab')
      tab.setAttribute('aria-controls',panel.id)
      setEditorTab(tab,tab.classList.contains('active'))
      panel.setAttribute('role','tabpanel')
      panel.setAttribute('aria-labelledby',tab.id)
    })
  }
  // Filter buttons are recreated by the outline. Delegate to the editor
  // host and only navigate the visible controls in the focused row.
  function move(e:KeyboardEvent){
    if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||isImeEvent(e))return
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
    const current=e.target
    if(!(current instanceof HTMLButtonElement)||!current.parentElement?.matches('.tabbar,.tr-out-tabs,.nk-outline-track'))return
    const buttons=Array.from(current.parentElement.querySelectorAll<HTMLButtonElement>(':scope > button:enabled'))
      .filter(b=>b.getClientRects().length&&!b.matches('[aria-disabled=true],[inert]'))
    const i=buttons.indexOf(current)
    if(i<0||buttons.length<2)return
    e.preventDefault()
    const step=e.key==='ArrowRight'?1:-1
    const next=buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+step+buttons.length)%buttons.length]
    if(next===current)return
    next.focus()
    next.click()
  }
  host.addEventListener('keydown',move)
  return ()=>host.removeEventListener('keydown',move)
}

function layout(host:HTMLElement,key:string,isFull:boolean,actions:import('./editor-layout').LayoutActions){
  function invoke(name:import('./editor-layout').LayoutButton){
    if(host.isConnected)actions[name]?.()
  }
  function command(event:ReactMouseEvent){
    if(!host.isConnected)return
    if(event.target instanceof Element)actions.command?.(event.target)
    actions.click?.(event.nativeEvent)
  }
  function input(event:{nativeEvent:Event}){
    if(host.isConnected)actions.input?.(event.nativeEvent)
  }
  function doubleClick(event:ReactMouseEvent){
    if(host.isConnected)actions.doubleClick?.(event.nativeEvent)
  }
  const refs:Record<string,Element>=Object.create(null)
  const capture=(name:string,el:Element|null)=>{if(el)refs[name]=el;else delete refs[name]}
  function EditorLayout(){
    const [scope,animate]=useAnimate()
    useLayoutEffect(()=>bindTabKeys(host),[])
    useLayoutEffect(()=>{
      const bar=host.querySelector<HTMLElement>('.tool-bar')
      if(!bar)return
      const play=(event:Event)=>{
        const {targets,opacity,duration,stagger,own}=(event as CustomEvent<Entrance>).detail
        const original=targets.map(el=>el.style.opacity)
        const effects:ReturnType<typeof animate>[]=[]
        let disposed=false
        const release=()=>{
          if(disposed)return
          disposed=true
          effects.forEach(a=>a.cancel())
          scope.animations.length=0
          targets.forEach((el,i)=>{el.style.opacity=original[i]})
        }
        try{
          for(const [i,target] of targets.entries()){
            effects.push(animate(target,{opacity},{duration,delay:i*stagger,ease:'linear'}))
          }
          own(release,Promise.all(effects.map(a=>a.finished)))
          event.preventDefault()
        }catch{release()}
      }
      bar.addEventListener('nk:toolbar-entrance',play)
      return ()=>bar.removeEventListener('nk:toolbar-entrance',play)
    },[])
    return createElement(layouts[key],{t:WS.t,SharedTools,isFull,capture,toggleSource,invoke,command,input,doubleClick})
  }
  mount(createElement(EditorLayout),host)
  return refs
}
// Retain the actual host, selection and undo stack between room tools.
type Session={host:HTMLElement,dispose:()=>void}
const keys=new AbortController()
installKeymap(keys.signal)
export const sharedTools={nkRecords,nkGeometry,nkSize,nkIsa,nkHits,boardTools,nkModels,nkFields,nkMutations,nkEdges,nkPanels,
  // The router owns the standalone minimap chunk. Resolve it per host so
  // a successful retry never observes a cached failed dependency.
  get nkMap(){return (window as Window&{nkMap?:Minimap}).nkMap},
  nkBindEditorKeys:bindBoardKeys,bindEditorKeys,nkZoom:mountZoom,nkNodes,nkTools,
  nkSchema,nkNodeCanvas:nodeCanvas,nkCardCanvas,nkInteraction,nkPointer,nkMenus,nkExport}
const screens=new Map<string,Session>()
const transfer=editorTransfer(()=>({project:WS.id,room:!!DDB.room?.active,guest:!!DDB.room?.guest}))
const languages=new WeakMap<HTMLElement,Set<()=>void>>()
const pendingLanguage=new WeakSet<HTMLElement>()
function translate(host:HTMLElement){
  pendingLanguage.delete(host)
  for(const update of languages.get(host)??[])update()
}
window.addEventListener('ddb:lang',()=>{
  for(const {host} of screens.values()){
    if(host.isConnected)translate(host)
    else pendingLanguage.add(host)
  }
})
const receivers=new WeakMap<HTMLElement,(input:Delivery)=>void>()
window.addEventListener('hashchange',()=>transfer.navigate(location.hash))
window.addEventListener('nk:route-ready',()=>{
  const key=document.body.dataset.route||''
  transfer.navigate(location.hash)
  const incoming=transfer.take(key)
  if(incoming===undefined)return
  const screen=screens.get(key)?.host
  const receive=screen?.isConnected?receivers.get(screen):undefined
  if(!incoming||!receive){
    DDB.ui.toast(WS.t('The model changed. Send it again.','Il modello è cambiato. Invialo di nuovo.','模型已变化，请重新发送。'),'warn')
    return
  }
  receive(incoming)
})
// Cached screens preserve drafts and history while moving between tools.
// A bfcache entry must retain the same controllers and mounted React roots.
window.addEventListener('pagehide',event=>{
  transfer.clear()
  if(event.persisted)return
  keys.abort()
  queueMicrotask(()=>{
    const active=[...screens.values()]
    screens.clear()
    for(const session of active)try{session.dispose()}catch{console.warn('[NKDB] editor cleanup failed')}
  })
})
function show(view:HTMLElement,key:string,setupScreen:(element:HTMLElement)=>unknown){
  const cached=screens.get(key)
  if(cached){
    view.replaceChildren(cached.host)
    if(pendingLanguage.has(cached.host))translate(cached.host)
    return cached.host
  }
  const host=document.createElement('div')
  const callbacks=new Set<()=>void>()
  languages.set(host,callbacks)
  provideLayout(host,key,layout,{...sharedTools,nkInspector,nkCommands,nkChipAction:chipAction,language(update,signal){
    if(signal.aborted)return
    callbacks.add(update)
    signal.addEventListener('abort',()=>callbacks.delete(update),{once:true})
  },transfer:{
    send(to,read){
      if(key!=='er'||!host.isConnected||document.body.dataset.route!=='er')return
      transfer.send(to,read)
      location.hash='#/tools/'+to
    },
    receive(handle,signal){
      if(signal.aborted)return
      receivers.set(host,handle)
      signal.addEventListener('abort',()=>{if(receivers.get(host)===handle)receivers.delete(host)},{once:true})
    }
  }})
  host.className='view-tool'
  host.style.height='100%'
  view.replaceChildren(host)
  try{
    const stop=setupScreen(host)
    screens.set(key,{host,dispose:()=>{
      try{if(typeof stop==='function')stop()}finally{mount(null,host)}
    }})
  }catch(error){
    mount(null,host)
    host.remove()
    throw error
  }
  return undefined
}
Object.assign(window,{nkScreen:show})

export type Entrance={
  targets:HTMLElement[],opacity:number[],duration:number,stagger:number,
  own:(dispose:()=>void,finished:Promise<unknown>)=>void
}
