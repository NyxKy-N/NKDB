import {h} from 'vue'
import type {Translate} from './er-types'

export function bounds(low:string,high:string){
  const min=low.trim(),max=high.trim().toUpperCase().replace(/^∞$/,'N')
  const integer=(s:string)=>/^\d+$/.test(s)&&Number.isSafeInteger(Number(s))
  if(!integer(min)||max!=='N'&&(!integer(max)||Number(max)<Number(min)))return null
  return {min:Number(min),max:max==='N'?max:String(Number(max))}
}
export function rangeEditor(t:Translate,min:number,max:string,target:Record<string,string>){
  return h('details',{'data-bounds':''},[
    h('summary',t('Custom range','Intervallo personalizzato','自定义范围')),
    h('div',{class:'participant-card'},[
      h('label',['Min',h('input',{'data-low':'',inputmode:'numeric',value:String(min)})]),
      h('label',['Max / N',h('input',{'data-high':'',value:max})])
    ]),
    h('div',{class:'insp-actions nk-range-actions',style:'margin-top:8px'},[
      h('button',{type:'button',class:'btn btn--sm','data-act':'set-bounds',...target},t('Apply','Applica','应用'))
    ])
  ])
}
