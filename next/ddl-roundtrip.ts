import {collectTableFkRefs} from './schema-export'
import type {Table} from './tables'
import {parseDDL} from './ddl-parser'
import {primaryFields,SAFE_TYPE_RE,safeSqlExpr} from './reference-model'

// Reparse the source on demand. No offsets, duplicate snapshots or parser
// internals are persisted, and raw SQL is never sent to the execution worker.
function shape(tables:Table[]){
  const ignore=new Set(['id','_columnOrder','_ord','_ddl','tableId','columnId','columnIds','refTableId','refColumnIds','_fkGroup','group','sources'])
  function canonical(v:unknown):unknown{
    if(Array.isArray(v))return v.map(canonical)
    if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v)
      .filter(([k,val])=>!ignore.has(k)&&val!==undefined&&!(val===false&&['pk','fk','_nn','_uniq','_auto'].includes(k)))
      .sort(([x],[y])=>x.localeCompare(y)).map(([k,val])=>[k,canonical(val)]))
    return v
  }
  const membership=tables.flatMap(t=>{
    const groups=new Map<string,string[]>()
    for(const a of t.attrs){
      const id=a._fkGroup||a._fk?.group
      if(!id)continue
      const group=groups.get(id)||[]
      group.push(a.name)
      groups.set(id,group)
    }
    return [...groups.values()].map(g=>JSON.stringify([t.name,g.sort()]))
  }).sort()
  return JSON.stringify(membership)+JSON.stringify(canonical(tables.slice().sort((a,b)=>a.name.localeCompare(b.name))))
}
// Compare the generated DDL, never execute it. Dialect type spelling may differ.
export function checkDdlOrder(sql:string,tables:Table[]){
  let seq=0
  const parsed=parseDDL(sql,[],k=>k+(++seq),en=>en).tables
  const signature=(table:Table)=>JSON.stringify([
    table.attrs.map(a=>a.name),primaryFields(table.attrs).map(a=>a.name),
    collectTableFkRefs(table).map(f=>JSON.stringify([f.cols,f.target,f.refs])).sort(),
    [...(table._uniqueGroups||[]),...table.attrs.filter(a=>a._uniq).map(a=>[a.name])]
      .map(group=>JSON.stringify(group)).sort()
  ])
  return tables.filter(t=>t.name||t.attrs.length).filter(t=>{
    const found=parsed.find(p=>p.name===t.name)
    return !found||signature(found)!==signature(t)
  }).map(t=>t.name)
}
export function preserveDDL(sql:string,tables:Table[]){
  let seq=0
  const parse=(s:string)=>parseDDL(s,[],k=>k+(++seq),en=>en)
  const {tables:original,spans}=parse(sql)
  const edits:{from:number,to:number,text:string}[]=[]
  const fail=(name:string):never=>{throw Error('Cannot preserve source safely · '+name)}
  function replace(range:[number,number],text:string){
    const [from,to]=range
    if(/--|\/\*/.test(sql.slice(from,to)))fail('inline comment')
    edits.push({from,to,text})
  }
  if(!original.length||original.length!==tables.length)fail('table set')
  for(const old of original){
    const table=tables.find(t=>t.name===old.name)??fail(old.name)
    const additions=table.attrs.filter(f=>!old.attrs.some(a=>a.name===f.name))
    if(additions.length){
      const tail=old.attrs.at(-1)
      const end=tail&&spans.get(tail.id)?.end
      const extra=additions.map(f=>{
        if(!/^[A-Za-z_]\w*$/.test(f.name)||!f._type||!SAFE_TYPE_RE.test(f._type)||
          f.pk||f.fk||f._auto||f._generated||f.domainId||f._comment)fail(f.name)
        if(f._default&&!safeSqlExpr(f._default)||f._check&&!safeSqlExpr(f._check))fail(f.name)
        // Oracle requires DEFAULT before inline constraints. This order also
        // works on the other supported engines.
        return ',\n  '+f.name+' '+f._type+(f._default?' DEFAULT '+f._default:'')+
          (f._nn?' NOT NULL':'')+(f._uniq?' UNIQUE':'')+(f._check?' CHECK ('+f._check+')':'')
      }).join('')
      const at=end??fail(table.name)
      replace([at,at],extra)
    }
    for(const a of old.attrs){
      const field=table.attrs.find(f=>f.name===a.name)??fail(a.name)
      const span=spans.get(a.id)??fail(a.name)
      if(field._type!==a._type){
        const type=field._type||''
        if(!SAFE_TYPE_RE.test(type))fail(a.name)
        replace(span.type??fail(a.name),type)
      }
      let suffix=''
      if(!!field._nn!==!!a._nn){
        if(field.pk||a.pk)fail(a.name)
        if(span.nullable)replace(span.nullable,field._nn?'NOT NULL':'NULL')
        else if(field._nn)suffix+=' NOT NULL'
        else fail(a.name)
      }
      if(field._default!==a._default){
        const value=field._default?.trim()||''
        if(!value){
          if(!span.def||span.defaultStart===undefined)throw Error('Missing DEFAULT · '+a.name)
          replace([span.defaultStart,span.def[1]],'')
        }else if(!safeSqlExpr(value))fail(a.name)
        else if(span.def)replace(span.def,value)
        else{
          const at=span.type?.[1]??fail(a.name)
          if(at===span.end)suffix=' DEFAULT '+value+suffix
          else replace([at,at],' DEFAULT '+value)
        }
      }
      if(field._check!==a._check){
        const expr=field._check?.trim()||''
        if(!expr||!safeSqlExpr(expr))fail(a.name)
        if(a._check!==undefined)replace(span.check??fail(a.name),expr)
        else suffix+=' CHECK ('+expr+')'
      }
      if(suffix)replace([span.end,span.end],suffix)
    }
  }
  let result=sql
  for(const e of edits.sort((a,b)=>b.from-a.from))result=result.slice(0,e.from)+e.text+result.slice(e.to)
  if(shape(parse(result).tables)!==shape(tables))fail('schema mismatch')
  return result
}
