import {hostFor,reactElement,nativeRef,classNames,mount as mountRoot,Fragment,type UIElement} from './react-ui'
import {primaryFields,actions as fkActions,resolveTableFk,targetOf,type CheckDef,type FkMatch,type GeneratedDef,type IndexDef,type IndexDirection,type IndexMethod,type Reference,type TableCheck,type TableForeignKey} from './reference-model'
import {ddlOf,type DomainDef,type Table as SchemaTable} from './schema-export'

declare const __EXAM__:boolean
export type Translate=(en:string,it:string,zh:string)=>string
export type SourceRef={tool:'er',id:string,name:string,type?:string,role?:string}
export type {CheckDef,DomainDef,FkMatch,GeneratedDef,IndexDef,IndexDirection,IndexMethod,TableCheck,TableForeignKey}
export type Field={
  _checkName?:string
  _charset?:string
  _collate?:string
  name:string
  pk:boolean
  fk:boolean
  id:string
  sources?:SourceRef[]
  domainId?:string
  _ord?:number
  _pkOrder?:number
  _type?:string
  _nn?:boolean
  _uniq?:boolean
  _auto?:boolean
  _default?:string
  _check?:string
  _comment?:string
  _generated?:GeneratedDef
  _fk?:Reference|null
  _fkGroup?:string
}
export type Table={
  _namespace?:string[]
  id:string
  name:string
  attrs:Field[]
  sources?:SourceRef[]
  dependencies?:{left:string[],right:string[]}[]
  atomic?:boolean
  _uniqueGroups?:string[][]
  _indexes?:IndexDef[]
  _checks?:TableCheck[]
  _comment?:string
  _options?:{engine?:string,charset?:string,collate?:string,autoIncrement?:string,rowFormat?:string,withoutRowid?:boolean,strict?:boolean}
  foreignKeys?:TableForeignKey[]
  _ddl?:string
  _columnOrder?:boolean
}
type Source={name?:string,attributes?:{name:string}[]}

export const SQL_DIALECTS=['PostgreSQL','MySQL','SQLite','MariaDB','SQL Server','Oracle'] as const

function names(model?:{entities:Source[],relationships:Source[]}|null){
  const list:{name:string,kind:string,attrs:{name:string}[]}[]=[]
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
function order(t:{_columnOrder?:boolean,attrs:{pk:boolean,fk:boolean,_ord?:number}[]}){
  if(t._columnOrder)return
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

export function generateDialectDdl(tables:Table[],modelName='',dialect:string='PostgreSQL',domains?:DomainDef[]){
  if(typeof __EXAM__!=='undefined'&&__EXAM__)return ''
  const list=Array.isArray(tables)?tables:[]
  const valid=list.filter(t=>t?.name&&Array.isArray(t.attrs)&&t.attrs.length)
  if(list.some(t=>t?.name&&(!Array.isArray(t.attrs)||!t.attrs.length)))return '-- ERROR: A named table has no columns'
  if(!valid.length)return ''
  const mapped:SchemaTable[]=list.filter(t=>t&&typeof t==='object').map(t=>({
    id:t.id,
    name:t.name,
    attrs:(t.attrs||[]).map(a=>({
      id:a.id,
      name:a.name,
      pk:a.pk,
      _pkOrder:a._pkOrder,
      fk:a.fk,
      domainId:a.domainId,
      _fkGroup:a._fkGroup,
      _fk:a._fk||undefined,
      _uniq:a._uniq,
      _nn:a._nn,
      _type:a._type,
      _default:a._default,
      _check:a._check,
      _auto:a._auto,
      _comment:a._comment,
      _generated:a._generated
    })),
    _uniqueGroups:t._uniqueGroups,
    _indexes:t._indexes,
    _checks:t._checks,
    _comment:t._comment,
    _options:t._options,
    foreignKeys:t.foreignKeys
  }))
  return ddlOf(mapped,modelName,dialect,domains)
}

export type TableViewHooks={
  match:(name:string)=>{name:string}|null
  t:Translate
  exam:boolean
  inputs:Map<string,HTMLInputElement>
  onMutate:(table:Table)=>void
  onEditField:(table:Table,field:Field,bind:boolean)=>void
  onDependencies?:(table:Table)=>void
  onConstraints?:(table:Table)=>void
}

export function renderTableView(host:HTMLElement,tables:Table[],hooks:TableViewHooks){
  const {match:findMatch,t,exam,inputs,onMutate,onEditField,onDependencies,onConstraints}=hooks
  if(!tables.length){
    mountRoot(reactElement('div',{className:'tr-empty tr-empty-editor'},[
      reactElement('b',null,t('No tables yet','Nessuna tabella','暂无表')),
      reactElement('span',null,t('Add a table and enter its name.','Aggiungi una tabella e inserisci il nome.','添加表后输入表名。'))
    ]),host)
    return ()=>{}
  }

  let activeLinkKey=''
  const svgRef:{el:SVGSVGElement|null}={el:null}
  const fields=new Map<string,UIElement>()
  const esc=(v:string)=>typeof CSS!=='undefined'&&typeof CSS.escape==='function'?CSS.escape(v):v.replace(/["\\]/g,'\\$&')
  const fkEdges:{key:string,srcRow:string,dstRow:string,dstTable:string,label:string}[]=[]
  const fkEdgeByKey=new Map<string,{key:string,srcRow:string,dstRow:string,dstTable:string,label:string}>()

  const highlightLink=(key:string,jumpTo?:{tableId:string,colId:string})=>{
    activeLinkKey=key
    host.querySelectorAll<HTMLElement>('[data-fk-highlight]').forEach(el=>el.removeAttribute('data-fk-highlight'))
    svgRef.el?.querySelectorAll<SVGPathElement>('path[data-link-key]').forEach(p=>{
      const on=!!key&&p.dataset.linkKey===key
      p.style.strokeWidth=on?'2.5':'1.4'
      p.style.opacity=key?(on?'1':'0.25'):'0.65'
    })
    if(key){
      const edge=fkEdgeByKey.get(key)
      const srcEl=edge?host.querySelector<HTMLElement>(`[data-col-row="${esc(edge.srcRow)}"]`):null
      const dstEl=edge?host.querySelector<HTMLElement>(`[data-col-row="${esc(edge.dstRow)}"]`):null
      if(srcEl)srcEl.dataset.fkHighlight='source'
      if(dstEl)dstEl.dataset.fkHighlight='target'
      if(srcEl)srcEl.style.background='color-mix(in srgb,var(--accent) 14%,transparent)'
      if(dstEl)dstEl.style.background='color-mix(in srgb,var(--accent) 18%,transparent)'
    }
    host.querySelectorAll<HTMLElement>('[data-col-row]:not([data-fk-highlight])').forEach(el=>{
      el.style.removeProperty('background')
    })
    if(jumpTo){
      const targetRow=host.querySelector<HTMLElement>(`[data-col-row="${esc(jumpTo.tableId+':'+jumpTo.colId)}"]`)
        ||host.querySelector<HTMLElement>(`[data-table="${esc(jumpTo.tableId)}"]`)
      if(targetRow){
        const reduced=document.documentElement.hasAttribute('data-room-static')
          ||matchMedia('(prefers-reduced-motion:reduce)').matches
        targetRow.scrollIntoView({behavior:reduced?'auto':'smooth',block:'center'})
      }
    }
  }

  const pushEdge=(edge:{key:string,srcRow:string,dstRow:string,dstTable:string,label:string})=>{
    if(fkEdgeByKey.has(edge.key))return
    fkEdgeByKey.set(edge.key,edge)
    fkEdges.push(edge)
  }

  const cards=tables.map((item,i)=>{
    const linked=findMatch(item.name)
    const field=reactElement('input',{
      className:'tr-attr-input',
      'data-attr-input':item.id,
      placeholder:t('Attributes separated by commas, Enter to add','Attributi separati da virgole, Invio per aggiungere','逗号分隔，回车添加属性'),
      spellCheck:false,ref:nativeRef()
    })
    fields.set(item.id,field)

    // Pre-resolve table-level composite foreign keys for this table
    const colTableFks=new Map<string,{fk:TableForeignKey,target?:Table,targetCol?:Field,linkKey:string}[]>()
    for(const fk of item.foreignKeys||[]){
      const resolved=resolveTableFk(tables,item,fk)
      const dstTable=resolved.target as Table|undefined
      resolved.sourceCols.forEach((srcCol,k)=>{
        if(!srcCol)return
        const sCol=srcCol as Field
        const dCol=resolved.targetCols[k] as Field|undefined
        const rowKey=item.id+':'+sCol.id
        const dstKey=dstTable&&dCol?(dstTable.id+':'+dCol.id):''
        const linkKey=dstKey?`${rowKey}->${dstKey}`:''
        if(linkKey&&dstTable?.id){
          pushEdge({
            key:linkKey,
            srcRow:rowKey,
            dstRow:dstKey,
            dstTable:dstTable.id,
            label:fk.name||(fk.onDelete&&fk.onDelete!=='NO ACTION'?fk.onDelete:'FK')
          })
        }
        const list=colTableFks.get(sCol.id)||[]
        list.push({fk,target:dstTable,targetCol:dCol,linkKey})
        colTableFks.set(sCol.id,list)
      })
    }

    const primary=primaryFields(item.attrs)
    const rows=item.attrs.map(a=>{
      const refTarget=a.fk?targetOf(tables,a._fk):{t:undefined,a:undefined}
      const rowKey=item.id+':'+a.id
      const dstKey=refTarget.t&&refTarget.a?(refTarget.t.id+':'+refTarget.a.id):''
      const linkKey=dstKey?`${rowKey}->${dstKey}`:''
      if(linkKey&&refTarget.t?.id){
        pushEdge({
          key:linkKey,
          srcRow:rowKey,
          dstRow:dstKey,
          dstTable:refTarget.t.id,
          label:(a._fk?.onDelete&&a._fk.onDelete!=='NO ACTION'?a._fk.onDelete:'FK')
        })
      }
      const tblFkRefs=colTableFks.get(a.id)||[]
      const hasAnyFk=!!(a.fk||tblFkRefs.length)
      const indexed=columnHasIndex(item,a.name)
      const toggleBtn=(label:string,on:boolean,title:string,onClick:()=>void)=>
        reactElement('button',{
          type:'button',
          title,
          'aria-pressed':String(on),ref:nativeRef({
          cssText:`padding:2px 6px;border-radius:6px;font-size:11px;font-weight:600;cursor:pointer;border:1px solid ${on?'var(--accent)':'color-mix(in srgb,currentColor 20%,transparent)'};background:${on?'var(--accent-soft)':'transparent'};color:${on?'var(--accent)':'inherit'}`,events:{
          onClick}})
        },label)

      return reactElement('tr',{key:a.id,'data-col-row':rowKey,ref:nativeRef({cssText:'transition:background 120ms ease'})},[
        reactElement('td',null,[
          reactElement('button',{
            type:'button',
            className:classNames(['tr-chip',a.pk?'pk':'',hasAnyFk?'fk':'']),
            'data-chip':a.id,
            'data-table':item.id
          },[a.name,hasAnyFk?reactElement('i',null,'(FK)'):null])
        ]),
        reactElement('td',null,[
          reactElement('input',{
            type:'text',
            placeholder:'AUTO',
            'aria-label':t('Type','Tipo','类型')+' · '+a.name,ref:nativeRef({
            value:a._type||'',
            cssText:'width:110px;min-width:86px;padding:3px 6px;border-radius:6px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);background:transparent;color:inherit;font:inherit',events:{
            onChange:(e:Event)=>{a._type=(e.target as HTMLInputElement).value.trim().toUpperCase();onMutate(item)}}})
          })
        ]),
        reactElement('td',null,[
          reactElement('div',{ref:nativeRef({cssText:'display:flex;flex-wrap:wrap;gap:4px'})},[
            toggleBtn('PK',!!a.pk,t('Primary key','Chiave primaria','主键'),()=>{a.pk=!a.pk;delete a._pkOrder;if(a.pk)a._nn=true;onMutate(item)}),
            a.pk&&primary.length>1?reactElement('select',{
              'aria-label':t('Primary key position','Posizione nella chiave primaria','主键顺序')+' · '+a.name,ref:nativeRef({
              value:primary.indexOf(a),events:{
              onChange:(event:Event)=>{
                const reordered=primary.filter(key=>key!==a)
                reordered.splice(Number((event.target as HTMLSelectElement).value),0,a)
                reordered.forEach((field,i)=>field._pkOrder=i)
                item._columnOrder=true
                onMutate(item)
              }}})
            },primary.map((_,i)=>reactElement('option',{value:i},'PK '+(i+1)))):null,
            toggleBtn('NN',!!(a._nn||a.pk),'NOT NULL',()=>{if(a.pk)return;a._nn=!a._nn;onMutate(item)}),
            toggleBtn('UQ',!!a._uniq,'UNIQUE',()=>{a._uniq=!a._uniq;onMutate(item)}),
            toggleBtn('AI',!!a._auto,t('Auto-increment / Identity','Auto-incremento / Identity','自增 / Identity'),()=>{a._auto=!a._auto;if(!a._auto)delete a._auto;onMutate(item)}),
            toggleBtn('IDX',indexed,t('Index','Indice','索引'),()=>{toggleColumnIndex(item,a.name,!!a._uniq);onMutate(item)}),
            a._generated?.expr?reactElement('span',{
              title:`GENERATED ALWAYS AS (${a._generated.expr}) ${a._generated.stored?'STORED':'VIRTUAL'}`,ref:nativeRef({
              cssText:'padding:2px 6px;border-radius:6px;font-size:11px;font-weight:600;border:1px solid var(--border);background:var(--surface-2)'})
            },a._generated.stored?'GEN·S':'GEN·V'):null
          ])
        ]),
        reactElement('td',null,[
          reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:4px;min-width:130px'})},[
            reactElement('input',{
              type:'text',
              placeholder:'DEFAULT',
              'aria-label':'DEFAULT · '+a.name,ref:nativeRef({
              value:a._default||'',
              cssText:'width:100%;padding:2px 6px;border-radius:6px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);background:transparent;color:inherit;font-size:12px',events:{
              onChange:(e:Event)=>{const v=(e.target as HTMLInputElement).value.trim();if(v)a._default=v;else delete a._default;onMutate(item)}}})
            }),
            reactElement('input',{
              type:'text',
              placeholder:'CHECK (...)',
              'aria-label':'CHECK · '+a.name,ref:nativeRef({
              value:a._check||'',
              cssText:'width:100%;padding:2px 6px;border-radius:6px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);background:transparent;color:inherit;font-size:12px',events:{
              onChange:(e:Event)=>{const v=(e.target as HTMLInputElement).value.trim();if(v)a._check=v;else delete a._check;onMutate(item)}}})
            }),
            reactElement('input',{
              type:'text',
              placeholder:t('Comment','Commento','注释'),
              'aria-label':t('Comment','Commento','注释')+' · '+a.name,ref:nativeRef({
              value:a._comment||'',
              cssText:'width:100%;padding:2px 6px;border-radius:6px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);background:transparent;color:inherit;font-size:12px',events:{
              onChange:(e:Event)=>{const v=(e.target as HTMLInputElement).value.trim();if(v)a._comment=v;else delete a._comment;onMutate(item)}}})
            })
          ])
        ]),
        reactElement('td',null,[
          reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:4px;min-width:140px'})},[
            a.fk
              ?reactElement(Fragment,null,[
                reactElement('div',{ref:nativeRef({cssText:'display:flex;flex-wrap:wrap;gap:4px;align-items:center'})},[
                  refTarget.t&&refTarget.a
                    ?reactElement('button',{
                      type:'button',
                      title:t('Jump to target','Vai alla destinazione','跳转并高亮目标字段'),
                      onClick:()=>highlightLink(linkKey,{tableId:refTarget.t!.id!,colId:refTarget.a!.id!}),ref:nativeRef({
                      cssText:'padding:2px 7px;border-radius:999px;font-size:12px;cursor:pointer;border:1px solid var(--accent);background:var(--accent-soft);color:var(--accent)',events:{
                      onMouseenter:()=>highlightLink(linkKey),
                      onMouseleave:()=>highlightLink('')}})
                    },'→ '+refTarget.t.name+'.'+refTarget.a.name)
                    :reactElement('span',{ref:nativeRef({cssText:'color:var(--danger);font-size:12px'})},t('Unbound','Non collegata','未绑定')),
                  reactElement('button',{
                    type:'button',
                    className:'btn btn--sm',
                    onClick:()=>onEditField(item,a,true),ref:nativeRef({
                    cssText:'padding:1px 6px;min-height:24px;font-size:11px'})
                  },t('Edit','Modifica','编辑'))
                ]),
                reactElement('div',{ref:nativeRef({cssText:'display:flex;gap:4px;flex-wrap:wrap'})},[
                  reactElement('select',{
                    'aria-label':'ON DELETE · '+a.name,ref:nativeRef({
                    value:a._fk?.onDelete||'NO ACTION',
                    cssText:'font-size:11px;padding:2px 4px;border-radius:6px',events:{
                    onChange:(e:Event)=>{if(a._fk){a._fk.onDelete=(e.target as HTMLSelectElement).value;onMutate(item)}}}})
                  },fkActions.map(act=>reactElement('option',{value:act},'DEL: '+act))),
                  reactElement('select',{
                    'aria-label':'ON UPDATE · '+a.name,ref:nativeRef({
                    value:a._fk?.onUpdate||'NO ACTION',
                    cssText:'font-size:11px;padding:2px 4px;border-radius:6px',events:{
                    onChange:(e:Event)=>{if(a._fk){a._fk.onUpdate=(e.target as HTMLSelectElement).value;onMutate(item)}}}})
                  },fkActions.map(act=>reactElement('option',{value:act},'UPD: '+act)))
                ])
              ])
              :(!tblFkRefs.length?reactElement('button',{
                type:'button',
                className:'btn btn--sm',
                onClick:()=>onEditField(item,a,false),ref:nativeRef({
                cssText:'padding:2px 8px;min-height:26px;font-size:12px;justify-self:start'})
              },t('Settings','Opzioni','设置')):null),
            ...tblFkRefs.map(entry=>reactElement('div',{ref:nativeRef({cssText:'display:flex;flex-wrap:wrap;gap:4px;align-items:center'})},[
              entry.target&&entry.targetCol
                ?reactElement('button',{
                  type:'button',
                  title:(entry.fk.name?entry.fk.name+': ':'')+'('+entry.fk.columns.join(', ')+') → '+entry.target.name+' ('+entry.fk.refColumns.join(', ')+')',
                  onClick:()=>highlightLink(entry.linkKey,{tableId:entry.target!.id,colId:entry.targetCol!.id}),ref:nativeRef({
                  cssText:'padding:2px 7px;border-radius:999px;font-size:11.5px;cursor:pointer;border:1px solid var(--accent);background:var(--accent-soft);color:var(--accent)',events:{
                  onMouseenter:()=>highlightLink(entry.linkKey),
                  onMouseleave:()=>highlightLink('')}})
                },'⇒ '+entry.target.name+'.'+entry.targetCol.name+(entry.fk.name?' ['+entry.fk.name+']':''))
                :reactElement('span',{ref:nativeRef({cssText:'color:var(--danger);font-size:11.5px'})},'⇒ '+entry.fk.refTable+' (?)')
            ]))
          ])
        ])
      ])
    })

    const conCount=(item._indexes?.length||0)+(item._uniqueGroups?.length||0)+(item._checks?.length||0)+(item.foreignKeys?.length||0)+(item._comment?.trim()?1:0)
    const hasMeta=conCount>0
    return reactElement('div',{key:item.id,className:'tr-table','data-table':item.id},[
      reactElement('div',{className:'tr-table-head'},[
        reactElement('span',{className:'tr-table-idx'},i+1),
        reactElement('input',{className:'tr-table-name','data-table-name':item.id,placeholder:t('Table name','Nome tabella','表名'),spellCheck:false,ref:nativeRef({value:item.name})}),
        linked?reactElement('span',{className:'tr-match'},'= '+linked.name):null,
        onConstraints?reactElement('button',{
          type:'button',
          className:'btn btn--sm tr-constraints-btn',
          'data-tr-constraints':item.id,
          onClick:()=>onConstraints(item)
        },[
          t('Constraints & Indexes','Vincoli e indici','约束与索引'),
          conCount?reactElement('span',{className:'tr-con-badge'},String(conCount)):null
        ]):null,
        !exam&&onDependencies?reactElement('button',{
          type:'button',
          className:'btn btn--sm tr-fds-btn',
          onClick:()=>onDependencies(item)
        },t('FDs / BCNF','FD / BCNF','依赖 / BCNF')):null,
        reactElement('button',{className:'btn btn--sm tr-del-table','data-del-table':item.id},t('Delete','Elimina','删除'))
      ]),
      reactElement('div',{className:'nk-table-scroll'},[
        reactElement('table',{className:'nk-columns'},[
          reactElement('thead',null,[reactElement('tr',null,[
            t('Column','Colonna','字段'),
            t('Type','Tipo','类型'),
            t('Flags','Vincoli','约束标志'),
            t('Default / Check / Comment','Default / Check / Note','默认 / 检查 / 注释'),
            t('Reference & Actions','Riferimento e azioni','外键与动作')
          ].map(label=>reactElement('th',{scope:'col'},label)))]),
          reactElement('tbody',null,rows)
        ]),
        hasMeta?reactElement('div',{className:'tr-table-meta'},[
          item._comment?.trim()?reactElement('span',{className:'tr-meta-pill'},[reactElement('b',null,t('Comment','Commento','注释')+': '),item._comment.trim()]):null,
          ...(item._indexes||[]).map(ix=>reactElement('span',{className:'tr-meta-pill'},
            (ix.unique?'UNIQUE ':'')+'IDX '+ix.name+(ix.method?' ['+ix.method+']':'')+' ('+ix.columns.map((c,idx)=>c+(ix.directions?.[idx]?' '+ix.directions[idx]:'')).join(', ')+')'+(ix.include?.length?' INCLUDE('+ix.include.join(', ')+')':'')+(ix.where?' WHERE '+ix.where:''))),
          ...(item._uniqueGroups||[]).map(g=>reactElement('span',{className:'tr-meta-pill'},'UNIQUE ('+g.join(', ')+')')),
          ...(item._checks||[]).map(c=>{
            const name=typeof c==='string'?'':(c.name||'')
            const expr=typeof c==='string'?c:c.expr
            return reactElement('span',{className:'tr-meta-pill'},(name?name+': ':'')+'CHECK ('+expr+')')
          }),
          ...(item.foreignKeys||[]).map(fk=>reactElement('span',{className:'tr-meta-pill'},
            (fk.name?fk.name+': ':'')+'FK ('+fk.columns.join(', ')+') → '+fk.refTable+' ('+fk.refColumns.join(', ')+')'+(fk.match==='FULL'?' MATCH FULL':'')+(fk.deferrable?' DEFERRABLE':'')))
        ]):null,
        field
      ])
    ])
  })

  const overlay=reactElement('svg',{
    className:'tr-fk-overlay',
    'aria-hidden':'true',ref:nativeRef({
    cssText:'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;z-index:2',
    onHostMounted:(v)=>{svgRef.el=v as SVGSVGElement},
    onHostUpdated:(v)=>{svgRef.el=v as SVGSVGElement}})
  })

  host.style.position='relative'
  mountRoot(reactElement(Fragment,null,[...cards,overlay]),host)
  for(const [id,field] of fields){const input=hostFor(field);if(input instanceof HTMLInputElement)inputs.set(id,input)}

  // Batched geometric read -> SVG path write for visual FK connection curves
  return ()=>{
    const svg=svgRef.el
    if(!svg||!host.isConnected)return
    const hostRect=host.getBoundingClientRect()
    const w=Math.max(host.scrollWidth,hostRect.width)
    const hgt=Math.max(host.scrollHeight,hostRect.height)
    const measured=fkEdges.map((edge,idx)=>{
      const srcEl=host.querySelector<HTMLElement>(`[data-col-row="${esc(edge.srcRow)}"]`)
      const dstEl=host.querySelector<HTMLElement>(`[data-col-row="${esc(edge.dstRow)}"]`)
        ||host.querySelector<HTMLElement>(`[data-table="${esc(edge.dstTable)}"]`)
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

export const tableCommands={add,order,names,match}
