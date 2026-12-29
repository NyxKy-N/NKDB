import {createPanelStore,reactElement,nativeRef} from './react-ui'
import {dataType,designIndex,titles,type Row,type Tool} from './design-index'
import type {Translate} from './projects'

// Links are directed provenance. Never infer identity from labels or SQL text.
export function mappingPanel<T>(data:T,rows:Row[],t:Translate,save:(copy:T)=>Promise<void>,rename:(r:Row,other?:Row)=>void){
  const panelStore=createPanelStore()
  const source=panelStore.field(-1),target=panelStore.field(-1),tool=panelStore.field<Tool>('translater'),query=panelStore.field('')
  const ids=new Map<string,number>(),adj=new Map<Row,Set<Row>>()
  const key=(r:Row)=>r.tool+':'+r.item.id
  for(const row of rows){
    ids.set(key(row),(ids.get(key(row))??0)+1)
    adj.set(row,new Set(row.links))
  }
  for(const row of rows)for(const link of row.links)adj.get(link)?.add(row)
  function linked(root:Row){
    const seen=new Set([root])
    for(const node of seen)for(const next of adj.get(node)??[])seen.add(next)
    return seen
  }
  const unique=(row:Row)=>!!row.item.id&&ids.get(key(row))===1
  const label=(r:Row)=>r.path+(r.owner&&dataType(r.item)?' · '+dataType(r.item):'')
  const button=(name:string,run:()=>void,disabled=false)=>reactElement('button',{type:'button',className:'btn btn--sm',disabled,ref:nativeRef({events:{onClick:run}})},name)
  return panelStore.view(()=>{
    const from=rows[source.value],to=rows[target.value]
    const left=tool.value==='ra'?'translater':'er'
    const selected=from??to,chain=selected?linked(selected):new Set<Row>()
    if(from&&to)for(const r of linked(to))chain.add(r)
    const related=[...chain].filter(r=>r!==from&&r!==to)
    const has=!!to?.links.includes(from)
    const valid=from&&to&&!!from.item.name&&!!to.item.name&&unique(from)&&unique(to)&&from.tool===left&&to.tool===tool.value&&
      !!from.owner===!!to.owner&&to.tool!=='ra'&&(!to.item.sources||Array.isArray(to.item.sources))
    async function apply(){
      if(!valid)return
      const copy=structuredClone(data)
      const row=designIndex(copy,t)[target.value]
      const sources=row.item.sources??[]
      row.item.sources=has?sources.filter(s=>s.id!==from.item.id||s.tool!==from.tool):
        [...sources,{tool:from.tool,id:from.item.id,name:from.item.name,...(from.owner?{type:dataType(from.item)}:{})}]
      await save(copy)
    }
    function pane(side:Tool,index:number){
      const matches=rows.map((r,i)=>({r,i})).filter(({r,i})=>r.tool===side&&
        (i===index||chain.has(r)||r.path.toLowerCase().includes(query.value.toLowerCase())))
      matches.sort((a,b)=>Number(b.i===index)-Number(a.i===index)||Number(chain.has(b.r))-Number(chain.has(a.r)))
      return reactElement('section',{style:{minWidth:0}},[
        reactElement('strong',null,titles[side]+' · '+matches.length),
        reactElement('div',{style:{maxHeight:'32vh',overflow:'auto',display:'grid',gap:'4px'}},
          matches.slice(0,100).map(({r,i})=>reactElement('button',{type:'button',key:i,'aria-pressed':index===i,'aria-label':label(r),
            className:'btn btn--sm',title:r.item.id,style:{height:'auto',whiteSpace:'normal',overflowWrap:'anywhere',textAlign:'left',
              justifyContent:'start',borderColor:index===i?'var(--accent)':undefined},onClick:()=>{
              if(side===left)source.value=index===i?-1:i
              else target.value=index===i?-1:i
            }},(index===i?'✓ ':chain.has(r)?'↔ ':'')+label(r)))),
        matches.length>100?reactElement('small',null,t('First 100 · refine search','Primi 100 · affina la ricerca','前 100 项 · 可缩小搜索范围')):null
      ])
    }
    const search=t('Filter paths','Filtra percorsi','筛选路径')
    return reactElement('div',{'data-mappings':'',style:{display:'grid',gap:'12px'}},[
      reactElement('div',{className:'ws-row'},(['translater','noer','ra'] as Tool[]).map(k=>
        button(titles[k],()=>{tool.value=k;source.value=target.value=-1;query.value=''},tool.value===k))),
      reactElement('input',{type:'search',placeholder:search,'aria-label':search,ref:nativeRef({value:query.value,events:{onInput:(e:Event)=>query.value=(e.target as HTMLInputElement).value}})}),
      reactElement('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,240px),1fr))',gap:'12px'}},[
        pane(left,source.value),pane(tool.value,target.value)
      ]),
      ...[from,to].filter(Boolean).map(r=>reactElement('div',null,[reactElement('strong',null,titles[r.tool]+' · '+label(r)),reactElement('small',null,' · '+r.item.id),
        ...r.issues.map(msg=>reactElement('p',null,'⚠ '+msg))])),
      related.length?reactElement('details',null,[reactElement('summary',null,t('Related objects','Oggetti collegati','关联对象')+' · '+related.length),
        ...related.map(r=>reactElement('div',null,titles[r.tool]+' · '+label(r)))]):null,
      valid?reactElement('p',{role:'status'},(has?'− ':'＋ ')+from.path+' → '+to.path+' · '+
        t('Only the mapping changes. Future conversions use it.','Cambia solo la mappatura, usata nelle conversioni future.','仅变更映射，后续转换会使用新映射。')):null,
      valid&&has&&from.item.name!==to.item.name?reactElement('section',null,[
        reactElement('p',null,t('Different names. Preview a direction or keep both names.','Nomi diversi. Verifica una direzione o mantieni entrambi i nomi.','两侧名称不同，可选择同步方向预览，或保留各自名称。')),
        reactElement('div',{className:'ws-row'},[
          button(titles[from.tool]+' → '+titles[to.tool],()=>rename(from,to)),
          button(titles[to.tool]+' → '+titles[from.tool],()=>rename(to,from))
        ])
      ]):null,
      reactElement('div',{className:'ws-row'},[
        valid?button(has?t('Remove mapping','Rimuovi mappatura','移除映射'):t('Add mapping','Aggiungi mappatura','添加映射'),apply):null,
        ...[from,to].filter(r=>r&&r.item.name&&r.tool!=='ra'&&unique(r)).map(r=>button(t('Preview rename','Anteprima rinomina','预览改名')+' · '+titles[r.tool],()=>rename(r)))
      ])
    ])
  })
}
