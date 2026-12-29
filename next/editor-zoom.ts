import {createElement,useSyncExternalStore} from 'react'
import {createStore} from 'zustand/vanilla'
import * as runtime from './react-ui'
export function mountZoom(host:HTMLElement,zoom:(scale:number)=>void){
  const value=createStore<number>(()=>100)
  function Zoom(){
    const scale=useSyncExternalStore(value.subscribe,value.getState)
    return runtime.reactElement('select',{
      'aria-label':'Zoom',
      style:{font:'inherit',color:'inherit',background:'transparent',border:'none',appearance:'none',textAlign:'center',padding:0,width:'100%',cursor:'pointer'},ref:runtime.nativeRef({
      value:String(scale),events:{onChange:(event:Event)=>zoom(Number((event.currentTarget as HTMLSelectElement).value)/100)}})
    },[...new Set([20,35,50,75,100,125,150,175,200,220,scale])].sort((a,b)=>a-b)
      // Retain the selected option during wheel bursts. Replacing it on
      // every percentage invalidates :has() rules across the entire editor.
      .map(n=>createElement('option',{key:n===scale?'current':n,value:n},n+'%')))
  }
  runtime.mount(createElement(Zoom),host)
  return {update:(s:number)=>value.setState(Math.round(s*100)),destroy:()=>runtime.mount(null,host)}
}
