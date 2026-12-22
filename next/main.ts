import {createApp, h, ref, reactive, shallowRef, onBeforeUpdate, onUpdated, render, Fragment, defineComponent} from 'vue'

function mountZoom(host: HTMLElement, zoom: (scale:number)=>void) {
  const scale = ref(100)
  const app = createApp({
    setup(){
      return () => h('select', {
        'aria-label':'Zoom',
        style:'font:inherit;color:inherit;background:transparent;border:none;appearance:none;text-align:center;padding:0;width:100%;cursor:pointer',
        value:String(scale.value),
        onChange:(event:Event)=>zoom(Number((event.target as HTMLSelectElement).value)/100)
      }, [...new Set([20,35,50,75,100,125,150,175,200,220,scale.value])]
          .sort((a,b)=>a-b).map(n=>h('option',{value:n},n+'%')))
    }
  })
  app.mount(host)
  return {update:(s:number)=>{scale.value=Math.round(s*100)}, destroy:()=>app.unmount()}
}
Object.assign(window,{nkZoom:mountZoom})
import './panels'
import './panel-controller'
import './projects'
import './native'
import './screens'
import './workspace'
import {sameSnapshot} from '../tools/collab/snapshot'
Object.assign(window,{nkSameSnapshot:sameSnapshot})
import './geometry'
import './interaction'
import './records'
import './nodes'
import './inspector'
import './schema'
import './node-canvas'
import './card-canvas'

import './commands'
import './menus'
import './export'
import './isa'
import './schema-export'

import './models'
import './board'

Object.assign(window,{nkVue:{createApp,h,ref,reactive,shallowRef,onBeforeUpdate,onUpdated,render,Fragment,defineComponent}})

export type { mountZoom }
