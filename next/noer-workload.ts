import {accessDesign,type Access} from './access-design'
import {estimateBsonSize,type Collection} from './noer-schema'
import {reactElement,useState} from './react-ui'

type Doc=Collection&{workload?:Access}
type Options={
  collections:Doc[]
  current:()=>Doc[]|undefined
  save:()=>void
  download:(data:unknown)=>void
  t:(en:string,it:string,zh:string)=>string
}
export function workloadRevision(current:Options['current']){
  const state=current()
  const snapshots=new Map(state?.map(c=>[c,JSON.stringify(c)]))
  return (c:Doc,value:Access)=>{
    const live=current()
    if(!live?.includes(c)||snapshots.get(c)!==JSON.stringify(c))return false
    if(![value.reads,value.writes].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e9)||
      !['Document','Graph','Wide-column','KV'].includes(value.mode))return false
    try{accessDesign(live,c,value)}catch{return false}
    c.workload={...value}
    snapshots.set(c,JSON.stringify(c))
    return true
  }
}
export function Workload({collections,current,save,download,t}:Options){
  const [commit]=useState(()=>workloadRevision(current))
  const [index,choose]=useState(0)
  const c=collections[index]
  const [draft,set]=useState(()=>initial(c))
  const [message,notify]=useState('')
  function initial(c:Doc){
    const w=c.workload
    return {mode:w?.mode||'Document',key:w?.key||c.fields[0]?.id||'',secondary:w?.secondary||'',
      reads:String(w?.reads??0),writes:String(w?.writes??0)}
  }
  const update=(field:keyof typeof draft,value:string)=>{notify('');set(old=>({...old,[field]:value}))}
  const keys=(event:{currentTarget:HTMLSelectElement})=>{
    const i=event.currentTarget.selectedIndex
    if(!collections[i])return
    choose(i);set(initial(collections[i]));notify('')
  }
  const {key,mode,secondary}=draft
  const optional=mode==='KV'||mode==='Wide-column'
  const value:Access={key,mode,reads:Number(draft.reads),writes:Number(draft.writes),
    ...(optional&&secondary?{secondary}:{})}
  const field=c.fields.find(f=>f.id===key)
  const indexed=field&&(field.key||field.unique||field.name==='_id'||c.indexes?.some(ix=>ix.keys[0]?.field===field.name))
  const label=mode==='Graph'?'Vertex':mode==='Wide-column'?'Partition':mode==='KV'?'Key':'Filter'
  const info=label+' · '+(indexed?'Index':'Scan')+' · ~'+Math.round(estimateBsonSize(c).typicalBytes*(value.reads+value.writes)/1024)+' KiB/s'
  let valid=[draft.reads,draft.writes].every(n=>n.trim()!==''&&Number.isSafeInteger(Number(n))&&Number(n)>=0&&Number(n)<=1e9)
  let design:unknown,preview:string
  try{design=accessDesign(collections,c,value);preview=JSON.stringify(design,null,2)}
  catch(e){preview=String(e);valid=false}
  const quantity=(name:'reads'|'writes',text:string)=>reactElement('label',null,text,
    reactElement('input',{type:'number',min:0,max:1e9,required:true,'aria-label':text,value:draft[name],
      onChange:(e:{currentTarget:HTMLInputElement})=>update(name,e.currentTarget.value)}))
  const options=c.fields.map(f=>reactElement('option',{key:f.id,value:f.id},f.name))
  const select=(name:'key'|'secondary'|'mode',text:string)=>({
    'aria-label':text,value:draft[name],onChange:(e:{currentTarget:HTMLSelectElement})=>update(name,e.currentTarget.value)
  })
  return reactElement('details',null,
    reactElement('summary',null,t('Access pattern · workload','Accesso · carico','访问模式与负载')),
    reactElement('select',{'aria-label':t('Collection','Collezione','集合'),value:c.id,onChange:keys},
      collections.map(item=>reactElement('option',{key:item.id,value:item.id},item.name))),
    reactElement('select',select('mode',t('Model','Modello','模型')),
      ['Document','Wide-column','KV','Graph'].map(s=>reactElement('option',{key:s,value:s},s))),
    reactElement('select',select('key',t('Access key','Chiave di accesso','访问键')),options),
    reactElement('select',{...select('secondary',mode==='KV'?'Value':'Clustering key'),hidden:!optional},
      reactElement('option',{value:''},'—'),options),
    quantity('reads',t('Reads/s','Letture/s','读/秒')),quantity('writes',t('Writes/s','Scritture/s','写/秒')),
    reactElement('p',{role:'status'},message||info),
    reactElement('pre',{className:'code',style:{maxHeight:'14rem',overflow:'auto'}},preview),
    reactElement('button',{type:'button',disabled:!valid,onClick:()=>{
      if(!commit(c,value))return notify(t('Collection changed. Reopen this panel.','Collezione modificata. Riapri il pannello.','集合已更改，请重新打开面板。'))
      save();notify(t('Saved','Salvato','已保存'))
    }},t('Save workload','Salva carico','保存负载')),
    reactElement('button',{type:'button',disabled:!valid,onClick:()=>download(design)},t('Export model JSON','Esporta modello JSON','导出建模 JSON')))
}
