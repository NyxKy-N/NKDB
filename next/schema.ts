import {reactElement,classNames,nativeRef,mount as mountRoot} from './react-ui'
type Column={name:string,type:string,pk?:boolean,uniq?:boolean,nn?:boolean,fk?:{table:string,column:string}}
type Table={name:string,sourceLabel?:string,columns:Column[],uniqueGroups?:string[][],checks?:string[]}
type Schema={tables:Table[],notes:string[],warnings?:string[]}
type T=(en:string,it:string,zh:string)=>string
const DIALECTS=['PostgreSQL','MySQL','SQLite','MariaDB','SQL Server','Oracle'] as const
function schema(host:HTMLElement,m:Schema|undefined,t:T,dialect='PostgreSQL'){
  const title=(label:string,count?:number)=>reactElement('div',{className:'insp-title'},[label,count?reactElement('span',{className:'hint'},count):null])
  const action=(act:string,label:string)=>reactElement('button',{'data-act':act,type:'button',
    className:classNames(['btn btn--sm',act==='send-translater'?'btn--primary':'']),
    'data-sql-feature':act==='export-sql'?act:null},label)
  const column=(c:Column)=>reactElement('div',{className:'schema-col'},[
    reactElement('span',{className:'cn'},c.name),
    c.fk?reactElement('span',{className:'hint',style:{fontSize:'10px'}},'→ '+c.fk.table+'.'+c.fk.column):null,
    reactElement('span',{className:'badges'},[
      c.pk?reactElement('span',{className:'badge badge--pk'},'PK'):null,
      c.fk?reactElement('span',{className:'badge badge--fk'},'FK'):null,
      c.uniq?reactElement('span',{className:'badge badge--uniq'},'UNIQUE'):null,
      c.nn&&!c.pk?reactElement('span',{className:'badge'},'NOT NULL'):null
    ]),reactElement('span',{className:'ct'},c.type)
  ])
  const table=(item:Table)=>reactElement('div',{className:'schema-table'},[
    reactElement('div',{className:'schema-table-head'},[item.name,reactElement('span',{className:'src'},item.sourceLabel||'')]),
    ...item.columns.map(column),
    ...(item.uniqueGroups||[]).map(g=>reactElement('div',{className:'schema-uniq-row'},'UNIQUE ('+g.join(', ')+')')),
    ...(item.checks||[]).map(chk=>reactElement('div',{className:'schema-uniq-row'},'CHECK ('+chk+')'))
  ])
  const dialectSelect=!__EXAM__?reactElement('select',{
    className:'schema-dialect-select',
    'data-act':'schema-dialect',
    'data-sql-feature':'export-sql',
    'aria-label':t('SQL dialect','Dialetto SQL','SQL 方言'),ref:nativeRef({
    value:dialect})
  },DIALECTS.map(d=>reactElement('option',{key:d,value:d,selected:d===dialect},d))):null
  mountRoot(reactElement('div',{className:'insp'},!m?.tables.length?[
    reactElement('div',{className:'insp-empty'},t('Add an entity with attributes.','Aggiungi un’entità con attributi.','请先添加实体和属性。'))
  ]:[
    reactElement('div',{className:'insp-section'},[
      title(t('Logical schema','Schema logico','逻辑关系模式'),m.tables.length),
      reactElement('div',{className:'schema-actions'},[
        action('copy-schema',t('Copy schema','Copia schema','复制模式')),
        dialectSelect,
        action('export-sql',t('Export SQL','Esporta SQL','导出 SQL')),
        action('send-translater',t('Practice in translatER','Esercitati in translatER','去 translatER 练习')),
        !__EXAM__?action('send-noer',t('Send to noER','Invia a noER','发送到 noER')):null
      ]),...m.tables.map(table)
    ]),
    m.warnings?.length?reactElement('div',{className:'insp-section schema-warnings'},[
      title(t('Warnings','Avvisi','重构警告'),m.warnings.length),
      reactElement('div',{className:'check-list'},m.warnings.map(w=>reactElement('div',{className:'check-item warn'},[reactElement('span',{className:'cdot'}),reactElement('span',{className:'cmsg'},w)])))
    ]):null,
    m.notes.length?reactElement('div',{className:'insp-section'},[
      title(t('Steps','Passaggi','重构步骤')),
      reactElement('div',{className:'schema-notes'},m.notes.map((n,i)=>reactElement('div',{className:'schema-note'},[reactElement('span',{className:'n'},(i+1)+'.'),reactElement('span',null,n)])))
    ]):null
  ]),host)
}
declare const __EXAM__:boolean
export const nkSchema=__EXAM__?undefined:schema
