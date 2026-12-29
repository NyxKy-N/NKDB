import {exportErNotationSvg} from './vector-export'
import {printProof} from './report-proof'
import {confirmRemoval} from './removal'
import {fields as flattenFields} from './field-tree'
import {effect} from './surface-effect'
import {springOpen} from './container-motion'
import {reactElement,nativeRef,ActionButton,Fragment,mount as mountView} from './react-ui'
type Translate=(en:string,it:string,zh:string)=>string
type Attr={id?:string,name:string,type:string,key?:boolean,nocard?:boolean,min?:number,max?:string,derived?:{expression:string,sources?:string[],stored?:boolean},multi?:boolean,children?:Attr[]}
type Participant={entityId:string,min:number,max:string,role:string}
type CandidateKey={id:string,name:string,members:string[]}
type Item={id:string,x:number,y:number,name:string,weak?:boolean,candidateKeys?:CandidateKey[],attributes:Attr[],participants?:Participant[]}
type Isa={id:string,name?:string,parentId:string|null,childIds:string[],totality?:string,exclusivity?:string}
type Domain={id:string,name:string,type:string}
type Model={name:string,entities:Item[],relationships:Item[],isas?:Isa[],domains?:Domain[]}
export type ReportSections={er:boolean,isa:boolean,relational:boolean,noer:boolean,ra:boolean,checks:boolean}
export type ReportSectionKey=keyof ReportSections
export const defaultSections:ReportSections={er:true,isa:true,relational:true,noer:true,ra:true,checks:true}
export const defaultSectionOrder:readonly ReportSectionKey[]=['er','isa','relational','noer','ra','checks']
export type ReportCoverMeta={
  title:string
  school?:string
  student?:string
  author?:string
  organization?:string
  version?:string
  notes?:string
  manualNotes?:string
}
export type ReportLatexTable={
  name:string
  attrs:{
    name:string
    _type?:string
    pk?:boolean
    fk?:boolean
    _nn?:boolean
    _uniq?:boolean
    _fk?:{table:string,column:string}|null
  }[]
}
export type ReportLatexCollection={
  name:string
  fields:{path:string,type:string,flags:string,constraints:string}[]
}
export type ReportLatexExtras={
  tables?:ReportLatexTable[]
  sql?:string
  sqlNotes?:string
  noerCollections?:ReportLatexCollection[]
  raUnicode?:string
  raLatex?:string
  raOutputCols?:string[]
  checks?:string[]
}
type Page={signal:AbortSignal,main:HTMLElement,$:(selector:string)=>HTMLInputElement,v:(id:string)=>string,actions:Record<string,(...args:never[])=>unknown>}
type Html=(...args:unknown[])=>string
type Hooks={model?:Model,draft:Record<string,unknown>,t:Translate,save:(k:string,v:object)=>void,
 current:()=>{name:string},json:Html,esc:Html,table:(fields:string[],rows:unknown[][])=>string,pre:Html,
 pickER:()=>void,reportFrom:(file:File)=>Promise<unknown>,fail:(e:unknown)=>void,
 WS:{id:string,focusResult?:object,ask:(label:string)=>Promise<string|null>,reportSvg?:{signature:string,src:string}},
 extras:(m:Model|undefined,t:Translate,sections?:ReportSections)=>string,
 sql:()=>string,
 sectionHtml?:(key:Exclude<ReportSectionKey,'er'>,m:Model|undefined,t:Translate,nextNum:()=>number)=>string,
 latexData?:(m:Model|undefined,t:Translate)=>ReportLatexExtras,
 load:(url:string)=>Promise<void>,word:(node:HTMLElement,paper:string,landscape:boolean)=>Promise<Blob>,
 dl:(name:string,html:string)=>void,download:(name:string,b:Blob,type:string)=>void}

function readSections(raw:unknown):ReportSections{
  const obj=(raw&&typeof raw==='object'?raw:{}) as Partial<ReportSections>
  return {
    er:obj.er!==false,
    isa:obj.isa!==false,
    relational:obj.relational!==false,
    noer:obj.noer!==false,
    ra:obj.ra!==false,
    checks:obj.checks!==false
  }
}

export function normalizeSectionOrder(raw:unknown):ReportSectionKey[]{
  const list=Array.isArray(raw)?raw:[]
  const valid=new Set<ReportSectionKey>(defaultSectionOrder)
  const out:ReportSectionKey[]=[]
  for(const item of list){
    if(typeof item==='string'&&valid.has(item as ReportSectionKey)&&!out.includes(item as ReportSectionKey)){
      out.push(item as ReportSectionKey)
    }
  }
  for(const key of defaultSectionOrder){
    if(!out.includes(key))out.push(key)
  }
  return out
}

function escTex(value:unknown):string{
  return String(value??'').replace(/[\\&%$#_{}~^]/g,ch=>{
    if(ch==='\\')return '\\textbackslash{}'
    if(ch==='~')return '\\textasciitilde{}'
    if(ch==='^')return '\\textasciicircum{}'
    return '\\'+ch
  })
}

function safeListingBody(text:string):string{
  return text.replace(/\\end\s*\{\s*lstlisting\s*\}/gi,'\\end{lst-listing}')
}

function texTable(headers:string[],rows:unknown[][]):string{
  if(!headers.length)return ''
  const cols=headers.map(()=>'l').join(' ')
  const lines:string[]=[
    `\\begin{longtable}{${cols}}`,
    '\\toprule',
    headers.map(h=>`\\textbf{${escTex(h)}}`).join(' & ')+' \\\\',
    '\\midrule',
    '\\endhead'
  ]
  for(const row of rows){
    lines.push(row.map(v=>escTex(v===null?'NULL':String(v??'').replace(/\r?\n\s*\r?\n+/g,' '))).join(' & ')+' \\\\')
  }
  lines.push('\\bottomrule','\\end{longtable}')
  return lines.join('\n')
}

// Keep entity and relationship fields in the same order and with the same
// semantics for the searchable report, Word document and LaTeX source.
function attributeHeadings(rt:Translate){
  return [rt('Attribute','Attributo','属性'),rt('Type','Tipo','类型'),'PK',rt('Cardinality','Cardinalità','基数')]
}
function attributeRows(item:Item){
  return flattenFields(item.attributes||[]).map(field=>[
    field.name,
    (field.type||'')+(field.derived?' ('+field.derived.expression+')':''),
    field.key?'PK':'',
    field.nocard?'(1,1)':'('+(field.min??0)+','+(field.max??(field.multi?'N':'1'))+')'
  ])
}
function participantRows(model:Model){
  const names=new Map(model.entities.map(e=>[e.id,e.name]))
  return model.relationships.flatMap(r=>r.participants?.length
    ? r.participants.map(p=>[r.name,names.get(p.entityId)||'—',p.role||'—',p.min==null?'—':'('+p.min+', '+p.max+')'])
    : [[r.name,'—','—','—']])
}

export function buildLatexReport(opts:{
  model?:Model
  meta:ReportCoverMeta
  sections?:Partial<ReportSections>
  sectionOrder?:ReportSectionKey[]
  extras?:ReportLatexExtras
  rt?:Translate
}):string{
  const rt:Translate=opts.rt||((en)=>en)
  const sections:ReportSections={...defaultSections,...(opts.sections||{})}
  const order=normalizeSectionOrder(opts.sectionOrder)
  const m=opts.model
  const ex=opts.extras
  const title=opts.meta.title?.trim()||m?.name||'Database Design Report'
  const authorParts=[opts.meta.author,opts.meta.student].map(s=>s?.trim()).filter(Boolean)
  const orgParts=[opts.meta.organization,opts.meta.school].map(s=>s?.trim()).filter(Boolean)
  const version=opts.meta.version?.trim()

  const doc:string[]=[
    '\\documentclass[11pt,a4paper]{article}',
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage[T1]{fontenc}',
    '\\usepackage[margin=2.2cm]{geometry}',
    '\\usepackage{amsmath,amssymb}',
    '\\usepackage{booktabs,longtable}',
    '\\usepackage{listings}',
    '\\usepackage{hyperref}',
    '\\lstset{basicstyle=\\ttfamily\\small,breaklines=true,frame=single,columns=fullflexible}',
    '',
    `\\title{${escTex(title)}${version?` \\\\[0.4em] \\large ${escTex(rt('Version','Versione','版本'))} ${escTex(version)}`:''}}`,
    `\\author{${escTex(authorParts.join(' -- ')||'NKDB Studio')}${orgParts.length?` \\\\ ${escTex(orgParts.join(' -- '))}`:''}}`,
    '\\date{\\today}',
    '',
    '\\begin{document}',
    '\\maketitle',
    '\\tableofcontents',
    '\\bigskip',
    ''
  ]

  if(opts.meta.notes?.trim()){
    doc.push(`\\section*{${escTex(rt('Overview & Notes','Note introduttive','报告概述'))}}`)
    doc.push(escTex(opts.meta.notes.trim()), '')
  }

  for(const key of order){
    if(!sections[key])continue

    if(key==='er'&&m&&(m.entities?.length||m.relationships?.length)){
      doc.push(`\\section{${escTex(rt('Conceptual ER Model (designER)','Modello concettuale ER (designER)','概念 ER 模型 (designER)'))}}`)
      doc.push(`${escTex(rt('Entities','Entità','实体'))}: ${m.entities.length}, ${escTex(rt('Relationships','Associazioni','关系'))}: ${m.relationships.length}.`, '')
      for(const ent of m.entities||[]){
        const heading=ent.name+(ent.weak?` (${rt('Weak','Debole','弱实体')})`:'')
        doc.push(`\\subsection{${escTex(heading)}}`)
        const rows=attributeRows(ent)
        if(rows.length)doc.push(texTable(attributeHeadings(rt),rows),'')
      }
      if(m.relationships?.length){
        doc.push(`\\subsection{${escTex(rt('Relationships','Associazioni','关系'))}}`)
        doc.push(texTable([
          rt('Name','Nome','名称'),
          rt('Entity','Entità','实体'),
          rt('Role','Ruolo','角色'),
          rt('Cardinality','Cardinalità','基数')
        ],participantRows(m)),'')
        for(const rel of m.relationships){
          const rows=attributeRows(rel)
          if(rows.length)doc.push('\\subsubsection{'+escTex(rel.name)+'}',texTable(attributeHeadings(rt),rows),'')
        }
      }
    }

    if(key==='isa'&&m&&(m.isas?.length||m.domains?.length)){
      const entById=new Map((m.entities||[]).map(e=>[e.id,e.name]))
      doc.push(`\\section{${escTex(rt('ISA Hierarchies & Domains','Gerarchie ISA e domini','ISA 层次与域定义'))}}`)
      if(m.isas?.length){
        const isaRows=m.isas.map(isa=>[
          isa.parentId?(entById.get(isa.parentId)||isa.parentId):'--',
          (isa.childIds||[]).map(id=>entById.get(id)||id).join(', ')||'--',
          isa.totality==='p'?'Partial (p)':'Total (t)',
          isa.exclusivity==='o'?'Overlapping (o)':'Disjoint (e)'
        ])
        doc.push(texTable([
          rt('Parent','Padre','父实体'),
          rt('Subtypes','Sottotipi','子实体'),
          rt('Totality','Totalità','完全性'),
          rt('Exclusivity','Esclusività','互斥性')
        ],isaRows),'')
      }
      if(m.domains?.length){
        doc.push(texTable([rt('Domain','Dominio','域'),rt('Type','Tipo','类型')],m.domains.map(d=>[d.name,d.type])),'')
      }
    }

    if(key==='relational'&&ex&&(ex.tables?.length||ex.sql?.trim())){
      doc.push(`\\section{${escTex(rt('Relational Schema & SQL DDL','Schema relazionale e DDL SQL','关系模式与 SQL DDL'))}}`)
      if(ex.tables?.length){
        for(const tb of ex.tables){
          doc.push(`\\subsection{${escTex(tb.name)}}`)
          const tblFkByCol=new Map<string,string[]>()
          for(const fk of (tb as {foreignKeys?:{columns?:string[],refTable?:string,refColumns?:string[]}[]}).foreignKeys||[]){
            const cols=fk.columns||[],refs=fk.refColumns||[]
            cols.forEach((c,i)=>{
              const list=tblFkByCol.get(c)||[]
              list.push(`${fk.refTable||'?'}.${refs[i]||'?'}`)
              tblFkByCol.set(c,list)
            })
          }
          const rows=tb.attrs.map(a=>{
            const extraRefs=tblFkByCol.get(a.name)||[]
            const refList=[...(a.fk&&a._fk?[`${a._fk.table}.${a._fk.column}`]:[]),...extraRefs]
            return [
              a.name,
              a._type||'--',
              [a.pk?'PK':'',(a.fk||extraRefs.length)?'FK':'',a._nn&&!a.pk?'NN':'',a._uniq?'UQ':''].filter(Boolean).join(', ')||'--',
              refList.length?refList.join('; '):'--'
            ]
          })
          doc.push(texTable([
            rt('Column','Colonna','列'),
            rt('Type','Tipo','类型'),
            rt('Constraints','Vincoli','约束'),
            rt('References','Riferimento','外键引用')
          ],rows),'')
        }
      }
      if(ex.sql?.trim()){
        doc.push(`\\subsection{SQL DDL}`)
        doc.push('\\begin{lstlisting}[language=SQL]')
        doc.push(safeListingBody(ex.sql.trim()))
        doc.push('\\end{lstlisting}','')
      }
      if(ex.sqlNotes?.trim()){
        doc.push(`\\subsection{${escTex(rt('SQL Scratchpad','Script SQL','SQL 语句'))}}`)
        doc.push('\\begin{lstlisting}[language=SQL]')
        doc.push(safeListingBody(ex.sqlNotes.trim()))
        doc.push('\\end{lstlisting}','')
      }
    }

    if(key==='noer'&&ex?.noerCollections?.length){
      doc.push(`\\section{${escTex(rt('NoSQL Document Model (noER)','Modello documentale (noER)','NoSQL 文档模型 (noER)'))}}`)
      for(const col of ex.noerCollections){
        doc.push(`\\subsection{${escTex(col.name)}}`)
        const rows=col.fields.map(f=>[f.path,f.type,f.flags,f.constraints])
        doc.push(texTable([
          rt('Field Path','Percorso','字段路径'),
          rt('Type','Tipo','类型'),
          rt('Flags','Vincoli','标记'),
          rt('Constraints','Dettagli','约束详情')
        ],rows),'')
      }
    }

    if(key==='ra'&&ex&&(ex.raLatex?.trim()||ex.raUnicode?.trim())){
      doc.push(`\\section{${escTex(rt('Relational Algebra (designQT)','Algebra relazionale (designQT)','关系代数表达式 (designQT)'))}}`)
      if(ex.raLatex?.trim()){
        doc.push('\\[')
        doc.push(ex.raLatex.trim())
        doc.push('\\]','')
      }
      if(ex.raOutputCols?.length){
        doc.push(`\\textbf{${escTex(rt('Output Schema','Schema di uscita','输出模式'))}:} ${escTex(ex.raOutputCols.join(', '))}`, '')
      }
    }

    if(key==='checks'&&ex?.checks?.length){
      doc.push(`\\section{${escTex(rt('Model Check Summary','Riepilogo controlli','模型检查汇总'))}}`)
      doc.push('\\begin{itemize}')
      for(const line of ex.checks){
        doc.push(`  \\item ${escTex(line)}`)
      }
      doc.push('\\end{itemize}','')
    }
  }

  if(opts.meta.manualNotes?.trim()){
    doc.push(`\\section{${escTex(rt('Manual Notes & Conclusions','Note manuali e conclusioni','人工分析与结论'))}}`)
    doc.push(escTex(opts.meta.manualNotes.trim()), '')
  }

  doc.push('\\end{document}','' )
  return doc.join('\n')
}

let returnToCheck:{project:string,mode:'pages'|'proof'|'flow',source:string}|undefined

function report({model,draft,t,save,current,json,esc,table,pre,pickER,reportFrom,fail,WS,extras,sql,sectionHtml,latexData,load,word,dl,download}:Hooks){
  function mount({signal,main,$,v,actions:a}:Page){
    a.erReport = pickER;
    const d = draft, m = model;
    const str=(k:string)=>typeof d[k]==='string'?d[k] as string:''
    const sections:ReportSections=readSections(d.sections)
    let sectionOrder:ReportSectionKey[]=normalizeSectionOrder(d.sectionOrder)
    const rt:Translate = (...labels) => labels[Number(v('outlang'))] || t(...labels);
    const dropEnd=()=>main.classList.remove('nk-drop-ready')
    main.ondragover = event => {
      event.preventDefault()
      if(event.dataTransfer?.types.includes('Files'))main.classList.add('nk-drop-ready')
    }
    main.ondragleave = event => {
      if(!(event.relatedTarget instanceof Node&&main.contains(event.relatedTarget)))dropEnd()
    }
    main.ondragend=dropEnd
    main.ondrop = event => {
      event.preventDefault();
      dropEnd()
      const f = event.dataTransfer?.files[0];
      if (f) reportFrom(f).catch(fail);
    };
    const labeled=(label:string,node:ReturnType<typeof reactElement>)=>reactElement('label',{className:'ws-labeled'},[label,node])
    const field=(id:string,label:string,draftKey=id)=>{
      const input=reactElement('input',{id,'aria-label':label,ref:nativeRef({value:str(draftKey)})})
      return labeled(id==='student'?t('Student or ID','Studente o matricola','学生姓名或学号'):label,input)
    }
    const action=(id:string,label:string)=>reactElement(ActionButton,{'data-do':id,className:id==='print'?'primary':''},
      ['pages','print','regenerate','prevSheet','nextSheet'].includes(id)?[
        reactElement('span',{className:'nk-glyph nk-icon-'+id,'aria-hidden':'true'}),
        reactElement('span',{'data-nk-ink':''},label)
      ]:label)
    const choice=(id:string,label:string,items:string[][])=>labeled(label,reactElement('select',{id,'aria-label':label},
      items.map(([value,caption])=>reactElement('option',{value},caption||value))))
    const sectionLabels:Record<ReportSectionKey,string>={
      er:t('ER diagram & entities','Diagramma ER ed entità','ER 图与实体关系'),
      isa:t('ISA strategy & constraints','Strategia ISA e vincoli','ISA 策略与语义约束'),
      relational:t('Relational schema, FKs & FDs','Schema relazionale, FK e DF','关系模式、外键与函数依赖'),
      noer:t('NoSQL document model (noER)','Modello documentale (noER)','NoSQL 文档模型 (noER)'),
      ra:t('Relational algebra (designQT)','Algebra relazionale (designQT)','关系代数表达式 (designQT)'),
      checks:t('Model check summary','Riepilogo controlli','模型检查汇总')
    }
    const presets:Record<string,ReportSectionKey[]>={
      complete:[...defaultSectionOrder],concept:['er','isa','checks'],
      sql:['relational','checks'],documents:['noer','checks'],query:['ra','relational','checks']
    }
    // Store formatting, never the project, cover text or author details.
    const fonts={system:'system-ui,sans-serif',serif:'Georgia,serif',mono:'ui-monospace,monospace'}
    const fontKey=(key:string):keyof typeof fonts=>Object.hasOwn(fonts,key)?key as keyof typeof fonts:'system'
    const formatting=()=>({font:fontKey(v('reportFont')),paper:v('paper'),orientation:v('orientation')})
    const prefix='nkdb:report-layout:1:'
    type Layout={name:string,order:ReportSectionKey[],checks:ReportSections,format?:ReturnType<typeof formatting>}
    const layouts=new Map<string,Layout>()
    try{
      for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
        try{
          const obj=JSON.parse(localStorage.getItem(key)??'null')
          if(typeof obj?.name==='string'&&Array.isArray(obj.order)&&obj.checks)
            layouts.set(key,{name:obj.name,order:normalizeSectionOrder(obj.order),checks:readSections(obj.checks),
              format:obj.format?{font:fontKey(obj.format.font),paper:obj.format.paper==='A3'?'A3':'A4',
                orientation:obj.format.orientation==='landscape'?'landscape':'portrait'}:undefined})
        }catch{/* Ignore unreadable entries without replacing them. */}
      }
    }catch(error){fail(error)}
    const renderSectionOrderControls=(container:HTMLElement,currentChecks=readCurrentSections())=>{
      mountView(reactElement(Fragment,null,sectionOrder.map((key,idx)=>reactElement('div',{key,style:{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'6px',padding:'4px 8px',border:'1px solid var(--border)',borderRadius:'8px'}},[
        reactElement('label',{style:{display:'flex',alignItems:'center',gap:'8px',flex:'1',minWidth:'0'}},[
          reactElement('input',{type:'checkbox',id:'sec_'+key,'data-sec':key,ref:nativeRef({checked:currentChecks[key]})}),
          reactElement('span',{style:{overflowWrap:'anywhere'}},sectionLabels[key])
        ]),
        reactElement('span',{style:{display:'inline-flex',gap:'2px'}},[
          reactElement('button',{
            type:'button',
            className:'btn btn--sm',
            disabled:idx===0,
            'aria-label':t('Move section up','Sposta sezione su','上移章节')+' · '+sectionLabels[key],
            style:{minHeight:'36px',minWidth:'36px',padding:'0 6px'},
            onClick:()=>{
              if(idx<=0)return
              const next=[...sectionOrder]
              ;[next[idx-1],next[idx]]=[next[idx],next[idx-1]]
              sectionOrder=next
              renderSectionOrderControls(container)
              identify()
              const arrows=container.querySelectorAll<HTMLButtonElement>('button')
              const nextFocus=arrows[(idx-1)*2]
              ;(nextFocus.disabled?arrows[(idx-1)*2+1]:nextFocus).focus({preventScroll:true})
              showPage()
              save('report',render(true))
            }
          },'↑'),
          reactElement('button',{
            type:'button',
            className:'btn btn--sm',
            disabled:idx===sectionOrder.length-1,
            'aria-label':t('Move section down','Sposta sezione giù','下移章节')+' · '+sectionLabels[key],
            style:{minHeight:'36px',minWidth:'36px',padding:'0 6px'},
            onClick:()=>{
              if(idx>=sectionOrder.length-1)return
              const next=[...sectionOrder]
              ;[next[idx],next[idx+1]]=[next[idx+1],next[idx]]
              sectionOrder=next
              renderSectionOrderControls(container)
              identify()
              const arrows=container.querySelectorAll<HTMLButtonElement>('button')
              const nextFocus=arrows[(idx+1)*2+1]
              ;(nextFocus.disabled?arrows[(idx+1)*2]:nextFocus).focus({preventScroll:true})
              showPage()
              save('report',render(true))
            }
          },'↓')
        ])
      ]))),container)
    }
    mountView(reactElement(Fragment,null,[
      reactElement('div',{className:'nk-report-config'},[
      reactElement('div',{className:'ws-er-import'},[
        reactElement('div',null,[
          reactElement('p',null,t('Choose .er, ER JSON or .nkdb. The report opens in a new project.',
            'Scegli un file .er, JSON ER o .nkdb. La relazione si apre in un nuovo progetto.',
            '选择 .er、ER JSON 或 .nkdb 文件，报告将在独立项目中打开。'))
        ]),
        action('erReport',t('Import ER diagram','Importa diagramma ER','导入 ER 图'))
      ]),
      reactElement('div',{className:'nk-paper-grid'},[
        field('cover',t('Report title','Titolo relazione','报告标题')),
        field('school',t('School / Class','Scuola / Classe','学校 / 班级')),
        field('student',t('Student / ID','Studente / ID','姓名 / 学号')),
        field('author',t('Author','Autore','作者')),
        field('organization',t('Course / Organization','Corso / Organizzazione','课程 / 机构')),
        field('reportVersion',t('Version','Versione','版本'),'version'),
        choice('outlang',t('Report language','Lingua della relazione','报告语言'),[['0','English'],['1','Italiano'],['2','简体中文']]),
        choice('reportFont',t('Preview & HTML font','Carattere anteprima e HTML','预览与 HTML 字体'),[
          ['system',t('System','Sistema','系统')],['serif',t('Serif','Con grazie','衬线')],['mono',t('Monospace','Monospazio','等宽')]]),
        choice('paper',t('Paper size','Formato carta','纸张大小'),[['A4'],['A3']]),
        choice('orientation',t('Orientation','Orientamento','方向'),[
          ['portrait',t('Portrait','Verticale','纵向')],['landscape',t('Landscape','Orizzontale','横向')]]),
      ]),
      reactElement('details',{className:'ws-fold','data-report-sections':''},[
        reactElement('summary',null,t('Report sections & order','Sezioni e ordine della relazione','报告章节与顺序')),
        choice('reportPreset',t('Section preset','Preimpostazione sezioni','章节模板'),[
          ['',t('Custom','Personalizzata','自定义')],
          ['complete',t('Complete design','Progetto completo','完整设计')],
          ['concept',t('Conceptual design','Progetto concettuale','概念设计')],
          ['sql',t('Relational design','Progetto relazionale','关系设计')],
          ['documents',t('Document design','Progetto documentale','文档设计')],
          ['query',t('Query review','Revisione query','查询评审')],
          ...Array.from(layouts,([key,item])=>[key,item.name])
        ]),
        reactElement('div',{className:'ws-row'},[
          action('saveLayout',t('Save section template','Salva modello sezioni','保存章节模板')),
          action('removeLayout',t('Delete template','Elimina modello','删除模板'))
        ]),
        reactElement('div',{id:'reportSectionsList',style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,240px),1fr))',gap:'8px',marginTop:'8px'}})
      ]),
      labeled(t('Report notes','Note della relazione','报告备注'),reactElement('textarea',{id:'requirements',rows:3,spellCheck:false,
        'aria-label':t('Report notes','Note della relazione','报告备注'),ref:nativeRef({value:str('requirements')})})),
      labeled(t('Manual conclusions (preserved on regenerate)','Conclusioni manuali (conservate alla rigenerazione)','人工分析与结论（重新生成时保留）'),
        reactElement('textarea',{id:'manualNotes',rows:3,spellCheck:false,
          placeholder:t('Add design rationale, trade-offs, or commentary…','Aggiungi scelte progettuali, compromessi o commenti…','记录设计权衡、补充说明或分析结论…'),
          'aria-label':t('Manual conclusions','Conclusioni manuali','人工分析与结论'),ref:nativeRef({value:str('manualNotes')})}))
      ]),
      reactElement('div',{className:'ws-row nk-paper-actions'},[
        reactElement('button',{id:'jumpEdit',type:'button'},'↑ '+t('Back to editing','Torna alla modifica','返回编辑')),
        action('pages',t('Page preview','Anteprima pagine','分页预览')),
        action('proof',t('Print proof','Prova di stampa','打印校样')),
        action('print','PDF / '+t('Print','Stampa','打印')),action('docx','Word (.docx)'),
        action('word',t('Save HTML','Salva HTML','保存 HTML')),
        action('latex',t('Export LaTeX (.tex)','Esporta LaTeX (.tex)','导出 LaTeX (.tex)')),
        action('regenerate',t('Regenerate','Rigenera','重新生成'))
      ]),
      reactElement('div',{className:'ws-row',id:'pageControls',hidden:true},[
        action('prevSheet',t('Previous page','Pagina precedente','上一页')),
        reactElement('div',{className:'nk-sheet-index'},[
          reactElement('output',{id:'sheetNumber','aria-live':'polite','aria-atomic':'true'}),
          reactElement('input',{id:'sheetPicker',type:'range',min:1,defaultValue:1,
            'aria-label':t('Go to page','Vai alla pagina','跳至指定页'),'aria-controls':'paperBody'})
        ]),
        action('nextSheet',t('Next page','Pagina successiva','下一页'))
      ]),
      reactElement('div',{id:'proofNav',hidden:true}),
      reactElement('div',{id:'proofViewport'},reactElement('article',{id:'paperBody'}))
    ]),main)
    // Navigate inside the same mounted report. Neither jump dispatches an
    // input event, starts a new preview or invokes the export pipeline.
    const jump=main.closest('.ws-shell')!.querySelector<HTMLButtonElement>('#jumpPreview')!
    const back=$('#jumpEdit'),actions=back.parentElement!
    let editField:HTMLElement|undefined,restore:(()=>void)|undefined
    main.addEventListener('focusin',event=>{
      const el=event.target
      if(el instanceof HTMLElement&&el.matches('input,textarea,select')&&!el.closest('#pageControls,#proofNav'))editField=el
    },{signal})
    jump.addEventListener('click',()=>{
      const positions:[Element,number,number][]=[]
      for(let el:Element|null=main;el;el=el.parentElement)positions.push([el,el.scrollLeft,el.scrollTop])
      const target=editField?.isConnected?editField:jump
      restore=()=>{
        target.focus({preventScroll:true})
        for(const [el,left,top] of positions)el.scrollTo({left,top,behavior:'instant'})
      }
      actions.scrollIntoView({block:'start',behavior:'instant'})
      $('[data-do=pages]').focus({preventScroll:true})
    },{signal})
    back.addEventListener('click',()=>{
      if(restore){restore();restore=undefined}
      else (editField?.isConnected?editField:jump).focus()
    },{signal})
    // A live capture includes hand-routed lines. A cold report still has
    // the complete model, including ISA, relationship and composite fields.
    // Encode the drawing once per immutable report input, not per keystroke.
    let figure:string|undefined
    function diagram(model:Model){
      if(figure!==undefined)return figure
      if(!model.entities.length&&!model.relationships.length)return ''
      const snapshot=WS.reportSvg
      let src:string
      if(snapshot&&snapshot.signature===JSON.stringify(model))src=snapshot.src
      else{
        const style=json('style','chen')
        const svg=exportErNotationSvg(model,style==='crow'||style==='crowsfoot'?'crowsfoot':style==='uml'?'uml':'chen')
        src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
      }
      figure='<img alt="designER" style="max-width:100%" src="'+esc(src)+'">'
      return figure
    }
    let lastRenderKey=''
    const readCurrentSections=():ReportSections=>({
      er:$('#sec_er')?!!$('#sec_er').checked:sections.er,
      isa:$('#sec_isa')?!!$('#sec_isa').checked:sections.isa,
      relational:$('#sec_relational')?!!$('#sec_relational').checked:sections.relational,
      noer:$('#sec_noer')?!!$('#sec_noer').checked:sections.noer,
      ra:$('#sec_ra')?!!$('#sec_ra').checked:sections.ra,
      checks:$('#sec_checks')?!!$('#sec_checks').checked:sections.checks
    })
    const sectionsHost=main.querySelector<HTMLElement>('#reportSectionsList')
    if(sectionsHost)renderSectionOrderControls(sectionsHost)
    const valOf=(id:string)=>main.querySelector<HTMLInputElement>('#'+id)?.value||''
    const buildErSection=(num:number)=>{
      if(!m)return ''
      return '<h2>'+String(num).padStart(2,'0')+' / designER</h2><p>' +
        rt('Entities','Entità','实体') + ' · ' + m.entities.length + ' &nbsp; ' +
        rt('Relationships','Associazioni','关系') + ' · ' + m.relationships.length + '</p>' +
        diagram(m) +
        m.entities.map(e=>
          '<h3>'+esc(e.name)+(e.weak?' ('+rt('Weak','Debole','弱实体')+')':'')+'</h3>'+
          table(attributeHeadings(rt),attributeRows(e))
        ).join('') +
        (m.relationships?.length ? '<h2>' + rt('Relationships','Associazioni','关系') + '</h2>' +
          table([rt('Name','Nome','名称'),rt('Entity','Entità','实体'),rt('Role','Ruolo','角色'),rt('Cardinality','Cardinalità','基数')],
            participantRows(m)) +
          m.relationships.map(r=>r.attributes?.length
            ? '<h3>'+esc(r.name)+'</h3>'+table(attributeHeadings(rt),attributeRows(r))
            : '').join('') : '')
    }
    function contents(){
      stage.querySelector(':scope > nav')?.remove()
      const headings=Array.from(stage.querySelectorAll('h2'));
      if(headings.length){
        const toc=document.createElement('nav'), caption=document.createElement('strong');
        caption.textContent=rt('Contents','Indice','目录');toc.append(caption);
        headings.forEach((h,i)=>{
          h.id='paper-section-'+i;
          const link=document.createElement('a');
          link.href='#'+h.id;link.textContent=h.textContent;
          link.onclick=e=>{
            e.preventDefault()
            const page=proofNav.hidden?undefined:proof?.targets.get(h)
            if(page===undefined)h.scrollIntoView({block:'start'})
            else goTo(page)
          }
          toc.append(link);
        });
        headings[0].before(toc);
      }
    }
    function updateText(metaLine:string,notes:string){
      let meta=stage.querySelector<HTMLElement>('[data-cover-meta]')
      if(!metaLine)meta?.remove()
      else{
        if(!meta){
          meta=document.createElement('p')
          meta.dataset.coverMeta=''
          stage.children[3].after(meta)
        }
        if(meta.textContent!==metaLine)meta.textContent=metaLine
      }
      let title=stage.querySelector<HTMLElement>('[data-conclusions]')
      if(notes.trim()){
        if(!title){
          title=document.createElement('h2')
          title.dataset.conclusions=''
          title.textContent=rt('Manual Notes & Conclusions','Note manuali e conclusioni','人工分析与结论')
          stage.append(title,document.createElement('pre'))
          contents()
        }
        if(title.nextElementSibling!.textContent!==notes)title.nextElementSibling!.textContent=notes
      }else if(title){
        title.nextElementSibling?.remove()
        title.remove()
        contents()
      }
    }
    const render = (force=false) => {
      const currentSections=readCurrentSections()
      const fields = {
        cover:v('cover'),school:v('school'),student:v('student'),
        author:valOf('author'),organization:valOf('organization'),version:valOf('reportVersion'),
        requirements:v('requirements'),manualNotes:v('manualNotes'),
        language:v('outlang'),reportFont:fontKey(v('reportFont')),paper:v('paper'),orientation:v('orientation'),
        sections:currentSections,
        sectionOrder:[...sectionOrder]
      };
      const stage = $('#paperBody');
      if(stage.dataset.font!==fields.reportFont){
        stage.style.fontFamily=fields.reportFont==='system'?'':fonts[fields.reportFont]
        stage.dataset.font=fields.reportFont
      }
      if(stage.dataset.stock!==fields.paper)stage.dataset.stock=fields.paper
      if(stage.dataset.orientation!==fields.orientation)stage.dataset.orientation=fields.orientation
      const metaLine=[
        fields.author?rt('Author','Autore','作者')+': '+fields.author:'',
        fields.organization?rt('Course / Organization','Corso / Organizzazione','课程 / 机构')+': '+fields.organization:'',
        fields.version?rt('Version','Versione','版本')+': '+fields.version:''
      ].filter(Boolean).join(' · ')
      const heading = [fields.cover||current().name,fields.school,fields.student,fields.requirements]
      const renderKey=fields.language+'|'+JSON.stringify(currentSections)+'|'+sectionOrder.join(',')
      if(!force&&lastRenderKey===renderKey&&stage.childElementCount>=4){
        heading.forEach((value,i)=>{
          const el=stage.children[i]
          if(el&&el.textContent!==value)el.textContent=value
        })
        updateText(metaLine,fields.manualNotes)
        return fields
      }
      let bodySectionsHtml=''
      if(sectionHtml){
        let num=1
        const nextNum=()=>num++
        const parts:string[]=[]
        for(const key of sectionOrder){
          if(!currentSections[key])continue
          if(key==='er'){
            const erHtml=buildErSection(nextNum())
            if(erHtml)parts.push(erHtml)
          }else{
            const sec=sectionHtml(key,m,rt,nextNum)
            if(sec)parts.push(sec)
            if(key==='relational'){
              const sHtml=sql()
              if(sHtml)parts.push(sHtml)
            }
          }
        }
        bodySectionsHtml=parts.join('')
      }else{
        const erSection=(m&&currentSections.er)?buildErSection(1):''
        const extraHtml=extras(m,rt,currentSections)
        const sqlHtml=currentSections.relational?sql():''
        bodySectionsHtml=erSection+extraHtml+sqlHtml
      }
      const manualHtml=fields.manualNotes.trim()
        ? '<h2 data-conclusions>'+rt('Manual Notes & Conclusions','Note manuali e conclusioni','人工分析与结论')+'</h2>'+pre(fields.manualNotes)
        : ''
      stage.innerHTML =
        '<h1>' +
        esc(fields.cover || current().name) +
        '</h1><p>' + esc(fields.school) + '</p><p>' +
        esc(fields.student) +
        '</p>' +
        pre(fields.requirements) +
        (metaLine?'<p data-cover-meta>'+esc(metaLine)+'</p>':'') +
        bodySectionsHtml +
        manualHtml;
      if (!m?.entities?.length && !m?.relationships?.length && !bodySectionsHtml.trim()) {
        const empty = document.createElement('p');
        empty.textContent = t('Import an ER diagram or add entities in designER to populate this report.',
          'Importa un diagramma ER o aggiungi entità in designER per compilare la relazione.',
          '导入 ER 图或在 designER 中添加实体，即可生成报告。');
        stage.append(empty);
      }
      const picture=stage.querySelector(':scope > svg,:scope > img[alt=designER]')
      if(picture){
        picture.setAttribute('role','button')
        picture.setAttribute('tabindex','0')
        picture.setAttribute('aria-haspopup','dialog')
        picture.setAttribute('aria-label',t('Enlarge ER diagram','Ingrandisci diagramma ER','放大 ER 图'))
      }
      contents()
      stage.dataset.language=fields.language
      lastRenderKey=renderKey
      window.nkMotion?.enter(stage,'panel')
      return fields;
    };
    $('#outlang').value =
      str('language') || { en: '0', it: '1', zh: '2' }[document.documentElement.lang.slice(0, 2)] || '0';
    $('#reportFont').value=fontKey(str('reportFont'))
    if (str('paper') === 'A3') $('#paper').value = 'A3';
    if (str('orientation') === 'landscape') $('#orientation').value = 'landscape';
    const layoutSelect=main.querySelector<HTMLSelectElement>('#reportPreset')!
    const removeButton=$('[data-do=removeLayout]')
    const identify=()=>{
      const checks=readCurrentSections()
      const equals=(order:ReportSectionKey[],flags:ReportSections)=>sectionOrder.every((key,i)=>order[i]===key&&flags[key]===checks[key])
      const custom=[...layouts].find(([,x])=>equals(x.order,x.checks)&&(!x.format||JSON.stringify(x.format)===JSON.stringify(formatting())))
      const standard=Object.entries(presets).find(([,keys])=>normalizeSectionOrder(keys).every((key,i)=>sectionOrder[i]===key&&checks[key]===keys.includes(key)))
      layoutSelect.value=custom?.[0]??standard?.[0]??''
      removeButton.hidden=!custom
    }
    a.saveLayout=async()=>{
      const name=(await WS.ask(t('Template name','Nome modello','模板名称')))?.trim()
      if(!name||signal.aborted)return
      if([...layouts.values()].some(x=>x.name===name))throw Error(t('Name already used','Nome già usato','名称已存在'))
      const key=prefix+crypto.getRandomValues(new Uint32Array(4)).join('-')
      const item={name,order:[...sectionOrder],checks:readCurrentSections(),format:formatting()}
      localStorage.setItem(key,JSON.stringify(item))
      layouts.set(key,item)
      layoutSelect.add(new Option(name,key))
      layoutSelect.value=key
      removeButton.hidden=false
    }
    a.removeLayout=async()=>{
      const key=layoutSelect.value,item=layouts.get(key)
      if(!item||!await confirmRemoval(t,t('Delete template','Elimina modello','删除模板')+' · '+item.name)||signal.aborted)return
      localStorage.removeItem(key)
      layouts.delete(key)
      Array.from(layoutSelect.options).find(o=>o.value===key)?.remove()
      identify()
    }
    const stage=$('#paperBody'),controls=$('#pageControls'),toggle=$('[data-do=pages]')
    const proofNav=$('#proofNav'),proofButton=$('[data-do=proof]')
    let proof:ReturnType<typeof printProof>|undefined
    const picker=$('#sheetPicker'),number=$('#sheetNumber')
    const previous=$('[data-do=prevSheet]'),next=$('[data-do=nextSheet]')
    let index=0,pages=1,width=0,stride=0,frame=0
    let cancelTurn:((settle?:boolean)=>void)|undefined
    const clamp=(n:number)=>Math.max(0,Math.min(pages-1,n))
    function selectPage(n:number){
      index=clamp(n)
      if(!proofNav.hidden)proof?.select(index)
      const label=(index+1)+' / '+pages
      if(number.textContent===label)return
      number.textContent=label
      picker.max=String(pages)
      picker.value=String(index+1)
      picker.setAttribute('aria-valuetext',label)
      picker.disabled=pages<=1
      previous.disabled=index===0
      next.disabled=index===pages-1
    }
    function stopTurn(){
      cancelTurn?.(false)
      cancelTurn=undefined
    }
    // CSS gives each column and its two gutters exactly one viewport.
    // Keep a logical page through reflow rather than reusing a pixel offset.
    function showPage(){
      if(controls.hidden)return
      if(!proofNav.hidden)proof?.fit()
      if(!stage.clientWidth)return
      const w=stage.clientWidth,total=Math.max(1,Math.round(stage.scrollWidth/w))
      const step=total===1?w:(stage.scrollWidth-w)/(total-1)
      if(proofNav.hidden&&w===width&&pages===total&&step===stride)return
      stride=step
      stopTurn()
      width=w
      pages=total
      selectPage(index)
      stage.scrollLeft=Math.round(index*stride)
      if(!proofNav.hidden)proof?.layout(pages,index,stride)
    }
    function goTo(n:number,animate=true){
      if(controls.hidden)return
      stopTurn()
      selectPage(n)
      const from=stage.scrollLeft,delta=Math.round(index*stride)-from
      const motion=window.nkMotion
      if(!animate||Math.abs(delta)<1||!motion?.enabled('page')){
        stage.scrollLeft=Math.round(index*stride)
        return
      }
      cancelTurn=motion.tween('page',260,t=>{
        stage.scrollLeft=from+delta*t
        if(t===1)cancelTurn=undefined
      })
    }
    let pagination=0
    const queuePages=()=>{
      if(!controls.hidden&&!pagination)pagination=requestAnimationFrame(()=>{pagination=0;showPage()})
    }
    const changes=new MutationObserver(queuePages)
    changes.observe(stage,{childList:true,subtree:true,characterData:true,attributes:true,
      attributeFilter:['data-stock','data-orientation','data-font']})
    stage.addEventListener('load',showPage,{capture:true,signal})
    const resize=new ResizeObserver(queuePages)
    resize.observe(stage)
    resize.observe(main)
    signal.addEventListener('abort',()=>{
      stopTurn()
      resize.disconnect()
      changes.disconnect()
      cancelAnimationFrame(pagination)
      cancelAnimationFrame(frame)
    },{once:true})
    for(const type of ['pointerdown','wheel','touchstart'])stage.addEventListener(type,stopTurn,{signal,passive:true})
    stage.addEventListener('scroll',()=>{
      if(controls.hidden||cancelTurn||frame)return
      frame=requestAnimationFrame(()=>{
        frame=0
        if(!cancelTurn&&!controls.hidden&&width&&stage.clientWidth===width)selectPage(Math.round(stage.scrollLeft/stride))
      })
    },{signal,passive:true})
    stage.addEventListener('scrollend',()=>{
      if(!cancelTurn&&!controls.hidden&&width&&stage.clientWidth===width){
        const nearest=clamp(Math.round(stage.scrollLeft/stride))
        if(Math.abs(stage.scrollLeft-nearest*stride)>1)goTo(nearest)
      }
    },{signal})
    stage.addEventListener('keydown',e=>{
      if(controls.hidden||e.target!==stage||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
      const target=({ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:pages-1} as Record<string,number>)[e.key]
      if(target===undefined)return
      e.preventDefault()
      goTo(target)
    },{signal})
    for(const control of [toggle,proofButton]){
      control.setAttribute('aria-pressed','false')
      control.setAttribute('aria-controls','pageControls paperBody')
    }
    a.pages=()=>preview(false)
    a.proof=()=>preview(true)
    function pageOf(item:Element){
      const bounds=stage.getBoundingClientRect()
      const scale=bounds.width/stage.clientWidth
      const first=item.getClientRects()[0]
      return first&&stride&&scale?clamp(Math.floor(((first.left-bounds.left)/scale+stage.scrollLeft+.5)/stride)):index
    }
    function readingAnchor(){
      if(controls.hidden||!index)return
      const box=stage.getBoundingClientRect()
      for(const item of stage.children){
        for(const rect of item.getClientRects()){
          if(rect.left<box.left-1||rect.left>=box.right||!rect.height)continue
          if(item.matches('.ws-table,pre')){
            for(const line of item.querySelectorAll('tbody tr,[data-check-source]')){
              const r=line.getClientRects()[0]
              if(r&&r.left>=box.left-1&&r.left<box.right)return line
            }
          }
          if(item.getClientRects().length===1)return item
        }
      }
    }
    function preview(physical:boolean){
      stopTurn()
      const anchor=readingAnchor()
      const current=physical?proofButton:toggle
      controls.hidden=current.getAttribute('aria-pressed')==='true'
      proofNav.hidden=controls.hidden||!physical
      if(!proofNav.hidden)proof??=printProof(stage,proofNav,t,goTo)
      toggle.setAttribute('aria-pressed',String(!controls.hidden&&!physical))
      proofButton.setAttribute('aria-pressed',String(!proofNav.hidden))
      stage.classList.toggle('nk-paged',!controls.hidden)
      stage.classList.toggle('nk-proof',!proofNav.hidden)
      if(!controls.hidden){
        stage.tabIndex=0
        stage.setAttribute('aria-label',current.textContent||'')
      }else{
        stage.removeAttribute('tabindex')
        stage.removeAttribute('aria-label')
      }
      width=0
      showPage()
      if(anchor&&!controls.hidden)goTo(pageOf(anchor),false)
      effect(stage,'page',[{opacity:.68,translate:'0 6px'},{opacity:1,translate:'0 0'}],210,springOpen)
      if(!controls.hidden)effect(controls,'page',[{opacity:0,translate:'0 -5px'},{opacity:1,translate:'0 0'}],190,springOpen)
    }
    a.prevSheet=()=>goTo(index-1)
    a.nextSheet=()=>goTo(index+1)
    const edited=new WeakMap<HTMLElement,string>()
    main.oninput = main.onchange = event => {
      // Navigation does not edit the report or produce an autosave.
      if(event.target instanceof Node&&proofNav.contains(event.target))return
      if(event.target===picker){goTo(picker.valueAsNumber-1,false);return}
      const field=event.target
      if(field instanceof HTMLSelectElement||field instanceof HTMLInputElement&&field.type==='checkbox'){
        if(event.type!=='change')return
      }else if(event.type==='change'&&field instanceof HTMLElement&&edited.get(field)===(field as HTMLInputElement).value)return
      else if(field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement)edited.set(field,field.value)
      if(event.target instanceof HTMLSelectElement&&event.target.id==='reportPreset'){
        if(event.type!=='change'||!sectionsHost)return
        const preset=presets[event.target.value]
        const item=layouts.get(event.target.value)
        removeButton.hidden=!item
        if(!preset&&!item)return
        if(item?.format){
          $('#reportFont').value=item.format.font
          $('#paper').value=item.format.paper
          $('#orientation').value=item.format.orientation
        }
        sectionOrder=normalizeSectionOrder(item?.order??preset)
        const checks={...(item?.checks??defaultSections)}
        if(!item)for(const key of defaultSectionOrder)checks[key]=preset.includes(key)
        renderSectionOrderControls(sectionsHost,checks)
        save('report',render(true))
        showPage()
        return
      }
      if(event.target instanceof HTMLElement&&event.target.matches('[data-sec],#reportFont,#paper,#orientation'))identify()

      save('report', render())
      queuePages()
      if(event.target instanceof HTMLSelectElement&&event.target.matches('#paper,#orientation'))
        effect($('#paperBody'),'page',[{opacity:.52,transform:'scale(.989)'},{opacity:1,transform:'none'}],180,springOpen)
    }
    function locate(event:Event){
      if(!(event.target instanceof Element))return
      const source=event.target.closest<HTMLElement>('[data-check-source]')?.dataset.checkSource
      if(!source||event.type==='click'&&window.getSelection()?.type==='Range')return
      const target=JSON.parse(source)
      const list=target.kind==='entity'?m?.entities:m?.relationships
      if(!list?.some(row=>row.id===target.id))return
      event.preventDefault()
      WS.focusResult={...target,report:WS.id}
      returnToCheck={project:WS.id,source,mode:controls.hidden?'flow':proofNav.hidden?'pages':'proof'}
      location.hash='#/tools/er'
    }
    stage.addEventListener('click',locate,{signal})
    stage.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)locate(e)},{signal})
    render();identify()
    const returning=returnToCheck
    returnToCheck=undefined
    if(returning?.project===WS.id)requestAnimationFrame(()=>{
      if(signal.aborted)return
      const destination=Array.from(stage.querySelectorAll<HTMLElement>('[data-check-source]')).find(el=>el.dataset.checkSource===returning.source)
        ??stage.querySelector<HTMLElement>('[data-check-lines]')
      if(!destination)return
      if(returning.mode!=='flow'){preview(returning.mode==='proof');goTo(pageOf(destination),false)}
      destination.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
      destination.focus({preventScroll:true})
    })
    a.regenerate = () => {
      save('report', render(true))
      effect($('#paperBody'),'page',[{opacity:.52,transform:'scale(.989)'},{opacity:1,transform:'none'}],180,springOpen)
    };
    function cleanDocument(){
      const copy=stage.cloneNode(true) as HTMLElement
      for(const line of copy.querySelectorAll('[data-check-source]'))line.replaceWith(line.textContent||'')
      return copy
    }
    a.docx = async () => {
      const copy=cleanDocument();
      const name=(v('cover').trim() || current().name).replace(/[\\/:*?"<>|]/g,'-');
      await load('assets/vendor/word.js');
      const blob=await word(copy,v('paper'),v('orientation')==='landscape');
      return download(name+'.docx',blob,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    };
    a.print = () => {
      const style = document.createElement('style');
      style.textContent = '@page{size:' + v('paper') + ' ' + v('orientation') + '; margin:14mm; @bottom-center {font:9pt Arial;color:#646579;content:counter(page) " / " counter(pages)}}';
      document.head.append(style);
      // beforeprint confirms that a print view was prepared. Browsers do not
      // expose whether the user saved a PDF or cancelled the system dialog.
      let prepared=false
      const ready=()=>{prepared=true}
      window.addEventListener('beforeprint',ready,{once:true})
      try{window.print()}finally{
        window.removeEventListener('beforeprint',ready)
        style.remove()
      }
      if(prepared&&main.isConnected)$('[data-do=print]').dispatchEvent(new Event('nk:preview',{bubbles:true}))
    };
    a.word = () =>
      dl(current().name + '.html', '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
        esc(current().name) + '</title><style>nav a{display:block}body{max-width:960px;margin:4% auto;padding:16px;font:16px/1.5 '+fonts[fontKey(v('reportFont'))]+';color:#222}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:8px;text-align:left}pre{white-space:pre-wrap}svg,img{max-width:100%}svg{width:100%}h2,h3{break-after:avoid}tr{break-inside:avoid}</style>' + cleanDocument().innerHTML);
    a.latex = () => {
      const name=(v('cover').trim() || current().name).replace(/[\\/:*?"<>|]/g,'-');
      const tex=buildLatexReport({
        model:m,
        meta:{
          title:v('cover').trim()||current().name,
          school:v('school'),
          student:v('student'),
          author:valOf('author'),
          organization:valOf('organization'),
          version:valOf('reportVersion'),
          notes:v('requirements'),
          manualNotes:v('manualNotes')
        },
        sections:readCurrentSections(),
        sectionOrder,
        extras:latexData?latexData(m,rt):undefined,
        rt
      });
      dl(name+'.tex',tex);
    };
  };
  return mount
}
  async function reportFrom(file:File, parsed:unknown,{t,load,check,parse,create}:{t:Translate,load:(url:string)=>Promise<unknown>,check:(raw:unknown)=>void,parse:(raw:unknown)=>Model,create:(name:string,data:object,page:string)=>Promise<unknown>}) {
    if (file.size > 32 * 1024 * 1024) throw Error(t('Maximum 32 MB','Massimo 32 MB','文件上限为 32 MB'));
    if (!('DDB_ER_IMPORT' in window)) await load('assets/js/er.js');
    let model;
    try {
      const raw = parsed || JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      check(raw);
      model = parse(raw);
    } catch {
      throw Error(t('Select a valid ER model with at least one node.', 'Scegli un modello ER valido con almeno un nodo.', '请选择至少包含一个节点的有效 ER 模型。'));
    }
    const name = file.name.replace(/\.[^.]+$/, '') || model.name;
    return create(name, {data:{er:{model}}}, 'report');
  }
export {report,reportFrom,type Model,type Hooks as ReportHooks}
