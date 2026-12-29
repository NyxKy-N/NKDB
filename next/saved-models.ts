import {confirmRemoval} from './removal'
import {reactElement,classNames,createPanelStore} from './react-ui'

declare const WS:{t:import('./projects').Translate}
type Options={
  open:(name:string,close:()=>void)=>void
  remove?:(name:string,close:()=>void,savedAt:number)=>boolean|Promise<boolean>
  empty?:string
  document?:boolean
  primary?:boolean
  label?:string
}

// Keep project names as text nodes and keys, never as selector or HTML input.
export function savedModels(records:ReadonlyArray<{name:string,savedAt:number}>,format:(at:number)=>string,options:Options){
  const store=createPanelStore()
  const rows=store.field(records.slice())
  const busy=store.field(false)
  let host:HTMLElement|undefined,close:()=>void
  const attached=()=>!!host?.isConnected
  async function remove(name:string,savedAt:number){
    if(!options.remove||!attached()||busy.value)return
    busy.value=true
    try{
      const message=WS.t('Delete saved model','Eliminare il modello','删除存档')+' “'+name+'”?'
      if(!await confirmRemoval(WS.t,message)||!attached())return
      if(await options.remove(name,close,savedAt)===false||!attached())return
      rows.value=rows.value.filter(row=>row.name!==name)
    }finally{busy.value=false}
  }
  const List=store.view(()=>rows.value.length?
    reactElement('div',{className:'store-list'},rows.value.map(({name,savedAt})=>
      reactElement('div',{className:'store-item',key:name},
        reactElement('div',null,reactElement('div',{className:'si-name'},name),reactElement('div',{className:'si-meta'},format(savedAt))),
        reactElement('div',{className:'si-actions'},
          reactElement('button',{className:classNames(['btn btn--sm',{'btn--primary':options.primary}]),
            [options.document?'data-load':'data-open']:name,disabled:busy.value,
            onClick:()=>{if(attached()&&!busy.value)options.open(name,close)}},options.label||WS.t('Open','Apri','打开')),
          options.remove?reactElement('button',{className:'btn btn--sm btn--danger',
            [options.document?'data-rm':'data-del']:name,disabled:busy.value,
            onClick:()=>void remove(name,savedAt)},WS.t('Delete','Elimina','删除')):null)))) :
    reactElement('div',{className:'store-empty'},options.empty))
  return {
    content:reactElement('div',{'data-saved-models':''},reactElement(List,null)),
    onMount(panel:HTMLElement,dismiss:()=>void){host=panel;close=dismiss},
    onDismiss(){host=undefined}
  }
}
