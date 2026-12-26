import {mappingPanel} from './mapping-panel'
import {domainEditor} from './domains'
import {h,render,ref,defineComponent} from 'vue'
import {showDialog,closeDialog} from './dialog-motion'
import {
  applyDictionaryImport,
  canRenameRow,
  dataType,
  designIndex,
  itemDescription,
  previewDictionaryImport,
  renameFields,
  renameImpact,
  setItemDescription,
  titles,
  type RenameImpactItem,
  type Row,
  type Tool
} from './design-index'
import {
  applyBatchReplace,
  previewBatchReplace,
  type RefactorScope,
  type RefactorTool
} from './batch-refactor'
import {
  applyLintFixes,
  defaultLintConfig,
  lintProject,
  normalizeLintConfig,
  type LintConfig,
  type NamingStyle,
  type PluralityRule
} from './schema-linter'
import {
  createSubdiagram,
  deleteSubdiagram,
  filterErBySubdiagram,
  filterNoerBySubdiagram,
  listSubdiagrams,
  suggestBoundedContexts,
  type ErModelWithSubdiagrams,
  type NoerModelWithSubdiagrams,
  type SubdiagramFilterMode
} from './subdiagrams'
import type {Translate} from './projects'

type ProjectShape={
  er?:{model?:ErModelWithSubdiagrams}
  noer?:{model?:NoerModelWithSubdiagrams}
  lintConfig?:Partial<LintConfig>
}

export function dictionary<T>(original:T,t:Translate,signal:AbortSignal,commit:(data:T)=>Promise<void>,
  locate?:(target:{kind:string,id:string,attr?:string})=>void){
  const dialog=document.createElement('dialog')
  dialog.className='ws-dialog'
  dialog.style.width='min(52rem,94vw)'
  const title=t('Dictionary & checks','Dizionario e controlli','数据字典与检查')
  dialog.setAttribute('aria-label',title)
  const rows=designIndex(original,t)
  type Entry=Row
  type Tab='links'|'dict'|'refactor'|'linter'|'subdiagrams'

  const tab=ref<Tab>('dict')
  const query=ref(''),errors=ref(false),page=ref(0),editing=ref(-1),name=ref(''),busy=ref(false),error=ref(''),selTick=ref(0)
  const selected=new Set<Entry>()
  const canEdit=(r:Entry)=>canRenameRow(r)
  let linked:Entry[]=[]

  // Inline description editing state (single row at a time)
  const noteRowIdx=ref(-1)
  const noteDraft=ref('')

  // CSV / TSV import state
  const importingCsv=ref(false)
  const csvText=ref('')

  // Batch Find & Replace state
  const findPattern=ref('')
  const replaceText=ref('')
  const useRegex=ref(false)
  const caseSensitive=ref(false)
  const findScope=ref<RefactorScope>('all')
  const findTools=ref<Record<RefactorTool,boolean>>({er:true,translater:true,noer:true,ra:true})

  // Schema Linter state (initialized from project metadata)
  const proj=original as ProjectShape
  const lintCfg=ref<LintConfig>(normalizeLintConfig(proj.lintConfig??defaultLintConfig()))

  // Sub-diagrams staged draft state (committed in one clean save)
  const subDraft=ref<ProjectShape>(structuredClone(proj))
  const subDirty=ref(false)
  const subKind=ref<'er'|'noer'>(proj.er?.model?'er':'noer')
  const subMode=ref<SubdiagramFilterMode>('connected')
  const activeSubId=ref('')
  const newSubName=ref('')
  const newSubDesc=ref('')
  const newSubNodes=ref<string[]>([])
  const showSuggestions=ref(false)
  let subUidSeq=0
  const subUid=(p:string)=>p+'_'+Date.now().toString(36)+'_'+(++subUidSeq)

  async function saveAndClose(nextData:T){
    if(signal.aborted||busy.value)return
    busy.value=true
    error.value=''
    try{
      await commit(nextData)
      if(dialog.open)closeDialog(dialog)
    }catch{
      error.value=t('Not saved. Reopen the project and check for conflicts.','Non salvato. Riapri il progetto e verifica i conflitti.','未保存，请重新打开项目并检查冲突。')
    }finally{busy.value=false}
  }

  let renderLinks:ReturnType<typeof mappingPanel>|undefined
  function begin(r:Entry,other?:Entry){
    editing.value=rows.indexOf(r)
    name.value=r.item.name
    error.value=''
    noteRowIdx.value=-1
    selected.clear()
    selected.add(r)
    if(other)selected.add(other)
    linked=rows.filter(v=>v===r||canEdit(v)&&(v.links.includes(r)||r.links.includes(v)))
    selTick.value++
  }

  async function apply(){
    if(signal.aborted||busy.value)return
    const copy=structuredClone(original)
    const preview=designIndex(copy,t)
    if(!renameFields(preview,new Set(preview.filter((_,i)=>selected.has(rows[i]))),name.value)){
      error.value=t('Check the name, selection and duplicate IDs.','Controlla nome, selezione e ID duplicati.','请检查名称、选择范围和重复 ID。')
      return
    }
    await saveAndClose(copy)
  }

  async function saveInlineNote(rowIndex:number){
    const copy=structuredClone(original)
    const preview=designIndex(copy,t)
    const target=preview[rowIndex]
    if(!target||!setItemDescription(target,noteDraft.value)){
      error.value=t('Description cannot be edited on this item.','Descrizione non modificabile per questo elemento.','此对象不支持编辑说明。')
      return
    }
    await saveAndClose(copy)
  }

  async function applyCsv(){
    const result=applyDictionaryImport(original,csvText.value,t)
    if(result.preview.error||!result.applied){
      error.value=result.preview.error||t('No valid dictionary changes to apply.','Nessuna modifica valida da applicare.','没有可应用的有效字典变更。')
      return
    }
    await saveAndClose(result.data)
  }

  async function applyRefactor(){
    const tools=(Object.keys(findTools.value) as RefactorTool[]).filter(k=>findTools.value[k])
    const preview=previewBatchReplace(original,{
      pattern:findPattern.value,
      regex:useRegex.value,
      caseSensitive:caseSensitive.value,
      tools,
      scope:findScope.value
    },replaceText.value,t)
    if(preview.error||!preview.validCount){
      error.value=preview.error||t('No valid replacements to apply.','Nessuna sostituzione valida da applicare.','没有可应用的有效替换。')
      return
    }
    const validMatches=preview.diffs.filter(d=>d.valid).map(d=>d.match)
    const res=applyBatchReplace(original,validMatches,replaceText.value,t)
    if(!res.applied.length){
      error.value=t('No valid replacements applied.','Nessuna sostituzione applicata.','未应用任何替换。')
      return
    }
    await saveAndClose(res.data)
  }

  async function saveLintConfig(){
    const copy=structuredClone(original) as T&ProjectShape
    copy.lintConfig=normalizeLintConfig(lintCfg.value)
    await saveAndClose(copy)
  }

  async function applySafeLintFixes(){
    const report=lintProject(original,lintCfg.value,t)
    const safeFixes=report.fixes.filter(f=>f.safe)
    if(!safeFixes.length)return
    const res=applyLintFixes(original,safeFixes,t)
    ;(res.data as ProjectShape).lintConfig=normalizeLintConfig(lintCfg.value)
    if(!res.applied.length){
      error.value=t('No safe fixes could be applied without collisions.','Nessuna correzione sicura applicabile senza conflitti.','存在冲突，未应用自动修复。')
      return
    }
    await saveAndClose(res.data)
  }

  async function saveSubdiagrams(){
    await saveAndClose(subDraft.value as unknown as T)
  }

  const action=(text:string,fn:()=>void,disabled=false,primary=false)=>h('button',{
    type:'button',
    class:primary?'btn btn--primary':'btn',
    disabled:disabled||busy.value,
    onClick:fn
  },text)
  const rename=t('Rename','Rinomina','重命名')
  const renameObj=t('Rename object','Rinomina oggetto','重命名对象')
  const domains=ref(false),alpha=ref(false)
  const editor=proj.er?.model?defineComponent({setup:()=>{
    const form=domainEditor(original,t,async data=>{
      await commit(data)
      if(dialog.open)closeDialog(dialog)
    },()=>domains.value=false)
    return ()=>h(form)
  }}):null

  function download(result:Entry[],csv:boolean){
    const header=[t('Tool','Strumento','工具'),t('Field','Campo','字段'),t('Type','Tipo','类型'),t('Description','Descrizione','说明'),t('Source','Origine','来源'),t('Issues','Problemi','问题')]
    const cells=[header,...result.map(r=>[titles[r.tool],r.path,dataType(r.item),itemDescription(r),r.links.map(v=>v.path).join(', '),r.issues.join(', ')])]
    const quote=(s:string)=>'"'+(/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
    const md=(s:string)=>s.replace(/[\r\n]+/g,' ').replaceAll('<','&lt;').replaceAll('|','&#124;')
    if(!csv)cells.splice(1,0,header.map(()=>'---'))
    const text=cells.map(row=>csv?row.map(quote).join(','):'| '+row.map(md).join(' | ')+' |').join('\r\n')
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([csv?'\uFEFF':'',text],{type:csv?'text/csv':'text/markdown'}))
    link.download='NKDB-dictionary.'+(csv?'csv':'md')
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }

  const toolTitle=(k:RenameImpactItem['tool'])=>Object.hasOwn(titles,k)?titles[k as Tool]:k==='report'?t('Report','Relazione','作业报告'):k.toUpperCase()
  const impactGroup=(heading:string,items:RenameImpactItem[],tone:'ok'|'warn'|'err'|'info')=>{
    if(!items.length)return null
    const border=tone==='err'?'var(--danger)':tone==='warn'?'var(--warn,#c97a16)':tone==='ok'?'var(--accent)':'var(--border)'
    return h('div',{style:{borderInlineStart:'3px solid '+border,paddingInlineStart:'10px',marginBlock:'6px',display:'grid',gap:'4px'}},[
      h('strong',{style:{fontSize:'12px'}},heading+' ('+items.length+')'),
      ...items.slice(0,12).map(it=>h('small',{style:{overflowWrap:'anywhere'}},toolTitle(it.tool)+' · '+it.path+' — '+it.detail)),
      items.length>12?h('small','… +'+(items.length-12)):null
    ])
  }

  const renderRefactorTab=()=>{
    const activeToolList=(Object.keys(findTools.value) as RefactorTool[]).filter(k=>findTools.value[k])
    const preview=findPattern.value?previewBatchReplace(original,{
      pattern:findPattern.value,
      regex:useRegex.value,
      caseSensitive:caseSensitive.value,
      tools:activeToolList,
      scope:findScope.value
    },replaceText.value,t):null
    return h('div',{style:{display:'grid',gap:'10px'}},[
      h('div',{style:{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'8px'}},[
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('Find','Trova','查找'),
          h('input',{value:findPattern.value,placeholder:t('Pattern or regex','Pattern o regex','文本或正则表达式'),onInput:(e:Event)=>{findPattern.value=(e.target as HTMLInputElement).value;error.value=''}})
        ]),
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('Replace with','Sostituisci con','替换为'),
          h('input',{value:replaceText.value,placeholder:t('Replacement text','Testo sostitutivo','替换内容'),onInput:(e:Event)=>{replaceText.value=(e.target as HTMLInputElement).value;error.value=''}})
        ])
      ]),
      h('div',{class:'ws-row',style:{flexWrap:'wrap'}},[
        h('label',{class:'ws-row'},[h('input',{type:'checkbox',checked:useRegex.value,onChange:(e:Event)=>useRegex.value=(e.target as HTMLInputElement).checked}),'Regex']),
        h('label',{class:'ws-row'},[h('input',{type:'checkbox',checked:caseSensitive.value,onChange:(e:Event)=>caseSensitive.value=(e.target as HTMLInputElement).checked}),t('Case sensitive','Maiuscole/minuscole','区分大小写')]),
        h('label',{class:'ws-row'},[
          t('Scope','Ambito','范围'),
          h('select',{value:findScope.value,onChange:(e:Event)=>findScope.value=(e.target as HTMLSelectElement).value as RefactorScope},[
            h('option',{value:'all'},t('All','Tutto','全部')),
            h('option',{value:'names'},t('Names','Nomi','名称')),
            h('option',{value:'types'},t('Types','Tipi','类型')),
            h('option',{value:'descriptions'},t('Descriptions','Descrizioni','说明'))
          ])
        ]),
        ...(['er','translater','noer','ra'] as RefactorTool[]).map(tk=>
          h('label',{class:'ws-row'},[
            h('input',{type:'checkbox',checked:findTools.value[tk],onChange:(e:Event)=>findTools.value={...findTools.value,[tk]:(e.target as HTMLInputElement).checked}}),
            titles[tk]
          ])
        )
      ]),
      preview?.error?h('p',{role:'alert',style:{color:'var(--danger)'}},preview.error):null,
      preview&&!preview.error?h('div',{style:{display:'grid',gap:'6px'}},[
        h('small',t('Valid changes','Modifiche valide','有效变更')+': '+preview.validCount+' · '+t('Blocked','Bloccate','已阻止')+': '+preview.blockedCount),
        h('div',{style:{maxHeight:'38vh',overflow:'auto',border:'1px solid var(--border)',borderRadius:'10px',padding:'8px',display:'grid',gap:'6px'}},
          preview.diffs.length?preview.diffs.slice(0,80).map(d=>h('div',{class:'store-item',style:{borderInlineStart:d.valid?'3px solid var(--accent)':'3px solid var(--danger)',paddingInlineStart:'8px'}},[
            h('div',{style:{overflowWrap:'anywhere',minWidth:0}},[
              h('small',titles[d.match.tool]+' · '+d.match.field+' · '+d.match.path),
              h('div',d.before+' → '+d.after),
              !d.valid?h('small',{style:{color:'var(--danger)'}},'⚠ '+(d.collision||d.invalidReason||'')):null
            ])
          ])):[h('small',t('No matching changes.','Nessuna modifica corrispondente.','未找到匹配的变更。'))]
        )
      ]):null,
      h('p',{role:'alert',style:{color:'var(--danger)'}},error.value),
      h('div',{class:'ws-row',style:{justifyContent:'flex-end'}},[
        action(t('Apply valid changes','Applica modifiche valide','应用有效变更'),applyRefactor,!preview?.validCount,true)
      ])
    ])
  }

  const renderLinterTab=()=>{
    const cfg=lintCfg.value
    const report=lintProject(original,cfg,t)
    const safeFixes=report.fixes.filter(f=>f.safe)
    const styleOptions:NamingStyle[]=['any','snake_case','UPPER_SNAKE_CASE','camelCase','PascalCase']
    const pluralityOptions:PluralityRule[]=['any','plural','singular']
    const updateCfg=(patch:Partial<LintConfig>)=>{lintCfg.value=normalizeLintConfig({...cfg,...patch});error.value=''}
    return h('div',{style:{display:'grid',gap:'10px'}},[
      h('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:'8px'}},[
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('Naming style','Stile nomi','命名风格'),
          h('select',{value:cfg.namingStyle,onChange:(e:Event)=>updateCfg({namingStyle:(e.target as HTMLSelectElement).value as NamingStyle})},
            styleOptions.map(s=>h('option',{value:s},s)))
        ]),
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('Table names','Nomi tabelle','表名规范'),
          h('select',{value:cfg.tableNamingStyle??'',onChange:(e:Event)=>updateCfg({tableNamingStyle:((e.target as HTMLSelectElement).value||undefined) as NamingStyle|undefined})},
            [h('option',{value:''},t('Inherit','Eredita','沿用全局')), ...styleOptions.map(s=>h('option',{value:s},s))])
        ]),
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('Field names','Nomi campi','字段规范'),
          h('select',{value:cfg.columnNamingStyle??'',onChange:(e:Event)=>updateCfg({columnNamingStyle:((e.target as HTMLSelectElement).value||undefined) as NamingStyle|undefined})},
            [h('option',{value:''},t('Inherit','Eredita','沿用全局')), ...styleOptions.map(s=>h('option',{value:s},s))])
        ]),
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('Table plurality','Pluralità tabelle','表名/实体名复数'),
          h('select',{value:cfg.tablePlurality,onChange:(e:Event)=>updateCfg({tablePlurality:(e.target as HTMLSelectElement).value as PluralityRule})},
            pluralityOptions.map(s=>h('option',{value:s},s)))
        ]),
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('FK template','Modello FK','外键命名模板'),
          h('input',{value:cfg.fkNamingTemplate,placeholder:'fk_{table}_{col}',onInput:(e:Event)=>updateCfg({fkNamingTemplate:(e.target as HTMLInputElement).value})})
        ]),
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('Index template','Modello indice','索引命名模板'),
          h('input',{value:cfg.indexNamingTemplate,placeholder:'idx_{table}_{cols}',onInput:(e:Event)=>updateCfg({indexNamingTemplate:(e.target as HTMLInputElement).value})})
        ]),
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('Min comment %','Commenti min %','最低注释率 %'),
          h('input',{type:'number',min:0,max:100,value:cfg.minCommentCoverage,onInput:(e:Event)=>updateCfg({minCommentCoverage:Number((e.target as HTMLInputElement).value)})})
        ]),
        h('label',{style:{display:'grid',gap:'4px'}},[
          t('Max noER depth','Profondità max noER','noER 最大嵌套深度'),
          h('input',{type:'number',min:1,max:32,value:cfg.maxNestingDepth,onInput:(e:Event)=>updateCfg({maxNestingDepth:Number((e.target as HTMLInputElement).value)})})
        ])
      ]),
      h('div',{class:'ws-row',style:{flexWrap:'wrap'}},[
        h('label',{class:'ws-row'},[h('input',{type:'checkbox',checked:cfg.requirePrimaryKey,onChange:(e:Event)=>updateCfg({requirePrimaryKey:(e.target as HTMLInputElement).checked})}),t('Require PK','Richiedi PK','要求主键')]),
        h('label',{class:'ws-row'},[h('input',{type:'checkbox',checked:cfg.requireFkIndex,onChange:(e:Event)=>updateCfg({requireFkIndex:(e.target as HTMLInputElement).checked})}),t('Index FKs','Indicizza FK','外键需建索引')]),
        h('label',{class:'ws-row'},[h('input',{type:'checkbox',checked:cfg.requireNoerId,onChange:(e:Event)=>updateCfg({requireNoerId:(e.target as HTMLInputElement).checked})}),t('Require noER _id','Richiedi _id noER','要求 noER _id')]),
        h('label',{class:'ws-row'},[h('input',{type:'checkbox',checked:cfg.checkReservedWords,onChange:(e:Event)=>updateCfg({checkReservedWords:(e.target as HTMLInputElement).checked})}),t('Reserved words','Parole riservate','SQL 保留字')])
      ]),
      h('div',{class:'ws-row',style:{justifyContent:'space-between',flexWrap:'wrap'}},[
        h('small',
          t('Errors','Errori','错误')+': '+report.stats.errors+' · '+
          t('Warnings','Avvisi','警告')+': '+report.stats.warnings+' · '+
          t('Info','Info','提示')+': '+report.stats.infos+' · '+
          t('Comment coverage','Copertura commenti','注释覆盖率')+': '+report.stats.commentCoverage+'%'),
        h('div',{class:'ws-row'},[
          action(t('Save config','Salva configurazione','保存规则'),saveLintConfig),
          action(t('Apply safe fixes','Applica correzioni sicure','应用安全修复')+' ('+safeFixes.length+')',applySafeLintFixes,!safeFixes.length,true)
        ])
      ]),
      h('div',{style:{maxHeight:'36vh',overflow:'auto',border:'1px solid var(--border)',borderRadius:'10px',padding:'8px',display:'grid',gap:'6px'}},
        report.issues.length?report.issues.slice(0,100).map(iss=>h('div',{class:'store-item',style:{
          borderInlineStart:'3px solid '+(iss.severity==='error'?'var(--danger)':iss.severity==='warning'?'var(--warn,#c97a16)':'var(--border)'),
          paddingInlineStart:'8px'
        }},[
          h('div',{style:{overflowWrap:'anywhere',minWidth:0}},[
            h('small',(iss.tool==='project'?t('Project','Progetto','项目'):titles[iss.tool])+' · '+iss.rule+' · '+iss.severity.toUpperCase()),
            h('div',iss.path+' — '+iss.message)
          ])
        ])):[h('small',t('No lint issues found.','Nessun problema rilevato.','未发现模式规范问题。'))]
      ),
      h('p',{role:'alert',style:{color:'var(--danger)'}},error.value)
    ])
  }

  const renderSubdiagramsTab=()=>{
    const hasEr=!!subDraft.value.er?.model
    const hasNoer=!!subDraft.value.noer?.model
    if(subKind.value==='er'&&!hasEr&&hasNoer)subKind.value='noer'
    const erModel=subDraft.value.er?.model
    const noerModel=subDraft.value.noer?.model
    const currentModel=subKind.value==='er'?erModel:noerModel
    const subs=listSubdiagrams(currentModel)
    const nodes=subKind.value==='er'
      ?(erModel?.entities||[]).map(e=>({id:e.id,name:e.name}))
      :(noerModel?.collections||[]).map(c=>({id:c.id,name:c.name}))
    const suggestions=showSuggestions.value&&currentModel?suggestBoundedContexts(currentModel):[]
    const selectedSub=subs.find(s=>s.id===activeSubId.value)||null

    const erSlice=subKind.value==='er'&&erModel&&selectedSub
      ?filterErBySubdiagram(erModel,selectedSub.id,{mode:subMode.value}):null
    const noerSlice=subKind.value==='noer'&&noerModel&&selectedSub
      ?filterNoerBySubdiagram(noerModel,selectedSub.id,{mode:subMode.value}):null

    return h('div',{style:{display:'grid',gap:'10px'}},[
      h('div',{class:'ws-row',style:{flexWrap:'wrap'}},[
        hasEr?action('designER',()=>{subKind.value='er';activeSubId.value='';newSubNodes.value=[]},false,subKind.value==='er'):null,
        hasNoer?action('noER',()=>{subKind.value='noer';activeSubId.value='';newSubNodes.value=[]},false,subKind.value==='noer'):null,
        action(t('Auto-suggest contexts','Suggerisci contesti','自动识别限界上下文'),()=>showSuggestions.value=!showSuggestions.value,!currentModel),
        h('label',{class:'ws-row'},[
          t('Filter mode','Modalità filtro','切片模式'),
          h('select',{value:subMode.value,onChange:(e:Event)=>subMode.value=(e.target as HTMLSelectElement).value as SubdiagramFilterMode},[
            h('option',{value:'connected'},t('Connected','Connesso','关联边界')),
            h('option',{value:'strict'},t('Strict','Rigoroso','严格内部'))
          ])
        ])
      ]),
      !currentModel?h('p',t('No ER or noER model available.','Nessun modello ER o noER disponibile.','当前项目暂无 ER 或 noER 模型。')):h('div',{style:{display:'grid',gap:'10px'}},[
        showSuggestions.value?h('div',{style:{border:'1px solid var(--border)',borderRadius:'10px',padding:'8px',display:'grid',gap:'6px'}},[
          h('strong',{style:{fontSize:'13px'}},t('Suggested bounded contexts','Contesti suggeriti','建议的限界上下文')+' ('+suggestions.length+')'),
          ...suggestions.map(sg=>h('div',{class:'store-item'},[
            h('div',{style:{overflowWrap:'anywhere',minWidth:0}},[
              h('div',sg.name+' ('+sg.nodeIds.length+')'),
              h('small',sg.description+' · '+sg.nodeNames.join(', '))
            ]),
            action(t('Add','Aggiungi','添加'),()=>{
              const created=createSubdiagram(currentModel,sg.name,sg.nodeIds,subUid,{description:sg.description})
              activeSubId.value=created.id
              subDirty.value=true
            })
          ]))
        ]):null,
        h('div',{style:{display:'grid',gap:'6px',maxHeight:'22vh',overflow:'auto'}},[
          ...subs.map(s=>h('div',{class:'store-item'},[
            h('div',{style:{overflowWrap:'anywhere',minWidth:0}},[
              h('strong',s.name+' · '+s.nodeIds.length+' '+t('nodes','nodi','节点')),
              s.description?h('small',s.description):null
            ]),
            h('div',{class:'ws-row'},[
              action(t('Inspect','Ispeziona','查看切片'),()=>activeSubId.value=activeSubId.value===s.id?'':s.id,false,activeSubId.value===s.id),
              action(t('Delete','Elimina','删除'),()=>{
                if(deleteSubdiagram(currentModel,s.id)){
                  if(activeSubId.value===s.id)activeSubId.value=''
                  subDirty.value=true
                }
              })
            ])
          ])),
          !subs.length?h('small',t('No sub-diagrams yet. Create one below or use Auto-suggest.','Nessun sottodiagramma. Creane uno sotto o usa il suggerimento automatico.','暂无子图。可在下方新建或点击自动识别。')):null
        ]),
        erSlice?h('div',{style:{border:'1px solid var(--border)',borderRadius:'10px',padding:'8px',display:'grid',gap:'4px'}},[
          h('strong',{style:{fontSize:'13px'}},erSlice.subdiagram!.name+' ('+erSlice.mode+')'),
          h('small',t('Entities','Entità','实体')+': '+erSlice.entities.map(e=>e.name).join(', ')),
          h('small',t('Relationships','Associazioni','关系')+': '+(erSlice.relationships.map(r=>r.name).join(', ')||'—')),
          h('small','ISA: '+erSlice.isas.length+' · '+t('Constraints','Vincoli','约束')+': '+erSlice.constraints.length+' · '+t('External links','Collegamenti esterni','外部边界实体')+': '+erSlice.externalEntityIds.length)
        ]):null,
        noerSlice?h('div',{style:{border:'1px solid var(--border)',borderRadius:'10px',padding:'8px',display:'grid',gap:'4px'}},[
          h('strong',{style:{fontSize:'13px'}},noerSlice.subdiagram!.name+' ('+noerSlice.mode+')'),
          h('small',t('Collections','Collezioni','集合')+': '+noerSlice.collections.map(c=>c.name).join(', ')),
          h('small',t('Outgoing external refs','Riferimenti esterni in uscita','外部引用目标')+': '+(noerSlice.externalRefs.map(r=>r.fromCollectionName+'.'+r.fieldPath+' → '+r.targetCollectionName).join('; ')||'—')),
          h('small',t('Incoming refs','Riferimenti in ingresso','外部入向引用')+': '+(noerSlice.incomingRefs.map(r=>r.fromCollectionName+'.'+r.fieldPath+' → '+r.targetCollectionName).join('; ')||'—'))
        ]):null,
        h('div',{style:{border:'1px solid var(--border)',borderRadius:'10px',padding:'8px',display:'grid',gap:'8px'}},[
          h('strong',{style:{fontSize:'13px'}},t('New sub-diagram','Nuovo sottodiagramma','新建子图')),
          h('div',{style:{display:'grid',gridTemplateColumns:'1fr 1fr',gap:'8px'}},[
            h('input',{value:newSubName.value,placeholder:t('Sub-diagram name','Nome sottodiagramma','子图名称'),onInput:(e:Event)=>newSubName.value=(e.target as HTMLInputElement).value}),
            h('input',{value:newSubDesc.value,placeholder:t('Description (optional)','Descrizione (opzionale)','说明（可选）'),onInput:(e:Event)=>newSubDesc.value=(e.target as HTMLInputElement).value})
          ]),
          h('div',{class:'ws-row',style:{flexWrap:'wrap',maxHeight:'14vh',overflow:'auto'}},
            nodes.map(n=>h('label',{class:'ws-row'},[
              h('input',{type:'checkbox',checked:newSubNodes.value.includes(n.id),onChange:(e:Event)=>{
                const checked=(e.target as HTMLInputElement).checked
                newSubNodes.value=checked?[...newSubNodes.value,n.id]:newSubNodes.value.filter(id=>id!==n.id)
              }}),
              n.name
            ]))
          ),
          h('div',{class:'ws-row',style:{justifyContent:'space-between'}},[
            action(t('Create sub-diagram','Crea sottodiagramma','添加子图'),()=>{
              if(!newSubName.value.trim()||!newSubNodes.value.length)return
              const created=createSubdiagram(currentModel,newSubName.value,newSubNodes.value,subUid,{description:newSubDesc.value})
              activeSubId.value=created.id
              newSubName.value='';newSubDesc.value='';newSubNodes.value=[]
              subDirty.value=true
            },!newSubName.value.trim()||!newSubNodes.value.length),
            action(t('Save sub-diagrams','Salva sottodiagrammi','保存子图变更'),saveSubdiagrams,!subDirty.value,true)
          ])
        ])
      ]),
      h('p',{role:'alert',style:{color:'var(--danger)'}},error.value)
    ])
  }

  const view=defineComponent({setup:()=>()=>{
    const result=rows.filter(r=>(!errors.value||r.issues.length)&&[titles[r.tool],r.path,dataType(r.item),itemDescription(r),...r.issues].join(' ').toLowerCase().includes(query.value.toLowerCase()))
    if(alpha.value)result.sort((a,b)=>a.path.localeCompare(b.path))
    const start=page.value*30
    void selTick.value
    const impact=editing.value>=0?renameImpact(original,rows,selected,name.value,t):null
    const csvPreview=importingCsv.value&&csvText.value.trim()?previewDictionaryImport(original,csvText.value,t):null

    return h('div',{style:{display:'grid',gap:'12px'}},[
      h('div',{class:'ws-row'},[h('h2',title),action(t('Close','Chiudi','关闭'),()=>closeDialog(dialog))]),
      !domains.value&&editing.value<0?h('div',{class:'ws-row',style:{flexWrap:'wrap'}},[
        action(t('Dictionary','Dizionario','数据字典'),()=>{tab.value='dict';error.value=''},false,tab.value==='dict'),
        action(t('Model links','Collegamenti modelli','模型映射'),()=>{
          renderLinks??=mappingPanel(original,rows,t,saveAndClose,begin)
          tab.value='links';error.value=''
        },false,tab.value==='links'),
        action(t('Find & Replace','Trova e sostituisci','批量查找替换'),()=>{tab.value='refactor';error.value=''},false,tab.value==='refactor'),
        action(t('Schema Linter','Controllo schema','模式检查'),()=>{tab.value='linter';error.value=''},false,tab.value==='linter'),
        action(t('Sub-diagrams','Sottodiagrammi','子图'),()=>{tab.value='subdiagrams';error.value=''},false,tab.value==='subdiagrams')
      ]):null,
      domains.value&&editor?h(editor):editing.value>=0?h('div',{style:{display:'grid',gap:'8px'}},[
        h('label',[rename,h('input',{value:name.value,disabled:busy.value,onInput:(e:Event)=>name.value=(e.target as HTMLInputElement).value})]),
        ...linked.map(r=>h('label',{class:'ws-row'},[
          h('input',{type:'checkbox',checked:selected.has(r),disabled:busy.value,onChange:(e:Event)=>{
            if((e.target as HTMLInputElement).checked)selected.add(r)
            else selected.delete(r)
            selTick.value++
          }}),
          titles[r.tool]+' · '+r.path+' → '+name.value.trim()
        ])),
        impact?h('div',{style:{maxHeight:'28vh',overflow:'auto',padding:'8px',border:'1px solid var(--border)',borderRadius:'10px'}},[
          impactGroup(t('Blocking issues','Problemi bloccanti','阻塞问题'),impact.blocking,'err'),
          impactGroup(t('Direct changes','Modifiche dirette','直接变更'),impact.direct,'ok'),
          impactGroup(t('Indirect references','Riferimenti indiretti','间接影响'),impact.indirect,'info'),
          impactGroup(t('Free text & expressions (manual review)','Testo libero ed espressioni (verifica manuale)','自由文本与表达式（需人工核对）'),impact.indeterminate,'warn')
        ]):null,
        h('p',t('Only selected items and their structured references change. Free text, expressions and reports are never modified automatically.','Cambiano solo gli elementi selezionati e i riferimenti strutturati. Testo libero, espressioni e relazioni non vengono modificati automaticamente.','仅修改所选对象/字段及其结构化外键/索引引用。自由文本、查询表达式与报告备注不会自动修改。')),
        h('p',{role:'alert'},error.value),
        h('div',{class:'ws-row'},[action(t('Cancel','Annulla','取消'),()=>editing.value=-1),action(t('Apply','Applica','应用'),apply,!name.value.trim()||!!impact?.blocking.length)])
      ]):tab.value==='links'?h('section',[renderLinks?.(),error.value?h('p',{role:'alert'},error.value):null])
      :tab.value==='refactor'?renderRefactorTab()
      :tab.value==='linter'?renderLinterTab()
      :tab.value==='subdiagrams'?renderSubdiagramsTab()
      :importingCsv.value?h('div',{style:{display:'grid',gap:'10px'}},[
        h('div',{class:'ws-row',style:{justifyContent:'space-between'}},[
          h('strong',t('Import CSV / TSV Data Dictionary','Importa dizionario CSV / TSV','导入 CSV / TSV 数据字典')),
          action(t('Back','Indietro','返回'),()=>{importingCsv.value=false;error.value=''})
        ]),
        h('small',t('Columns: tool (optional), path/field, type (optional), description','Colonne: tool (opzionale), path/field, type (opzionale), description','支持列：tool（可选）、path/field、type（可选）、description')),
        h('input',{type:'file',accept:'.csv,.tsv,.txt',onChange:async(e:Event)=>{
          const file=(e.target as HTMLInputElement).files?.[0]
          if(!file)return
          csvText.value=await file.text()
          error.value=''
        }}),
        h('textarea',{
          rows:6,
          value:csvText.value,
          placeholder:'tool,path,type,description\ntranslatER,Users / email,VARCHAR(255),Primary contact email',
          onInput:(e:Event)=>{csvText.value=(e.target as HTMLTextAreaElement).value;error.value=''}
        }),
        csvPreview?.error?h('p',{role:'alert',style:{color:'var(--danger)'}},csvPreview.error):null,
        csvPreview&&!csvPreview.error?h('div',{style:{display:'grid',gap:'6px',maxHeight:'28vh',overflow:'auto',border:'1px solid var(--border)',borderRadius:'10px',padding:'8px'}},[
          h('small',t('Matched','Corrispondenze','已匹配')+': '+csvPreview.matchedRows+'/'+csvPreview.totalRows+' · '+t('Changes','Modifiche','待更新')+': '+csvPreview.changes.length+' · '+t('Unmatched','Non trovati','未匹配')+': '+csvPreview.unmatched.length+' · '+t('Invalid','Non validi','无效')+': '+csvPreview.invalid.length),
          ...csvPreview.changes.slice(0,40).map(ch=>h('small',titles[ch.tool]+' · '+ch.path+' ['+ch.field+']: '+(ch.before||'—')+' → '+ch.after)),
          ...csvPreview.invalid.slice(0,20).map(iv=>h('small',{style:{color:'var(--danger)'}},'L'+iv.line+' '+iv.path+' — '+iv.reason)),
          ...csvPreview.unmatched.slice(0,20).map(um=>h('small','L'+um.line+' '+um.path+' — '+um.reason))
        ]):null,
        h('p',{role:'alert',style:{color:'var(--danger)'}},error.value),
        h('div',{class:'ws-row',style:{justifyContent:'flex-end'}},[
          action(t('Apply import','Applica importazione','应用导入'),applyCsv,!csvPreview||!!csvPreview.error||!csvPreview.changes.length,true)
        ])
      ]):h('div',[
        h('div',{class:'ws-row',style:{flexWrap:'wrap'}},[
          h('input',{type:'search','aria-label':title,placeholder:t('Search','Cerca','搜索'),value:query.value,onInput:(e:Event)=>{query.value=(e.target as HTMLInputElement).value;page.value=0}}),
          action('A–Z',()=>{alpha.value=!alpha.value;page.value=0}),
          editor?action('Domain',()=>domains.value=true):null,
          action('CSV',()=>download(result,true)),
          action(t('Import CSV','Importa CSV','导入 CSV'),()=>{importingCsv.value=true;error.value=''}),
          action('Markdown',()=>download(result,false)),
          action(t('Issues','Problemi','问题')+' · '+rows.filter(r=>r.issues.length).length,()=>{errors.value=!errors.value;page.value=0})
        ]),
        error.value?h('p',{role:'alert',style:{color:'var(--danger)'}},error.value):null,
        h('div',{style:{maxHeight:'52vh',overflow:'auto'},key:page.value+query.value+errors.value},
          result.slice(start,start+30).map(r=>{
            const idx=rows.indexOf(r)
            const desc=itemDescription(r)
            const editingNote=noteRowIdx.value===idx
            return h('div',{class:'store-item'},[
              h('div',{style:{overflowWrap:'anywhere',minWidth:0,flex:'1'}},[
                h('small',titles[r.tool]+' · '+[dataType(r.item),r.item.key||r.item.pk?'PK':'',r.item._nn||r.item.required?'NOT NULL':'',r.item._uniq||r.item.unique?'UNIQUE':''].filter(Boolean).join(' ')),
                h('div',r.path),
                desc&&!editingNote?h('small',{style:{display:'block',opacity:'0.82'}},desc):null,
                editingNote?h('div',{class:'ws-row',style:{marginTop:'4px'}},[
                  h('input',{
                    value:noteDraft.value,
                    maxlength:240,
                    placeholder:t('Description or comment','Descrizione o commento','输入字段或对象说明'),
                    onInput:(e:Event)=>noteDraft.value=(e.target as HTMLInputElement).value
                  }),
                  action(t('Save','Salva','保存'),()=>saveInlineNote(idx),false,true),
                  action(t('Cancel','Annulla','取消'),()=>{noteRowIdx.value=-1})
                ]):null,
                ...r.links.map(v=>h('small',' ← '+titles[v.tool]+' · '+v.path)),
                ...r.issues.map(msg=>h('div','⚠ '+msg))
              ]),
              r.tool!=='ra'&&!editingNote?action(t('Note','Nota','备注'),()=>{noteRowIdx.value=idx;noteDraft.value=desc}):null,
              canEdit(r)?action(r.owner?rename:renameObj,()=>begin(r)):null,
              locate&&r.tool==='er'?action(t('Locate','Trova','定位'),()=>{
                closeDialog(dialog)
                locate({kind:r.root.type||'entity',id:r.root.id,attr:r.owner?r.item.id:undefined})
              }):null
            ])
          })),
        h('div',{class:'ws-row'},[action(t('Previous','Indietro','上一页'),()=>page.value--,!start),
          result.length?String(start+1)+'–'+Math.min(start+30,result.length)+' / '+result.length:'0',
          action(t('Next','Avanti','下一页'),()=>page.value++,start+30>=result.length)])
      ])
    ])
  }})
  render(h(view),dialog)
  document.body.append(dialog)
  const dispose=()=>{signal.removeEventListener('abort',dispose);render(null,dialog);dialog.remove()}
  signal.addEventListener('abort',dispose,{once:true})
  dialog.onclose=dispose
  showDialog(dialog)
}
