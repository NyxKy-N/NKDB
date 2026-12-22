const bytes=new WeakMap<object,number>()
function measure(target:HTMLElement,items:Summary[]){
  let index=0,total=2+Math.max(0,items.length-1)
  function step(){
    if(!target.parentElement)return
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
import {differences,type Change} from './history-diff'
import {Fragment,h,render,type VNode} from 'vue'
import type {Translate} from './projects'

type Summary={at:number,author?:string,label:string,manual?:boolean,recovery?:boolean}

export function historyView(body:HTMLElement, pid:string, versions:Summary[], t:Translate,pair:(a:number,b:number,graph:boolean,output:HTMLElement)=>void){
  const button=(command:string,label:string)=>h('button',{'data-do':command,type:'button'},label)
  const manual:VNode[]=[],automatic:VNode[]=[]
  versions.forEach(({label,at,author,manual:saved,recovery},index)=>{
    const target=recovery||(saved??label!=='Auto')?manual:automatic
    const action=(command:string,name:string)=>button(command+':'+index+':'+pid,name)
    target.push(h('section',{key:index,style:{'--nk-delay':'calc('+Math.min(target.length,6)*28+'ms * var(--nk-rate))'}},[
      h('b',label),h('small',(author||'')+' · '+new Date(at).toLocaleString()),
      h('div',{class:'ws-row'},[
        action('graph',t('ER changes','Modifiche ER','图形对比')),
        action('diff',t('Compare','Confronta','对比')),
        action('restore',t('Restore','Ripristina','恢复')),
        action('removeVersion',t('Delete locally','Elimina in locale','删除本地版本'))
      ]),
      h('div',{'data-diff':index})
    ]))
  })
  let a=versions.length-1,b=0
  const panel=(event:Event)=>(event.currentTarget as HTMLElement).closest('[data-version-pair]')!.querySelector<HTMLElement>('[data-pair-output]')!
  const picker=(first:boolean)=>h('select',{
    style:{maxWidth:'100%'},'aria-label':first?t('Before','Prima','之前'):t('After','Dopo','之后'),
    onChange:(e:Event)=>{
      const index=Number((e.target as HTMLSelectElement).value)
      if(first)a=index;else b=index
      render(null,panel(e))
    }
  },versions.map((v,i)=>h('option',{value:i,selected:i===(first?a:b)},new Date(v.at).toLocaleString()+' · '+v.label+' · '+(v.author||''))))
  const review=(event:Event,graph:boolean)=>{
    const output=panel(event)
    if(a===b){render(h('p',t('Choose two different versions','Scegli due versioni diverse','请选择两个不同版本')),output);return}
    pair(a,b,graph,output)
  }

  render(h(Fragment,[
    h('small',{class:'nk-history-meta'},[
      h('span',versions.length+' / 30'),
      h('span',[t('Export size','In esportazione','导出大小')+' ',h('span',{'data-bytes':''},'…')])
    ]),
    versions.length<2?null:h('details',{class:'ws-fold','data-version-pair':''},[
      h('summary',t('Compare two versions','Confronta due versioni','比较两个历史版本')),
      h('label',[t('Before','Prima','之前'),picker(true)]),
      h('label',[t('After','Dopo','之后'),picker(false)]),
      h('div',{class:'ws-row'},[
        h('button',{type:'button',onClick:(e:Event)=>review(e,false)},t('Fields','Campi','字段对比')),
        h('button',{type:'button',onClick:(e:Event)=>review(e,true)},t('Diagram','Diagramma','图形对比'))
      ]),
      h('div',{'data-pair-output':''})
    ]),
    h('strong',t('Manual saves','Salvataggi manuali','手动保存')),
    ...(manual.length?manual:[h('p',t('No saves yet','Nessun salvataggio','暂无手动版本'))]),
    ...(automatic.length?[
      h('details',{class:'ws-fold'},[h('summary',t('Automatic','Automatici','自动保存')),...automatic]),
      button('trimVersions:'+pid,t('Clear local autosaves','Cancella autosalvataggi locali','清理本地自动版本'))
    ]:[])
  ]),body)
  measure(body.querySelector<HTMLElement>('[data-bytes]')!,versions)
}

export function compareView(box:Element,saved:Record<string,unknown>,now:Record<string,unknown>,databaseChanged:boolean,t:Translate,heading?:string,jump?:(target:NonNullable<Change['target']>)=>void,restore?:(change:Change)=>void){
  const rows=differences(saved,now)
  const tools=new Map([['er','designER'],['translater','translatER'],['noer','noER'],['ra','designQT']])
  const toolName=(key:string)=>tools.get(key)??key
  const names:Record<Change['kind'],string>={
    add:t('Added','Aggiunto','新增'),remove:t('Removed','Rimosso','删除'),
    edit:t('Changed','Modificato','修改'),move:t('Reordered','Riordinato','顺序变化')
  }
  const reversibleCount=rows.filter(r=>!!r.trail).length
  let tool='',kind='',scope='',query='',page=0
  const pageSize=20
  const select=(title:string,value:string,values:string[],label:(s:string)=>string,set:(s:string)=>void)=>
    h('select',{'aria-label':title,value,onChange:(e:Event)=>{set((e.target as HTMLSelectElement).value);page=0;draw()}},[
      h('option',{value:''},title),...values.map(key=>h('option',{value:key},label(key)))
    ])
  const category=(row:Change)=>/^(view|layout)$/.test(row.tool)||/^(\/view|\/viewport)(\/|$)|\/(x|y|ox|oy|bendX|bendY|labelX|labelY|labelDir)$/.test(row.path)?'layout':'model'
  const draw=()=>{
    const filtered=rows.filter(row=>(!scope||category(row)===scope)&&(!tool||row.tool===tool)&&(!kind||row.kind===kind)&&
      (!query||[row.path,row.before,row.after].some(v=>v?.toLowerCase().includes(query))))
    const start=page*pageSize
    const visible=filtered.slice(start,start+pageSize)
    const previous=t('Previous','Precedente','上一页'),next=t('Next','Avanti','下一页')
    render(h(Fragment,[
      h('small',(heading??t('− Saved / + Current','− Salvato / + Attuale','− 历史版本 / + 当前项目'))+
        (restore&&reversibleCount?' · '+t('Selective restore available','Ripristino selettivo disponibile','可单项恢复')+': '+reversibleCount:'')),
      databaseChanged?h('strong',t('Database changed','Database modificato','数据库有变更')):null,
      rows.length?h('div',{class:'ws-row'},[
        select(t('All tools','Tutti gli strumenti','所有工具'),tool,[...new Set(rows.map(r=>r.tool))],toolName,v=>tool=v),
        select(t('Model and layout','Modello e layout','模型与布局'),scope,['model','layout'],k=>k==='model'?t('Model','Modello','模型'):t('Layout','Layout','布局'),v=>scope=v),
        select(t('All changes','Tutte le modifiche','所有变更'),kind,Object.keys(names),k=>names[k as Change['kind']],v=>kind=v),
        h('input',{type:'search',placeholder:t('Field, ID or value','Campo, ID o valore','字段、ID 或值'),
          'aria-label':t('Filter changes','Filtra modifiche','筛选变更'),onInput:(e:Event)=>{
            query=(e.target as HTMLInputElement).value.trim().toLowerCase()
            page=0;draw()
          }}),
        h('span',{'aria-live':'polite'},filtered.length+' / '+rows.length)
      ]):null,
      ...visible.map(row=>h('div',{'data-change':row.kind},[
        h('small',{style:{overflowWrap:'anywhere'}},toolName(row.tool)+' · '+names[row.kind]+' · '+row.path),
        restore&&row.trail?h('button',{
          type:'button','data-restore-value':'',
          title:t('Validates integrity and keeps a recovery snapshot before applying','Verifica integrità e salva punto di ripristino prima di applicare','恢复前自动校验引用完整性并保留恢复点'),
          onClick:()=>restore(row)
        },t('Restore this change','Ripristina modifica','恢复此项')):null,
        jump&&row.target?h('button',{type:'button','data-jump':'',onClick:()=>jump(row.target!)},t('Locate in designER','Trova in designER','在 designER 定位')):null,
        h('pre',[
          row.before===undefined?null:h('span',{style:{display:'block',textDecoration:'line-through'}},'− '+row.before),
          row.after===undefined?null:h('strong',{style:{display:'block'}},'+ '+row.after)
        ])
      ])),
      !visible.length?h('pre',rows.length?t('No matches','Nessun risultato','无匹配结果'):databaseChanged?'':t('No changes','Nessuna modifica','无变化')):null,
      filtered.length>pageSize?h('div',{class:'ws-row'},[
        h('button',{type:'button',disabled:page===0,onClick:()=>{page--;draw();box.scrollIntoView({block:'nearest'})}},previous),
        h('span',page+1+' / '+Math.ceil(filtered.length/pageSize)),
        h('button',{type:'button',disabled:start+pageSize>=filtered.length,onClick:()=>{page++;draw();box.scrollIntoView({block:'nearest'})}},next)
      ]):null
    ]),box)
  }
  draw()
  if(box instanceof HTMLElement)window.nkMotion?.enter(box,'panel')
}
