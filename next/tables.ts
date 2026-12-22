import {h,render,Fragment,type VNode} from 'vue'
import {actions as fkActions,checkReferences,targetOf,type Reference} from './tr-reference'

declare const __EXAM__:boolean
export type Translate=(en:string,it:string,zh:string)=>string
export type SourceRef={tool:'er',id:string,name:string,type?:string,role?:string}
export type IndexDef={name:string,columns:string[],unique?:boolean}
export type Field={
  name:string
  pk:boolean
  fk:boolean
  id:string
  sources?:SourceRef[]
  _ord?:number
  _type?:string
  _nn?:boolean
  _uniq?:boolean
  _auto?:boolean
  _default?:string
  _check?:string
  _comment?:string
  _fk?:Reference|null
  _fkGroup?:string
}
export type Table={
  id:string
  name:string
  attrs:Field[]
  sources?:SourceRef[]
  dependencies?:{left:string[],right:string[]}[]
  atomic?:boolean
  _uniqueGroups?:string[][]
  _indexes?:IndexDef[]
  _checks?:string[]
  _ddl?:string
}
type Source={name:string,attributes?:unknown[]}

export const SQL_DIALECTS=['PostgreSQL','MySQL','SQLite','MariaDB','SQL Server','Oracle'] as const
export type SqlDialect=typeof SQL_DIALECTS[number]

function names(model?:{entities:Source[],relationships:Source[]}){
  const list:{name:string,kind:string,attrs:unknown[]}[]=[]
  if(model)for(const kind of ['entity','relationship']){
    for(const n of kind==='entity'?model.entities:model.relationships)
      if(n.name)list.push({kind,name:n.name,attrs:n.attributes||[]})
  }
  return list
}
function match(model:Parameters<typeof names>[0],value:string){
  const name=String(value||'').trim().toUpperCase()
  return name?names(model).find(n=>n.name.toUpperCase()===name)||null:null
}
function order(t:{attrs:{pk:boolean,fk:boolean,_ord?:number}[]}){
  const groups:{pk:boolean,fk:boolean,_ord?:number}[][]=[[],[],[]]
  for(const [i,a] of (t.attrs||[]).entries()){
    if(typeof a._ord!=='number')a._ord=i
    groups[a.pk?0:a.fk?1:2].push(a)
  }
  t.attrs=groups.flatMap(g=>g.sort((a,b)=>a._ord!-b._ord!))
}
function add(t:{attrs:Field[]},raw:string,uid:(kind:string)=>string){
  const existing=new Set(t.attrs.map(a=>a.name.toUpperCase()))
  for(const part of String(raw||'').split(/[,，\r\n]/)){
    const name=part.trim(),key=name.toUpperCase()
    if(!key||existing.has(key))continue
    existing.add(key)
    t.attrs.push({id:uid('a'),name,pk:false,fk:false})
  }
  order(t)
}

export function columnHasIndex(t:Table,colName:string){
  return !!(t._indexes||[]).some(ix=>ix.columns.length===1&&ix.columns[0]===colName)
}

export function toggleColumnIndex(t:Table,colName:string,unique=false){
  const list=t._indexes??=[]
  const idx=list.findIndex(ix=>ix.columns.length===1&&ix.columns[0]===colName)
  if(idx>=0)list.splice(idx,1)
  else list.push({name:'idx_'+(t.name||'tbl').toLowerCase()+'_'+colName.toLowerCase(),columns:[colName],unique})
}

function collectFkGroups(t:Table){
  const orderList:{rule:Reference,target:string,cols:string[],refs:string[]}[]=[]
  const byKey:Record<string,{rule:Reference,target:string,cols:string[],refs:string[]}>=Object.create(null)
  for(const a of t.attrs||[]){
    if(!(a.fk&&a._fk&&a._fk.table&&a._fk.column))continue
    const groupKey=a._fkGroup?'manual:'+a._fkGroup:a._fk.group?'ref:'+a._fk.group:'col:'+a.name
    const k=groupKey+'|'+a._fk.table
    if(!byKey[k]){
      byKey[k]={rule:a._fk,target:a._fk.table,cols:[],refs:[]}
      orderList.push(byKey[k])
    }
    byKey[k].cols.push(a.name)
    byKey[k].refs.push(a._fk.column)
  }
  return orderList
}

function inferDdlType(a:Field){
  const schema=(typeof window!=='undefined'?(window as Window&{ERSCHEMA?:{inferType?:(name:string)=>string}}).ERSCHEMA:undefined)
  return a._type?String(a._type).toUpperCase():schema?.inferType?.(a.name)||'VARCHAR(255)'
}

export function generateDialectDdl(tables:Table[],modelName='',dialect:string='PostgreSQL'){
  if(typeof __EXAM__!=='undefined'&&__EXAM__)return ''
  const valid=(tables||[]).filter(t=>t.name&&t.attrs.length)
  if(tables?.some(t=>t.name&&!t.attrs.length))return '-- ERROR: A named table has no columns'
  if(!valid.length)return ''

  const mysql=dialect==='MySQL'||dialect==='MariaDB'
  const sqlite=dialect==='SQLite'
  const mssql=dialect==='SQL Server'
  const oracle=dialect==='Oracle'

  const q=(name:string)=>{
    if(mysql)return '`'+name.replace(/`/g,'``')+'`'
    if(mssql)return '['+name.replace(/\]/g,']]')+']'
    return '"'+name.replace(/"/g,'""')+'"'
  }
  const safe=(s:string)=>String(s).replace(/[\r\n\0]/g,' ')
  const lit=(s:string)=>"'"+safe(s).replace(/'/g,"''")+"'"

  const mapType=(value:string)=>{
    const type=value.trim().toUpperCase().replace(/\s+/g,' ')
    if(sqlite){
      if(/^(INT|INTEGER|SMALLINT|BIGINT|BOOLEAN|BOOL)$/.test(type))return 'INTEGER'
      if(/^(JSON|UUID|DATE|TIME|TIMESTAMP)$/.test(type))return 'TEXT'
      if(/^(BINARY|BYTEA|BLOB)$/.test(type))return 'BLOB'
    }else if(mysql){
      if(type==='UUID')return 'CHAR(36)'
      if(type==='BYTEA')return 'BLOB'
    }else if(mssql){
      if(type==='BOOLEAN'||type==='BOOL')return 'BIT'
      if(type==='UUID')return 'UNIQUEIDENTIFIER'
      if(type==='BYTEA'||type==='BLOB')return 'VARBINARY(MAX)'
      if(type==='TEXT')return 'NVARCHAR(MAX)'
      if(type==='JSON')return 'NVARCHAR(MAX)'
      if(type==='TIMESTAMP')return 'DATETIME2'
      if(type==='DOUBLE'||type==='DOUBLE PRECISION')return 'FLOAT'
      if(/^VARCHAR\((\d+)\)$/.test(type))return type.replace(/^VARCHAR/,'NVARCHAR')
    }else if(oracle){
      if(type==='BOOLEAN'||type==='BOOL')return 'NUMBER(1)'
      if(type==='INT'||type==='INTEGER')return 'NUMBER(10)'
      if(type==='BIGINT')return 'NUMBER(19)'
      if(type==='SMALLINT')return 'NUMBER(5)'
      if(type==='TEXT'||type==='JSON')return 'CLOB'
      if(type==='UUID')return 'RAW(16)'
      if(type==='BYTEA')return 'BLOB'
      if(/^VARCHAR\((\d+)\)$/.test(type))return type.replace(/^VARCHAR/,'VARCHAR2')
      if(/^DECIMAL\(/.test(type))return type.replace(/^DECIMAL/,'NUMBER')
    }else{
      if(type==='DOUBLE')return 'DOUBLE PRECISION'
      if(type==='BLOB'||type==='BINARY')return 'BYTEA'
    }
    return type
  }

  const header=['-- SQL DDL generated by NKDB translatER ('+safe(dialect)+')']
  if(modelName)header.push('-- Model: '+safe(modelName))
  if(sqlite)header.push('PRAGMA foreign_keys = ON;')

  const errors=checkReferences(valid,en=>en)
  const enc=typeof TextEncoder!=='undefined'?new TextEncoder():null
  for(const t of valid)for(const id of [t.name,...t.attrs.map(a=>a.name)]){
    if(mysql&&Array.from(id).length>64)errors.push('Identifier too long: '+id)
    else if((mssql||oracle)&&Array.from(id).length>128)errors.push('Identifier too long: '+id)
    else if(!mysql&&!sqlite&&!mssql&&!oracle&&(enc?enc.encode(id).length:id.length)>63)errors.push('Identifier too long: '+id)
  }
  const distinct=(values:string[])=>values.every(n=>n.trim()&&!n.includes('\0'))&&new Set(values).size===values.length
  if(!distinct(valid.map(t=>t.name)))errors.push('Duplicate or invalid table name')

  const constraints:string[]=[]
  const indexes:string[]=[]
  const comments:string[]=[]
  const notes:string[]=[]

  const stmts=valid.map(t=>{
    if(!distinct(t.attrs.map(a=>a.name)))errors.push('Duplicate or invalid column in '+t.name)
    const keys=t.attrs.filter(a=>a.pk)
    const lines=t.attrs.map(a=>{
      const type=mapType(inferDdlType(a))
      if(!/^[A-Z][A-Z0-9_ ]*(?:\(\s*(?:\d{1,5}(?:,\s*\d{1,5})?|MAX)\s*\))?(?:\s+UNSIGNED)?$/i.test(type)){
        errors.push('Invalid type: '+t.name+'.'+a.name)
      }
      const parts=['  '+q(a.name)+' '+type]
      if(a._auto){
        if(sqlite&&a.pk&&keys.length===1&&type==='INTEGER'){
          parts.push('PRIMARY KEY AUTOINCREMENT')
        }else if(mysql){
          parts.push('AUTO_INCREMENT')
          if(a.pk&&keys.length===1)parts.push('PRIMARY KEY')
        }else if(mssql){
          parts.push('IDENTITY(1,1)')
          if(a.pk&&keys.length===1)parts.push('PRIMARY KEY')
        }else if(!sqlite){
          parts.push('GENERATED BY DEFAULT AS IDENTITY')
          if(a.pk&&keys.length===1)parts.push('PRIMARY KEY')
        }else if(a.pk&&keys.length===1){
          parts.push('PRIMARY KEY')
        }
      }else if(a.pk&&keys.length===1){
        parts.push('PRIMARY KEY')
      }
      if(!a.pk&&a._nn)parts.push('NOT NULL')
      else if(a.pk&&keys.length>1)parts.push('NOT NULL')
      if(a._uniq)parts.push('UNIQUE')
      if(a._default)parts.push('DEFAULT '+safe(a._default))
      if(a._check)parts.push('CHECK ('+safe(a._check)+')')
      if(a._comment){
        if(mysql)parts.push('COMMENT '+lit(a._comment))
        else if(oracle||(!sqlite&&!mssql))comments.push('COMMENT ON COLUMN '+q(t.name)+'.'+q(a.name)+' IS '+lit(a._comment)+';')
        else comments.push('-- Comment on '+q(t.name)+'.'+q(a.name)+': '+safe(a._comment))
      }
      return parts.join(' ')
    })
    if(keys.length>1)lines.push('  PRIMARY KEY ('+keys.map(a=>q(a.name)).join(', ')+')')
    for(const g of t._uniqueGroups||[])if(g.length){
      if(!distinct(g)||g.some(name=>!t.attrs.some(a=>a.name===name)))errors.push('Invalid UNIQUE: '+t.name)
      else lines.push('  UNIQUE ('+g.map(q).join(', ')+')')
    }
    for(const chk of t._checks||[])if(chk.trim()){
      lines.push('  CHECK ('+safe(chk)+')')
    }
    const fkNames=new Set<string>()
    for(const f of collectFkGroups(t)){
      const r=f.rule
      if(r.name&&fkNames.has(r.name))errors.push('Duplicate constraint: '+r.name)
      if(r.name)fkNames.add(r.name)
      let delClause=''
      if(r.onDelete&&r.onDelete!=='NO ACTION'){
        if(mssql&&r.onDelete==='RESTRICT'){
          delClause=' ON DELETE NO ACTION'
          notes.push('-- NOTE: SQL Server maps RESTRICT to NO ACTION on '+t.name+' ('+f.cols.join(', ')+')')
        }else if(oracle&&(r.onDelete==='RESTRICT'||r.onDelete==='SET DEFAULT')){
          notes.push('-- NOTE: Oracle does not support ON DELETE '+r.onDelete+' on '+t.name+' ('+f.cols.join(', ')+')')
        }else{
          delClause=' ON DELETE '+r.onDelete
        }
      }
      let updClause=''
      if(r.onUpdate&&r.onUpdate!=='NO ACTION'){
        if(oracle){
          notes.push('-- NOTE: Oracle does not support ON UPDATE '+r.onUpdate+' on '+t.name+' ('+f.cols.join(', ')+')')
        }else if(mssql&&r.onUpdate==='RESTRICT'){
          updClause=' ON UPDATE NO ACTION'
          notes.push('-- NOTE: SQL Server maps RESTRICT to NO ACTION on '+t.name+' ('+f.cols.join(', ')+')')
        }else{
          updClause=' ON UPDATE '+r.onUpdate
        }
      }
      const clause=(r.name?'CONSTRAINT '+q(r.name)+' ':'')+
        'FOREIGN KEY ('+f.cols.map(q).join(', ')+') REFERENCES '+q(f.target)+' ('+f.refs.map(q).join(', ')+')'+
        delClause+updClause
      if(sqlite)lines.push('  '+clause)
      else constraints.push('ALTER TABLE '+q(t.name)+' ADD '+clause+';')
    }
    for(const ix of t._indexes||[])if(ix.columns.length){
      const ixName=ix.name||('idx_'+t.name.toLowerCase()+'_'+ix.columns.join('_').toLowerCase())
      indexes.push('CREATE '+(ix.unique?'UNIQUE ':'')+'INDEX '+q(ixName)+' ON '+q(t.name)+' ('+ix.columns.map(q).join(', ')+');')
    }
    return 'CREATE TABLE '+q(t.name)+' (\n'+lines.join(',\n')+'\n);'
  })

  if(errors.length)return errors.map(e=>'-- ERROR: '+safe(e)).join('\n')
  return [header.join('\n'),...stmts,...constraints,...indexes,...comments,...notes].filter(Boolean).join('\n\n')
}

export type TableViewHooks={
  match:(name:string)=>{name:string}|null
  t:Translate
  exam:boolean
  inputs:Map<string,HTMLInputElement>
  onMutate:(table:Table)=>void
  onEditField:(table:Table,field:Field,bind:boolean)=>void
  onDependencies?:(table:Table)=>void
}

export function renderTableView(host:HTMLElement,tables:Table[],hooks:TableViewHooks){
  const {match:findMatch,t,exam,inputs,onMutate,onEditField,onDependencies}=hooks
  if(!tables.length){
    render(h('div',{class:'tr-empty tr-empty-editor'},[
      h('b',t('No tables yet','Nessuna tabella','暂无表')),
      h('span',t('Add a table and enter its name.','Aggiungi una tabella e inserisci il nome.','添加表后输入表名。'))
    ]),host)
    return ()=>{}
  }

  let activeLinkKey=''
  const svgRef:{el:SVGSVGElement|null}={el:null}
  const fields=new Map<string,VNode>()

  const highlightLink=(key:string,jumpTo?:{tableId:string,colId:string})=>{
    activeLinkKey=key
    host.querySelectorAll<HTMLElement>('[data-fk-highlight]').forEach(el=>el.removeAttribute('data-fk-highlight'))
    svgRef.el?.querySelectorAll<SVGPathElement>('path[data-link-key]').forEach(p=>{
      const on=!!key&&p.dataset.linkKey===key
      p.style.strokeWidth=on?'2.5':'1.4'
      p.style.opacity=key?(on?'1':'0.25'):'0.65'
    })
    if(key){
      const [srcId,dstId]=key.split('->')
      const srcEl=host.querySelector<HTMLElement>(`[data-col-row="${srcId}"]`)
      const dstEl=host.querySelector<HTMLElement>(`[data-col-row="${dstId}"]`)
      if(srcEl)srcEl.dataset.fkHighlight='source'
      if(dstEl)dstEl.dataset.fkHighlight='target'
      if(srcEl)srcEl.style.background='color-mix(in srgb,var(--accent) 14%,transparent)'
      if(dstEl)dstEl.style.background='color-mix(in srgb,var(--accent) 18%,transparent)'
    }
    host.querySelectorAll<HTMLElement>('[data-col-row]:not([data-fk-highlight])').forEach(el=>{
      el.style.removeProperty('background')
    })
    if(jumpTo){
      const targetRow=host.querySelector<HTMLElement>(`[data-col-row="${jumpTo.tableId}:${jumpTo.colId}"]`)
        ||host.querySelector<HTMLElement>(`[data-table="${jumpTo.tableId}"]`)
      if(targetRow){
        const reduced=document.documentElement.hasAttribute('data-room-static')
          ||matchMedia('(prefers-reduced-motion:reduce)').matches
        targetRow.scrollIntoView({behavior:reduced?'auto':'smooth',block:'center'})
      }
    }
  }

  const fkEdges:{key:string,srcRow:string,dstRow:string,dstTable:string,label:string}[]=[]

  const cards=tables.map((item,i)=>{
    const linked=findMatch(item.name)
    const field=h('input',{
      class:'tr-attr-input',
      'data-attr-input':item.id,
      placeholder:t('Attributes separated by commas, Enter to add','Attributi separati da virgole, Invio per aggiungere','逗号分隔，回车添加属性'),
      spellcheck:false
    })
    fields.set(item.id,field)

    const rows=item.attrs.map(a=>{
      const refTarget=a.fk?targetOf(tables,a._fk):{t:undefined,a:undefined}
      const rowKey=item.id+':'+a.id
      const dstKey=refTarget.t&&refTarget.a?(refTarget.t.id+':'+refTarget.a.id):''
      const linkKey=dstKey?`${rowKey}->${dstKey}`:''
      if(linkKey&&refTarget.t?.id){
        fkEdges.push({
          key:linkKey,
          srcRow:rowKey,
          dstRow:dstKey,
          dstTable:refTarget.t.id,
          label:(a._fk?.onDelete&&a._fk.onDelete!=='NO ACTION'?a._fk.onDelete:'FK')
        })
      }
      const indexed=columnHasIndex(item,a.name)
      const toggleBtn=(label:string,on:boolean,title:string,onClick:()=>void)=>
        h('button',{
          type:'button',
          title,
          'aria-pressed':String(on),
          style:`padding:2px 6px;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;border:1px solid ${on?'var(--accent)':'color-mix(in srgb,currentColor 20%,transparent)'};background:${on?'var(--accent-soft)':'transparent'};color:${on?'var(--accent)':'inherit'}`,
          onClick
        },label)

      return h('tr',{key:a.id,'data-col-row':rowKey,style:'transition:background 120ms ease'},[
        h('td',[
          h('button',{
            type:'button',
            class:['tr-chip',a.pk?'pk':'',a.fk?'fk':''],
            'data-chip':a.id,
            'data-table':item.id
          },[a.name,a.fk?h('i','(FK)'):null])
        ]),
        h('td',[
          h('input',{
            type:'text',
            value:a._type||'',
            placeholder:'AUTO',
            'aria-label':t('Type','Tipo','类型')+' · '+a.name,
            style:'width:110px;min-width:86px;padding:3px 6px;border-radius:6px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);background:transparent;color:inherit;font:inherit',
            onChange:(e:Event)=>{a._type=(e.target as HTMLInputElement).value.trim().toUpperCase();onMutate(item)}
          })
        ]),
        h('td',[
          h('div',{style:'display:flex;flex-wrap:wrap;gap:4px'},[
            toggleBtn('PK',!!a.pk,t('Primary key','Chiave primaria','主键'),()=>{a.pk=!a.pk;if(a.pk)a._nn=true;onMutate(item)}),
            toggleBtn('NN',!!(a._nn||a.pk),'NOT NULL',()=>{if(a.pk)return;a._nn=!a._nn;onMutate(item)}),
            toggleBtn('UQ',!!a._uniq,'UNIQUE',()=>{a._uniq=!a._uniq;onMutate(item)}),
            toggleBtn('AI',!!a._auto,t('Auto-increment / Identity','Auto-incremento / Identity','自增 / Identity'),()=>{a._auto=!a._auto;if(!a._auto)delete a._auto;onMutate(item)}),
            toggleBtn('IDX',indexed,t('Index','Indice','索引'),()=>{toggleColumnIndex(item,a.name,!!a._uniq);onMutate(item)})
          ])
        ]),
        h('td',[
          h('div',{style:'display:grid;gap:4px;min-width:130px'},[
            h('input',{
              type:'text',
              value:a._default||'',
              placeholder:'DEFAULT',
              'aria-label':'DEFAULT · '+a.name,
              style:'width:100%;padding:2px 6px;border-radius:6px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);background:transparent;color:inherit;font-size:12px',
              onChange:(e:Event)=>{const v=(e.target as HTMLInputElement).value.trim();if(v)a._default=v;else delete a._default;onMutate(item)}
            }),
            h('input',{
              type:'text',
              value:a._check||'',
              placeholder:'CHECK (...)',
              'aria-label':'CHECK · '+a.name,
              style:'width:100%;padding:2px 6px;border-radius:6px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);background:transparent;color:inherit;font-size:12px',
              onChange:(e:Event)=>{const v=(e.target as HTMLInputElement).value.trim();if(v)a._check=v;else delete a._check;onMutate(item)}
            }),
            h('input',{
              type:'text',
              value:a._comment||'',
              placeholder:t('Comment','Commento','注释'),
              'aria-label':t('Comment','Commento','注释')+' · '+a.name,
              style:'width:100%;padding:2px 6px;border-radius:6px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);background:transparent;color:inherit;font-size:12px',
              onChange:(e:Event)=>{const v=(e.target as HTMLInputElement).value.trim();if(v)a._comment=v;else delete a._comment;onMutate(item)}
            })
          ])
        ]),
        h('td',[
          a.fk
            ?h('div',{style:'display:grid;gap:4px;min-width:140px'},[
              h('div',{style:'display:flex;flex-wrap:wrap;gap:4px;align-items:center'},[
                refTarget.t&&refTarget.a
                  ?h('button',{
                    type:'button',
                    title:t('Jump to target','Vai alla destinazione','跳转并高亮目标字段'),
                    style:'padding:2px 7px;border-radius:999px;font-size:12px;cursor:pointer;border:1px solid var(--accent);background:var(--accent-soft);color:var(--accent)',
                    onMouseenter:()=>highlightLink(linkKey),
                    onMouseleave:()=>highlightLink(''),
                    onClick:()=>highlightLink(linkKey,{tableId:refTarget.t!.id!,colId:refTarget.a!.id!})
                  },'→ '+refTarget.t.name+'.'+refTarget.a.name)
                  :h('span',{style:'color:var(--danger);font-size:12px'},t('Unbound','Non collegata','未绑定')),
                h('button',{
                  type:'button',
                  class:'btn btn--sm',
                  style:'padding:1px 6px;min-height:24px;font-size:11px',
                  onClick:()=>onEditField(item,a,true)
                },t('Edit','Modifica','编辑'))
              ]),
              h('div',{style:'display:flex;gap:4px;flex-wrap:wrap'},[
                h('select',{
                  'aria-label':'ON DELETE · '+a.name,
                  value:a._fk?.onDelete||'NO ACTION',
                  style:'font-size:11px;padding:2px 4px;border-radius:6px',
                  onChange:(e:Event)=>{if(a._fk){a._fk.onDelete=(e.target as HTMLSelectElement).value;onMutate(item)}}
                },fkActions.map(act=>h('option',{value:act},'DEL: '+act))),
                h('select',{
                  'aria-label':'ON UPDATE · '+a.name,
                  value:a._fk?.onUpdate||'NO ACTION',
                  style:'font-size:11px;padding:2px 4px;border-radius:6px',
                  onChange:(e:Event)=>{if(a._fk){a._fk.onUpdate=(e.target as HTMLSelectElement).value;onMutate(item)}}
                },fkActions.map(act=>h('option',{value:act},'UPD: '+act)))
              ])
            ])
            :h('button',{
              type:'button',
              class:'btn btn--sm',
              style:'padding:2px 8px;min-height:26px;font-size:12px',
              onClick:()=>onEditField(item,a,false)
            },t('Settings','Opzioni','设置'))
        ])
      ])
    })

    const idxCount=item._indexes?.length||0
    return h('div',{key:item.id,class:'tr-table','data-table':item.id},[
      h('div',{class:'tr-table-head'},[
        h('span',{class:'tr-table-idx'},i+1),
        h('input',{class:'tr-table-name','data-table-name':item.id,value:item.name,placeholder:t('Table name','Nome tabella','表名'),spellcheck:false}),
        linked?h('span',{class:'tr-match'},'= '+linked.name):null,
        !exam&&onDependencies?h('button',{
          type:'button',
          class:'btn btn--sm',
          onClick:()=>onDependencies(item)
        },t('FDs / BCNF','FD / BCNF','依赖 / BCNF')):null,
        h('button',{class:'btn btn--sm tr-del-table','data-del-table':item.id},t('Delete','Elimina','删除'))
      ]),
      h('div',{class:'nk-table-scroll'},[
        h('table',{class:'nk-columns'},[
          h('thead',[h('tr',[
            t('Column','Colonna','字段'),
            t('Type','Tipo','类型'),
            t('Flags','Vincoli','约束标志'),
            t('Default / Check / Comment','Default / Check / Note','默认 / 检查 / 注释'),
            t('Reference & Actions','Riferimento e azioni','外键与动作')
          ].map(label=>h('th',{scope:'col'},label)))]),
          h('tbody',rows)
        ]),
        idxCount?h('div',{style:'margin-top:6px;font-size:12px;opacity:.85;display:flex;flex-wrap:wrap;gap:6px'},[
          h('b',t('Indexes','Indici','索引')+':'),
          ...(item._indexes||[]).map(ix=>h('span',{style:'padding:1px 6px;border-radius:6px;background:color-mix(in srgb,currentColor 7%,transparent)'},
            (ix.unique?'UNIQUE ':'')+ix.name+' ('+ix.columns.join(', ')+')'
          ))
        ]):null,
        field
      ])
    ])
  })

  const overlay=h('svg',{
    class:'tr-fk-overlay',
    'aria-hidden':'true',
    style:'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;z-index:2',
    onVnodeMounted:(v)=>{svgRef.el=v.el as SVGSVGElement},
    onVnodeUpdated:(v)=>{svgRef.el=v.el as SVGSVGElement}
  })

  host.style.position='relative'
  render(h(Fragment,null,[...cards,overlay]),host)
  for(const [id,field] of fields)if(field.el instanceof HTMLInputElement)inputs.set(id,field.el)

  // Batched geometric read -> SVG path write for visual FK connection curves
  return ()=>{
    const svg=svgRef.el
    if(!svg||!host.isConnected)return
    const hostRect=host.getBoundingClientRect()
    const w=Math.max(host.scrollWidth,hostRect.width)
    const hgt=Math.max(host.scrollHeight,hostRect.height)
    const measured=fkEdges.map((edge,idx)=>{
      const srcEl=host.querySelector<HTMLElement>(`[data-col-row="${edge.srcRow}"]`)
      const dstEl=host.querySelector<HTMLElement>(`[data-col-row="${edge.dstRow}"]`)
        ||host.querySelector<HTMLElement>(`[data-table="${edge.dstTable}"]`)
      if(!srcEl||!dstEl)return null
      const sr=srcEl.getBoundingClientRect(),dr=dstEl.getBoundingClientRect()
      if(!sr.width||!dr.width)return null
      const x1=sr.right-hostRect.left-4
      const y1=sr.top+sr.height/2-hostRect.top
      const x2=dr.right-hostRect.left-4
      const y2=dr.top+dr.height/2-hostRect.top
      const lane=Math.min(w-8,Math.max(x1,x2)+12+(idx%4)*10)
      return {edge,x1,y1,x2,y2,lane}
    }).filter((x):x is NonNullable<typeof x>=>!!x)

    svg.setAttribute('width',String(Math.ceil(w)))
    svg.setAttribute('height',String(Math.ceil(hgt)))
    const markerId='nk-fk-arrow'
    const ns='http://www.w3.org/2000/svg'
    svg.replaceChildren()
    if(!measured.length)return
    const defs=document.createElementNS(ns,'defs')
    const marker=document.createElementNS(ns,'marker')
    marker.setAttribute('id',markerId)
    marker.setAttribute('viewBox','0 0 8 8')
    marker.setAttribute('refX','7')
    marker.setAttribute('refY','4')
    marker.setAttribute('markerWidth','6')
    marker.setAttribute('markerHeight','6')
    marker.setAttribute('orient','auto')
    const poly=document.createElementNS(ns,'path')
    poly.setAttribute('d','M 0 1 L 7 4 L 0 7 z')
    poly.setAttribute('fill','var(--accent)')
    marker.append(poly);defs.append(marker);svg.append(defs)

    for(const item of measured){
      const path=document.createElementNS(ns,'path')
      const d=`M ${item.x1} ${item.y1} C ${item.lane} ${item.y1}, ${item.lane} ${item.y2}, ${item.x2} ${item.y2}`
      path.setAttribute('d',d)
      path.setAttribute('fill','none')
      path.setAttribute('stroke','var(--accent)')
      path.setAttribute('stroke-width',activeLinkKey===item.edge.key?'2.5':'1.4')
      path.setAttribute('opacity',activeLinkKey?(activeLinkKey===item.edge.key?'1':'0.25'):'0.65')
      path.setAttribute('marker-end',`url(#${markerId})`)
      path.dataset.linkKey=item.edge.key
      svg.append(path)
    }
  }
}

Object.assign(window,{nkTables:{add,order,names,match}})
