import {h,ref,defineComponent} from 'vue'
import type {Translate} from './projects'
import {designIndex} from './design-index'

type Domain={id:string,name:string,type:string,description:string,min:string,max:string,values:string,defaultValue:string}
type Data={er?:{model?:{domains?:Domain[]}}}
type Rows=ReturnType<typeof designIndex>
const empty=():Domain=>({id:'',name:'',type:'VARCHAR(255)',description:'',min:'',max:'',values:'',defaultValue:''})
export function domainEditor<T>(data:T,t:Translate,save:(value:T)=>Promise<void>,back:()=>void){
  const copy=structuredClone(data)
  const model=(copy as Data).er!.model!
  const domains=model.domains??=[]
  const rows=designIndex(copy,t).filter(r=>r.owner&&(r.tool==='er'||r.tool==='translater'))
  const active=ref(empty()),error=ref(''),busy=ref(false),search=ref(''),preview=ref(false)
  const selected=new Set<Rows[number]>()
  const used=(d:Domain)=>rows.filter(r=>!!d.id&&r.item.domainId===d.id)
  const label=(r:Rows[number])=>r.tool+' · '+r.path
  function select(d:Domain){
    active.value={...d};error.value='';selected.clear();search.value=''
    used(d).forEach(r=>selected.add(r))
  }
  const deleting=ref(false)
  function review(remove=false){
    const d=active.value
    error.value=''
    if(!remove){
      d.name=d.name.trim()
      d.type=d.type.trim().toUpperCase()
      const valid=(n:string)=>!n||Number.isFinite(Number(n))
      if(!d.name||domains.some(v=>v.id!==d.id&&v.name.toLowerCase()===d.name.toLowerCase())||
        !/^[A-Z][A-Z0-9_ ]*(?:\(\d{1,5}(?:,\s*\d{1,5})?\))?$/.test(d.type)||
        !valid(d.min)||!valid(d.max)||d.min&&d.max&&Number(d.min)>Number(d.max)||
        d.defaultValue&&((d.min||d.max)&&(!valid(d.defaultValue)||d.min&&Number(d.defaultValue)<Number(d.min)||d.max&&Number(d.defaultValue)>Number(d.max))||
        d.values&&!d.values.split(',').map(s=>s.trim()).includes(d.defaultValue))){
        error.value=t('Check name, type, range and default','Verifica nome, tipo, intervallo e valore predefinito','检查名称、类型、范围与默认值')
        return
      }
    }
    deleting.value=remove;preview.value=true
  }
  async function apply(){
    if(busy.value)return
    busy.value=true
    const d={...active.value}
    const previous=domains.findIndex(v=>v.id===d.id)
    const changes=used(d)
    if(deleting.value){
      if(previous<0)return
      domains.splice(previous,1)
    }else if(previous<0){
      d.id='domain-'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
      domains.push(d)
    }else domains[previous]=d
    for(const r of changes)if(deleting.value||!selected.has(r))delete r.item.domainId
    if(!deleting.value)for(const r of selected){
      r.item.domainId=d.id
      if(r.tool==='er')r.item.type=d.type
      else r.item._type=d.type
    }
    try{await save(copy)}catch{
      error.value=t('Reopen and check conflicts','Riapri e verifica i conflitti','请重新打开并检查冲突')
      preview.value=false
    }
  }
  const btn=(label:string,click:()=>void)=>h('button',{type:'button',disabled:busy.value,onClick:click},label)
  const inputs:[keyof Domain,string][]=[
    ['name',t('Name','Nome','名称')],['type',t('SQL type including size','Tipo SQL con dimensione','SQL 类型（含长度或精度）')],
    ['min','Min'],['max','Max'],['values',t('Values separated by commas','Valori separati da virgole','枚举值（逗号分隔）')],
    ['defaultValue',t('Default','Predefinito','默认值')],['description',t('Description','Descrizione','说明')]]
  return defineComponent(()=>()=>{
    const d=active.value
    const affected=new Set([...used(d),...selected])
    return h('div',{style:{display:'grid',gap:'12px',maxHeight:'68vh',overflow:'auto'}},[
      preview.value?h('div',[
        h('strong',d.name+' · '+affected.size),
        ...Array.from(affected,r=>h('p',label(r)+' → '+(!deleting.value&&selected.has(r)?d.type:t('Keep independent type','Mantieni il tipo indipendente','保留独立类型')))),
        btn(t('Back','Indietro','返回'),()=>preview.value=false),
        btn(t('Apply','Applica','应用'),apply)
      ]):h('div',[
        h('div',{class:'ws-row'},[btn(t('Back','Indietro','返回'),back),btn('+ Domain',()=>select(empty())),...domains.map(v=>btn(v.name+' · '+used(v).length,()=>select(v)))]),
        ...inputs.map(([key,text])=>h('label',{style:{display:'grid',marginBlock:'8px'}},[text,h('input',{value:d[key],maxlength:240,onInput:(e:Event)=>d[key]=(e.target as HTMLInputElement).value})])),
        h('input',{type:'search',placeholder:t('Find fields','Cerca campi','查找字段'),value:search.value,onInput:(e:Event)=>search.value=(e.target as HTMLInputElement).value}),
        ...rows.filter(r=>label(r).toLowerCase().includes(search.value.toLowerCase())).slice(0,40).map(r=>h('label',{class:'ws-row'},[
          h('input',{type:'checkbox',checked:selected.has(r),onChange:(e:Event)=>(e.target as HTMLInputElement).checked?selected.add(r):selected.delete(r)}),label(r)
        ])),
        h('div',{class:'ws-row'},[btn(t('Preview','Anteprima','预览'),()=>review()),d.id?btn(t('Delete and detach','Elimina e scollega','删除并解除绑定'),()=>review(true)):null])
      ]),
      h('p',{role:'alert'},error.value)
    ])
  })
}
