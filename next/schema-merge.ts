export type SourceRef={tool:string,id:string,name?:string,type?:string,role?:string}
export type FkRef={
  table:string
  column:string
  id?:string
  tableId?:string
  columnId?:string
  group?:string
  name?:string
  onDelete?:string
  onUpdate?:string
  description?:string
  deferrable?:boolean
  initiallyDeferred?:boolean
  match?:'SIMPLE'|'FULL'
  notValid?:boolean
}
export type TableFk={
  id:string
  name?:string
  columns:string[]
  columnIds?:string[]
  refTable:string
  refTableId?:string
  refColumns:string[]
  refColumnIds?:string[]
  onDelete?:string
  onUpdate?:string
  deferrable?:boolean
  initiallyDeferred?:boolean
  match?:'SIMPLE'|'FULL'
  notValid?:boolean
}
export type Named={name:string,id:string,sources?:SourceRef[]}
export type Field=Named&{
  pk?:boolean
  fk?:boolean
  domainId?:string
  _type?:string
  _nn?:boolean
  _uniq?:boolean
  _fk?:FkRef|null
  _fkGroup?:string
  _ord?:number
  _default?:string
  _check?:string
  _auto?:boolean
  _comment?:string
  _generated?:{expr:string,stored:boolean}
  [key:string]:unknown
}
export type Table=Named&{
  attrs:Field[]
  dependencies?:{left:string[],right:string[]}[]
  _uniqueGroups?:string[][]
  _indexes?:{name?:string,columns:string[],directions?:('ASC'|'DESC')[],unique?:boolean,method?:'BTREE'|'HASH'|'GIN'|'GIST',where?:string,include?:string[]}[]
  _checks?:(string|{name?:string,expr:string})[]
  _comment?:string
  _options?:{engine?:string,charset?:string,collate?:string}
  foreignKeys?:TableFk[]
  _ddl?:string
  [key:string]:unknown
}

export type MergeKind=
  |'auto-add'
  |'auto-update'
  |'auto-remove'
  |'conflict-edit'
  |'conflict-rename'
  |'conflict-delete-vs-edit'
  |'conflict-ambiguous'

export type MergeChoice='accept-er'|'keep-manual'|'ignore'|'rebind'
export type MergeDecision=MergeChoice|{choice:MergeChoice,targetId?:string}
export type FieldDiff={field:string,baseline?:unknown,current?:unknown,generated?:unknown,conflict:boolean}
export type MergeCandidate={id:string,name:string}

export type MergeItem={
  id:string
  scope:'table'|'column'
  kind:MergeKind
  tableId?:string
  tableName:string
  columnId?:string
  columnName?:string
  generatedTableIndex?:number
  generatedColumnIndex?:number
  fields?:FieldDiff[]
  candidates?:MergeCandidate[]
  defaultChoice:MergeChoice
  reason?:string
}

type MatchResult<T>={
  matched:Map<number,T>
  ambiguous:Map<number,{candidates:T[],reason:string}>
  used:Set<T>
}

export type MergeWarning={
  code:'dangling-fk'
  tableId:string
  tableName:string
  columnId:string
  columnName:string
  targetTable:string
  targetColumn:string
  reason:'removed-table'|'removed-column'
  message:string
}

export type MergeAnalysis={
  items:MergeItem[]
  safe:MergeItem[]
  conflicts:MergeItem[]
  hasChanges:boolean
  hasConflicts:boolean
  warnings:MergeWarning[]
}

export type MergeResult<T extends Table=Table>={
  tables:T[]
  nextBaseline:T[]
  applied:number
  unresolved:number
  warnings:MergeWarning[]
}

function stableRole(group?:string){
  if(!group)return ''
  const parts=group.split(':')
  if(parts[0]==='rel'&&parts.length>=4)return parts.slice(0,3).join(':')
  if((parts[0]==='weak'||parts[0]==='isa'||parts[0]==='mv'||parts[0]==='fkpk')&&parts.length>=3)return parts.slice(0,2).join(':')
  return group
}

function sourceKey(item:{sources?:SourceRef[]}){
  if(!item.sources?.length||!item.sources.every(s=>s&&s.tool&&s.id))return ''
  return JSON.stringify(item.sources.map(s=>[s.tool,s.id,s.role||'']))
}

function roleKey(item:{sources?:SourceRef[],_fk?:FkRef|null,_fkGroup?:string}){
  const sk=sourceKey(item)
  if(!sk)return ''
  const role=stableRole(item._fk?.group||item._fkGroup)
  return role?sk+'|role:'+role:sk
}

function lowerName(name?:string){return String(name||'').trim().toLowerCase()}
function normType(type?:string){return String(type||'').trim().toUpperCase().replace(/\s+/g,' ')}

function sameUniqueGroups(a?:string[][],b?:string[][]){
  const norm=(g?:string[][])=>(g||[]).map(row=>row.map(lowerName).join(',')).sort().join('|')
  return norm(a)===norm(b)
}

function fkSignature(f?:Field,tableIdByName?:Map<string,string>,colIdByTableName?:Map<string,string>){
  if(!f?.fk||!f._fk)return ''
  const tKey=f._fk.tableId||tableIdByName?.get(lowerName(f._fk.table))||lowerName(f._fk.table)
  const cKey=f._fk.columnId||colIdByTableName?.get(tKey+'|'+lowerName(f._fk.column))||lowerName(f._fk.column)
  return [tKey,cKey,stableRole(f._fk.group||f._fkGroup)].join(':')
}

function hasManualFieldEdits(b:Field,c:Field){
  if(b.name!==c.name)return true
  if(!!b.pk!==!!c.pk||!!b.fk!==!!c.fk||!!b._nn!==!!c._nn||!!b._uniq!==!!c._uniq)return true
  if(normType(b._type)!==normType(c._type))return true
  if((c._default||'')!==(b._default||'')||(c._check||'')!==(b._check||'')||!!c._auto!==!!b._auto||(c._comment||'')!==(b._comment||''))return true
  if((c._fk?.onDelete||'')!==(b._fk?.onDelete||'')||(c._fk?.onUpdate||'')!==(b._fk?.onUpdate||'')||(c._fk?.name||'')!==(b._fk?.name||'')||(c._fk?.description||'')!==(b._fk?.description||''))return true
  return false
}

function hasManualTableEdits(b:Table,c:Table){
  if(b.name!==c.name)return true
  if(!sameUniqueGroups(b._uniqueGroups,c._uniqueGroups))return true
  if((c._comment||'')!==(b._comment||''))return true
  if((c._indexes?.length||0)!==(b._indexes?.length||0)||(c._checks?.length||0)!==(b._checks?.length||0)||(c.foreignKeys?.length||0)!==(b.foreignKeys?.length||0))return true
  if(c.attrs.length!==b.attrs.length)return true
  const aligned=alignItems(b.attrs,c.attrs,false)
  if(aligned.ambiguous.size>0||aligned.matched.size!==b.attrs.length)return true
  for(const [bi,ca] of aligned.matched){
    if(hasManualFieldEdits(b.attrs[bi],ca))return true
  }
  return false
}

function alignItems<T extends Named&{_fk?:FkRef|null,_fkGroup?:string}>(
  from:T[],
  pool:T[],
  hasBaseline:boolean,
  baselineIds?:Set<string>,
  skipNameFallback?:Set<number>
):MatchResult<T>{
  const matched=new Map<number,T>()
  const ambiguous=new Map<number,{candidates:T[],reason:string}>()
  const used=new Set<T>()

  const fromByRole=new Map<string,number[]>(),fromBySource=new Map<string,number[]>(),fromByName=new Map<string,number[]>()
  from.forEach((item,idx)=>{
    const rk=roleKey(item),sk=sourceKey(item),ln=lowerName(item.name)
    if(rk){const a=fromByRole.get(rk)||[];a.push(idx);fromByRole.set(rk,a)}
    if(sk){const a=fromBySource.get(sk)||[];a.push(idx);fromBySource.set(sk,a)}
    if(ln){const a=fromByName.get(ln)||[];a.push(idx);fromByName.set(ln,a)}
  })

  const poolByRole=new Map<string,T[]>(),poolBySource=new Map<string,T[]>(),poolByName=new Map<string,T[]>()
  for(const item of pool){
    const rk=roleKey(item),sk=sourceKey(item),ln=lowerName(item.name)
    if(rk){const a=poolByRole.get(rk)||[];a.push(item);poolByRole.set(rk,a)}
    if(sk){const a=poolBySource.get(sk)||[];a.push(item);poolBySource.set(sk,a)}
    if(ln){const a=poolByName.get(ln)||[];a.push(item);poolByName.set(ln,a)}
  }

  // Pass 1: exact (tool, stable id, source role) match
  from.forEach((item,idx)=>{
    const rk=roleKey(item)
    if(!rk)return
    const sameFrom=fromByRole.get(rk)||[]
    const cands=(poolByRole.get(rk)||[]).filter(c=>!used.has(c))
    if(sameFrom.length>1){
      ambiguous.set(idx,{candidates:cands.length?cands:(poolBySource.get(sourceKey(item))||[]),reason:'duplicate-generated-source'})
      return
    }
    if(cands.length>1){
      ambiguous.set(idx,{candidates:cands,reason:'duplicate-target-source'})
      return
    }
    if(cands.length===1){
      matched.set(idx,cands[0])
      used.add(cands[0])
    }
  })

  // Pass 2: (tool, stable id) match when role differs or is absent on one side
  from.forEach((item,idx)=>{
    if(matched.has(idx)||ambiguous.has(idx))return
    const sk=sourceKey(item)
    if(!sk)return
    const sameFromUnmatched=(fromBySource.get(sk)||[]).filter(i=>!matched.has(i))
    const cands=(poolBySource.get(sk)||[]).filter(c=>!used.has(c))
    if(!cands.length)return
    if(sameFromUnmatched.length>1||cands.length>1){
      ambiguous.set(idx,{candidates:cands,reason:'ambiguous-source-role'})
      return
    }
    matched.set(idx,cands[0])
    used.add(cands[0])
  })

  // Pass 3: unique name fallback ONLY when source metadata is absent; flag collisions explicitly
  from.forEach((item,idx)=>{
    if(matched.has(idx)||ambiguous.has(idx)||skipNameFallback?.has(idx))return
    const ln=lowerName(item.name)
    if(!ln)return
    const cands=(poolByName.get(ln)||[]).filter(c=>!used.has(c))
    if(!cands.length)return
    const sameFromUnmatched=(fromByName.get(ln)||[]).filter(i=>!matched.has(i)&&!ambiguous.has(i))
    if(cands.length>1||sameFromUnmatched.length>1){
      ambiguous.set(idx,{candidates:cands,reason:'ambiguous-name'})
      return
    }
    const cand=cands[0]
    const skItem=sourceKey(item),skCand=sourceKey(cand)
    if(skItem&&skCand&&skItem!==skCand){
      ambiguous.set(idx,{candidates:[cand],reason:'same-name-different-source'})
      return
    }
    // If a baseline already exists and candidate is a manual object (not in baseline and no source),
    // flag collision rather than silently appropriating the user's manual object.
    if(hasBaseline&&skItem&&!skCand&&(!baselineIds||!baselineIds.has(cand.id))){
      ambiguous.set(idx,{candidates:[cand],reason:'name-collides-with-manual'})
      return
    }
    matched.set(idx,cand)
    used.add(cand)
  })

  return {matched,ambiguous,used}
}

function alignBaseline<T extends Named&{_fk?:FkRef|null,_fkGroup?:string}>(baseline:T[],target:T[]){
  const byId=new Map<string,T>()
  for(const item of target)if(item.id)byId.set(item.id,item)
  const matched=new Map<number,T>()
  const used=new Set<T>()
  baseline.forEach((b,idx)=>{
    const exact=b.id?byId.get(b.id):undefined
    if(exact&&!used.has(exact)){
      matched.set(idx,exact)
      used.add(exact)
    }
  })
  const remBaseIdx:number[]=[]
  const remBase:T[]=[]
  baseline.forEach((b,idx)=>{if(!matched.has(idx)){remBaseIdx.push(idx);remBase.push(b)}})
  const remTarget=target.filter(t=>!used.has(t))
  if(remBase.length&&remTarget.length){
    // Do not fall back to name-matching a sourced baseline item onto an unsourced manual object.
    const skipName=new Set<number>()
    remBase.forEach((b,ri)=>{if(sourceKey(b))skipName.add(ri)})
    const fallback=alignItems(remBase,remTarget,false,undefined,skipName)
    for(const [ri,item] of fallback.matched){
      matched.set(remBaseIdx[ri],item)
      used.add(item)
    }
  }
  return matched
}

function decisionOf(decisions:Record<string,MergeDecision>|undefined,item:MergeItem):{choice:MergeChoice,targetId?:string}{
  const raw=decisions?.[item.id]
  if(!raw)return {choice:item.defaultChoice}
  if(typeof raw==='string')return {choice:raw}
  return {choice:raw.choice||item.defaultChoice,targetId:raw.targetId}
}

function applyTrackedFieldUpdate(dest:Field,src:Field,fields:string[],owner?:Table){
  const oldName=dest.name
  for(const f of fields){
    if(f==='name')dest.name=src.name
    else if(f==='pk')dest.pk=!!src.pk
    else if(f==='fk'){
      dest.fk=!!src.fk
      if(!dest.fk){dest._fk=null;dest._fkGroup=''}
    }else if(f==='_type')dest._type=src._type||''
    else if(f==='_nn')dest._nn=!!src._nn
    else if(f==='_uniq')dest._uniq=!!src._uniq
    else if(f==='_fk'){
      if(src._fk){
        dest.fk=true
        const nextFk:FkRef={
          ...(dest._fk||{}),
          table:src._fk.table,
          column:src._fk.column,
          group:src._fk.group||'',
          tableId:src._fk.tableId,
          columnId:src._fk.columnId
        }
        if(src._fk.onDelete&&!dest._fk?.onDelete)nextFk.onDelete=src._fk.onDelete
        if(src._fk.onUpdate&&!dest._fk?.onUpdate)nextFk.onUpdate=src._fk.onUpdate
        dest._fk=nextFk
      }else{
        dest.fk=false
        dest._fk=null
      }
    }else if(f==='_fk.onDelete'){
      if(dest._fk&&src._fk?.onDelete)dest._fk.onDelete=src._fk.onDelete
    }else if(f==='_fk.onUpdate'){
      if(dest._fk&&src._fk?.onUpdate)dest._fk.onUpdate=src._fk.onUpdate
    }
  }
  if(fields.includes('name')&&oldName&&dest.name!==oldName&&owner){
    if(Array.isArray(owner._uniqueGroups)){
      owner._uniqueGroups=owner._uniqueGroups.map(g=>g.map(c=>c===oldName?dest.name:c))
    }
    if(Array.isArray(owner._indexes)){
      for(const ix of owner._indexes){
        if(Array.isArray(ix.columns))ix.columns=ix.columns.map(c=>c===oldName?dest.name:c)
        if(Array.isArray(ix.include))ix.include=ix.include.map(c=>c===oldName?dest.name:c)
      }
    }
    if(Array.isArray(owner.foreignKeys)){
      for(const tfk of owner.foreignKeys){
        if(Array.isArray(tfk.columns)){
          tfk.columns=tfk.columns.map((c,i)=>(tfk.columnIds?.[i]?tfk.columnIds[i]===dest.id:c===oldName)?dest.name:c)
        }
      }
    }
    if(Array.isArray(owner.dependencies)){
      const colIds=new Set(owner.attrs.map(a=>a.id).filter(Boolean))
      for(const dep of owner.dependencies){
        if(Array.isArray(dep.left))dep.left=dep.left.map(v=>!colIds.has(v)&&v===oldName?dest.name:v)
        if(Array.isArray(dep.right))dep.right=dep.right.map(v=>!colIds.has(v)&&v===oldName?dest.name:v)
      }
    }
  }
  if(src.sources?.length)dest.sources=structuredClone(src.sources)
}

function scanDanglingFks(
  survivingTables:Table[],
  removedTableIds:Set<string>,
  removedTableNames:Set<string>,
  removedColsByTable:Map<string,Set<string>>,
  removedColNamesByTable:Map<string,Set<string>>
):MergeWarning[]{
  if(!removedTableIds.size&&!removedColsByTable.size)return []
  const warnings:MergeWarning[]=[]
  const byId=new Map(survivingTables.map(t=>[t.id,t]))
  const byLowerName=new Map(survivingTables.map(t=>[lowerName(t.name),t]))
  for(const t of survivingTables){
    const removedHere=removedColsByTable.get(t.id)
    for(const a of t.attrs){
      if(removedHere?.has(a.id))continue
      if(!a.fk||!a._fk)continue
      const fk=a._fk
      const tableRemoved=(!!fk.tableId&&removedTableIds.has(fk.tableId))
        ||(!fk.tableId&&removedTableNames.has(lowerName(fk.table))&&!byLowerName.has(lowerName(fk.table)))
      if(tableRemoved){
        warnings.push({
          code:'dangling-fk',
          tableId:t.id,
          tableName:t.name,
          columnId:a.id,
          columnName:a.name,
          targetTable:fk.table,
          targetColumn:fk.column,
          reason:'removed-table',
          message:`${t.name}.${a.name} → ${fk.table}.${fk.column} (table removed)`
        })
        continue
      }
      const targetTable=(fk.tableId?byId.get(fk.tableId):undefined)||byLowerName.get(lowerName(fk.table))
      if(!targetTable)continue
      const removedTargetIds=removedColsByTable.get(targetTable.id)
      const removedTargetNames=removedColNamesByTable.get(targetTable.id)
      const colRemoved=(!!fk.columnId&&!!removedTargetIds?.has(fk.columnId))
        ||(!fk.columnId&&!!removedTargetNames?.has(lowerName(fk.column))
          &&!targetTable.attrs.some(c=>!removedTargetIds?.has(c.id)&&lowerName(c.name)===lowerName(fk.column)))
      if(colRemoved){
        warnings.push({
          code:'dangling-fk',
          tableId:t.id,
          tableName:t.name,
          columnId:a.id,
          columnName:a.name,
          targetTable:targetTable.name,
          targetColumn:fk.column,
          reason:'removed-column',
          message:`${t.name}.${a.name} → ${targetTable.name}.${fk.column} (column removed)`
        })
      }
    }
    for(const tfk of t.foreignKeys||[]){
      if(!tfk.columns?.length||!tfk.refColumns?.length)continue
      // Skip if any source column of this table-level FK is itself being removed on t
      const srcRemoved=tfk.columns.some((c,i)=>{
        const cid=tfk.columnIds?.[i]
        return (cid&&removedHere?.has(cid))||(!cid&&removedColNamesByTable.get(t.id)?.has(lowerName(c)))
      })
      if(srcRemoved)continue
      const tableRemoved=(!!tfk.refTableId&&removedTableIds.has(tfk.refTableId))
        ||(!tfk.refTableId&&removedTableNames.has(lowerName(tfk.refTable))&&!byLowerName.has(lowerName(tfk.refTable)))
      if(tableRemoved){
        warnings.push({
          code:'dangling-fk',
          tableId:t.id,
          tableName:t.name,
          columnId:tfk.columnIds?.[0]||tfk.id,
          columnName:tfk.columns.join(', '),
          targetTable:tfk.refTable,
          targetColumn:tfk.refColumns.join(', '),
          reason:'removed-table',
          message:`${t.name} (${tfk.columns.join(', ')}) → ${tfk.refTable} (${tfk.refColumns.join(', ')}) (table removed)`
        })
        continue
      }
      const targetTable=(tfk.refTableId?byId.get(tfk.refTableId):undefined)||byLowerName.get(lowerName(tfk.refTable))
      if(!targetTable)continue
      const removedTargetIds=removedColsByTable.get(targetTable.id)
      const removedTargetNames=removedColNamesByTable.get(targetTable.id)
      const removedRef=tfk.refColumns.find((rc,i)=>{
        const rcid=tfk.refColumnIds?.[i]
        return (!!rcid&&!!removedTargetIds?.has(rcid))
          ||(!rcid&&!!removedTargetNames?.has(lowerName(rc))
            &&!targetTable.attrs.some(c=>!removedTargetIds?.has(c.id)&&lowerName(c.name)===lowerName(rc)))
      })
      if(removedRef){
        warnings.push({
          code:'dangling-fk',
          tableId:t.id,
          tableName:t.name,
          columnId:tfk.columnIds?.[0]||tfk.id,
          columnName:tfk.columns.join(', '),
          targetTable:targetTable.name,
          targetColumn:removedRef,
          reason:'removed-column',
          message:`${t.name} (${tfk.columns.join(', ')}) → ${targetTable.name}.${removedRef} (column removed)`
        })
      }
    }
  }
  return warnings
}

function evaluate3Way<T extends Table>(baselineInput:T[]|null|undefined,currentInput:T[],generatedInput:T[]){
  const baseline=Array.isArray(baselineInput)?baselineInput:[]
  const hasBaseline=baseline.length>0
  const baselineTableIds=new Set(baseline.map(t=>t.id).filter(Boolean))

  const bToC=alignBaseline(baseline,currentInput)
  const bToG=alignBaseline(baseline,generatedInput)
  const cToB=new Map<T,T>()
  const gToB=new Map<T,T>()
  for(const [bi,ct] of bToC)cToB.set(ct,baseline[bi])
  for(const [bi,gt] of bToG)gToB.set(gt,baseline[bi])

  // If a generated table was already present in baseline and NOT matched to any current table,
  // the user previously opted out / deleted it, so Pass 3 must not collide it with a separate manual table.
  const skipGenTableFallback=new Set<number>()
  generatedInput.forEach((gt,gi)=>{
    const bt=gToB.get(gt)
    if(!bt)return
    const bi=baseline.indexOf(bt)
    if(!bToC.has(bi))skipGenTableFallback.add(gi)
  })

  // Align generated tables against current tables
  const gToC=alignItems(generatedInput,currentInput,hasBaseline,baselineTableIds,skipGenTableFallback)
  // If baseline bridges a table (e.g., both renamed it without sources), recover link via baseline
  generatedInput.forEach((gt,gi)=>{
    if(gToC.matched.has(gi)||gToC.ambiguous.has(gi))return
    const bt=gToB.get(gt)
    if(!bt)return
    const bi=baseline.indexOf(bt)
    const ct=bToC.get(bi)
    if(ct&&!gToC.used.has(ct)){
      gToC.matched.set(gi,ct)
      gToC.used.add(ct)
    }
  })

  // Lookup maps for normalized FK comparisons (resolving renames through stable table/column IDs)
  const genTableIdMap=new Map<string,string>()
  const genColIdMap=new Map<string,string>()
  const baseTableIdMap=new Map<string,string>()
  const baseColIdMap=new Map<string,string>()
  const curTableIdMap=new Map<string,string>()
  const curColIdMap=new Map<string,string>()

  currentInput.forEach(t=>{
    curTableIdMap.set(lowerName(t.name),t.id)
    for(const a of t.attrs)curColIdMap.set(t.id+'|'+lowerName(a.name),a.id)
  })
  generatedInput.forEach((gt,gi)=>{
    const ct=gToC.matched.get(gi)
    const id=ct?.id||gt.id
    genTableIdMap.set(lowerName(gt.name),id)
    const colAlign=ct?alignItems(gt.attrs,ct.attrs,hasBaseline):null
    gt.attrs.forEach((ga,ci)=>{
      const ca=colAlign?.matched.get(ci)
      genColIdMap.set(id+'|'+lowerName(ga.name),ca?.id||ga.id)
    })
  })
  baseline.forEach((bt,bi)=>{
    const ct=bToC.get(bi),gt=bToG.get(bi)
    const id=ct?.id||gt?.id||bt.id
    baseTableIdMap.set(lowerName(bt.name),id)
    for(const ba of bt.attrs){
      const ca=ct?.attrs.find(x=>x.id===ba.id)
      baseColIdMap.set(id+'|'+lowerName(ba.name),ca?.id||ba.id)
    }
  })

  const colAlignByGen=new Map<number,ReturnType<typeof alignItems<Field>>>()
  const items:MergeItem[]=[]
  const matchedCurTables=new Set<T>()

  // 1. Inspect every generated table (present in G)
  generatedInput.forEach((gt,gi)=>{
    const amb=gToC.ambiguous.get(gi)
    if(amb){
      items.push({
        id:`tbl:gen:${gi}:ambiguous`,
        scope:'table',
        kind:'conflict-ambiguous',
        tableName:gt.name,
        generatedTableIndex:gi,
        candidates:amb.candidates.map(c=>({id:c.id,name:c.name})),
        defaultChoice:'keep-manual',
        reason:amb.reason
      })
      return
    }
    const ct=gToC.matched.get(gi)
    const bt=gToB.get(gt)||(ct?cToB.get(ct):undefined)

    if(!ct){
      // Not in current! Either brand new in ER, or user manually deleted it.
      if(!bt){
        items.push({
          id:`tbl:gen:${gi}:add`,
          scope:'table',
          kind:'auto-add',
          tableName:gt.name,
          generatedTableIndex:gi,
          defaultChoice:'accept-er'
        })
      }else{
        // User deleted it since baseline. Check whether ER edited it.
        const colCheck=alignBaseline(bt.attrs,gt.attrs)
        const erChanged=bt.name!==gt.name||!sameUniqueGroups(bt._uniqueGroups,gt._uniqueGroups)||
          bt.attrs.length!==gt.attrs.length||colCheck.size!==bt.attrs.length||
          bt.attrs.some((ba,idx)=>{
            const ga=colCheck.get(idx)
            return !ga||ba.name!==ga.name||normType(ba._type)!==normType(ga._type)||!!ba.pk!==!!ga.pk||!!ba.fk!==!!ga.fk||!!ba._nn!==!!ga._nn||!!ba._uniq!==!!ga._uniq
          })
        if(erChanged){
          items.push({
            id:`tbl:gen:${gi}:delete-vs-edit`,
            scope:'table',
            kind:'conflict-delete-vs-edit',
            tableName:gt.name,
            generatedTableIndex:gi,
            defaultChoice:'keep-manual',
            reason:'manual-deleted-source-edited'
          })
        }
        // Else: ER unchanged, user deleted -> preserve deletion silently.
      }
      return
    }

    matchedCurTables.add(ct)

    // Present in both C and G (and optionally B)
    const tableKey=ct.id||`gen:${gi}`
    if(!bt){
      // First sync without baseline
      if(ct.name!==gt.name){
        items.push({
          id:`tbl:${tableKey}:rename`,
          scope:'table',
          kind:'conflict-rename',
          tableId:ct.id,
          tableName:ct.name,
          generatedTableIndex:gi,
          fields:[{field:'name',current:ct.name,generated:gt.name,conflict:true}],
          defaultChoice:'keep-manual'
        })
      }
      if(!sameUniqueGroups(ct._uniqueGroups,gt._uniqueGroups)){
        items.push({
          id:`tbl:${tableKey}:edit`,
          scope:'table',
          kind:'conflict-edit',
          tableId:ct.id,
          tableName:ct.name,
          generatedTableIndex:gi,
          fields:[{field:'_uniqueGroups',current:ct._uniqueGroups||[],generated:gt._uniqueGroups||[],conflict:true}],
          defaultChoice:'keep-manual'
        })
      }
    }else{
      // True 3-way table comparison
      const srcRenamed=bt.name!==gt.name
      const manRenamed=bt.name!==ct.name
      if(srcRenamed&&manRenamed&&ct.name!==gt.name){
        items.push({
          id:`tbl:${tableKey}:rename`,
          scope:'table',
          kind:'conflict-rename',
          tableId:ct.id,
          tableName:ct.name,
          generatedTableIndex:gi,
          fields:[{field:'name',baseline:bt.name,current:ct.name,generated:gt.name,conflict:true}],
          defaultChoice:'keep-manual'
        })
      }else if(srcRenamed&&!manRenamed){
        items.push({
          id:`tbl:${tableKey}:update-name`,
          scope:'table',
          kind:'auto-update',
          tableId:ct.id,
          tableName:ct.name,
          generatedTableIndex:gi,
          fields:[{field:'name',baseline:bt.name,current:ct.name,generated:gt.name,conflict:false}],
          defaultChoice:'accept-er'
        })
      }

      const srcUqChanged=!sameUniqueGroups(bt._uniqueGroups,gt._uniqueGroups)
      const manUqChanged=!sameUniqueGroups(bt._uniqueGroups,ct._uniqueGroups)
      if(srcUqChanged&&manUqChanged&&!sameUniqueGroups(ct._uniqueGroups,gt._uniqueGroups)){
        items.push({
          id:`tbl:${tableKey}:edit`,
          scope:'table',
          kind:'conflict-edit',
          tableId:ct.id,
          tableName:ct.name,
          generatedTableIndex:gi,
          fields:[{field:'_uniqueGroups',baseline:bt._uniqueGroups||[],current:ct._uniqueGroups||[],generated:gt._uniqueGroups||[],conflict:true}],
          defaultChoice:'keep-manual'
        })
      }else if(srcUqChanged&&!manUqChanged){
        items.push({
          id:`tbl:${tableKey}:update-uq`,
          scope:'table',
          kind:'auto-update',
          tableId:ct.id,
          tableName:ct.name,
          generatedTableIndex:gi,
          fields:[{field:'_uniqueGroups',baseline:bt._uniqueGroups||[],current:ct._uniqueGroups||[],generated:gt._uniqueGroups||[],conflict:false}],
          defaultChoice:'accept-er'
        })
      }
    }

    // 2. Column-level 3-way comparison inside matched table (bt?, ct, gt)
    const baseAttrs=bt?.attrs||[]
    const baseAttrIds=new Set(baseAttrs.map(a=>a.id).filter(Boolean))
    const baToCa=alignBaseline(baseAttrs,ct.attrs)
    const baToGa=alignBaseline(baseAttrs,gt.attrs)
    const caToBa=new Map<Field,Field>()
    const gaToBa=new Map<Field,Field>()
    for(const [bi,ca] of baToCa)caToBa.set(ca,baseAttrs[bi])
    for(const [bi,ga] of baToGa)gaToBa.set(ga,baseAttrs[bi])

    const skipGenColFallback=new Set<number>()
    gt.attrs.forEach((ga,ci)=>{
      const ba=gaToBa.get(ga)
      if(!ba)return
      const bi=baseAttrs.indexOf(ba)
      if(!baToCa.has(bi))skipGenColFallback.add(ci)
    })

    const gaToCa=alignItems(gt.attrs,ct.attrs,!!bt,baseAttrIds,skipGenColFallback)
    gt.attrs.forEach((ga,ci)=>{
      if(gaToCa.matched.has(ci)||gaToCa.ambiguous.has(ci))return
      const ba=gaToBa.get(ga)
      if(!ba)return
      const bi=baseAttrs.indexOf(ba)
      const ca=baToCa.get(bi)
      if(ca&&!gaToCa.used.has(ca)){
        gaToCa.matched.set(ci,ca)
        gaToCa.used.add(ca)
      }
    })
    colAlignByGen.set(gi,gaToCa)

    const matchedCurAttrs=new Set<Field>()
    gt.attrs.forEach((ga,ci)=>{
      const cAmb=gaToCa.ambiguous.get(ci)
      if(cAmb){
        items.push({
          id:`col:${tableKey}:gen:${ci}:ambiguous`,
          scope:'column',
          kind:'conflict-ambiguous',
          tableId:ct.id,
          tableName:ct.name,
          columnName:ga.name,
          generatedTableIndex:gi,
          generatedColumnIndex:ci,
          candidates:cAmb.candidates.map(c=>({id:c.id,name:c.name})),
          defaultChoice:'keep-manual',
          reason:cAmb.reason
        })
        return
      }
      const ca=gaToCa.matched.get(ci)
      const ba=gaToBa.get(ga)||(ca?caToBa.get(ca):undefined)
      if(!ca){
        if(!ba){
          items.push({
            id:`col:${tableKey}:gen:${ci}:add`,
            scope:'column',
            kind:'auto-add',
            tableId:ct.id,
            tableName:ct.name,
            columnName:ga.name,
            generatedTableIndex:gi,
            generatedColumnIndex:ci,
            defaultChoice:'accept-er'
          })
        }else{
          const bFk=fkSignature(ba,baseTableIdMap,baseColIdMap)
          const gFk=fkSignature(ga,genTableIdMap,genColIdMap)
          const erChanged=ba.name!==ga.name||normType(ba._type)!==normType(ga._type)||
            !!ba.pk!==!!ga.pk||!!ba.fk!==!!ga.fk||!!ba._nn!==!!ga._nn||!!ba._uniq!==!!ga._uniq||bFk!==gFk
          if(erChanged){
            items.push({
              id:`col:${tableKey}:gen:${ci}:delete-vs-edit`,
              scope:'column',
              kind:'conflict-delete-vs-edit',
              tableId:ct.id,
              tableName:ct.name,
              columnName:ga.name,
              generatedTableIndex:gi,
              generatedColumnIndex:ci,
              defaultChoice:'keep-manual',
              reason:'manual-deleted-source-edited'
            })
          }
        }
        return
      }

      matchedCurAttrs.add(ca)
      const colKey=ca.id||`gen:${ci}`
      const readField=(f:Field,prop:string,tMap:Map<string,string>,cMap:Map<string,string>)=>{
        if(prop==='name')return f.name
        if(prop==='_type')return normType(f._type)
        if(prop==='pk')return !!f.pk
        if(prop==='fk')return !!f.fk
        if(prop==='_nn')return !!f._nn
        if(prop==='_uniq')return !!f._uniq
        if(prop==='_fk')return fkSignature(f,tMap,cMap)
        return undefined
      }

      if(!ba){
        // First sync without baseline
        if(ca.name!==ga.name){
          items.push({
            id:`col:${tableKey}:${colKey}:rename`,
            scope:'column',
            kind:'conflict-rename',
            tableId:ct.id,
            tableName:ct.name,
            columnId:ca.id,
            columnName:ca.name,
            generatedTableIndex:gi,
            generatedColumnIndex:ci,
            fields:[{field:'name',current:ca.name,generated:ga.name,conflict:true}],
            defaultChoice:'keep-manual'
          })
        }
        const diffs:FieldDiff[]=[]
        const autoAdds:FieldDiff[]=[]
        for(const prop of ['_type','pk','fk','_nn','_uniq','_fk']){
          const cv=readField(ca,prop,curTableIdMap,curColIdMap)
          const gv=readField(ga,prop,genTableIdMap,genColIdMap)
          if(cv!==gv)diffs.push({field:prop,current:cv,generated:gv,conflict:true})
        }
        for(const action of ['onDelete','onUpdate'] as const){
          const gv=(ga._fk?.[action]||'').trim()
          if(!gv)continue
          const cv=(ca._fk?.[action]||'').trim()
          if(!cv&&ca.fk&&ca._fk)autoAdds.push({field:'_fk.'+action,current:cv,generated:gv,conflict:false})
          else if(cv&&cv!==gv)diffs.push({field:'_fk.'+action,current:cv,generated:gv,conflict:true})
        }
        if(autoAdds.length){
          items.push({
            id:`col:${tableKey}:${colKey}:update`,
            scope:'column',
            kind:'auto-update',
            tableId:ct.id,
            tableName:ct.name,
            columnId:ca.id,
            columnName:ca.name,
            generatedTableIndex:gi,
            generatedColumnIndex:ci,
            fields:autoAdds,
            defaultChoice:'accept-er'
          })
        }
        if(diffs.length){
          items.push({
            id:`col:${tableKey}:${colKey}:edit`,
            scope:'column',
            kind:'conflict-edit',
            tableId:ct.id,
            tableName:ct.name,
            columnId:ca.id,
            columnName:ca.name,
            generatedTableIndex:gi,
            generatedColumnIndex:ci,
            fields:diffs,
            defaultChoice:'keep-manual'
          })
        }
        return
      }

      // True 3-way column comparison (ba, ca, ga)
      const srcRenamed=ba.name!==ga.name
      const manRenamed=ba.name!==ca.name
      if(srcRenamed&&manRenamed&&ca.name!==ga.name){
        items.push({
          id:`col:${tableKey}:${colKey}:rename`,
          scope:'column',
          kind:'conflict-rename',
          tableId:ct.id,
          tableName:ct.name,
          columnId:ca.id,
          columnName:ca.name,
          generatedTableIndex:gi,
          generatedColumnIndex:ci,
          fields:[{field:'name',baseline:ba.name,current:ca.name,generated:ga.name,conflict:true}],
          defaultChoice:'keep-manual'
        })
      }else if(srcRenamed&&!manRenamed){
        items.push({
          id:`col:${tableKey}:${colKey}:update-name`,
          scope:'column',
          kind:'auto-update',
          tableId:ct.id,
          tableName:ct.name,
          columnId:ca.id,
          columnName:ca.name,
          generatedTableIndex:gi,
          generatedColumnIndex:ci,
          fields:[{field:'name',baseline:ba.name,current:ca.name,generated:ga.name,conflict:false}],
          defaultChoice:'accept-er'
        })
      }

      const autoFields:FieldDiff[]=[]
      const conflictFields:FieldDiff[]=[]
      for(const prop of ['_type','pk','fk','_nn','_uniq','_fk']){
        const bv=readField(ba,prop,baseTableIdMap,baseColIdMap)
        const cv=readField(ca,prop,curTableIdMap,curColIdMap)
        const gv=readField(ga,prop,genTableIdMap,genColIdMap)
        const srcChanged=bv!==gv
        const manChanged=bv!==cv
        if(srcChanged&&manChanged&&cv!==gv){
          conflictFields.push({field:prop,baseline:bv,current:cv,generated:gv,conflict:true})
        }else if(srcChanged&&!manChanged&&cv!==gv){
          autoFields.push({field:prop,baseline:bv,current:cv,generated:gv,conflict:false})
        }
      }
      for(const action of ['onDelete','onUpdate'] as const){
        const gv=(ga._fk?.[action]||'').trim()
        // Never overwrite or conflict manual FK actions when ER specifies none
        if(!gv)continue
        const bv=(ba._fk?.[action]||'').trim()
        const cv=(ca._fk?.[action]||'').trim()
        const srcChanged=bv!==gv
        const manChanged=bv!==cv
        if(srcChanged&&manChanged&&cv!==gv){
          conflictFields.push({field:'_fk.'+action,baseline:bv,current:cv,generated:gv,conflict:true})
        }else if(srcChanged&&!manChanged&&cv!==gv){
          autoFields.push({field:'_fk.'+action,baseline:bv,current:cv,generated:gv,conflict:false})
        }
      }
      if(autoFields.length){
        items.push({
          id:`col:${tableKey}:${colKey}:update`,
          scope:'column',
          kind:'auto-update',
          tableId:ct.id,
          tableName:ct.name,
          columnId:ca.id,
          columnName:ca.name,
          generatedTableIndex:gi,
          generatedColumnIndex:ci,
          fields:autoFields,
          defaultChoice:'accept-er'
        })
      }
      if(conflictFields.length){
        items.push({
          id:`col:${tableKey}:${colKey}:edit`,
          scope:'column',
          kind:'conflict-edit',
          tableId:ct.id,
          tableName:ct.name,
          columnId:ca.id,
          columnName:ca.name,
          generatedTableIndex:gi,
          generatedColumnIndex:ci,
          fields:conflictFields,
          defaultChoice:'keep-manual'
        })
      }
    })

    // 3. Columns deleted by ER (in baseline & current, absent from generated)
    for(const ca of ct.attrs){
      if(matchedCurAttrs.has(ca))continue
      const ba=caToBa.get(ca)
      if(!ba)continue // manual-only column -> preserve untouched
      const edited=hasManualFieldEdits(ba,ca)
      items.push({
        id:`col:${tableKey}:${ca.id}:remove`,
        scope:'column',
        kind:edited?'conflict-delete-vs-edit':'auto-remove',
        tableId:ct.id,
        tableName:ct.name,
        columnId:ca.id,
        columnName:ca.name,
        defaultChoice:edited?'keep-manual':'accept-er',
        reason:edited?'source-deleted-manual-edited':undefined
      })
    }
  })

  // 4. Tables deleted by ER (in baseline & current, absent from generated)
  for(const ct of currentInput){
    if(matchedCurTables.has(ct))continue
    const bt=cToB.get(ct)
    if(!bt)continue // manual-only table -> preserve untouched
    const edited=hasManualTableEdits(bt,ct)
    items.push({
      id:`tbl:${ct.id}:remove`,
      scope:'table',
      kind:edited?'conflict-delete-vs-edit':'auto-remove',
      tableId:ct.id,
      tableName:ct.name,
      defaultChoice:edited?'keep-manual':'accept-er',
      reason:edited?'source-deleted-manual-edited':undefined
    })
  }

  const safe=items.filter(i=>i.kind.startsWith('auto-'))
  const conflicts=items.filter(i=>i.kind.startsWith('conflict-'))

  // Preview dangling FKs that default auto-remove items would create
  const previewRemovedTableIds=new Set<string>()
  const previewRemovedTableNames=new Set<string>()
  const previewRemovedCols=new Map<string,Set<string>>()
  const previewRemovedColNames=new Map<string,Set<string>>()
  for(const item of items){
    if(item.kind!=='auto-remove')continue
    if(item.scope==='table'&&item.tableId){
      previewRemovedTableIds.add(item.tableId)
      previewRemovedTableNames.add(lowerName(item.tableName))
    }else if(item.scope==='column'&&item.tableId&&item.columnId){
      let idSet=previewRemovedCols.get(item.tableId)
      if(!idSet){idSet=new Set();previewRemovedCols.set(item.tableId,idSet)}
      idSet.add(item.columnId)
      let nameSet=previewRemovedColNames.get(item.tableId)
      if(!nameSet){nameSet=new Set();previewRemovedColNames.set(item.tableId,nameSet)}
      if(item.columnName)nameSet.add(lowerName(item.columnName))
    }
  }
  const previewSurviving=currentInput.filter(t=>!previewRemovedTableIds.has(t.id))
  const warnings=scanDanglingFks(previewSurviving,previewRemovedTableIds,previewRemovedTableNames,previewRemovedCols,previewRemovedColNames)

  return {
    analysis:{
      items,
      safe,
      conflicts,
      hasChanges:items.length>0,
      hasConflicts:conflicts.length>0,
      warnings
    } as MergeAnalysis,
    gToC,
    colAlignByGen
  }
}

export function analyzeMerge3Way<T extends Table>(
  baseline:T[]|null|undefined,
  current:T[],
  generated:T[]
):MergeAnalysis{
  return evaluate3Way(baseline,current,generated).analysis
}

function uniqueTableName(base:string,existing:Table[]){
  const used=new Set(existing.map(t=>lowerName(t.name)))
  if(!used.has(lowerName(base)))return base
  let i=2
  while(used.has(lowerName(base+'_'+i)))i++
  return base+'_'+i
}

function uniqueColName(base:string,existing:Field[]){
  const used=new Set(existing.map(a=>lowerName(a.name)))
  if(!used.has(lowerName(base)))return base
  let i=2
  while(used.has(lowerName(base+'_'+i)))i++
  return base+'_'+i
}

export function applyMerge3Way<T extends Table>(
  baseline:T[]|null|undefined,
  current:T[],
  generated:T[],
  decisions:Record<string,MergeDecision>|undefined,
  uid:(kind:string)=>string
):MergeResult<T>{
  const curCopy=structuredClone(current)
  const genCopy=structuredClone(generated)
  const {analysis,gToC,colAlignByGen}=evaluate3Way(baseline,curCopy,genCopy)
  const nextBaseline=structuredClone(genCopy)

  // Map generated table index -> live destination table in curCopy (if any)
  const destTableByGen=new Map<number,T>()
  const destColByGen=new Map<string,Field>() // "gi:ci" -> live field
  for(const [gi,ct] of gToC.matched){
    destTableByGen.set(gi,ct)
    nextBaseline[gi].id=ct.id
    if(genCopy[gi].sources?.length&&!ct.sources?.length){
      ct.sources=structuredClone(genCopy[gi].sources)
    }
    const colAlign=colAlignByGen.get(gi)
    if(colAlign){
      for(const [ci,ca] of colAlign.matched){
        destColByGen.set(`${gi}:${ci}`,ca)
        nextBaseline[gi].attrs[ci].id=ca.id
        if(genCopy[gi].attrs[ci].sources?.length&&!ca.sources?.length){
          ca.sources=structuredClone(genCopy[gi].attrs[ci].sources)
        }
      }
    }
  }

  let applied=0,unresolved=0
  const pendingFkFields:Field[]=[]
  const removedTableIds=new Set<string>()
  const removedColsByTable=new Map<string,Set<string>>()

  for(const item of analysis.items){
    const {choice,targetId}=decisionOf(decisions,item)
    if(choice==='ignore'){
      if(item.kind.startsWith('conflict-'))unresolved++
      continue
    }

    if(item.scope==='table'){
      const gi=item.generatedTableIndex
      const gt=gi!==undefined?genCopy[gi]:undefined

      if(item.kind==='auto-add'||(item.kind==='conflict-delete-vs-edit'&&gi!==undefined)){
        if(choice==='accept-er'&&gt&&gi!==undefined){
          const added=structuredClone(gt)
          added.id=added.id||uid('t')
          added.name=uniqueTableName(added.name,curCopy)
          added.attrs.forEach((a,ci)=>{
            a.id=a.id||uid('a')
            if(a._fk)pendingFkFields.push(a)
            destColByGen.set(`${gi}:${ci}`,a)
            nextBaseline[gi].attrs[ci].id=a.id
          })
          curCopy.push(added)
          destTableByGen.set(gi,added)
          nextBaseline[gi].id=added.id
          applied++
        }
        continue
      }

      if(item.kind==='auto-remove'||(item.kind==='conflict-delete-vs-edit'&&gi===undefined)){
        if(choice==='accept-er'&&item.tableId){
          removedTableIds.add(item.tableId)
          applied++
        }else if(choice==='keep-manual'&&item.tableId){
          // Detach stale ER sources so manual table stays cleanly manual
          const t=curCopy.find(x=>x.id===item.tableId)
          if(t)delete t.sources
        }
        continue
      }

      if(item.kind==='conflict-ambiguous'&&gt&&gi!==undefined){
        if(choice==='rebind'){
          const target=curCopy.find(x=>x.id===(targetId||item.candidates?.[0]?.id))
          if(target){
            // Strip competing duplicate source on other tables if duplicate-target-source
            if(item.reason==='duplicate-target-source'){
              const sk=sourceKey(gt)
              for(const other of curCopy)if(other!==target&&sourceKey(other)===sk)delete other.sources
            }
            target.sources=structuredClone(gt.sources)
            destTableByGen.set(gi,target)
            nextBaseline[gi].id=target.id
            const rebindCols=alignItems(gt.attrs,target.attrs,false)
            for(const [ci,ca] of rebindCols.matched){
              if(gt.attrs[ci].sources?.length)ca.sources=structuredClone(gt.attrs[ci].sources)
              destColByGen.set(`${gi}:${ci}`,ca)
              nextBaseline[gi].attrs[ci].id=ca.id
            }
            applied++
          }
        }else if(choice==='accept-er'){
          const added=structuredClone(gt)
          added.id=added.id||uid('t')
          added.name=uniqueTableName(added.name,curCopy)
          added.attrs.forEach((a,ci)=>{
            a.id=a.id||uid('a')
            if(a._fk)pendingFkFields.push(a)
            destColByGen.set(`${gi}:${ci}`,a)
            nextBaseline[gi].attrs[ci].id=a.id
          })
          curCopy.push(added)
          destTableByGen.set(gi,added)
          nextBaseline[gi].id=added.id
          applied++
        }
        continue
      }

      // auto-update / conflict-rename / conflict-edit on matched table
      const ct=item.tableId?curCopy.find(x=>x.id===item.tableId):undefined
      if(!ct||!gt)continue
      if(choice==='accept-er'){
        for(const f of item.fields||[]){
          if(f.field==='name')ct.name=gt.name
          else if(f.field==='_uniqueGroups')ct._uniqueGroups=structuredClone(gt._uniqueGroups||[])
        }
        if(gt.sources?.length)ct.sources=structuredClone(gt.sources)
        applied++
      }
      continue
    }

    // Column-level items
    const ct=item.tableId?curCopy.find(x=>x.id===item.tableId):undefined
    if(!ct)continue
    const gi=item.generatedTableIndex
    const ci=item.generatedColumnIndex
    const ga=gi!==undefined&&ci!==undefined?genCopy[gi]?.attrs[ci]:undefined

    if(item.kind==='auto-add'||(item.kind==='conflict-delete-vs-edit'&&ga!==undefined)){
      if(choice==='accept-er'&&ga&&gi!==undefined&&ci!==undefined){
        const added=structuredClone(ga)
        added.id=added.id||uid('a')
        added.name=uniqueColName(added.name,ct.attrs)
        if(added._fk)pendingFkFields.push(added)
        ct.attrs.push(added)
        destColByGen.set(`${gi}:${ci}`,added)
        nextBaseline[gi].attrs[ci].id=added.id
        applied++
      }
      continue
    }

    if(item.kind==='auto-remove'||(item.kind==='conflict-delete-vs-edit'&&ga===undefined)){
      if(choice==='accept-er'&&item.columnId){
        let set=removedColsByTable.get(ct.id)
        if(!set){set=new Set();removedColsByTable.set(ct.id,set)}
        set.add(item.columnId)
        applied++
      }else if(choice==='keep-manual'&&item.columnId){
        const col=ct.attrs.find(x=>x.id===item.columnId)
        if(col)delete col.sources
      }
      continue
    }

    if(item.kind==='conflict-ambiguous'&&ga&&gi!==undefined&&ci!==undefined){
      if(choice==='rebind'){
        const target=ct.attrs.find(x=>x.id===(targetId||item.candidates?.[0]?.id))
        if(target){
          if(item.reason==='duplicate-target-source'||item.reason==='ambiguous-source-role'){
            const rk=roleKey(ga)
            for(const other of ct.attrs)if(other!==target&&roleKey(other)===rk)delete other.sources
          }
          target.sources=structuredClone(ga.sources)
          destColByGen.set(`${gi}:${ci}`,target)
          nextBaseline[gi].attrs[ci].id=target.id
          applied++
        }
      }else if(choice==='accept-er'){
        const added=structuredClone(ga)
        added.id=added.id||uid('a')
        added.name=uniqueColName(added.name,ct.attrs)
        if(added._fk)pendingFkFields.push(added)
        ct.attrs.push(added)
        destColByGen.set(`${gi}:${ci}`,added)
        nextBaseline[gi].attrs[ci].id=added.id
        applied++
      }
      continue
    }

    // auto-update / conflict-rename / conflict-edit on matched column
    const ca=item.columnId?ct.attrs.find(x=>x.id===item.columnId):undefined
    if(!ca||!ga)continue
    if(choice==='accept-er'){
      const propNames=(item.fields||[]).map(f=>f.field)
      applyTrackedFieldUpdate(ca,ga,propNames,ct)
      if(propNames.includes('_fk')&&ca._fk)pendingFkFields.push(ca)
      applied++
    }
  }

  // Record removed table & column names before filtering so we can detect dangling FKs accurately
  const removedTableNames=new Set<string>()
  for(const t of curCopy){
    if(removedTableIds.has(t.id))removedTableNames.add(lowerName(t.name))
  }
  const removedColNamesByTable=new Map<string,Set<string>>()
  for(const t of curCopy){
    const removedCols=removedColsByTable.get(t.id)
    if(!removedCols?.size)continue
    const nameSet=new Set<string>()
    for(const a of t.attrs)if(removedCols.has(a.id))nameSet.add(lowerName(a.name))
    removedColNamesByTable.set(t.id,nameSet)
  }

  // Apply deletions cleanly
  const finalTables=curCopy.filter(t=>!removedTableIds.has(t.id))
  for(const t of finalTables){
    const removedCols=removedColsByTable.get(t.id)
    if(removedCols?.size){
      const removedExact=new Set(t.attrs.filter(a=>removedCols.has(a.id)).map(a=>a.name))
      t.attrs=t.attrs.filter(a=>!removedCols.has(a.id))
      if(Array.isArray(t._uniqueGroups)){
        t._uniqueGroups=t._uniqueGroups.filter(g=>g.length>0&&!g.some(c=>removedExact.has(c)))
      }
      if(Array.isArray(t._indexes)){
        t._indexes=t._indexes
          .filter(ix=>ix.columns.length>0&&!ix.columns.some(c=>removedExact.has(c)))
          .map(ix=>ix.include?{...ix,include:ix.include.filter(c=>!removedExact.has(c))}:ix)
      }
      if(Array.isArray(t.foreignKeys)){
        t.foreignKeys=t.foreignKeys.filter(tfk=>
          tfk.columns.length>0&&!tfk.columns.some((c,i)=>(tfk.columnIds?.[i]?removedCols.has(tfk.columnIds[i]):removedExact.has(c)))
        )
      }
      if(Array.isArray(t.dependencies)){
        t.dependencies=t.dependencies.filter(dep=>
          dep&&Array.isArray(dep.left)&&Array.isArray(dep.right)&&
          !dep.left.some(x=>removedCols.has(x)||removedExact.has(x))&&
          !dep.right.some(x=>removedCols.has(x)||removedExact.has(x))
        )
      }
    }
  }

  // Build FK target resolution map (generated name -> live destination table & column)
  const targetMap=new Map<string,{table:T,column:Field}>()
  genCopy.forEach((gt,gi)=>{
    const liveTable=destTableByGen.get(gi)
    if(!liveTable||removedTableIds.has(liveTable.id))return
    gt.attrs.forEach((ga,ci)=>{
      const liveCol=destColByGen.get(`${gi}:${ci}`)
      if(!liveCol)return
      targetMap.set(JSON.stringify([lowerName(gt.name),lowerName(ga.name)]),{table:liveTable,column:liveCol})
    })
  })
  // Also fallback to live table/column names directly
  for(const t of finalTables){
    for(const a of t.attrs){
      const key=JSON.stringify([lowerName(t.name),lowerName(a.name)])
      if(!targetMap.has(key))targetMap.set(key,{table:t,column:a})
    }
  }

  for(const field of pendingFkFields){
    const fk=field._fk
    if(!fk)continue
    const target=targetMap.get(JSON.stringify([lowerName(fk.table),lowerName(fk.column)]))
    if(target){
      Object.assign(fk,{
        table:target.table.name,
        column:target.column.name,
        tableId:target.table.id,
        columnId:target.column.id,
        id:fk.id||uid('fk')
      })
    }
  }

  // Refresh existing FK table/column labels after any table or column renames
  const liveTableById=new Map(finalTables.map(t=>[t.id,t]))
  for(const t of finalTables){
    for(const a of t.attrs){
      if(!a.fk||!a._fk?.tableId||!a._fk.columnId)continue
      const targetTable=liveTableById.get(a._fk.tableId)
      const targetCol=targetTable?.attrs.find(c=>c.id===a._fk!.columnId)
      if(targetTable&&targetCol){
        a._fk.table=targetTable.name
        a._fk.column=targetCol.name
      }
    }
    for(const tfk of t.foreignKeys||[]){
      if(tfk.columnIds?.length){
        tfk.columns=tfk.columns.map((c,i)=>t.attrs.find(a=>a.id===tfk.columnIds![i])?.name||c)
      }
      const targetTable=tfk.refTableId?liveTableById.get(tfk.refTableId):undefined
      if(targetTable){
        tfk.refTable=targetTable.name
        if(tfk.refColumnIds?.length){
          tfk.refColumns=tfk.refColumns.map((rc,i)=>targetTable.attrs.find(c=>c.id===tfk.refColumnIds![i])?.name||rc)
        }
      }
    }
  }

  // Remap FK names in nextBaseline to carry stable tableId/columnId for future 3-way checks
  nextBaseline.forEach((bt)=>{
    bt.attrs.forEach(ba=>{
      if(!ba._fk)return
      const target=targetMap.get(JSON.stringify([lowerName(ba._fk.table),lowerName(ba._fk.column)]))
      if(target){
        ba._fk.tableId=target.table.id
        ba._fk.columnId=target.column.id
      }
    })
  })

  // Scan surviving tables for dangling FKs referencing removed tables or columns
  const warnings=scanDanglingFks(finalTables,removedTableIds,removedTableNames,removedColsByTable,removedColNamesByTable)

  return {tables:finalTables,nextBaseline,applied,unresolved,warnings}
}

// Backward-compatible matcher & mergeSchema (kept intact for legacy callers and tests)
function matcher<T extends Named>(items:T[]){
  const byKey=new Map<string,T[]>(),names=new Map<string,T[]>()
  function key(item:T){
    return item.sources?.length&&item.sources.every(s=>s.id)?JSON.stringify(item.sources.map(s=>[s.tool,s.id])):''
  }
  for(const item of items){
    const label=item.name.toLowerCase(),k=key(item)
    const group=names.get(label)||[]
    group.push(item);names.set(label,group)
    if(k){
      const linked=byKey.get(k)||[]
      linked.push(item);byKey.set(k,linked)
    }
  }
  const used=new Set<T>()
  return (item:T)=>{
    const linked=byKey.get(key(item)),label=item.name.toLowerCase()
    const exact=names.get(label)
    const match=linked?.find(v=>v.name.toLowerCase()===label)||
      (linked?.length===1?linked[0]:exact?.length===1&&(!key(item)||!key(exact[0]))?exact[0]:undefined)
    if(!match||used.has(match))return
    used.add(match)
    return match
  }
}

// Keep the previous graph intact until the caller commits a single change.
export function mergeSchema<T extends Table>(previous:T[],generated:T[],merge:boolean,uid:(kind:string)=>string){
  const copy=structuredClone(previous)
  const result:T[]=merge?copy:[]
  const find=matcher(copy)
  const targets=new Map<string,{table:T,column:Field}>()
  const pending:Field[]=[]
  for(const table of generated){
    const old=find(table)
    if(old)table.id=old.id
    const dest=merge&&old?old:table
    if(dest===table)result.push(table)
    const match=matcher(old?.attrs||[])
    for(const field of table.attrs){
      const prior=match(field)
      if(prior)field.id=prior.id
      const column=merge&&prior?prior:field
      if(column===field){
        if(dest!==table)dest.attrs.push(field)
        if(field._fk){
          if(prior?._fk?.id)field._fk.id=prior._fk.id
          pending.push(field)
        }
      }
      targets.set(JSON.stringify([table.name,field.name]),{table:dest,column})
    }
  }
  for(const field of pending){
    const fk=field._fk!
    const target=targets.get(JSON.stringify([fk.table,fk.column]))
    if(target)Object.assign(fk,{table:target.table.name,column:target.column.name,
      tableId:target.table.id,columnId:target.column.id,id:fk.id||uid('fk')})
  }
  return result
}
