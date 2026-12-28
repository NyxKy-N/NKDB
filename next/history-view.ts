import {MAX_UNPINNED_VERSIONS,MAX_PINNED_MILESTONES} from './history-policy'
const bytes=new WeakMap<object,number>()
const pending=new WeakMap<HTMLElement,Summary[]>()
function measure(target:HTMLElement,items:Summary[]){
  pending.set(target,items)
  let index=0,total=2+Math.max(0,items.length-1)
  function step(){
    if(!target.parentElement||pending.get(target)!==items)return
    while(index<items.length){
      const version=items[index++]
      const cached=bytes.get(version)
      if(cached!==undefined){total+=cached;continue}
      const count=new Blob([JSON.stringify(version)]).size
      bytes.set(version,count);total+=count
      schedule()
      return
    }
    target.textContent=(total/1048576).toFixed(2)+' MiB'
  }
  function schedule(){
    const run=()=>{if(target.isConnected)step()}
    if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:250})
    else setTimeout(run,10)
  }
  schedule()
}
import {runCompute} from './compute-dispatch'
import {differences,type Change} from './history-diff'
import {Fragment,reactElement,ActionButton,nativeRef,mount as mountRoot,type UIElement} from './react-ui'
import type {Translate} from './projects'

declare const __EXAM__:boolean
type Summary={pinned?:boolean,milestone?:string,revisionId?:string,at:number,author?:string,label:string,manual?:boolean,recovery?:boolean}

const selections=new WeakMap<HTMLElement,[string,string]>()
const versionKey=(v:Summary)=>v.revisionId||JSON.stringify([v.at,v.label,v.author,v.recovery])

export function historyView(body:HTMLElement, pid:string, versions:Summary[], t:Translate,pair:(a:number,b:number,graph:boolean|'migration',output:HTMLElement)=>void){
  const button=(command:string,label:string)=>reactElement(ActionButton,{'data-do':command,type:'button'},label)
  const manual:UIElement[]=[],automatic:UIElement[]=[]
  const keys=versions.map(versionKey)
  const pins=versions.filter(v=>v.pinned).length
  const restored=versions.filter(v=>v.recovery).length
  const query=body.querySelector<HTMLInputElement>('[data-history-search]')?.value??''
  const category=body.querySelector<HTMLSelectElement>('[data-history-kind]')?.value??''
  function filter(){
    const term=body.querySelector<HTMLInputElement>('[data-history-search]')!.value.toLocaleLowerCase().trim()
    const kind=body.querySelector<HTMLSelectElement>('[data-history-kind]')!.value
    for(const node of body.querySelectorAll<HTMLElement>('[data-history-row]')){
      const v=versions[Number(node.dataset.historyRow)]
      const match=[v.label,v.author,v.milestone,new Date(v.at).toLocaleDateString()].join(' ').toLocaleLowerCase().includes(term)
      const type=v.recovery?'restore':(v.manual??v.label!=='Auto')?'manual':'auto'
      node.hidden=!match||!!kind&&!(kind==='pin'?v.pinned:type===kind)
      if(!node.hidden&&(term||kind)&&node.parentElement?.matches('details'))(node.parentElement as HTMLDetailsElement).open=true
    }
  }
  // Older archives can contain two checkpoints from the same millisecond.
  const duplicates=new Set(keys.filter((key,i)=>keys.indexOf(key)!==i))
  versions.forEach((v,i)=>{if(duplicates.has(keys[i]))keys[i]+=JSON.stringify(v)})
  versions.forEach(({label,at,author,manual:saved,recovery},index)=>{
    const target=recovery||(saved??label!=='Auto')?manual:automatic
    const action=(command:string,name:string)=>button(command+':'+index+':'+pid,name)
    target.push(reactElement('section',{'data-history-row':index,key:keys[index],style:{'--nk-delay':'calc('+Math.min(target.length,6)*28+'ms * var(--nk-rate))'}},[
      reactElement('b',null,(versions[index].pinned?'★ ':'')+label+(versions[index].milestone?' · '+versions[index].milestone:'')),reactElement('small',null,(author||'')+' · '+new Date(at).toLocaleString()),
      reactElement('div',{className:'ws-row'},[
        action('graph',t('ER changes','Modifiche ER','图形对比')),
        action('diff',t('Compare','Confronta','对比')),
        !__EXAM__?action('branchFrom',versions[index].pinned?t('Create branch','Crea ramo','创建分支'):
          t('Pin and branch','Fissa e crea ramo','置顶并创建分支')):null,
        action('versionExport',t('Export version','Esporta versione','导出版本')),
        action('versionCopy',t('Restore as copy','Ripristina come copia','恢复为副本')),
        action('restore',t('Restore','Ripristina','恢复')),
        action('removeVersion',t('Delete locally','Elimina in locale','删除本地版本'))
      ]),
      reactElement('div',{'data-diff':index})
    ]))
  })
  const saved=selections.get(body)
  let a=saved?keys.indexOf(saved[0]):-1,b=saved?keys.indexOf(saved[1]):-1
  if(a<0||b<0){
    const stale=body.querySelector<HTMLElement>('[data-pair-output]')
    if(stale)cancelComparison(stale)
    a=versions.length-1;b=0
  }
  const remember=()=>selections.set(body,[keys[a],keys[b]])
  if(versions.length>1)remember()
  else selections.delete(body)
  const panel=(event:Event)=>(event.currentTarget as HTMLElement).closest('[data-version-pair]')!.querySelector<HTMLElement>('[data-pair-output]')!
  const picker=(first:boolean)=>reactElement('select',{
    style:{maxWidth:'100%'},'aria-label':first?t('Before','Prima','之前'):t('After','Dopo','之后'),ref:nativeRef({events:{
    onChange:(e:Event)=>{
      const index=Number((e.target as HTMLSelectElement).value)
      if(first)a=index;else b=index
      remember()
      cancelComparison(panel(e))
    }}})
  },versions.map((v,i)=>reactElement('option',{key:keys[i],value:i,selected:i===(first?a:b)},new Date(v.at).toLocaleString()+' · '+v.label+' · '+(v.author||''))))
  const review=(event:Event,graph:boolean|'migration')=>{
    const output=panel(event)
    if(a===b){mountRoot(reactElement('p',null,t('Choose two different versions','Scegli due versioni diverse','请选择两个不同版本')),output);return}
    pair(a,b,graph,output)
  }

  mountRoot(reactElement(Fragment,null,[
    reactElement('small',{className:'nk-history-meta'},[
      reactElement('span',null,t('Regular','Ordinarie','普通')+' '+(versions.length-pins)+' / '+MAX_UNPINNED_VERSIONS),
      reactElement('span',null,t('Pinned','Fissate','置顶')+' '+pins+' / '+MAX_PINNED_MILESTONES),
      reactElement('span',null,t('Manual','Manuali','手动')+' '+(manual.length-restored)+' · '+t('Auto','Auto','自动')+' '+automatic.length+' · '+t('Recovery','Ripristino','恢复')+' '+restored),
      reactElement('span',null,[t('Export size','In esportazione','导出大小')+' ',reactElement('span',{'data-bytes':''},'…')])
    ]),
    versions.length<2?null:reactElement('div',{className:'ws-row nk-history-filter'},[
      reactElement('input',{type:'search','data-history-search':'',
        'aria-label':t('Search history','Cerca nella cronologia','搜索历史'),
        placeholder:t('Title, author, date','Titolo, autore, data','标题、作者、日期'),ref:nativeRef({value:query,events:{onInput:filter}})}),
      reactElement('select',{'data-history-kind':'','aria-label':t('Version type','Tipo versione','版本类型'),ref:nativeRef({events:{onChange:filter}})},[
        ['',t('All','Tutte','全部')],['pin',t('Pinned','Fissate','置顶')],['manual',t('Manual','Manuali','手动')],['auto',t('Automatic','Automatiche','自动')],['restore',t('Recovery','Ripristino','恢复')]
      ].map(([value,label])=>reactElement('option',{value,selected:value===category},label)))
    ]),
    versions.length<2?null:reactElement('details',{className:'ws-fold','data-version-pair':''},[
      reactElement('summary',null,t('Compare two versions','Confronta due versioni','比较两个历史版本')),
      reactElement('label',null,[t('Before','Prima','之前'),picker(true)]),
      reactElement('label',null,[t('After','Dopo','之后'),picker(false)]),
      reactElement('div',{className:'ws-row'},[
        reactElement('button',{type:'button',ref:nativeRef({events:{onClick:(e:Event)=>review(e,false)}})},t('Fields','Campi','字段对比')),
        reactElement('button',{type:'button',ref:nativeRef({events:{onClick:(e:Event)=>review(e,true)}})},t('Diagram','Diagramma','图形对比')),
        __EXAM__?null:reactElement('button',{type:'button',ref:nativeRef({events:{onClick:(e:Event)=>review(e,'migration')}})},t('Migration preview','Anteprima migrazione','迁移预览'))
      ]),
      reactElement('div',{'data-pair-output':''})
    ]),
    reactElement('strong',null,t('Manual saves','Salvataggi manuali','手动保存')),
    ...(manual.length?manual:[reactElement('p',null,t('No saves yet','Nessun salvataggio','暂无手动版本'))]),
    ...(automatic.length?[
      reactElement('details',{className:'ws-fold'},[reactElement('summary',null,t('Automatic','Automatici','自动保存')),...automatic]),
      button('trimVersions:'+pid,t('Clear local autosaves','Cancella autosalvataggi locali','清理本地自动版本'))
    ]:[])
  ]),body)
  if(versions.length>=2)filter()
  measure(body.querySelector<HTMLElement>('[data-bytes]')!,versions)
}

const comparisonJobs=new WeakMap<Element,AbortController>()
export function cancelComparison(box:Element){
  comparisonJobs.get(box)?.abort()
  comparisonJobs.delete(box)
  mountRoot(null,box)
}
function largeModel(data:Record<string,unknown>){
  let remaining=600
  const visit=(value:unknown,depth:number):boolean=>{
    if(!value||typeof value!=='object'||depth>48)return false
    if(--remaining<=0)return true
    if(Array.isArray(value))return value.length>=remaining||value.some(child=>visit(child,depth+1))
    return Object.values(value).some(child=>visit(child,depth+1))
  }
  return visit(data,0)
}

export function compareView(box:Element,saved:Record<string,unknown>,now:Record<string,unknown>,databaseChanged:boolean,t:Translate,heading?:string,jump?:(target:NonNullable<Change['target']>)=>void,restore?:(change:Change,others?:Change[])=>void){
  comparisonJobs.get(box)?.abort()
  const job=new AbortController()
  comparisonJobs.set(box,job)
  if(largeModel(saved)||largeModel(now)){
    mountRoot(reactElement('small',{role:'status'},t('Comparing…','Confronto…','正在比较…')),box)
    const active=()=>!job.signal.aborted&&box.isConnected&&box.childElementCount>0
    void runCompute<Change[]>('history-diff',{saved,current:now},{noCache:true,signal:job.signal})
      .then(rows=>{if(active())show(rows)},()=>{if(active())mountRoot(reactElement('p',{role:'alert'},t('Comparison failed. Retry.','Confronto fallito. Riprova.','比较失败，请重试。')),box)})
  }else show(differences(saved,now))
  function show(rows:Change[]){
  const tools=new Map([['er','designER'],['translater','translatER'],['noer','noER'],['ra','designQT']])
  const toolName=(key:string)=>tools.get(key)??key
  const names:Record<Change['kind'],string>={
    add:t('Added','Aggiunto','新增'),remove:t('Removed','Rimosso','删除'),
    edit:t('Changed','Modificato','修改'),move:t('Reordered','Riordinato','顺序变化')
  }
  const picked=new Set<Change>()
  const reversibleCount=rows.filter(r=>!!r.trail).length
  let tool='',kind='',scope='',query='',page=0
  const pageSize=20
  const select=(title:string,value:string,values:string[],label:(s:string)=>string,set:(s:string)=>void)=>
    reactElement('select',{'aria-label':title,ref:nativeRef({value,events:{onChange:(e:Event)=>{set((e.target as HTMLSelectElement).value);page=0;draw()}}})},[
      reactElement('option',{value:''},title),...values.map(key=>reactElement('option',{value:key},label(key)))
    ])
  const category=(row:Change)=>/^(view|layout)$/.test(row.tool)||/^(\/view|\/viewport)(\/|$)|\/(x|y|ox|oy|bendX|bendY|labelX|labelY|labelDir)$/.test(row.path)?'layout':'model'
  const draw=()=>{
    const filtered=rows.filter(row=>(!scope||category(row)===scope)&&(!tool||row.tool===tool)&&(!kind||row.kind===kind)&&
      (!query||[row.path,row.before,row.after].some(v=>v?.toLowerCase().includes(query))))
    const start=page*pageSize
    const visible=filtered.slice(start,start+pageSize)
    const previous=t('Previous','Precedente','上一页'),next=t('Next','Avanti','下一页')
    mountRoot(reactElement(Fragment,null,[
      reactElement('small',null,(heading??t('− Saved / + Current','− Salvato / + Attuale','− 历史版本 / + 当前项目'))+
        (restore&&reversibleCount?' · '+t('Selective restore available','Ripristino selettivo disponibile','可单项恢复')+': '+reversibleCount:'')),
      databaseChanged?reactElement('strong',null,t('Database changed','Database modificato','数据库有变更')):null,
      rows.length?reactElement('div',{className:'ws-row'},[
        select(t('All tools','Tutti gli strumenti','所有工具'),tool,[...new Set(rows.map(r=>r.tool))],toolName,v=>tool=v),
        select(t('Model and layout','Modello e layout','模型与布局'),scope,['model','layout'],k=>k==='model'?t('Model','Modello','模型'):t('Layout','Layout','布局'),v=>scope=v),
        select(t('All changes','Tutte le modifiche','所有变更'),kind,Object.keys(names),k=>names[k as Change['kind']],v=>kind=v),
        reactElement('input',{type:'search',placeholder:t('Field, ID or value','Campo, ID o valore','字段、ID 或值'),
          'aria-label':t('Filter changes','Filtra modifiche','筛选变更'),ref:nativeRef({events:{onInput:(e:Event)=>{
            query=(e.target as HTMLInputElement).value.trim().toLowerCase()
            page=0;draw()
          }}})}),
        reactElement('span',{'aria-live':'polite'},filtered.length+' / '+rows.length)
      ]):null,
      restore&&picked.size?reactElement('div',{className:'ws-row'},[
        reactElement('button',{type:'button','data-restore-selection':'',onClick:()=>{
          const [first,...rest]=rows.filter(row=>picked.has(row))
          if(first)restore(first,rest)
        }},t('Restore selected','Ripristina selezione','恢复选中变更')+' · '+picked.size),
        reactElement('button',{type:'button',onClick:()=>{picked.clear();draw()}},t('Clear selection','Deseleziona','清空选择'))
      ]):null,
      ...visible.map(row=>reactElement('div',{'data-change':row.kind},[
        reactElement('label',{style:{display:'flex',gap:'8px',alignItems:'center',minWidth:0}},[
        restore&&row.trail&&reversibleCount>1?reactElement('input',{type:'checkbox','data-pick-change':'',style:{flex:'0 0 20px'},
          'aria-label':t('Select','Seleziona','选择')+' · '+toolName(row.tool)+' · '+row.path,ref:nativeRef({checked:picked.has(row),events:{
          onChange:(event:Event)=>{
            if((event.target as HTMLInputElement).checked)picked.add(row)
            else picked.delete(row)
            draw()
          }}})}):null,
        reactElement('small',{style:{overflowWrap:'anywhere',minWidth:0}},toolName(row.tool)+' · '+names[row.kind]+' · '+row.path)
        ]),
        restore&&row.trail?reactElement('button',{
          type:'button','data-restore-value':'',
          title:t('Validates integrity and keeps a recovery snapshot before applying','Verifica integrità e salva punto di ripristino prima di applicare','恢复前自动校验引用完整性并保留恢复点'),
          onClick:()=>restore(row)
        },t('Restore this change','Ripristina modifica','恢复此项')):null,
        jump&&row.target?reactElement('button',{type:'button','data-jump':'',onClick:()=>jump(row.target!)},t('Locate in designER','Trova in designER','在 designER 定位')):null,
        reactElement('pre',null,[
          row.before===undefined?null:reactElement('span',{style:{display:'block',textDecoration:'line-through'}},'− '+row.before),
          row.after===undefined?null:reactElement('strong',{style:{display:'block'}},'+ '+row.after)
        ])
      ])),
      !visible.length?reactElement('pre',null,rows.length?t('No matches','Nessun risultato','无匹配结果'):databaseChanged?'':t('No changes','Nessuna modifica','无变化')):null,
      filtered.length>pageSize?reactElement('div',{className:'ws-row'},[
        reactElement('button',{type:'button',disabled:page===0,onClick:()=>{page--;draw();box.scrollIntoView({block:'nearest'})}},previous),
        reactElement('span',null,page+1+' / '+Math.ceil(filtered.length/pageSize)),
        reactElement('button',{type:'button',disabled:start+pageSize>=filtered.length,onClick:()=>{page++;draw();box.scrollIntoView({block:'nearest'})}},next)
      ]):null
    ]),box)
  }
  draw()
  if(box instanceof HTMLElement)window.nkMotion?.enter(box,'panel')
  }
}
