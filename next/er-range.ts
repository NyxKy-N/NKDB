import {reactElement,nativeRef} from './react-ui'
import type {Field,Translate} from './er-types'

export function bounds(low:string,high:string){
  const min=low.trim(),max=high.trim().toUpperCase().replace(/^∞$/,'N')
  const integer=(s:string)=>/^\d+$/.test(s)&&Number.isSafeInteger(Number(s))
  if(!integer(min)||max!=='N'&&(!integer(max)||Number(max)<Number(min)))return null
  return {min:Number(min),max:max==='N'?max:String(Number(max))}
}
type Range={min:number,max:string}
export type FieldRangeChoice=string|Range
const presets:Record<string,Range>={
  none:{min:1,max:'1'},opt:{min:0,max:'1'},'1':{min:0,max:'1'},
  multi0:{min:0,max:'N'},multi1:{min:1,max:'N'}
}
// Preserve the distinction between an implicit (1,1) and an explicit label.
// Both paths must enforce the same key rules before history captures the edit.
export function setFieldRange(field:Field,owner:'entity'|'rel',choice:FieldRangeChoice){
  if(typeof choice==='string'&&!Object.hasOwn(presets,choice))return false
  const range=typeof choice==='string'?presets[choice]:choice
  field.min=range.min
  field.multi=range.max==='N'||Number(range.max)>1
  field.nocard=choice==='none'
  if(typeof choice==='string')delete field.max
  else field.max=range.max
  if(field.multi||(owner==='rel'&&range.min===0)){
    field.key=false
    field.partial=false
  }
  return true
}
declare const WS:{id:string}
type Draft={base:string,low:string,high:string}
// The editor owns unfinished text. It never enters undo, sync or storage
// until Apply passes validation. A changed model invalidates the draft.
const boundTarget=new WeakMap<HTMLDetailsElement,string>()
const ranges=new WeakMap<Element,Map<string,Draft>>()
export function rangeEditor(t:Translate,min:number,max:string,target:Record<string,string>){
  const key=JSON.stringify([WS.id,target['data-rel-id'],target['data-pid'],target['data-owner'],target['data-owner-id'],target['data-attr-id']])
  const base=min+','+max
  function bind(panel:HTMLDetailsElement){
    const owner=panel.closest('.view-tool,.tool')||panel.closest('#view')
    if(!owner)return
    let drafts=ranges.get(owner)
    if(!drafts){drafts=new Map();ranges.set(owner,drafts)}
    const low=panel.querySelector<HTMLInputElement>('[data-low]')!
    const high=panel.querySelector<HTMLInputElement>('[data-high]')!
    const draft=drafts.get(key)
    if(draft?.base!==base)drafts.delete(key)
    const saved=drafts.get(key)
    if(boundTarget.get(panel)!==key)panel.open=!!saved
    boundTarget.set(panel,key)
    panel.onreset=()=>{drafts.delete(key);panel.removeAttribute('data-pending')}
    const reset=()=>{
      drafts.delete(key)
      low.value=String(min);high.value=max
      panel.removeAttribute('data-pending')
    }
    const a=saved?.low??String(min),b=saved?.high??max
    if(low.value!==a)low.value=a
    if(high.value!==b)high.value=b
    panel.toggleAttribute('data-pending',!!saved)
    panel.oninput=()=>{
      const changed=low.value!==String(min)||high.value!==max
      panel.toggleAttribute('data-pending',changed)
      if(!changed)drafts.delete(key)
      else{
        drafts.set(key,{base,low:low.value,high:high.value})
        if(drafts.size>128)drafts.delete(drafts.keys().next().value!)
      }
    }
    panel.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing&&e.target instanceof HTMLInputElement){
        e.preventDefault();e.stopPropagation()
        panel.querySelector<HTMLButtonElement>('[data-act=set-bounds]')?.click()
      }
    }
    panel.querySelector<HTMLButtonElement>('[data-reset-range]')!.onclick=reset
  }
  return reactElement('details',{'data-bounds':key,ref:nativeRef<HTMLDetailsElement>({onHostMounted:bind,onHostUpdated:bind})},[
    reactElement('summary',null,t('Custom range','Intervallo personalizzato','自定义范围')),
    reactElement('div',{className:'participant-card'},[
      reactElement('label',null,[t('Min','Min','最少'),reactElement('input',{'data-low':'',inputMode:'numeric',autoComplete:'off'})]),
      reactElement('label',null,[t('Max / N','Max / N','最多 / N'),reactElement('input',{'data-high':'',autoComplete:'off'})])
    ]),
    reactElement('div',{className:'insp-actions nk-range-actions',ref:nativeRef({cssText:'margin-top:8px'})},[
      reactElement('button',{type:'button',className:'btn btn--sm','data-reset-range':''},t('Reset','Ripristina','重置')),
      reactElement('button',{type:'button',className:'btn btn--sm btn--primary','data-act':'set-bounds',...target},t('Apply','Applica','应用'))
    ])
  ])
}
