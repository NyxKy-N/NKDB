import {confirmRemoval} from './removal'
import {rearrange} from './shared-frame'
import {showDialog,closeDialog} from './dialog-motion'
import {readJson} from './json-reader'
import {createPanelStore,useRef,useLayoutEffect,reactElement,nativeRef,mount as mountRoot} from './react-ui'
import type {Translate} from './projects'
export type Archive={name:string,format:string,data:Record<string,{model?:{entities?:{name:string}[],relationships?:unknown[]}}>,database?:string}
type Entry={id:string,group:string,name:string,project:Archive}
type Context={t:Translate,create:(name:string,project:Archive)=>Promise<string>,dl:(name:string,value:unknown)=>void,
  fail:(e:unknown)=>void,pick:(accept:string,fn:(f:File)=>unknown)=>void}
declare const WS:{editTemplates:(entry:Entry|string)=>Promise<Entry[]>,syncSnapshot:()=>Promise<Archive>,check:(o:unknown)=>void,kinds:string[],json:<T>(key:string,v:T)=>T,set:(key:string,v:unknown)=>void,
  ask:(prompt:string,init?:string,secret?:boolean,origin?:DOMRect)=>Promise<string|null>,file:(key:string,value?:unknown)=>Promise<unknown>}
function uid(){return 'tpl_'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('_')}
function catalog(t:Translate){
  const education=t('Education','Istruzione','教育'),business=t('Business','Impresa','商业'),services=t('Services','Servizi','服务')
  const rows=[
    [education,t('School','Scuola','学校管理'),'School','Class','Student','Offers','Enrols'],
    [services,t('Hospital','Ospedale','医院管理'),'Patient','Visit','Doctor','Books','Conducted_by'],
    [education,t('Library','Biblioteca','图书馆'),'Member','Loan','Book','Borrows','Includes'],
    [business,t('Online store','Negozio online','电商'),'Customer','Order','Product','Places','Contains'],
    [services,t('Hotel booking','Prenotazioni hotel','酒店预订'),'Guest','Booking','Room','Makes','Reserves'],
    [business,t('Warehouse','Magazzino','仓库管理'),'Warehouse','Shelf','Item','Contains','Stores'],
    [business,t('Employees','Dipendenti','公司员工'),'Department','Employee','Project','Employs','Works_on'],
    [business,t('Bank accounts','Conti bancari','银行账户'),'Client','Account','Transaction','Owns','Records'],
    [services,t('Restaurant','Ristorante','餐厅管理'),'Dining_table','Order','Dish','Served_at','Includes'],
    [education,t('Exams','Esami','课程与考试'),'Course','Exam','Candidate','Has','Taken_by'],
    [services,t('Social network','Rete sociale','社交网络'),'Profile','Post','Comment','Publishes','Receives'],
    [services,t('Blank project','Progetto vuoto','空白项目')]
  ]
  return rows.map(([group,name,...words],i)=>({id:'built'+i,group,name,project:example(name,words)}))
}
function example(name:string,words:string[]):Archive{
  if(!words.length)return {format:'deepDB/2',name,data:{}}
  const entities=words.slice(0,3).map((label,i)=>({
    id:uid(),name:label,x:60+i*430,y:180,weak:false,fks:[],
    attributes:['id',/Order|Loan|Booking|Visit|Transaction|Exam/.test(label)?'date':'name'].map((field,j)=>({
      id:uid(),name:field,key:j===0,type:j===0?'INTEGER':field==='date'?'DATE':'VARCHAR',min:1,multi:false
    }))
  }))
  const relationships=words.slice(3).map((label,i)=>({
    id:uid(),name:label,x:275+i*430,y:180,attributes:[],
    participants:entities.slice(i,i+2).map((e,j)=>({id:uid(),entityId:e.id,role:'',min:j,max:j?'1':'N'}))
  }))
  return {format:'deepDB/2',name,data:{er:{model:{name,version:1,entities,relationships,isas:[]}}} as Archive['data']}
}
function clean(project:Archive){
  if(project?.format!=='deepDB/2'||typeof project.name!=='string'||!project.name.trim()||!project.data||typeof project.data!=='object'||Array.isArray(project.data))throw Error('Invalid template')
  for(const [k,d] of Object.entries(project.data)){
    if(!WS.kinds.includes(k)||!d||typeof d!=='object'||Array.isArray(d))throw Error('Invalid template data')
  }
  const model=project.data.er?.model
  if(project.data.er&&(!Array.isArray(model?.entities)||!Array.isArray(model?.relationships)))throw Error('Invalid ER')
  if(model){
    const ids=new Set<string>()
    for(const node of [...model.entities||[],...model.relationships||[]]){
      const row=node as {id:string,name:string,attributes?:unknown[]}
      if(!row||typeof row.id!=='string'||!row.id||ids.has(row.id)||typeof row.name!=='string'||
         (row.attributes!=null&&!Array.isArray(row.attributes)))throw Error('Invalid ER node')
      ids.add(row.id)
    }
  }
  WS.check(project.data)
  return {name:project.name,format:'deepDB/2',data:project.data}
}
const storage='nkdb:template-library:1'
export async function diagramTemplates(t:Translate){
  const custom=await WS.file(storage).catch(()=>[]) as Entry[]|undefined
  return [...(Array.isArray(custom)?custom:[]),...catalog(t)].flatMap(entry=>{
    try{
      const model=clean(entry.project).data.er?.model
      return model?.entities?.length?[{id:entry.id,name:entry.name,model}]:[]
    }catch{return []}
  })
}
const tools:Record<string,string>={er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}
export function copyModelSet(snapshot:Archive,keys:string[],t:Translate){
  const included=new Set(keys)
  // Keep source models for provenance and domain references. Never copy
  // unrelated project notes, database bytes or historical revisions.
  const visit=(v:unknown)=>{
    if(!v||typeof v!=='object')return
    const record=v as Record<string,unknown>
    if(record.domainId)included.add('er')
    if(Array.isArray(record.sources))for(const source of record.sources){
      if(source&&Object.hasOwn(tools,source.tool))included.add(source.tool)
    }
    for(const value of Object.values(record))visit(value)
  }
  const data:Archive['data']={}
  for(const key of included){
    const model=snapshot.data[key]
    if(model){data[key]=model;visit(model)}
  }
  if(!Object.keys(data).length)throw Error(t('Select a model with content','Seleziona un modello con contenuto','请选择有内容的模型'))
  return clean({name:snapshot.name,format:snapshot.format,data})
}
export async function templates({t,create,fail,dl,pick}:Context){
  const dialog=document.createElement('dialog')
  dialog.className='ws-dialog nk-templates'
  dialog.dataset.i18nSkip=''
  const mine=t('My templates','I miei modelli','我的模板')
  const title=t('Templates','Modelli','模板')
  const read=async()=>await WS.file(storage) as Entry[]|undefined
  const panelStore=createPanelStore()
  const saved=panelStore.field(await read()||[])
  const built=catalog(t)
  const fav=panelStore.field(WS.json<string[]>('favoriteTemplates',[]))
  const search=panelStore.field(''),category=panelStore.field(''),stars=panelStore.field(false),busy=panelStore.field(false)
  const selected=panelStore.field(Object.keys(tools))
  const modelSet=(archive:Archive,keys:string[])=>copyModelSet(archive,keys,t)
  async function saveModels(){
    await store(modelSet(await WS.syncSnapshot(),selected.value))
  }
  const label=t('Template name','Nome modello','模板名称')
  const button=(text:string,fn:(target:HTMLElement)=>unknown,action:string)=>reactElement('button',{type:'button',className:'btn','data-template':action,
    'aria-label':action==='star'?t('Favorite','Preferito','收藏'):undefined,'aria-pressed':action==='star'?text==='★':undefined,
    disabled:busy.value,ref:nativeRef({events:{onClick:async(e:MouseEvent)=>{if(busy.value)return;busy.value=true;try{await fn(e.currentTarget as HTMLElement)}catch(e){fail(e)}finally{busy.value=false}}}})},text)
  async function store(project:Archive){
    const checked=clean(project)
    const name=(await WS.ask(label,checked.name))?.trim()
    if(!name)return
    saved.value=await WS.editTemplates({id:uid(),name,group:mine,project:{...checked,name}})
    category.value=mine;stars.value=false;search.value=''
  }
  const app=panelStore.view(()=>{
    const finish=useRef(()=>{})
    useLayoutEffect(()=>{
      finish.current()
      return ()=>{if(dialog.isConnected)finish.current=rearrange(dialog,'data-template-id')}
    })
    const rows=[...saved.value.map(v=>({...v,group:mine})),...built].filter(v=>
      (!stars.value||fav.value.includes(v.id))&&(!category.value||category.value===v.group)&&
      [v.name,...Object.keys(v.project.data).map(k=>tools[k]||k),...(v.project.data.er?.model?.entities||[]).map(e=>e.name)].join(' ').toLowerCase().includes(search.value.trim().toLowerCase()))
    const find=t('Search templates','Cerca modelli','搜索模板')
    const all=t('All categories','Tutte le categorie','全部分类')
    return reactElement('section',null,[
      reactElement('div',{className:'ws-row'},[reactElement('h2',null,title),reactElement('button',{className:'nk-close','data-template':'close','aria-label':t('Close','Chiudi','关闭'),onClick:()=>closeDialog(dialog)},'×')]),
      reactElement('p',null,t('Creates a separate project. Templates contain tool data, without history or database files.',
        'Crea un progetto separato con i dati degli strumenti, senza cronologia o file del database.',
        '使用模板创建独立项目。模板包含工具数据，不含历史记录和数据库文件。')),
      reactElement('div',{className:'ws-row'},[
        reactElement('input',{type:'search',placeholder:find,'aria-label':find,ref:nativeRef({value:search.value,events:{onInput:(e:Event)=>search.value=(e.target as HTMLInputElement).value}})}),
        reactElement('select',{'aria-label':all,ref:nativeRef({value:category.value,events:{onChange:(e:Event)=>category.value=(e.target as HTMLSelectElement).value}})},
          [reactElement('option',{value:''},all),...[mine,...new Set(built.map(v=>v.group))].map(x=>reactElement('option',{value:x},x))]),
        reactElement('label',null,[reactElement('input',{type:'checkbox',ref:nativeRef({checked:stars.value,events:{onChange:()=>stars.value=!stars.value}})}),t('Favorites','Preferiti','收藏')])
      ]),
      reactElement('div',{className:'ws-row'},[
        button(t('Save current as template','Salva come modello','当前项目存为模板'),async()=>store(await WS.syncSnapshot()),'save'),
        button(t('Import','Importa','导入'),()=>pick('.json',async f=>{
          try{if(f.size>16*1024*1024)throw Error('16 MiB');await store(await readJson(f,2))}catch(e){fail(e)}
        }),'import')
      ]),
      reactElement('fieldset',{className:'ws-row','data-model-selection':''},[
        reactElement('legend',null,t('Reusable models and linked sources','Modelli riutilizzabili e origini collegate','可复用模型及其关联来源')),
        ...Object.entries(tools).map(([k,title])=>reactElement('label',{key:k},[
          reactElement('input',{type:'checkbox',ref:nativeRef({checked:selected.value.includes(k),events:{onChange:(e:Event)=>{
            selected.value=(e.target as HTMLInputElement).checked?[...selected.value,k]:selected.value.filter(x=>x!==k)
          }}})}),title
        ])),
        button(t('Save selected models','Salva modelli selezionati','保存选中模型'),saveModels,'models'),
        button(t('Create project from selection','Crea progetto dalla selezione','用所选模型创建项目'),async target=>{
          const project=modelSet(await WS.syncSnapshot(),selected.value)
          const name=(await WS.ask(t('Project name','Nome progetto','项目名'),project.name,false,target.getBoundingClientRect()))?.trim()
          if(name&&await create(name,project))closeDialog(dialog)
        },'fork')
      ]),
      reactElement('div',{className:'nk-template-grid'},rows.map(v=>reactElement('article',{key:v.id,'data-template-id':v.id},[
        reactElement('details',{className:'ws-fold'},[
        reactElement('summary',{ref:nativeRef({events:{onKeydown:(event:KeyboardEvent)=>{
          if(event.key!=='Enter'||event.isComposing)return
          event.preventDefault()
          const details=(event.currentTarget as HTMLElement).closest('details')!
          details.open=true
          details.querySelector<HTMLButtonElement>('[data-template=create]')?.click()
        }}})},[
          reactElement('strong',null,v.name),reactElement('small',null,[reactElement('b',null,v.group),...Object.keys(v.project.data).filter(k=>tools[k]).map(k=>' · '+tools[k])]),
          reactElement('span',{className:'ws-preview'},(v.project.data.er?.model?.entities||[]).slice(0,4).map(e=>reactElement('span',null,e.name)))
        ]),
        reactElement('p',null,Object.keys(v.project.data).join(' · ')),
        reactElement('div',{className:'ws-row'},[
          button(t('Create project','Crea progetto','创建项目'),async target=>{
            const name=(await WS.ask(t('Project name','Nome progetto','项目名'),v.name,false,target.closest('details')?.getBoundingClientRect()))?.trim()
            if(!name)return
            const project=built.includes(v)?catalog(t).find(x=>x.id===v.id)!.project:structuredClone(v.project)
            if(await create(name,project))closeDialog(dialog)
          },'create'),
          button(t('Export','Esporta','导出'),()=>dl(v.name+'.json',v.project),'export'),
          v.group===mine?button(t('Remove','Rimuovi','移除'),async()=>{
            if(!await confirmRemoval(t,v.name+' · '+t('Remove?','Rimuovere?','确认移除？')))return
            saved.value=await WS.editTemplates(v.id)
          },'remove'):null
        ])
        ]),
          button(fav.value.includes(v.id)?'★':'☆',()=>{
            fav.value=fav.value.includes(v.id)?fav.value.filter(x=>x!==v.id):[...fav.value,v.id]
            WS.set('favoriteTemplates',fav.value)
          },'star'),
      ]))),
      rows.length?null:reactElement('p',null,[t('No matching templates','Nessun modello trovato','没有匹配的模板'),' ',
        button(t('Clear filters','Cancella filtri','清空筛选'),()=>{search.value='';category.value='';stars.value=false},'reset')])
    ])
  })
  dialog.onclose=()=>{mountRoot(null,dialog);dialog.remove()}
  document.body.append(dialog);mountRoot(reactElement(app,null),dialog);showDialog(dialog)
}
