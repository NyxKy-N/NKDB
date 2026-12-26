import {h,render} from 'vue'
type Column={name:string,type:string,pk?:boolean,uniq?:boolean,nn?:boolean,fk?:{table:string,column:string}}
type Table={name:string,sourceLabel?:string,columns:Column[],uniqueGroups?:string[][],checks?:string[]}
type Schema={tables:Table[],notes:string[],warnings?:string[]}
type T=(en:string,it:string,zh:string)=>string
const DIALECTS=['PostgreSQL','MySQL','SQLite','MariaDB','SQL Server','Oracle'] as const
function schema(host:HTMLElement,m:Schema|undefined,t:T,dialect='PostgreSQL'){
  const title=(label:string,count?:number)=>h('div',{class:'insp-title'},[label,count?h('span',{class:'hint'},count):null])
  const action=(act:string,label:string)=>h('button',{'data-act':act,type:'button',
    class:['btn btn--sm',act==='send-translater'?'btn--primary':''],
    'data-sql-feature':act==='export-sql'?act:null},label)
  const column=(c:Column)=>h('div',{class:'schema-col'},[
    h('span',{class:'cn'},c.name),
    c.fk?h('span',{class:'hint',style:{fontSize:'10px'}},'→ '+c.fk.table+'.'+c.fk.column):null,
    h('span',{class:'badges'},[
      c.pk?h('span',{class:'badge badge--pk'},'PK'):null,
      c.fk?h('span',{class:'badge badge--fk'},'FK'):null,
      c.uniq?h('span',{class:'badge badge--uniq'},'UNIQUE'):null,
      c.nn&&!c.pk?h('span',{class:'badge'},'NOT NULL'):null
    ]),h('span',{class:'ct'},c.type)
  ])
  const table=(item:Table)=>h('div',{class:'schema-table'},[
    h('div',{class:'schema-table-head'},[item.name,h('span',{class:'src'},item.sourceLabel||'')]),
    ...item.columns.map(column),
    ...(item.uniqueGroups||[]).map(g=>h('div',{class:'schema-uniq-row'},'UNIQUE ('+g.join(', ')+')')),
    ...(item.checks||[]).map(chk=>h('div',{class:'schema-uniq-row'},'CHECK ('+chk+')'))
  ])
  const dialectSelect=!__EXAM__?h('select',{
    class:'schema-dialect-select',
    'data-act':'schema-dialect',
    'data-sql-feature':'export-sql',
    'aria-label':t('SQL dialect','Dialetto SQL','SQL 方言'),
    value:dialect
  },DIALECTS.map(d=>h('option',{key:d,value:d,selected:d===dialect},d))):null
  render(h('div',{class:'insp'},!m?.tables.length?[
    h('div',{class:'insp-empty'},t('Add an entity with attributes.','Aggiungi un’entità con attributi.','请先添加实体和属性。'))
  ]:[
    h('div',{class:'insp-section'},[
      title(t('Logical schema','Schema logico','逻辑关系模式'),m.tables.length),
      h('div',{class:'schema-actions'},[
        action('copy-schema',t('Copy schema','Copia schema','复制模式')),
        dialectSelect,
        action('export-sql',t('Export SQL','Esporta SQL','导出 SQL')),
        action('send-translater',t('Practice in translatER','Esercitati in translatER','去 translatER 练习')),
        !__EXAM__?action('send-noer',t('Send to noER','Invia a noER','发送到 noER')):null
      ]),...m.tables.map(table)
    ]),
    m.warnings?.length?h('div',{class:'insp-section schema-warnings'},[
      title(t('Warnings','Avvisi','重构警告'),m.warnings.length),
      h('div',{class:'check-list'},m.warnings.map(w=>h('div',{class:'check-item warn'},[h('span',{class:'cdot'}),h('span',{class:'cmsg'},w)])))
    ]):null,
    m.notes.length?h('div',{class:'insp-section'},[
      title(t('Steps','Passaggi','重构步骤')),
      h('div',{class:'schema-notes'},m.notes.map((n,i)=>h('div',{class:'schema-note'},[h('span',{class:'n'},(i+1)+'.'),h('span',n)])))
    ]):null
  ]),host)
}
declare const __EXAM__:boolean
if(!__EXAM__)Object.assign(window,{nkSchema:schema})
