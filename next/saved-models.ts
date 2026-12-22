import {confirmRemoval} from './removal'
import {h,render} from 'vue'

declare const WS:{t:import('./projects').Translate}
type Options={
  open:(name:string,close:()=>void)=>void
  remove?:(name:string,close:()=>void)=>void|Promise<boolean>
  empty?:string
  document?:boolean
  primary?:boolean
  label?:string
}

// Keep project names as text nodes and keys, never as selector or HTML input.
export function savedModels(records:ReadonlyArray<{name:string,savedAt:number}>,format:(at:number)=>string,options:Options){
  let host:HTMLElement|null=null
  return {
    body:'<div data-saved-models></div>',
    onMount(panel:HTMLElement,close:()=>void){
      host=panel.querySelector<HTMLElement>('[data-saved-models]')!
      let rows=records.slice()
      function draw(){
        if(!host)return
        render(rows.length?h('div',{class:'store-list'},rows.map(({name,savedAt})=>
          h('div',{class:'store-item',key:name},[
            h('div',[h('div',{class:'si-name'},name),h('div',{class:'si-meta'},format(savedAt))]),
            h('div',{class:'si-actions'},[
              h('button',{class:['btn btn--sm',{'btn--primary':options.primary}],
                [options.document?'data-load':'data-open']:name,onClick:()=>options.open(name,close)},options.label||'打开'),
              options.remove?h('button',{class:'btn btn--sm btn--danger',
                [options.document?'data-rm':'data-del']:name,onClick:async()=>{
                  if(!await confirmRemoval(WS.t,WS.t('Delete saved model','Eliminare il modello','删除存档')+' “'+name+'”?')||!host)return
                  const removed=await options.remove?.(name,close)
                  if(removed===false||!host)return
                  rows=rows.filter(row=>row.name!==name)
                  draw()
                }},'删除'):null
            ])
          ])
        )):h('div',{class:'store-empty'},options.empty),host)
      }
      draw()
    },
    onDismiss(){
      if(host)render(null,host)
      host=null
    }
  }
}
