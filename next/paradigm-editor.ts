import {createPanelStore,reactElement,type UIElement} from './react-ui'
import type {Collection} from './noer-schema'
import {accessDesign,type Access} from './access-design'
type Model=Collection&{workload?:Access}
type T=(en:string,it:string,zh:string)=>string

// Edits are staged locally. Keep unrepresented validators, field IDs and
// references intact, and commit once through noER's existing history path.
export function paradigmEditor(mode:string,all:Model[],fresh:Model,uid:(k:string)=>string,t:T,commit:(next:Model,original?:Model)=>void){
  const store=createPanelStore()
  const version=store.field(0)
  const output=store.field(''),valid=store.field(false)
  const types=['string','integer','number','date','boolean'].map(x=>[x,x] as [string,string])
  let current:Model|undefined,draft=structuredClone(fresh),baseline='',destination=draft.id
  const created=new Set<string>()
  function preview(){
    try{
      const names=draft.fields.map(f=>f.name)
      if(!draft.name||all.some(c=>c!==current&&c.name===draft.name)||names.some(n=>!n)||new Set(names).size!==names.length)
        throw Error(t('Check names','Verifica i nomi','检查名称是否为空或重复'))
      const w=draft.workload!
      if([w.reads,w.writes].some(v=>!Number.isSafeInteger(v)||v<0||v>1e9))throw Error('0–1,000,000,000')
      const design=accessDesign([draft,...all.filter(c=>c!==current)],draft,w)
      output.value=JSON.stringify(design,null,2)
      valid.value=true
    }catch(error){valid.value=false;output.value=String(error)}
  }
  function select(id:string){
    current=all.find(c=>c.id===id&&c.workload?.mode===mode)
    baseline=JSON.stringify(current)||''
    draft=structuredClone(current||fresh)
    destination=current?all[0]!.id:draft.id
    created.clear()
    version.value++
    preview()
  }
  function submit(e:{preventDefault():void}){
    e.preventDefault()
    preview()
    if(!valid.value)return
    if(current&&(!all.includes(current)||JSON.stringify(current)!==baseline)){
      output.value=t('Model changed. Reopen.','Modello modificato. Riapri.','模型已更改，请重新打开')
      return
    }
    commit(draft,current)
  }
  function add(edge:boolean){
    const id=uid('fld')
    created.add(id)
    draft.fields.push(edge?{id,name:'edge'+draft.fields.length,type:'array',itemType:'ref',ref:destination}
      :{id,name:'field'+draft.fields.length,type:'string'})
    version.value++
    preview()
  }
  const options=(items:[string,string][])=>items.map(([value,name])=>reactElement('option',{key:value,value},name))
  const Panel=store.view(()=>{
    void version.value
    const fields:UIElement[]=[]
    const bind=(caption:string,value:string,set:(s:string)=>void,items?:[string,string][])=>{
      const onChange=(e:{currentTarget:HTMLInputElement|HTMLSelectElement})=>{
        set(e.currentTarget.value.trim())
        preview()
      }
      fields.push(reactElement('label',{key:fields.length,style:{display:'grid',gridTemplateColumns:'minmax(0,1fr) minmax(0,2fr)',alignItems:'center',gap:8}},caption,
        items?reactElement('select',{defaultValue:value,required:true,onChange},options(items))
          :reactElement('input',{defaultValue:value,required:true,onChange})))
    }
    bind(t('Name','Nome','名称'),draft.name,v=>draft.name=v)
    const w=draft.workload!
    const names=draft.fields.map(f=>[f.id!,f.name] as [string,string])
    if(current){
      bind(mode==='Graph'?'Vertex':mode==='KV'?'Key':'Partition',w.key,v=>w.key=v,names)
      if(mode!=='Graph')bind(mode==='KV'?'Value':'Clustering',w.secondary||'',v=>w.secondary=v,[['','—'],...names])
    }
    for(const f of draft.fields){
      const label=f.id===w.key?(mode==='Graph'?'Vertex':mode==='KV'?'Key':'Partition'):f.id===w.secondary?(mode==='KV'?'Value':'Clustering'):f.ref?'Edge':'Field'
      if(!current||created.has(f.id!))bind(label,f.name,v=>f.name=v)
      else if(f.ref)bind(f.name,f.ref,v=>f.ref=v,all.map(c=>[c.id,c.name]))
      if((!current||created.has(f.id!))&&!f.ref)bind(f.name+' · type',f.type,v=>f.type=v,types)
    }
    const modelFields=fields.splice(0)
    for(const k of ['reads','writes'] as const)bind(k+'/s',String(w[k]),v=>w[k]=Number(v))
    return reactElement('form',{onSubmit:submit,style:{display:'grid',gap:12,maxHeight:'70vh',overflow:'auto',padding:4}},
      reactElement('select',{'aria-label':t('Model','Modello','模型'),value:current?.id||'',
        onChange:(e:{currentTarget:HTMLSelectElement})=>select(e.currentTarget.value)},
        reactElement('option',{value:''},t('New model','Nuovo modello','新建模型')),
        options(all.filter(c=>c.workload?.mode===mode).map(c=>[c.id,c.name]))),
      reactElement('section',{key:current?.id||'',style:{display:'grid',gap:10}},
        modelFields,
        mode==='Graph'&&reactElement('select',{'aria-label':t('Target','Destinazione','目标'),defaultValue:destination,
          onChange:(e:{currentTarget:HTMLSelectElement})=>{destination=e.currentTarget.value}},
          options((current?all:[draft,...all]).map(c=>[c.id,c.name]))),
        mode==='Graph'&&reactElement('button',{type:'button',onClick:()=>add(true)},t('+ Edge','+ Arco','+ 边')),
        mode!=='KV'&&reactElement('button',{type:'button',onClick:()=>add(false)},t('+ Field','+ Campo','+ 字段')),fields),
      reactElement('pre',{className:'code',role:'status',style:{maxHeight:180,overflow:'auto'}},output.value),
      reactElement('button',{type:'submit',className:'btn btn--primary',disabled:!valid.value},t('Save model','Salva modello','保存模型')))
  })
  preview()
  return reactElement('div',{'data-paradigm':''},reactElement(Panel,null))
}
