import {createPanelStore,reactElement,nativeRef,mount as mountRoot} from './react-ui'
import {showDialog,closeDialog} from './dialog-motion'
import type {Translate} from './projects'
import type {Model} from './er-types'
import {review} from './model-review'
import {lintProject,type LintSeverity} from './schema-linter'
import {inspectReferences} from './reference-model'
import {designIndex,itemDescription,titles,type Tool} from './design-index'

type Finding={tool:Tool|'project',severity:LintSeverity,path:string,message:string,preview?:string,id?:string}

// Read the saved snapshot once. Dismissals are local to this inspection so that
// a later change to the same object cannot silently inherit a stale exception.
export function inspectDesign(data:unknown,t:Translate,signal:AbortSignal,locate?:(target:object)=>void){
  const findings:Finding[]=[],rows=designIndex(data,t)
  const er=new Map(rows.filter(r=>r.tool==='er').map(r=>[r.item.id,r]))
  const raw=data as {er?:{model?:Model},translater?:{tables?:Parameters<typeof inspectReferences>[0]}}
  const report=lintProject(data,{},t)
  const fixes=new Map(report.fixes.map(f=>[f.id,f]))
  for(const item of report.issues){
    const fix=item.fixId?fixes.get(item.fixId):undefined
    findings.push({...item,id:item.targetId,preview:fix?fix.before+' → '+fix.after:undefined})
  }
  for(const row of rows){
    const {tool,path,item}=row
    for(const message of row.issues)findings.push({tool,path,message,id:item.id,severity:'warning'})
    if(row.owner&&tool!=='ra'&&!itemDescription(row).trim())findings.push({tool,path,id:item.id,severity:'info',
      message:t('Missing description','Descrizione mancante','缺少字段说明'),
      preview:t('Add the business meaning in Dictionary','Aggiungi il significato nel dizionario','在数据字典补充业务含义')})
  }
  if(raw.translater?.tables)for(const d of inspectReferences(raw.translater.tables,t))
    findings.push({tool:'translater',path:d.table||d.code,message:d.message,severity:d.level==='err'?'error':'warning'})
  const model=raw.er?.model
  if(model&&Array.isArray(model.entities)&&Array.isArray(model.relationships)){
    const checks=review({...model,isas:model.isas??[]},t,{ignored:[],save:()=>{},apply:()=>{},editable:()=>false})
    for(const issue of checks.issues){
      const id=issue.target?.attrId||issue.target?.id
      findings.push({tool:'er',id,path:id?er.get(id)?.path||id:'ER',message:issue.msg,
        severity:issue.level==='err'?'error':issue.level==='warn'?'warning':'info'})
    }
  }
  const names={...titles,project:t('Project','Progetto','项目')}
  const levels={error:t('Error','Errore','错误'),warning:t('Warning','Avviso','警告'),info:t('Suggestion','Suggerimento','建议')}
  const title=t('Design Inspector','Controllo del progetto','设计检查器')
  const dialog=document.createElement('dialog')
  dialog.className='ws-dialog nk-design-inspector'
  dialog.setAttribute('aria-label',title)
  dialog.style.width='min(52rem,94vw)'
  const panelStore=createPanelStore()
  const query=panelStore.field(''),tool=panelStore.field(''),level=panelStore.field(''),hidden=panelStore.field(false),limit=panelStore.field(40)
  const ignored=panelStore.field(new Set<number>())
  const button=(label:string,onClick:()=>void)=>reactElement('button',{className:'btn btn--sm',type:'button',ref:nativeRef({events:{onClick}})},label)
  function filter(label:string,options:Record<string,string>,active:typeof tool){
    return reactElement('select',{'aria-label':label,ref:nativeRef({value:active.value,events:{onChange:(e:Event)=>{
      active.value=(e.target as HTMLSelectElement).value;limit.value=40
    }}})},[reactElement('option',{value:''},label),...Object.entries(options).map(([value,text])=>reactElement('option',{value},text))])
  }
  const search=t('Object or message','Oggetto o messaggio','对象或提示')
  const Panel=panelStore.view(()=>{
    const result=findings.map((item,i)=>({item,i})).filter(({item,i})=>
      hidden.value===ignored.value.has(i)&&(!tool.value||tool.value===item.tool)&&
      (!level.value||level.value===item.severity)&&(item.path+' '+item.message).toLowerCase().includes(query.value.toLowerCase()))
    return reactElement('section',{style:{display:'grid',gap:'12px',minWidth:0}},[
      reactElement('div',{className:'ws-row',style:{justifyContent:'space-between'}},[reactElement('h2',null,title),button(t('Close','Chiudi','关闭'),()=>closeDialog(dialog))]),
      reactElement('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,165px),1fr))',gap:'8px',alignItems:'center'}},[
        filter(t('All models','Tutti i modelli','所有模型'),names,tool),
        filter(t('Severity','Gravità','严重程度'),levels,level),
        reactElement('input',{type:'search',placeholder:search,'aria-label':search,ref:nativeRef({events:{onInput:(e:Event)=>{query.value=(e.target as HTMLInputElement).value;limit.value=40}}})}),
        button(hidden.value?t('Active','Attivi','待处理'):t('Ignored','Ignorati','已忽略')+' · '+ignored.value.size,()=>hidden.value=!hidden.value)
      ]),
      reactElement('output',null,String(result.length)+' / '+findings.length),
      ...result.slice(0,limit.value).map(({item,i})=>{
        const row=item.tool==='er'&&item.id?er.get(item.id):undefined
        return reactElement('article',{key:i,style:{borderTop:'1px solid var(--border)',paddingBlock:'12px',overflowWrap:'anywhere'}},[
          reactElement('strong',null,[reactElement('span',{style:{color:item.severity==='error'?'var(--danger)':item.severity==='info'?'var(--accent)':undefined}},levels[item.severity]),' · '+names[item.tool]+' · '+item.path]),
          reactElement('p',{style:{marginBlock:'6px 10px'}},item.message),
          item.preview?reactElement('p',null,item.preview):null,
          reactElement('div',{className:'ws-row'},[
            row&&locate?button(t('Locate','Trova','定位'),()=>{
              closeDialog(dialog)
              locate({kind:row.root.type||('participants' in row.root?'relationship':'entity'),id:row.root.id,attr:row.owner?row.item.id:undefined})
            }):null,
            button(hidden.value?t('Restore','Ripristina','恢复'):t('Ignore this run','Ignora per ora','本次忽略'),()=>{
              const next=new Set(ignored.value)
              if(hidden.value)next.delete(i)
              else next.add(i)
              ignored.value=next
            })
          ])
        ])
      }),
      limit.value<result.length?button(t('More','Altri','更多'),()=>limit.value+=40):null
    ])
  })
  function dispose(){signal.removeEventListener('abort',dispose);mountRoot(null,dialog);dialog.remove()}
  signal.addEventListener('abort',dispose,{once:true})
  dialog.onclose=dispose
  mountRoot(reactElement(Panel,null),dialog)
  document.body.append(dialog)
  showDialog(dialog)
}
