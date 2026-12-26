import type {Collection} from './noer-schema'
import {accessDesign,type Access} from './access-design'
type Model=Collection&{workload?:Access}
type T=(en:string,it:string,zh:string)=>string

// Edits are staged locally. Keep unrepresented validators, field IDs and
// references intact, and commit once through noER's existing history path.
export function paradigmEditor(panel:HTMLElement,mode:string,all:Model[],fresh:Model,uid:(k:string)=>string,t:T,commit:(next:Model,original?:Model)=>void){
  const host=panel.querySelector<HTMLElement>('[data-paradigm]')!
  const form=document.createElement('form')
  form.style.cssText='display:grid;gap:12px;max-height:70vh;overflow:auto;padding:4px'
  host.append(form)
  const source=document.createElement('select')
  source.setAttribute('aria-label',t('Model','Modello','模型'))
  source.add(new Option(t('New model','Nuovo modello','新建模型'),''))
  for(const c of all)if(c.workload?.mode===mode)source.add(new Option(c.name,c.id))
  const fields=document.createElement('section')
  fields.style.cssText='display:grid;gap:10px'
  const output=document.createElement('pre')
  output.className='code'
  output.style.cssText='max-height:180px;overflow:auto'
  const save=document.createElement('button')
  save.className='btn btn--primary'
  save.textContent=t('Save model','Salva modello','保存模型')
  form.append(source,fields,output,save)
  let current:Model|undefined,draft:Model,baseline=''
  function render(){
    current=all.find(c=>c.id===source.value)
    baseline=JSON.stringify(current)||''
    draft=structuredClone(current||fresh)
    fields.replaceChildren()
    const bind=(caption:string,value:string,set:(s:string)=>void,items?:[string,string][])=>{
      const label=document.createElement('label')
      label.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);align-items:center;gap:8px'
      const input=items?document.createElement('select'):document.createElement('input')
      if(input instanceof HTMLSelectElement)for(const [v,title] of items||[])input.add(new Option(title,v))
      input.value=value
      input.required=true
      input.oninput=()=>{set(input.value.trim());preview()}
      label.append(caption,input);fields.append(label)
    }
    bind(t('Name','Nome','名称'),draft.name,v=>draft.name=v)
    const w=draft.workload!
    const names=(exclude?:string)=>draft.fields.filter(f=>f.id!==exclude).map(f=>[f.id!,f.name] as [string,string])
    if(current){
      bind(mode==='Graph'?'Vertex':mode==='KV'?'Key':'Partition',w.key,v=>w.key=v,names())
      if(mode!=='Graph')bind(mode==='KV'?'Value':'Clustering',w.secondary||'',v=>w.secondary=v,[['','—'],...names()])
    }
    for(const f of draft.fields){
      const label=f.id===w.key?(mode==='Graph'?'Vertex':mode==='KV'?'Key':'Partition'):f.id===w.secondary?(mode==='KV'?'Value':'Clustering'):f.ref?'Edge':'Field'
      if(!current)bind(label,f.name,v=>f.name=v)
      else if(f.ref)bind(f.name,f.ref,v=>f.ref=v,all.map(c=>[c.id,c.name]))
      if(!current&&!f.ref)bind(f.name+' · type',f.type,v=>f.type=v,['string','integer','number','date','boolean'].map(x=>[x,x]))
    }
    if(mode==='Graph'){
      const dest=document.createElement('select')
      dest.setAttribute('aria-label',t('Target','Destinazione','目标'))
      for(const c of current?all:[draft,...all])dest.add(new Option(c.name,c.id))
      const add=document.createElement('button')
      add.type='button';add.textContent=t('+ Edge','+ Arco','+ 边')
      add.onclick=()=>{
        const f={id:uid('fld'),name:'edge'+draft.fields.length,type:'array',itemType:'ref',ref:dest.value}
        draft.fields.push(f)
        bind('Edge',f.name,v=>f.name=v)
        preview()
      }
      fields.append(dest,add)
    }
    if(mode!=='KV'){
      const add=document.createElement('button')
      add.type='button';add.textContent=t('+ Field','+ Campo','+ 字段')
      add.onclick=()=>{
        const f={id:uid('fld'),name:'field'+draft.fields.length,type:'string'}
        draft.fields.push(f)
        bind('Field',f.name,v=>f.name=v)
        bind('Type',f.type,v=>f.type=v,['string','integer','number','boolean','date'].map(x=>[x,x]))
        preview()
      }
      fields.append(add)
    }
    for(const k of ['reads','writes'] as const)bind(k+'/s',String(w[k]),v=>w[k]=Number(v))
    preview()
  }
  function preview(){
    try{
      const names=draft.fields.map(f=>f.name)
      if(!draft.name||all.some(c=>c!==current&&c.name===draft.name)||names.some(n=>!n)||new Set(names).size!==names.length)
        throw Error(t('Check names','Verifica i nomi','检查名称是否为空或重复'))
      const w=draft.workload!
      if([w.reads,w.writes].some(v=>!Number.isSafeInteger(v)||v<0||v>1e9))throw Error('0–1,000,000,000')
      const design=accessDesign([draft,...all.filter(c=>c!==current)],draft,w)
      output.textContent=JSON.stringify(design,null,2)
      save.disabled=false
    }catch(e){save.disabled=true;output.textContent=String(e)}
  }
  source.onchange=render
  form.onsubmit=e=>{
    e.preventDefault()
    preview()
    if(save.disabled)return
    if(current&&(!all.includes(current)||JSON.stringify(current)!==baseline)){
      output.textContent=t('Model changed. Reopen.','Modello modificato. Riapri.','模型已更改，请重新打开')
      return
    }
    commit(draft,current)
  }
  render()
}
