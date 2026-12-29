import type {Table,TableForeignKey,Translate,Field} from './tables'
import {checkReferences,primaryFields} from './reference-model'

export type MergePolicy='keep'|'incoming'
const signature=(f:TableForeignKey)=>JSON.stringify([f.columns,f.refTable,f.refColumns])
const describe=(f:TableForeignKey)=>'('+f.columns.join(', ')+') → '+f.refTable+' ('+f.refColumns.join(', ')+')'
const rules=(f:TableForeignKey)=>[
  f.name,'ON DELETE '+(f.onDelete||'NO ACTION'),'ON UPDATE '+(f.onUpdate||'NO ACTION'),
  f.deferrable?'DEFERRABLE':'NOT DEFERRABLE',f.initiallyDeferred?'INITIALLY DEFERRED':'INITIALLY IMMEDIATE',
  'MATCH '+(f.match||'SIMPLE'),f.notValid?'NOT VALID':''
].filter(Boolean).join(' · ')

// Compare grouped column references and overlapping table constraints identically.
function references(table:Table){
  const groups=new Map<string,Field[]>()
  for(const field of table.attrs){
    if(!field._fk)continue
    const key=field._fkGroup||field._fk.group||field.id
    if(!groups.has(key))groups.set(key,[])
    groups.get(key)!.push(field)
  }
  const all:TableForeignKey[]=[]
  for(const [key,fields] of groups){
    fields.sort((a,b)=>(a._fk!.order??0)-(b._fk!.order??0))
    const {table:refTable,tableId:refTableId,id,name,onDelete,onUpdate,match,deferrable,initiallyDeferred,notValid}=fields[0]._fk!
    all.push({id:id||key,name,refTable,refTableId,columns:fields.map(a=>a.name),columnIds:fields.map(a=>a.id),
      refColumns:fields.map(a=>a._fk!.column),refColumnIds:fields.every(a=>a._fk!.columnId)?fields.map(a=>a._fk!.columnId!):undefined,
      onDelete,onUpdate,match,deferrable,initiallyDeferred,notValid})
  }
  return all.concat(table.foreignKeys||[])
}

function installReferences(t:Table,refs:TableForeignKey[]){
  const byName=new Map(t.attrs.map(a=>[a.name,a]))
  for(const a of t.attrs)if(a._fk){delete a._fk;delete a._fkGroup;a.fk=false}
  delete t.foreignKeys
  for(const fk of refs){
    const fields=fk.columns.map(n=>byName.get(n))
    if(fields.some(a=>!a||a.fk)){(t.foreignKeys??=[]).push(fk);continue}
    const {id,name,onDelete,onUpdate,match,deferrable,initiallyDeferred,notValid}=fk
    fields.forEach((a,i)=>{
      a!.fk=true
      a!._fk={id,group:id,order:i,name,onDelete,onUpdate,match,deferrable,initiallyDeferred,notValid,
        table:fk.refTable,tableId:fk.refTableId,column:fk.refColumns[i],columnId:fk.refColumnIds?.[i]}
    })
  }
}

// Work exclusively on copies. Never infer identity from case-folded names alone.
export function planDdl(current:Table[],input:Table[],mode:'append'|'replace'|'merge',tr:Translate,policy:MergePolicy='incoming',overrides:Readonly<Record<string,MergePolicy>>={}){
  const tables:Table[]=mode==='replace'?[]:structuredClone(current.filter(t=>t.name||t.attrs.length))
  const incoming=structuredClone(input)
  const lines:string[]=[]
  const conflicts:{id:string,label:string,from:string,to:string}[]=[]
  const remap=new Map<string,string>()
  const pending=new Map<Table,TableForeignKey[]>()
  const problem=tr('Ambiguous identity','Identità ambigua','对象身份不明确')
  function match<T extends {name:string,id:string,sources?:Table['sources']}>(items:T[],value:T){
    const same=items.filter(t=>t.name.toUpperCase()===value.name.toUpperCase())
    const exact=items.find(t=>t.id===value.id)
    if(exact)return exact
    const old=same[0]
    if(!old)return
    if(same.length!==1||old.name!==value.name||old.sources?.length&&value.sources?.length&&
      !value.sources.some(s=>old.sources?.some(x=>x.tool===s.tool&&x.id===s.id)))throw Error(problem+' · '+value.name)
    return old
  }
  for(const src of incoming){
    const dst=match(tables,src)
    if(!dst){
      tables.push(src)
      if(mode==='merge'&&(src.foreignKeys?.length||src.attrs.some(a=>a._fk)))pending.set(src,references(src))
      lines.push('+ '+src.name)
      continue
    }
    if(mode!=='merge'||JSON.stringify(dst._namespace??[])!==JSON.stringify(src._namespace??[]))throw Error(problem+' · '+src.name)
    remap.set(src.id,dst.id)
    const changes:string[]=[]
    function decide(path:string[],label:string,from:string,to:string){
      const id=JSON.stringify([dst!.id,...path])
      conflicts.push({id,label:dst!.name+' · '+label,from,to})
      changes.push('  ~ '+label+' · '+from+' → '+to)
      return (overrides[id]??policy)==='incoming'
    }
    function diff(path:string[],label:string,a:unknown,b:unknown){
      const left=JSON.stringify(a),right=JSON.stringify(b)
      return left!==right&&decide(path,label,left??'—',right??'—')
    }
    const refs=references(dst)
    const fresh=references(src)
    if(dst.sources?.length)changes.push('  ER · '+dst.sources.map(s=>s.name).join(', '))
    const pk=primaryFields(src.attrs).map(c=>c.name)
    const updateKey=diff(['pk'],'PRIMARY KEY',primaryFields(dst.attrs).map(c=>c.name),pk)
    if(updateKey)for(const a of dst.attrs){a.pk=false;delete a._pkOrder}
    for(const c of src.attrs){
      const a=match(dst.attrs,c)
      if(!a){
        changes.push('  + '+c.name+' '+c._type)
        if(!updateKey){c.pk=false;delete c._pkOrder}
        dst.attrs.push(c)
        continue
      }
      remap.set(c.id,a.id)
      if(updateKey&&c.pk){a.pk=true;a._pkOrder=c._pkOrder}
      for(const key of ['_type','_nn','_uniq','_default','_check','_generated','_comment','_auto','_charset','_collate','_checkName'] as const){
        if(!diff(['column',a.id,key],c.name+' · '+key.slice(1).toUpperCase(),a[key],c[key]))continue
        if(c[key]===undefined)delete a[key]
        else Object.assign(a,{[key]:c[key]})
      }
    }
    if(src._comment!==undefined&&diff(['comment'],'COMMENT',dst._comment,src._comment))dst._comment=src._comment
    if(src._options&&diff(['options'],'OPTIONS',dst._options,{...dst._options,...src._options}))dst._options={...dst._options,...src._options}
    for(const g of src._uniqueGroups||[]){
      if(dst._uniqueGroups?.some(x=>JSON.stringify(x)===JSON.stringify(g)))continue
      changes.push('  + UNIQUE ('+g.join(', ')+')')
      ;(dst._uniqueGroups??=[]).push(g)
    }
    for(const ix of src._indexes||[]){
      const list=dst._indexes??=[]
      const pos=list.findIndex(x=>x.name===ix.name)
      if(pos<0){list.push(ix);changes.push('  + INDEX '+ix.name)}
      else if(diff(['index',ix.name],'INDEX '+ix.name,list[pos],ix))list[pos]=ix
    }
    for(const check of src._checks||[]){
      const list=dst._checks??=[]
      const pos=list.findIndex(x=>JSON.stringify(x)===JSON.stringify(check)||typeof x!=='string'&&typeof check!=='string'&&x.name&&x.name===check.name)
      if(pos<0){list.push(check);changes.push('  + CHECK '+JSON.stringify(check))}
      else if(diff(['check',String(pos)],'CHECK',list[pos],check))list[pos]=check
    }
    const used=new Set<number>()
    for(const fk of fresh){
      let pos=refs.findIndex(x=>x.id===fk.id||!!fk.name&&x.name===fk.name)
      if(pos<0){
        const matches=refs.flatMap((x,i)=>!used.has(i)&&signature(x)===signature(fk)?[i]:[])
        if(matches.length>1)throw Error(problem+' · FK '+fk.columns.join(', '))
        pos=matches[0]??-1
      }
      if(pos<0){
        changes.push('  + FK '+describe(fk)+' · '+rules(fk))
        refs.push(fk);used.add(refs.length-1)
      }else{
        if(used.has(pos))throw Error(problem+' · FK '+fk.name)
        used.add(pos)
        const old=refs[pos]
        if(signature(old)!==signature(fk)||rules(old)!==rules(fk)){
          if(decide(['fk',String(pos)],'FK '+describe(old),describe(old)+' · '+rules(old),describe(fk)+' · '+rules(fk))){
            refs[pos]={...fk,id:old.id}
          }
        }
      }
    }
    pending.set(dst,refs)
    if(changes.length)lines.push('~ '+dst.name,...changes)
  }
  for(const [t,refs] of pending){
    for(const fk of refs){
      if(fk.refTableId)fk.refTableId=remap.get(fk.refTableId)??fk.refTableId
      fk.columnIds=fk.columnIds?.map(x=>remap.get(x)??x)
      fk.refColumnIds=fk.refColumnIds?.map(x=>remap.get(x)??x)
    }
    installReferences(t,refs)
  }
  const errors=checkReferences(tables,tr)
  return {tables,lines,conflicts,conflict:conflicts.length>0,errors}
}
