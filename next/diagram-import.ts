import {createPanelStore,reactElement,nativeRef,classNames,mount as mountRoot} from './react-ui'
import {showDialog,closeDialog} from './dialog-motion'
import type {Table,Field,Translate,TableForeignKey} from './tables'

declare const __EXAM__:boolean

export type DiagramParseResult={
  tables:Table[]
  warnings:string[]
}

export type DiagramImportMode='append'|'replace'
export type DiagramFormat='auto'|'dbml'|'mermaid'

const MAX_BYTES=200_000
const same=(a:string,b:string)=>a.trim().toUpperCase()===b.trim().toUpperCase()

function unquote(raw:string):string{
  const s=raw.trim()
  if(s.length>=2){
    const q=s[0],e=s[s.length-1]
    if((q==='"'&&e==='"')||(q==="'"&&e==="'")||(q==='`'&&e==='`')){
      return s.slice(1,-1).replace(new RegExp('\\\\'+q,'g'),q).replaceAll(q+q,q)
    }
  }
  return s
}

function stripDbmlComments(raw:string):string{
  let out=''
  let i=0
  while(i<raw.length){
    const ch=raw[i],next=raw[i+1]
    // Triple-quoted string '''...'''
    if(ch==="'"&&raw[i+1]==="'"&&raw[i+2]==="'"){
      const end=raw.indexOf("'''",i+3)
      if(end<0){out+=raw.slice(i);break}
      out+=raw.slice(i,end+3)
      i=end+3
      continue
    }
    if(ch==='"'||ch==="'"||ch==='`'){
      const q=ch
      out+=q;i++
      while(i<raw.length){
        const c=raw[i]
        out+=c;i++
        if(c==='\\'&&i<raw.length){out+=raw[i];i++;continue}
        if(c===q)break
      }
      continue
    }
    if(ch==='/'&&next==='/'){
      while(i<raw.length&&raw[i]!=='\n')i++
      continue
    }
    if(ch==='/'&&next==='*'){
      const end=raw.indexOf('*/',i+2)
      if(end<0)throw Error('Unclosed block comment /* ... */')
      const nlCount=(raw.slice(i,end+2).match(/\n/g)||[]).length
      out+='\n'.repeat(nlCount)
      i=end+2
      continue
    }
    out+=ch;i++
  }
  return out
}

function splitTopLevel(text:string,delim:string):string[]{
  const parts:string[]=[]
  let buf='',depth=0,quote=''
  for(let i=0;i<text.length;i++){
    const ch=text[i]
    if(quote){
      buf+=ch
      if(ch==='\\'&&i+1<text.length){buf+=text[++i];continue}
      if(ch===quote)quote=''
      continue
    }
    if(ch==='"'||ch==="'"||ch==='`'){quote=ch;buf+=ch;continue}
    if(ch==='('||ch==='['){depth++;buf+=ch;continue}
    if(ch===')'||ch===']'){depth=Math.max(0,depth-1);buf+=ch;continue}
    if(depth===0&&ch===delim){
      if(buf.trim())parts.push(buf.trim())
      buf=''
      continue
    }
    buf+=ch
  }
  if(buf.trim())parts.push(buf.trim())
  return parts
}

function findMatchingBrace(text:string,openIdx:number):number{
  let depth=0,quote=''
  for(let i=openIdx;i<text.length;i++){
    const ch=text[i]
    if(quote){
      if(quote==="'''"){
        if(text.slice(i,i+3)==="'''"){quote='';i+=2}
        continue
      }
      if(ch==='\\'){i++;continue}
      if(ch===quote)quote=''
      continue
    }
    if(text.slice(i,i+3)==="'''"){quote="'''";i+=2;continue}
    if(ch==='"'||ch==="'"||ch==='`'){quote=ch;continue}
    if(ch==='{')depth++
    else if(ch==='}'){
      depth--
      if(depth===0)return i
    }
  }
  throw Error('Unclosed { block }')
}

function splitDbmlColumns(raw:string):string[]{
  const trimmed=raw.trim()
  if(trimmed.startsWith('(')&&trimmed.endsWith(')')){
    return splitTopLevel(trimmed.slice(1,-1),',').map(unquote).filter(Boolean)
  }
  return [unquote(trimmed)].filter(Boolean)
}

function parseDbmlEndpoint(raw:string):{table:string,cols:string[]}|null{
  const s=raw.trim()
  let dotIdx=-1,quote='',depth=0
  for(let i=0;i<s.length;i++){
    const ch=s[i]
    if(quote){
      if(ch==='\\'){i++;continue}
      if(ch===quote)quote=''
      continue
    }
    if(ch==='"'||ch==="'"||ch==='`'){quote=ch;continue}
    if(ch==='('){depth++;continue}
    if(ch===')'){depth=Math.max(0,depth-1);continue}
    if(depth===0&&ch==='.')dotIdx=i
  }
  if(dotIdx<0)return null
  const left=s.slice(0,dotIdx).trim()
  const right=s.slice(dotIdx+1).trim()
  // Allow optional schema prefix: schema.table.col
  const tableParts=splitTopLevel(left,'.')
  const table=unquote(tableParts[tableParts.length-1]||left)
  const cols=splitDbmlColumns(right)
  if(!table||!cols.length)return null
  return {table,cols}
}

function wireFk(
  srcTable:Table,
  srcColNames:string[],
  dstTable:Table,
  dstColNames:string[],
  uid:(k:string)=>string,
  opts?:{name?:string,onDelete?:string,onUpdate?:string},
  warnings?:string[]
){
  if(srcColNames.length!==dstColNames.length||!srcColNames.length){
    warnings?.push(`Skipped mismatched FK on ${srcTable.name} (${srcColNames.join(', ')}) -> ${dstTable.name} (${dstColNames.join(', ')})`)
    return
  }
  const srcCols=srcColNames.map(n=>srcTable.attrs.find(a=>same(a.name,n)))
  const dstCols=dstColNames.map(n=>dstTable.attrs.find(a=>same(a.name,n)))
  if(srcCols.some(c=>!c)||dstCols.some(c=>!c)){
    warnings?.push(`Unresolved FK column: ${srcTable.name}.(${srcColNames.join(', ')}) -> ${dstTable.name}.(${dstColNames.join(', ')})`)
    return
  }
  const sList=srcCols as Field[]
  const dList=dstCols as Field[]
  const fkId=uid('fk')
  if(sList.length>1||sList.some(a=>a.fk&&a._fk)){
    const fkEntry:TableForeignKey={
      id:fkId,
      ...(opts?.name?{name:opts.name}:{}),
      columns:sList.map(c=>c.name),
      columnIds:sList.map(c=>c.id),
      refTable:dstTable.name,
      refTableId:dstTable.id,
      refColumns:dList.map(c=>c.name),
      refColumnIds:dList.map(c=>c.id),
      ...(opts?.onDelete?{onDelete:opts.onDelete}:{}),
      ...(opts?.onUpdate?{onUpdate:opts.onUpdate}:{})
    }
    ;(srcTable.foreignKeys??=[]).push(fkEntry)
  }else{
    sList[0].fk=true
    sList[0]._fk={
      id:fkId,
      group:fkId,
      ...(opts?.name?{name:opts.name}:{}),
      table:dstTable.name,
      tableId:dstTable.id,
      column:dList[0].name,
      columnId:dList[0].id,
      ...(opts?.onDelete?{onDelete:opts.onDelete}:{}),
      ...(opts?.onUpdate?{onUpdate:opts.onUpdate}:{})
    }
  }
}

function normFkAction(raw?:string):string|undefined{
  if(!raw)return undefined
  const up=unquote(raw).toUpperCase().replace(/\s+/g,' ')
  if(['CASCADE','RESTRICT','SET NULL','SET DEFAULT','NO ACTION'].includes(up))return up
  return undefined
}

/** Static-only DBML parser. Never executes code. */
export function parseDbml(raw:string,uid:(k:string)=>string):DiagramParseResult{
  if(raw.length>MAX_BYTES)throw Error('DBML input exceeds 200 KB limit')
  const cleaned=stripDbmlComments(raw)
  const tables:Table[]=[]
  const aliases=new Map<string,Table>()
  const warnings:string[]=[]
  const pendingRefs:{left:string,op:string,right:string,name?:string,onDelete?:string,onUpdate?:string}[]=[]
  const enums=new Set<string>()
  // Pre-scan Enum declarations so tables referencing enums declared later in the file still resolve.
  for(const em of cleaned.matchAll(/\bEnum\s+((?:"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[^\s{]+)(?:\.(?:"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[^\s{]+))?)\s*\{/gi)){
    const rawEnum=em[1]
    enums.add(unquote(rawEnum).toUpperCase())
    const parts=splitTopLevel(rawEnum,'.')
    if(parts.length>1)enums.add(unquote(parts[parts.length-1]).toUpperCase())
  }

  const findTable=(name:string)=>aliases.get(name.toUpperCase())||tables.find(t=>same(t.name,name))

  const parseRefLine=(line:string,refName?:string)=>{
    const bracketIdx=line.lastIndexOf('[')
    let expr=line,meta=''
    if(bracketIdx>=0&&line.trim().endsWith(']')){
      // Ensure [ is not inside quotes
      expr=line.slice(0,bracketIdx).trim()
      meta=line.slice(bracketIdx+1,line.lastIndexOf(']'))
    }
    const m=/^(.*?)\s*(<>|[<>-])\s*(.+)$/.exec(expr)
    if(!m){warnings.push('Unrecognized Ref: '+line.trim());return}
    let onDelete:string|undefined,onUpdate:string|undefined
    if(meta){
      for(const part of splitTopLevel(meta,',')){
        const kv=/^([a-zA-Z_]+)\s*:\s*(.+)$/.exec(part)
        if(!kv)continue
        if(kv[1].toLowerCase()==='delete')onDelete=normFkAction(kv[2])
        else if(kv[1].toLowerCase()==='update')onUpdate=normFkAction(kv[2])
      }
    }
    pendingRefs.push({left:m[1].trim(),op:m[2],right:m[3].trim(),name:refName,onDelete,onUpdate})
  }

  let i=0
  while(i<cleaned.length){
    while(i<cleaned.length&&/\s/.test(cleaned[i]))i++
    if(i>=cleaned.length)break

    // Read header up to '{' or newline
    const rest=cleaned.slice(i)
    const tblMatch=/^Table\s+((?:"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[^\s{[]+)(?:\.(?:"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[^\s{[]+))?)(?:\s+as\s+((?:"(?:\\.|[^"\\])*"|[^\s{[]+)))?(?:\s*\[[^\]]*\])?\s*\{/i.exec(rest)
    if(tblMatch){
      const rawName=tblMatch[1]
      const nameParts=splitTopLevel(rawName,'.')
      const tableName=unquote(nameParts[nameParts.length-1]||rawName)
      const aliasName=tblMatch[2]?unquote(tblMatch[2]):undefined
      const openIdx=i+tblMatch[0].length-1
      const closeIdx=findMatchingBrace(cleaned,openIdx)
      const body=cleaned.slice(openIdx+1,closeIdx)
      i=closeIdx+1

      const t:Table={id:uid('t'),name:tableName,attrs:[],_uniqueGroups:[],_indexes:[],_checks:[]}
      if(aliasName)aliases.set(aliasName.toUpperCase(),t)

      // Walk body lines (handling nested indexes { ... } and Note { ... } blocks)
      let bi=0
      while(bi<body.length){
        while(bi<body.length&&/\s/.test(body[bi]))bi++
        if(bi>=body.length)break
        const sub=body.slice(bi)

        const idxMatch=/^indexes\s*\{/i.exec(sub)
        if(idxMatch){
          const io=bi+idxMatch[0].length-1
          const ic=findMatchingBrace(body,io)
          const idxBody=body.slice(io+1,ic)
          bi=ic+1
          for(const rawLine of idxBody.split(/\r?\n/)){
            const ln=rawLine.trim()
            if(!ln)continue
            const bOpen=ln.indexOf('[')
            const colPart=(bOpen>=0?ln.slice(0,bOpen):ln).trim()
            const optPart=bOpen>=0&&ln.endsWith(']')?ln.slice(bOpen+1,-1):''
            const cols=splitDbmlColumns(colPart)
            if(!cols.length)continue
            const opts=optPart?splitTopLevel(optPart,','):[]
            let isPk=false,isUq=false,ixName=''
            for(const o of opts){
              const lo=o.toLowerCase()
              if(lo==='pk'||lo==='primary key')isPk=true
              else if(lo==='unique')isUq=true
              else if(/^name\s*:/i.test(o))ixName=unquote(o.slice(o.indexOf(':')+1))
            }
            if(isPk){
              const orderedPk:Field[]=[]
              for(const cn of cols){
                const a=t.attrs.find(x=>same(x.name,cn))
                if(a){a.pk=true;a._nn=true;orderedPk.push(a)}
              }
              if(orderedPk.length>1){
                const pkSet=new Set(orderedPk)
                t.attrs=[...orderedPk,...t.attrs.filter(a=>!pkSet.has(a))]
              }
            }else if(isUq&&!ixName&&cols.length>1){
              t._uniqueGroups!.push(cols)
            }else{
              t._indexes!.push({name:ixName||`idx_${t.name.toLowerCase()}_${(t._indexes!.length+1)}`,columns:cols,unique:isUq})
            }
          }
          continue
        }

        const noteBlock=/^Note\s*\{/i.exec(sub)
        if(noteBlock){
          const no=bi+noteBlock[0].length-1
          const nc=findMatchingBrace(body,no)
          t._comment=unquote(body.slice(no+1,nc).trim())
          bi=nc+1
          continue
        }

        const noteTriple=/^Note\s*:\s*'''([\s\S]*?)'''/i.exec(sub)
        if(noteTriple){
          t._comment=noteTriple[1].trim()
          bi+=noteTriple[0].length
          continue
        }

        // Single line inside Table body
        let nl=body.indexOf('\n',bi)
        if(nl<0)nl=body.length
        const line=body.slice(bi,nl).trim()
        bi=nl+1
        if(!line)continue

        const noteInline=/^Note\s*:\s*(.+)$/i.exec(line)
        if(noteInline){
          t._comment=unquote(noteInline[1])
          continue
        }

        // Column definition: colName type [settings...]
        const colTok=/^("(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[^\s\[]+)\s+(.+)$/.exec(line)
        if(!colTok){warnings.push(`Skipped line in ${t.name}: ${line}`);continue}
        const colName=unquote(colTok[1])
        let typeAndSettings=colTok[2].trim()
        let settingsRaw=''
        // Find trailing [...] settings outside quotes/parens
        let bracketPos=-1,q='',pDepth=0
        for(let k=0;k<typeAndSettings.length;k++){
          const ch=typeAndSettings[k]
          if(q){if(ch==='\\'){k++;continue}if(ch===q)q='';continue}
          if(ch==='"'||ch==="'"||ch==='`'){q=ch;continue}
          if(ch==='('){pDepth++;continue}
          if(ch===')'){pDepth=Math.max(0,pDepth-1);continue}
          if(pDepth===0&&ch==='['){bracketPos=k;break}
        }
        if(bracketPos>=0){
          const endB=typeAndSettings.lastIndexOf(']')
          if(endB>bracketPos){
            settingsRaw=typeAndSettings.slice(bracketPos+1,endB)
            typeAndSettings=typeAndSettings.slice(0,bracketPos).trim()
          }
        }
        const rawType=unquote(typeAndSettings).trim()
        const typeParts=splitTopLevel(rawType,'.')
        const bareType=typeParts.length>1?unquote(typeParts[typeParts.length-1]):rawType
        const field:Field={
          id:uid('a'),
          name:colName,
          pk:false,
          fk:false,
          _type:(enums.has(rawType.toUpperCase())||enums.has(bareType.toUpperCase()))?'VARCHAR(64)':rawType.toUpperCase(),
          _nn:false,
          _uniq:false
        }
        if(settingsRaw){
          for(const setting of splitTopLevel(settingsRaw,',')){
            const low=setting.toLowerCase()
            if(low==='pk'||low==='primary key'){field.pk=true;field._nn=true}
            else if(low==='not null'){field._nn=true}
            else if(low==='null'){field._nn=false}
            else if(low==='unique'){field._uniq=true}
            else if(low==='increment'){field._auto=true}
            else if(/^default\s*:/i.test(setting)){
              let defVal=setting.slice(setting.indexOf(':')+1).trim()
              if(defVal.startsWith('`')&&defVal.endsWith('`')&&defVal.length>=2){
                defVal=defVal.slice(1,-1).trim()
              }else if(defVal.startsWith('"')&&defVal.endsWith('"')&&defVal.length>=2){
                defVal="'"+defVal.slice(1,-1).replace(/\\"/g,'"').replaceAll("'","''")+"'"
              }
              field._default=defVal
            }else if(/^note\s*:/i.test(setting)){
              field._comment=unquote(setting.slice(setting.indexOf(':')+1))
            }else if(/^ref\s*:/i.test(setting)){
              const refExpr=setting.slice(setting.indexOf(':')+1).trim()
              const rm=/^(<>|[<>-])\s*(.+)$/.exec(refExpr)
              if(rm){
                const selfRef=`${JSON.stringify(t.name)}.${JSON.stringify(field.name)}`
                pendingRefs.push({left:selfRef,op:rm[1],right:rm[2].trim()})
              }
            }
          }
        }
        t.attrs.push(field)
      }
      tables.push(t)
      continue
    }

    const refBlock=/^Ref(?:\s+([^\s:{]+))?\s*\{/i.exec(rest)
    if(refBlock){
      const ro=i+refBlock[0].length-1
      const rc=findMatchingBrace(cleaned,ro)
      const refBody=cleaned.slice(ro+1,rc)
      i=rc+1
      for(const ln of refBody.split(/\r?\n/)){
        if(ln.trim())parseRefLine(ln.trim(),refBlock[1]?unquote(refBlock[1]):undefined)
      }
      continue
    }

    const refSingle=/^Ref(?:\s+([^\s:]+))?\s*:\s*([^\r\n]+)/i.exec(rest)
    if(refSingle){
      parseRefLine(refSingle[2].trim(),refSingle[1]?unquote(refSingle[1]):undefined)
      i+=refSingle[0].length
      continue
    }

    const enumBlock=/^Enum\s+([^\s{]+)\s*\{/i.exec(rest)
    if(enumBlock){
      const eo=i+enumBlock[0].length-1
      const ec=findMatchingBrace(cleaned,eo)
      enums.add(unquote(enumBlock[1]).toUpperCase())
      i=ec+1
      continue
    }

    const skipBlock=/^(?:Project|TableGroup|Note)\b[^{]*\{/i.exec(rest)
    if(skipBlock){
      const so=i+skipBlock[0].length-1
      const sc=findMatchingBrace(cleaned,so)
      i=sc+1
      continue
    }

    let nl=cleaned.indexOf('\n',i)
    if(nl<0)nl=cleaned.length
    const skipped=cleaned.slice(i,nl).trim()
    if(skipped)warnings.push('Ignored DBML line: '+skipped)
    i=nl+1
  }

  for(const refItem of pendingRefs){
    const lEnd=parseDbmlEndpoint(refItem.left)
    const rEnd=parseDbmlEndpoint(refItem.right)
    if(!lEnd||!rEnd){
      warnings.push(`Invalid Ref endpoint: ${refItem.left} ${refItem.op} ${refItem.right}`)
      continue
    }
    const lt=findTable(lEnd.table)
    const rt=findTable(rEnd.table)
    if(!lt||!rt){
      warnings.push(`Missing table in Ref: ${lEnd.table} -> ${rEnd.table}`)
      continue
    }
    if(refItem.op==='<'){
      wireFk(rt,rEnd.cols,lt,lEnd.cols,uid,{name:refItem.name,onDelete:refItem.onDelete,onUpdate:refItem.onUpdate},warnings)
    }else{
      if(refItem.op==='<>'){
        warnings.push(`Many-to-many Ref (${lEnd.table} <> ${rEnd.table}) mapped as FK from ${lEnd.table}; consider a junction table.`)
      }
      wireFk(lt,lEnd.cols,rt,rEnd.cols,uid,{name:refItem.name,onDelete:refItem.onDelete,onUpdate:refItem.onUpdate},warnings)
    }
  }

  if(!tables.length)throw Error('No DBML Table definitions found')
  return {tables,warnings}
}

/* ---------------- Mermaid ER Parser ---------------- */

type MermaidCard={many:boolean,required:boolean}

function parseLeftCard(sym:string):MermaidCard{
  const s=sym.trim().toLowerCase()
  const many=s.includes('}')||s.includes('{')||s.includes('many')||s.includes('+')
  const required=!(s.includes('o')||s.includes('0')||s.includes('zero'))
  return {many,required}
}

function parseRightCard(sym:string):MermaidCard{
  return parseLeftCard(sym)
}

/** Static-only Mermaid erDiagram parser. Never executes code. */
export function parseMermaidEr(raw:string,uid:(k:string)=>string):DiagramParseResult{
  if(raw.length>MAX_BYTES)throw Error('Mermaid ER input exceeds 200 KB limit')
  const tables:Table[]=[]
  const warnings:string[]=[]
  const byName=new Map<string,Table>()
  const ensureTable=(rawName:string):Table=>{
    const name=unquote(rawName).trim()
    const key=name.toUpperCase()
    const existing=byName.get(key)
    if(existing)return existing
    const t:Table={id:uid('t'),name,attrs:[],_uniqueGroups:[],_indexes:[],_checks:[]}
    byName.set(key,t)
    tables.push(t)
    return t
  }

  const lines=raw.split(/\r?\n/)
  const pendingRels:{left:string,leftCard:MermaidCard,rightCard:MermaidCard,right:string,label:string}[]=[]
  let current:Table|null=null

  for(let lineIdx=0;lineIdx<lines.length;lineIdx++){
    const cleaned=lines[lineIdx].replace(/%%.*$/,'').trim()
    if(!cleaned)continue
    if(!current){
      if(/^erDiagram\b/i.test(cleaned))continue
      if(/^direction\s+(?:TB|BT|LR|RL)\b/i.test(cleaned))continue
      if(/^title\b/i.test(cleaned))continue
      if(/^acc(?:Title|Descr)\b/i.test(cleaned))continue
      if(/^(?:classDef|class|style)\b/i.test(cleaned))continue

      // Entity block start: EntityName {  or  "Entity Name" {  or Entity["Alias"] {
      const entOpen=/^("(?:\\.|[^"\\])*"|[^\s{\[]+)(?:\s*\["[^"]*"\])?\s*\{\s*$/.exec(cleaned)
      if(entOpen){
        current=ensureTable(entOpen[1])
        continue
      }
      // Single-line empty entity block: EntityName {}
      const entEmpty=/^("(?:\\.|[^"\\])*"|[^\s{\[]+)\s*\{\s*\}\s*$/.exec(cleaned)
      if(entEmpty){
        ensureTable(entEmpty[1])
        continue
      }
      // Relationship line: A ||--o{ B : label
      const relMatch=/^("(?:\\.|[^"\\])*"|[^\s]+)\s+([|o{}]{1,2})(?:--|\.\.)([|o{}]{1,2})\s+("(?:\\.|[^"\\])*"|[^\s:]+)\s*:\s*(.+)$/.exec(cleaned)
      if(relMatch){
        pendingRels.push({
          left:unquote(relMatch[1]),
          leftCard:parseLeftCard(relMatch[2]),
          rightCard:parseRightCard(relMatch[3]),
          right:unquote(relMatch[4]),
          label:unquote(relMatch[5].trim())
        })
        continue
      }
      warnings.push(`Ignored Mermaid line ${lineIdx+1}: ${cleaned}`)
      continue
    }

    if(cleaned==='}'){
      current=null
      continue
    }

    // Attribute line inside entity block: type name [PK|FK|UK,...] ["comment"]
    let rest=cleaned
    let comment:string|undefined
    const commentMatch=/"((?:\\.|[^"\\])*)"\s*$/.exec(rest)
    if(commentMatch){
      comment=commentMatch[1].replace(/\\"/g,'"')
      rest=rest.slice(0,commentMatch.index).trim()
    }
    const attrMatch=/^([^\s(]+(?:\([^)]*\))?)\s+([^\s,]+)(?:\s+(.+))?$/.exec(rest)
    if(!attrMatch){
      warnings.push(`Skipped attribute in ${current.name}: ${cleaned}`)
      continue
    }
    const colType=attrMatch[1].trim().toUpperCase()
    const colName=unquote(attrMatch[2].trim())
    const flags=(attrMatch[3]||'').split(/[\s,]+/).map(s=>s.trim().toUpperCase()).filter(Boolean)
    const isPk=flags.includes('PK')
    const isFk=flags.includes('FK')
    const isUk=flags.includes('UK')
    const field:Field={
      id:uid('a'),
      name:colName,
      pk:isPk,
      fk:isFk,
      _type:colType,
      _nn:isPk,
      _uniq:isUk,
      ...(comment?{_comment:comment}:{})
    }
    current.attrs.push(field)
  }

  if(current)throw Error(`Unclosed Mermaid entity block: ${current.name}`)

  // Ensure stub tables from relationships exist and wire FKs cleanly
  for(const rel of pendingRels){
    const lt=ensureTable(rel.left)
    const rt=ensureTable(rel.right)
    if(rel.leftCard.many&&rel.rightCard.many){
      warnings.push(`Many-to-many relationship (${lt.name} ↔ ${rt.name} : ${rel.label}) requires a junction table for relational FKs.`)
      continue
    }
    // Determine parent (one-side) and child (many-side)
    const leftIsParent=!rel.leftCard.many&&(rel.rightCard.many||!rel.rightCard.many)
    const parent=leftIsParent?lt:rt
    const child=leftIsParent?rt:lt
    const parentRequired=leftIsParent?rel.leftCard.required:rel.rightCard.required
    const parentPks=parent.attrs.filter(a=>a.pk)
    const pkCol=parentPks.length===1?parentPks[0]:parent.attrs[0]
    if(!pkCol){
      warnings.push(`Relationship ${parent.name} → ${child.name} (${rel.label}): parent has no columns to reference.`)
      continue
    }
    if(parentPks.length>1){
      // Try matching composite FK columns by name if present on child
      const candidateCols=rel.label.split(/[,\s_]+/).filter(Boolean)
      const matched=parentPks.map(p=>child.attrs.find(a=>same(a.name,p.name)))
      if(matched.every(Boolean)){
        wireFk(child,matched.map(c=>c!.name),parent,parentPks.map(p=>p.name),uid,{name:rel.label},warnings)
      }else if(candidateCols.length===parentPks.length&&candidateCols.every(cn=>child.attrs.some(a=>same(a.name,cn)))){
        wireFk(child,candidateCols,parent,parentPks.map(p=>p.name),uid,{name:rel.label},warnings)
      }else{
        warnings.push(`Composite PK relationship ${parent.name} → ${child.name} (${rel.label}) needs manual FK column binding.`)
      }
      continue
    }
    // Find existing FK column on child: exact label match, parent_id, pkCol.name, or first unbound FK column
    const labelClean=rel.label.trim()
    let fkCol=child.attrs.find(a=>same(a.name,labelClean))
      ||child.attrs.find(a=>same(a.name,`${parent.name}_${pkCol.name}`))
      ||child.attrs.find(a=>same(a.name,`${parent.name}_id`))
      ||child.attrs.find(a=>a.fk&&!a._fk&&same(a.name,pkCol.name))
      ||child.attrs.find(a=>a.fk&&!a._fk)
    if(!fkCol){
      const newName=/^[\p{L}_][\p{L}\p{N}_]*$/u.test(labelClean)&&!child.attrs.some(a=>same(a.name,labelClean))
        ?labelClean
        :`${parent.name.toLowerCase()}_${pkCol.name}`
      fkCol={
        id:uid('a'),
        name:newName,
        pk:false,
        fk:true,
        _type:pkCol._type||'INT',
        _nn:parentRequired,
        _uniq:false
      }
      child.attrs.push(fkCol)
    }else if(parentRequired){
      fkCol._nn=true
    }
    wireFk(child,[fkCol.name],parent,[pkCol.name],uid,{},warnings)
  }

  if(!tables.length)throw Error('No Mermaid erDiagram entities found')
  return {tables,warnings}
}

export function detectDiagramFormat(raw:string):'dbml'|'mermaid'{
  const trimmed=raw.trim()
  if(/^\s*erDiagram\b/im.test(trimmed)||/(?:[|o{}]{1,2}(?:--|\.\.)[|o{}]{1,2})/.test(trimmed)){
    return 'mermaid'
  }
  return 'dbml'
}

export function importDiagramDialog(
  t:Translate,
  existing:Table[]|(()=>Table[]),
  uid:(k:string)=>string,
  onCommit:(tables:Table[],mode:DiagramImportMode)=>boolean|void,
  signal?:AbortSignal,
  beforeReview?:()=>()=>boolean
){
  if(typeof __EXAM__!=='undefined'&&__EXAM__)return
  const getExisting=()=>typeof existing==='function'?existing():existing
  const dialog=document.createElement('dialog')
  dialog.className='ws-dialog'
  const panelStore=createPanelStore()
  const text=panelStore.field('')
  const format=panelStore.field<DiagramFormat>('auto')
  const mode=panelStore.field<DiagramImportMode>('append')
  const status=panelStore.field('')
  const err=panelStore.field('')
  const warnings=panelStore.field<string[]>([])
  let pending:Table[]|undefined
  let approved:(()=>boolean)|undefined
  let revision=0

  const reset=(nextText:string)=>{
    revision++
    text.value=nextText
    status.value=''
    err.value=''
    warnings.value=[]
    pending=undefined
  }

  const preview=()=>{
    try{
      const src=text.value
      if(!src.trim())throw Error(t('Paste DBML or Mermaid ER text first.','Incolla prima il testo DBML o Mermaid ER.','请先粘贴 DBML 或 Mermaid ER 内容。'))
      const chosen=format.value==='auto'?detectDiagramFormat(src):format.value
      const parsed=chosen==='mermaid'?parseMermaidEr(src,uid):parseDbml(src,uid)
      if(mode.value==='append'){
        const curNames=new Set(getExisting().map(tb=>tb.name.trim().toUpperCase()).filter(Boolean))
        const dup=parsed.tables.find(tb=>curNames.has(tb.name.trim().toUpperCase()))
        if(dup)throw Error(t('Table name already exists: ','Nome tabella già presente: ','已存在同名表：')+dup.name)
      }
      approved=beforeReview?.()
      pending=parsed.tables
      err.value=''
      warnings.value=parsed.warnings
      const label=chosen==='mermaid'?'Mermaid ER':'DBML'
      status.value=[
        `${label} · ${parsed.tables.length} ${t('table(s)','tabelle','张表')}`,
        ...parsed.tables.map(tb=>{
          const cols=tb.attrs.map(a=>
            a.name+(a._type?' '+a._type:'')+(a.pk?' PK':'')+(a._fk?` → ${a._fk.table}.${a._fk.column}`:'')
          ).join(', ')
          return `${tb.name} (${cols})`
        })
      ].join('\n')
    }catch(e){
      pending=undefined
      warnings.value=[]
      err.value=e instanceof Error?e.message:String(e)
      status.value=err.value
    }
  }

  const setMode=(m:DiagramImportMode)=>{
    if(mode.value===m)return
    mode.value=m
    if(text.value.trim()&&(pending||err.value))preview()
  }

  const app=panelStore.view(()=>reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:12px;min-width:min(560px,90vw)'})},[
    reactElement('h2',null,t('Import DBML / Mermaid ER','Importa DBML / Mermaid ER','导入 DBML / Mermaid ER')),
    reactElement('p',{ref:nativeRef({cssText:'margin:0;font-size:13px;opacity:.8'})},t(
      'Static parser only — code is never executed. Paste DBML (Table / Ref) or Mermaid erDiagram, preview tables and FKs, then import.',
      'Analisi esclusivamente statica: nessun codice viene eseguito. Incolla DBML o Mermaid erDiagram, visualizza l’anteprima e importa.',
      '仅静态解析，不执行任何代码。支持粘贴或上传 DBML（Table / Ref）与 Mermaid erDiagram，预览表结构与外键后导入。'
    )),
    reactElement('div',{className:'ws-row',ref:nativeRef({cssText:'gap:10px;align-items:center;flex-wrap:wrap'})},[
      reactElement('label',{ref:nativeRef({cssText:'display:flex;align-items:center;gap:6px;font-size:13px'})},[
        t('Format','Formato','格式'),
        reactElement('select',{
          'aria-label':t('Format','Formato','格式'),ref:nativeRef({
          value:format.value,events:{
          onChange:(e:Event)=>{format.value=(e.target as HTMLSelectElement).value as DiagramFormat;if(pending||err.value)preview()}}})
        },[
          reactElement('option',{value:'auto'},t('Auto-detect','Rileva automaticamente','自动识别')),
          reactElement('option',{value:'dbml'},'DBML'),
          reactElement('option',{value:'mermaid'},'Mermaid ER')
        ])
      ]),
      reactElement('label',{ref:nativeRef({cssText:'display:flex;align-items:center;gap:6px;font-size:13px'})},[
        reactElement('input',{type:'radio',name:'nk-diag-mode',ref:nativeRef({value:'append',checked:mode.value==='append',events:{onChange:()=>setMode('append')}})}),
        t('Append tables','Aggiungi tabelle','追加表')
      ]),
      reactElement('label',{ref:nativeRef({cssText:'display:flex;align-items:center;gap:6px;font-size:13px'})},[
        reactElement('input',{type:'radio',name:'nk-diag-mode',ref:nativeRef({value:'replace',checked:mode.value==='replace',events:{onChange:()=>setMode('replace')}})}),
        t('Replace all','Sostituisci tutto','替换全部')
      ])
    ]),
    reactElement('input',{type:'file',accept:'.dbml,.mmd,.mermaid,.txt',ref:nativeRef({events:{onChange:async(e:Event)=>{
      const file=(e.target as HTMLInputElement).files?.[0]
      if(!file)return
      reset('')
      const id=revision
      if(file.size>MAX_BYTES){err.value='200 KB';status.value='200 KB';return}
      try{const content=await file.text();if(id===revision){reset(content);preview()}}
      catch{if(id===revision){err.value=t('Read failed','Lettura fallita','读取失败');status.value=err.value}}
    }}})}),
    reactElement('textarea',{
      rows:9,
      spellCheck:false,
      placeholder:'Table users {\n  id int [pk, increment]\n  email varchar(255) [not null, unique]\n}\nRef: orders.user_id > users.id',ref:nativeRef({
      value:text.value,events:{
      onInput:(e:Event)=>reset((e.target as HTMLTextAreaElement).value)}})
    }),
    warnings.value.length?reactElement('div',{ref:nativeRef({cssText:'border:1px solid var(--border);border-radius:10px;padding:8px 10px;font-size:12px;display:grid;gap:4px'})},[
      reactElement('b',null,t('Warnings','Avvisi','提示与警告')),
      ...warnings.value.map(w=>reactElement('div',{ref:nativeRef({cssText:'font-family:monospace;white-space:pre-wrap;overflow-wrap:anywhere'})},w))
    ]):null,
    reactElement('div',{role:'status',ref:nativeRef({cssText:'white-space:pre-wrap;overflow-wrap:anywhere;max-height:26vh;overflow:auto;font-size:13px;'+(err.value?'color:var(--danger)':'')})},status.value),
    reactElement('div',{className:'ws-row',ref:nativeRef({cssText:'justify-content:flex-end'})},[
      reactElement('button',{type:'button',className:'btn',onClick:()=>closeDialog(dialog)},t('Cancel','Annulla','取消')),
      reactElement('button',{type:'button',className:'btn',ref:nativeRef({events:{onClick:preview}})},t('Preview','Anteprima','预览')),
      reactElement('button',{
        type:'button',
        className:classNames(['btn',mode.value==='replace'?'btn--danger':'btn--primary']),
        disabled:!pending,
        onClick:()=>{
          if(!pending||signal?.aborted||!dialog.open)return
          if(approved&&!approved()){
            preview()
            status.value=t('Schema changed. Review again.','Schema modificato. Ricontrolla.','模式已变化，请重新核对。')+'\n'+status.value
            return
          }
          try{
            const ok=onCommit(pending,mode.value)
            if(ok!==false){pending=undefined;closeDialog(dialog)}
          }catch{
            pending=undefined
            err.value=status.value=t('Import failed. Review the schema and retry.',
              'Importazione fallita. Ricontrolla lo schema e riprova.','导入失败，请重新预览后重试。')
          }
        }
      },mode.value==='replace'?t('Replace all','Sostituisci tutto','全部替换'):t('Import tables','Importa tabelle','导入表'))
    ])
  ]))

  const destroy=()=>{
    revision++
    signal?.removeEventListener('abort',destroy)
    mountRoot(null,dialog)
    dialog.remove()
  }
  dialog.onclose=destroy
  signal?.addEventListener('abort',destroy,{once:true})
  document.body.append(dialog)
  mountRoot(reactElement(app,null),dialog)
  showDialog(dialog)
}
