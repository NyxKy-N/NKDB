import {ActionButton,ProjectLight} from './control-motion'
import {createElement,Fragment,isValidElement,useLayoutEffect,useRef,useSyncExternalStore,type ReactElement,type ReactNode,type ComponentType} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {createStore} from 'zustand/vanilla'

export {Fragment,useLayoutEffect,useRef,useSyncExternalStore,createStore}
export {useState} from 'react'
type View=()=>ReactNode
// Dialog controllers are also called from native events and async services.
// Each open dialog owns one immutable Zustand snapshot. Field handles stay
// local to that dialog and never register dependencies while React renders.
export type PanelField<T>={value:T}
export function createPanelStore(){
  const store=createStore<ReadonlyMap<symbol,unknown>>(()=>new Map())
  function field<T>(initial:T):PanelField<T>{
    const key=Symbol()
    const get=()=>store.getState().has(key)?store.getState().get(key) as T:initial
    return {
      get value(){return get()},
      set value(value:T){
        if(!Object.is(get(),value))store.setState(old=>new Map(old).set(key,value),true)
      }
    }
  }
  function view(render:View){
    return function Panel(){
      useSyncExternalStore(store.subscribe,store.getState)
      return render()
    }
  }
  return {field,view}
}

export type UIChild=ReactNode
export type UIElement=ReactElement<Record<string,unknown>&{children?:ReactNode}>
// The editor IIFEs share the very same React instance as the workspace.
// This is the React export itself. Attribute names and component choices are
// explicit at the call site and there is no runtime element conversion.
export const reactElement=createElement as (
  tag:string|typeof Fragment|ComponentType<never>,props:Record<string,unknown>|null,...children:ReactNode[]
)=>UIElement
export {ActionButton,ProjectLight}

const hosts=new WeakMap<object,Element>()
export function hostFor(element?:UIElement){
  const ref=element?.props.ref
  return typeof ref==='function'?hosts.get(ref):undefined
}
export const isUIElement=(v:unknown):v is UIElement=>isValidElement(v)
export function classNames(value:unknown):string{
  if(Array.isArray(value))return value.map(classNames).filter(Boolean).join(' ')
  if(value&&typeof value==='object')return Object.entries(value).filter(([,v])=>v).map(([k])=>k).join(' ')
  return String(value??'')
}
let freshKey=0
export const newMountKey=(prefix='')=>'nk-fresh-'+prefix+'-'+(++freshKey)

type HostOptions<T extends Element>={
  events?:Record<string,unknown>
  value?:unknown
  checked?:unknown
  cssText?:string
  setNode?:(node:T|null)=>void
  onHostMounted?:(node:T)=>void
  onHostUpdated?:(node:T)=>void
  onHostBeforeUnmount?:(node:T)=>void
}
const live=new WeakSet<Element>()
// Canvas delegation needs native currentTarget. Keep uncontrolled form fields
// in sync after commits without resetting the selection of an active input.
export function nativeRef<T extends Element=Element>(options:HostOptions<T>={}){
  const attach=(node:T|null)=>{
    if(!node)return
    hosts.set(attach,node)
    if(options.cssText!==undefined&&(node instanceof HTMLElement||node instanceof SVGElement))node.style.cssText=options.cssText
    if(options.value!=null&&(node instanceof HTMLInputElement||node instanceof HTMLTextAreaElement||node instanceof HTMLSelectElement)){
      const value=String(options.value)
      if(node.value!==value)node.value=value
    }
    if('checked' in options&&node instanceof HTMLInputElement)node.checked=Boolean(options.checked)
    const listeners:[string,EventListener,boolean][]=[]
    if(options.events)for(const [key,handler] of Object.entries(options.events)){
      if(typeof handler!=='function')continue
      const type=key.slice(2).replace(/Capture$/,'').toLowerCase()
      const args:[string,EventListener,boolean]=[type,handler as EventListener,key.endsWith('Capture')]
      node.addEventListener(...args)
      listeners.push(args)
    }
    options.setNode?.(node)
    if(live.has(node))options.onHostUpdated?.(node)
    else {live.add(node);options.onHostMounted?.(node)}
    return ()=>{
      for(const args of listeners)node.removeEventListener(...args)
      options.setNode?.(null)
      if(hosts.get(attach)===node)hosts.delete(attach)
      if(options.onHostBeforeUnmount)queueMicrotask(()=>{
        if(!node.isConnected)options.onHostBeforeUnmount?.(node)
      })
    }
  }
  return attach
}
export function placementProps({onClick,onPointerdown,...attrs}:ReturnType<ReturnType<typeof import('./component-placement').placementDialog>['gesture']>){
  return {...attrs,ref:nativeRef({events:{onClick,onPointerdown}})}
}
const roots=new WeakMap<Element,Root>()
export function mount(tree:ReactNode,host:Element){
  let root=roots.get(host)
  if(tree==null){
    // Independently mounted islands must be disposed before React removes
    // their containers. Browser history can retain form controls and fibers.
    if(root){
      for(const child of host.querySelectorAll('*'))if(roots.has(child))mount(null,child)
      roots.delete(host)
      root.unmount()
    }
    return
  }
  if(!root){root=createRoot(host);roots.set(host,root)}
  const current=root
  flushSync(()=>current.render(tree))
}
