export type NoerSource={tool:'er'|'translater'|'noer'|'ra',id:string,name:string,type?:string}
export type Field={
  id?:string
  name:string
  type:string
  itemType?:string
  required?:boolean
  key?:boolean
  unique?:boolean
  nullable?:boolean
  children?:Field[]
  ref?:string
  sources?:NoerSource[]
  minimum?:number
  maximum?:number
  exclusiveMinimum?:number
  exclusiveMaximum?:number
  minLength?:number
  maxLength?:number
  pattern?:string
  enumValues?:unknown[]
  format?:string
  defaultValue?:unknown
  minItems?:number
  maxItems?:number
  uniqueItems?:boolean
  additionalProperties?:boolean
  description?:string
  example?:unknown
}
export type Collection={id:string,name:string,x:number,y:number,fields:Field[],sources?:NoerSource[]}
export type NoerModel={version?:number,name:string,collections:Collection[]}

type Schema=Record<string,unknown>
const json:Record<string,string>={integer:'integer',long:'integer',double:'number',decimal128:'number',date:'string',timestamp:'integer',objectId:'string',uuid:'string',binary:'string',boolean:'boolean',string:'string',number:'number',null:'null'}
const bson:Record<string,string>={integer:'int',long:'long',double:'double',decimal128:'decimal',date:'date',timestamp:'timestamp',objectId:'objectId',uuid:'binData',binary:'binData',boolean:'bool',string:'string',number:'number',null:'null'}
const numericKinds=new Set(['integer','long','double','decimal128','number','timestamp'])
const stringKinds=new Set(['string','objectId','uuid','date','binary'])

export function safePattern(pattern:string):{ok:true}|{ok:false,reason:string}{
  if(typeof pattern!=='string')return {ok:false,reason:'Pattern must be a string'}
  if(pattern.length>256)return {ok:false,reason:'Pattern exceeds 256 characters'}
  if(/\\[1-9]/.test(pattern))return {ok:false,reason:'Backreferences are not allowed in schema patterns'}
  // Detect nested quantifiers and ambiguous quantified alternations (ReDoS guard).
  const stack:{hasQuant:boolean,hasAlt:boolean,branches:string[],buf:string}[]=[]
  let inClass=false,escaped=false,prevQuant=false
  const isQuant=(ch:string)=>ch==='*'||ch==='+'||ch==='?'
  for(let i=0;i<pattern.length;i++){
    const ch=pattern[i]
    if(escaped){
      if(stack.length)stack[stack.length-1].buf+='\\'+ch
      escaped=false;prevQuant=false;continue
    }
    if(ch==='\\'){escaped=true;continue}
    if(inClass){
      if(ch===']')inClass=false
      if(stack.length)stack[stack.length-1].buf+=ch
      continue
    }
    if(ch==='['){inClass=true;prevQuant=false;if(stack.length)stack[stack.length-1].buf+=ch;continue}
    if(ch==='('){
      stack.push({hasQuant:false,hasAlt:false,branches:[],buf:''})
      prevQuant=false
      continue
    }
    if(ch==='|'&&stack.length){
      const top=stack[stack.length-1]
      top.hasAlt=true
      top.branches.push(top.buf)
      top.buf=''
      prevQuant=false
      continue
    }
    if(ch===')'){
      const top=stack.pop()
      const next=pattern[i+1]
      const quantified=next==='*'||next==='+'||next==='{'
      if(top){
        top.branches.push(top.buf)
        if(quantified){
          if(top.hasQuant)return {ok:false,reason:'Nested quantifiers are blocked to prevent ReDoS'}
          if(top.hasAlt){
            const clean=top.branches.map(b=>b.replace(/^\?:|\?=/,''))
            for(let a=0;a<clean.length;a++){
              for(let b=a+1;b<clean.length;b++){
                const x=clean[a],y=clean[b]
                if(!x||!y||x===y||x.startsWith(y)||y.startsWith(x)||/[.*+]/.test(x)||/[.*+]/.test(y))
                  return {ok:false,reason:'Overlapping quantified alternation is blocked to prevent ReDoS'}
              }
            }
          }
        }
        if(stack.length){
          if(top.hasQuant||quantified)stack[stack.length-1].hasQuant=true
          stack[stack.length-1].buf+='('+top.branches.join('|')+')'
        }
      }
      prevQuant=false
      continue
    }
    if(isQuant(ch)||ch==='{'){
      let isRep=ch!=='?'
      if(ch==='{'){
        const m=/^\{\d+(?:,\d*)?\}/.exec(pattern.slice(i))
        if(m){i+=m[0].length-1}else{isRep=false}
      }
      if(prevQuant&&ch!=='?')return {ok:false,reason:'Chained quantifiers are not allowed'}
      if(isRep){
        if(stack.length)stack[stack.length-1].hasQuant=true
        prevQuant=true
      }else prevQuant=false
      if(stack.length)stack[stack.length-1].buf+=ch
      continue
    }
    prevQuant=false
    if(stack.length)stack[stack.length-1].buf+=ch
  }
  try{new RegExp(pattern)}catch(err){return {ok:false,reason:err instanceof Error?err.message:'Invalid regex'}}
  return {ok:true}
}

function finiteNumber(v:unknown):v is number{return typeof v==='number'&&Number.isFinite(v)}
function nonNegInt(v:unknown):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=0}

// References are stored identifiers, never recursively expanded target documents.
export function documentSchemaWithNotes(fields:Field[],mongo:boolean,targets:Map<string,string>,collectionName=''){
  const key=mongo?'bsonType':'type'
  const types=mongo?bson:json
  const notes:string[]=[]
  const prefix=collectionName?collectionName+'.':''

  const withNull=(schema:Schema,nullable?:boolean)=>{
    if(!nullable)return schema
    const current=schema[key]
    if(typeof current==='string'&&current!=='null')schema[key]=[current,'null']
    return schema
  }

  const scalar=(type:string,f:Field,childPath:string):Schema=>{
    if(type==='mixed')return {}
    if(!Object.hasOwn(types,type))throw Error(type)
    const result:Schema={[key]:types[type]}
    if(!mongo){
      if(type==='objectId')result.pattern='^[a-fA-F0-9]{24}$'
      if(type==='uuid')result.format='uuid'
      if(type==='date')result.format='date-time'
      if(type==='binary')result.contentEncoding='base64'
    }
    if(numericKinds.has(type)){
      const lo=finiteNumber(f.minimum)?f.minimum:undefined
      const hi=finiteNumber(f.maximum)?f.maximum:undefined
      const exLo=finiteNumber(f.exclusiveMinimum)?f.exclusiveMinimum:undefined
      const exHi=finiteNumber(f.exclusiveMaximum)?f.exclusiveMaximum:undefined
      if(lo!==undefined&&hi!==undefined&&lo>hi)throw Error(childPath+' · minimum > maximum')
      if(exLo!==undefined&&exHi!==undefined&&exLo>=exHi)throw Error(childPath+' · exclusiveMinimum >= exclusiveMaximum')
      if(lo!==undefined&&exHi!==undefined&&lo>=exHi)throw Error(childPath+' · minimum >= exclusiveMaximum')
      if(exLo!==undefined&&hi!==undefined&&exLo>=hi)throw Error(childPath+' · exclusiveMinimum >= maximum')
      if(mongo){
        if(exLo!==undefined&&(lo===undefined||exLo>=lo)){result.minimum=exLo;result.exclusiveMinimum=true}
        else if(lo!==undefined)result.minimum=lo
        if(exHi!==undefined&&(hi===undefined||exHi<=hi)){result.maximum=exHi;result.exclusiveMaximum=true}
        else if(hi!==undefined)result.maximum=hi
      }else{
        if(lo!==undefined)result.minimum=lo
        if(hi!==undefined)result.maximum=hi
        if(exLo!==undefined)result.exclusiveMinimum=exLo
        if(exHi!==undefined)result.exclusiveMaximum=exHi
      }
    }
    if(stringKinds.has(type)){
      if(f.minLength!==undefined){
        if(!nonNegInt(f.minLength))throw Error(childPath+' · minLength')
        result.minLength=f.minLength
      }
      if(f.maxLength!==undefined){
        if(!nonNegInt(f.maxLength))throw Error(childPath+' · maxLength')
        result.maxLength=f.maxLength
      }
      if(nonNegInt(f.minLength)&&nonNegInt(f.maxLength)&&f.minLength>f.maxLength)
        throw Error(childPath+' · minLength > maxLength')
      if(f.pattern!==undefined&&f.pattern!==''){
        const check=safePattern(f.pattern)
        if(!check.ok)throw Error(childPath+' · pattern: '+check.reason)
        result.pattern=f.pattern
      }
      if(f.format&&f.format.trim()){
        if(mongo)notes.push(prefix+childPath.slice(2)+' · MongoDB $jsonSchema does not enforce format "'+f.format.trim()+'"')
        else result.format=f.format.trim()
      }
    }
    if(Array.isArray(f.enumValues)&&f.enumValues.length){
      const values=f.nullable&&!f.enumValues.includes(null)?[...f.enumValues,null]:[...f.enumValues]
      result.enum=values
    }
    return withNull(result,f.nullable)
  }

  function applyCommonMeta(target:Schema,f:Field,childPath:string){
    if(f.description&&f.description.trim())target.description=f.description.trim()
    if(f.defaultValue!==undefined&&f.defaultValue!==''){
      if(mongo)notes.push(prefix+childPath.slice(2)+' · MongoDB $jsonSchema does not support default values')
      else target.default=f.defaultValue
    }
    if(f.example!==undefined&&f.example!==''){
      if(mongo)notes.push(prefix+childPath.slice(2)+' · MongoDB $jsonSchema ignores examples')
      else target.examples=[f.example]
    }
  }

  function object(items:Field[],depth:number,path:string,additional?:boolean):Schema{
    if(depth>32)throw Error(path)
    const properties:Schema=Object.create(null),required:string[]=[]
    for(const f of items){
      const name=f.name,childPath=path+'.'+name,relPath=childPath.slice(2)
      if(!name.trim()||Object.hasOwn(properties,name))throw Error(childPath)
      const array=f.type==='array'
      const rawKind=array?f.itemType:f.type
      let kind=rawKind
      if(kind==='ref'){
        kind=targets.get(f.ref||'')
        notes.push(prefix+relPath+' · Reference integrity to target collection must be enforced outside schema validation')
      }
      if(!kind)throw Error(childPath)
      if(f.unique){
        const idxPath=prefix+relPath
        notes.push(idxPath+' · Collection-level unique index required outside validator (not array uniqueItems)')
      }
      let value:Schema
      if(kind==='object'){
        value=object(f.children||[],depth+1,childPath+(array?'[]':''),f.additionalProperties)
        if(!array)withNull(value,f.nullable)
      }else{
        value=scalar(kind,array?{...f,nullable:false}:f,childPath)
      }
      if(array){
        const arr:Schema={[key]:'array',items:value}
        if(f.minItems!==undefined){
          if(!nonNegInt(f.minItems))throw Error(childPath+' · minItems')
          arr.minItems=f.minItems
        }
        if(f.maxItems!==undefined){
          if(!nonNegInt(f.maxItems))throw Error(childPath+' · maxItems')
          arr.maxItems=f.maxItems
        }
        if(nonNegInt(f.minItems)&&nonNegInt(f.maxItems)&&f.minItems>f.maxItems)
          throw Error(childPath+' · minItems > maxItems')
        if(f.uniqueItems===true)arr.uniqueItems=true
        withNull(arr,f.nullable)
        applyCommonMeta(arr,f,childPath)
        properties[name]=arr
      }else{
        applyCommonMeta(value,f,childPath)
        properties[name]=value
      }
      if(f.required)required.push(name)
    }
    return {
      [key]:'object',
      properties,
      ...(required.length?{required}:{}),
      ...(typeof additional==='boolean'?{additionalProperties:additional}:{})
    }
  }
  const schema=object(fields,0,'$')
  return {
    schema:mongo?{$jsonSchema:schema}:{$schema:'https://json-schema.org/draft/2020-12/schema',...schema},
    notes
  }
}

export function documentSchema(fields:Field[],mongo:boolean,targets:Map<string,string>){
  return documentSchemaWithNotes(fields,mongo,targets).schema
}

/* ---------------- Field tree helpers (zero runtime imports) ---------------- */
function walkFields(items:Field[],fn:(f:Field,path:string,depth:number)=>void,prefix='',depth=0){
  if(depth>32)return
  for(const f of items){
    const path=prefix?prefix+'.'+f.name:f.name
    fn(f,path,depth)
    if(f.children?.length)walkFields(f.children,fn,path+(f.type==='array'?'[]':''),depth+1)
  }
}

function locateField(items:Field[],targetId:string,prefix='',depth=0):{field:Field,path:string,depth:number}|null{
  if(depth>32)return null
  for(const f of items){
    const path=prefix?prefix+'.'+f.name:f.name
    if(f.id===targetId)return {field:f,path,depth}
    if(f.children?.length){
      const found=locateField(f.children,targetId,path+(f.type==='array'?'[]':''),depth+1)
      if(found)return found
    }
  }
  return null
}

function cloneFieldsForEmbed(items:Field[],uid:(kind:string)=>string,droppedUnique:string[],prefix=''):Field[]{
  return items.map(src=>{
    const copy:Field=structuredClone(src)
    copy.id=uid('chd')
    if(copy.key)copy.key=false
    if(copy.unique){
      droppedUnique.push((prefix?prefix+'.':'')+copy.name)
      copy.unique=false
    }
    if(copy.children?.length){
      copy.children=cloneFieldsForEmbed(copy.children,uid,droppedUnique,(prefix?prefix+'.':'')+copy.name)
    }
    return copy
  })
}

function cloneFieldsForCollection(items:Field[],uid:(kind:string)=>string,depth=0):Field[]{
  return items.map(src=>{
    const copy:Field=structuredClone(src)
    copy.id=uid(depth?'chd':'fld')
    if(!depth){copy.unique=!!copy.unique;copy.key=!!copy.key;copy.ref=copy.ref||''}
    if(copy.children?.length)copy.children=cloneFieldsForCollection(copy.children,uid,depth+1)
    return copy
  })
}

function maxSubtreeDepth(items:Field[],depth=0):number{
  if(!items.length||depth>32)return depth
  let best=depth
  for(const f of items){
    if(f.children?.length)best=Math.max(best,maxSubtreeDepth(f.children,depth+1))
  }
  return best
}

function uniqueColName(base:string,collections:Collection[]){
  const taken=new Set(collections.map(c=>c.name.trim().toLowerCase()))
  const clean=base.trim()||'collection'
  if(!taken.has(clean.toLowerCase()))return clean
  let i=2
  while(taken.has((clean+'_'+i).toLowerCase()))i++
  return clean+'_'+i
}

/* ---------------- Bidirectional Embed <-> Reference ---------------- */
export type ConvertRefResult=
  |{ok:false,cycle?:boolean,cyclePath?:string[],error:string}
  |{ok:true,collections:Collection[],fromPath:string,toPath:string,pathChanges:string[],embeddedFields:string[],targetCollection:string,duplicationRisk:'low'|'medium'|'high',warnings:string[],summary:string}

export function convertRefToEmbed(collections:Collection[],colId:string,fieldId:string,uid:(kind:string)=>string,chid?:string):ConvertRefResult{
  const next=structuredClone(collections)
  const col=next.find(c=>c.id===colId)
  if(!col)return {ok:false,error:'Source collection not found'}
  const located=locateField(col.fields,chid||fieldId)
  if(!located)return {ok:false,error:'Reference field not found'}
  const {field,path,depth}=located
  const isArray=field.type==='array'&&field.itemType==='ref'
  if(field.type!=='ref'&&!isArray)return {ok:false,error:'Selected field is not a reference'}
  if(!field.ref)return {ok:false,error:'Reference field has no target collection'}
  const target=next.find(c=>c.id===field.ref)
  if(!target)return {ok:false,error:'Referenced target collection no longer exists'}

  // Cycle detection: block self-embedding and any reference cycle target -> ... -> col.
  if(target.id===col.id){
    return {ok:false,cycle:true,cyclePath:[col.name,target.name],
      error:'Cyclic embedding blocked: "'+col.name+'" cannot embed itself ("'+col.name+' → '+target.name+'").'}
  }
  const byId=new Map(next.map(c=>[c.id,c]))
  const adj=new Map<string,string[]>()
  for(const c of next){
    const outs=new Set<string>()
    walkFields(c.fields,f=>{
      if((f.type==='ref'||f.type==='array'&&f.itemType==='ref')&&f.ref)outs.add(f.ref)
    })
    adj.set(c.id,[...outs])
  }
  const colName=col.name
  const trail=[colName,target.name]
  const seen=new Set<string>([target.id])
  function findCycle(curr:string):string[]|null{
    for(const nxt of adj.get(curr)||[]){
      if(nxt===colId)return [...trail,colName]
      if(seen.has(nxt))continue
      seen.add(nxt)
      trail.push(byId.get(nxt)?.name||nxt)
      const hit=findCycle(nxt)
      if(hit)return hit
      trail.pop()
    }
    return null
  }
  const cyclePath=findCycle(target.id)
  if(cyclePath){
    return {ok:false,cycle:true,cyclePath,
      error:'Cyclic embedding blocked: '+cyclePath.join(' → ')}
  }

  // Pick fields to embed (omit default _id when other fields exist).
  const nonId=target.fields.filter(f=>f.name!=='_id')
  const sourceFields=nonId.length?nonId:target.fields
  if(depth+1+maxSubtreeDepth(sourceFields)>32){
    return {ok:false,error:'Embedding exceeds maximum nesting depth (32)'}
  }

  // Count incoming references to assess duplication risk.
  let incomingRefs=0
  for(const c of next){
    walkFields(c.fields,f=>{
      if((f.type==='ref'||f.type==='array'&&f.itemType==='ref')&&f.ref===target.id)incomingRefs++
    })
  }
  const droppedUnique:string[]=[]
  const embedded=cloneFieldsForEmbed(sourceFields,uid,droppedUnique)
  if(isArray){
    field.itemType='object'
    field.ref=''
    field.children=embedded
  }else{
    field.type='object'
    field.ref=''
    field.children=embedded
  }
  const fromPath=col.name+'.'+path+(isArray?'[]':'')+' (ref → '+target.name+')'
  const toPath=col.name+'.'+path+(isArray?'[]':'')+' { '+embedded.map(f=>f.name).join(', ')+' }'
  const pathChanges=embedded.map(f=>target.name+'.'+f.name+' → '+col.name+'.'+path+(isArray?'[]':'')+'.'+f.name)
  const warnings:string[]=[]
  const duplicationRisk:'low'|'medium'|'high'=incomingRefs>1||isArray?'high':embedded.length>3?'medium':'low'
  if(incomingRefs>1){
    warnings.push('Duplication risk (high): "'+target.name+'" is referenced by '+incomingRefs+' fields. Updates to embedded copies must be kept in sync.')
  }else if(isArray){
    warnings.push('Duplication & document growth risk: embedding an array of "'+target.name+'" duplicates data and can grow unboundedly.')
  }else{
    warnings.push('Embedded data is copied into "'+col.name+'". Original collection "'+target.name+'" is preserved.')
  }
  if(droppedUnique.length){
    warnings.push('Collection-level unique flags removed on embedded fields: '+droppedUnique.join(', '))
  }
  return {
    ok:true,collections:next,fromPath,toPath,pathChanges,
    embeddedFields:embedded.map(f=>f.name),targetCollection:target.name,
    duplicationRisk,warnings,
    summary:fromPath+' ⇒ '+toPath
  }
}

export type ExtractEmbedResult=
  |{ok:false,error:string}
  |{ok:true,collections:Collection[],newCollection:Collection,fromPath:string,toPath:string,pathChanges:string[],warnings:string[],summary:string}

export function extractEmbedToCollection(collections:Collection[],colId:string,fieldId:string,uid:(kind:string)=>string,options?:{collectionName?:string,chid?:string}):ExtractEmbedResult{
  const next=structuredClone(collections)
  const col=next.find(c=>c.id===colId)
  if(!col)return {ok:false,error:'Source collection not found'}
  const located=locateField(col.fields,options?.chid||fieldId)
  if(!located)return {ok:false,error:'Embedded field not found'}
  const {field,path}=located
  const isObj=field.type==='object'
  const isArrObj=field.type==='array'&&field.itemType==='object'
  if(!isObj&&!isArrObj)return {ok:false,error:'Selected field is not an embedded object or array of objects'}
  const children=field.children||[]
  const newName=uniqueColName(options?.collectionName||field.name,next)
  const promoted=cloneFieldsForCollection(children,uid,0)
  const hasId=promoted.some(f=>f.name==='_id'||f.key)
  const newFields:Field[]=hasId?promoted:[
    {id:uid('fld'),name:'_id',type:'objectId',required:true,unique:true,key:true,ref:''},
    ...promoted
  ]
  const newCollection:Collection={
    id:uid('col'),
    name:newName,
    x:Math.round((col.x||0)+320),
    y:Math.round(col.y||0),
    fields:newFields,
    ...(field.sources?.length?{sources:structuredClone(field.sources)}:{})
  }
  next.push(newCollection)
  if(isArrObj){
    field.itemType='ref'
    field.ref=newCollection.id
    delete field.children
  }else{
    field.type='ref'
    field.ref=newCollection.id
    delete field.children
    delete field.additionalProperties
  }
  const fromPath=col.name+'.'+path+(isArrObj?'[]':'')+' ('+(isArrObj?'array<object>':'object')+')'
  const toPath=col.name+'.'+path+(isArrObj?'[]':'')+' → '+newName+'._id'
  const pathChanges=promoted.map(f=>col.name+'.'+path+(isArrObj?'[]':'')+'.'+f.name+' → '+newName+'.'+f.name)
  const warnings:string[]=[]
  if(!children.length)warnings.push('Embedded object had no child fields; new collection contains only _id.')
  if(isArrObj)warnings.push('Array of references requires $lookup / join on read and may grow if unbounded.')
  else warnings.push('Reading "'+col.name+'" with "'+newName+'" data now requires an application join or $lookup.')
  return {
    ok:true,collections:next,newCollection,fromPath,toPath,pathChanges,warnings,
    summary:fromPath+' ⇒ '+toPath
  }
}

/* ---------------- ER -> noER Draft Mapping ---------------- */
type ErField={id:string,name:string,type?:string,key?:boolean,partial?:boolean,multi?:boolean,min?:number,max?:string,nocard?:boolean,composite?:boolean,derived?:{expression:string,sources:string[],stored?:boolean},children?:ErField[]}
type ErEntity={id:string,name:string,weak?:boolean,attributes:ErField[]}
type ErParticipant={id?:string,entityId:string,min?:number,max?:string,role?:string}
type ErRelation={id:string,name:string,attributes?:ErField[],participants:ErParticipant[]}
type ErIsa={id:string,name?:string,parentId:string|null,childIds:string[],totality?:string,exclusivity?:string}
export type ErInputModel={name?:string,entities?:ErEntity[],relationships?:ErRelation[],isas?:ErIsa[]}

export type ErToNoerOptions={
  weakStrategy?:'embed'|'ref'
  oneToOneStrategy?:'embed'|'ref'
  oneToManyStrategy?:'ref'|'embed'|'ref-array'
  manyToManyStrategy?:'ref-array'|'collection'
  isaStrategy?:'discriminator'|'separate'
  includeId?:boolean
}

function mapErType(attrName:string,sqlType?:string):{type:string,maxLength?:number}{
  const raw=String(sqlType||'').trim()
  const upper=raw.toUpperCase()
  const lenMatch=/^(?:N?VAR)?CHAR\s*\(\s*(\d+)\s*\)$/.exec(upper)
  if(lenMatch)return {type:'string',maxLength:Number(lenMatch[1])}
  const base=upper.replace(/\(.*\)$/,'').trim()
  if(!base||base==='AUTO'){
    const n=attrName.toLowerCase().replace(/\s+/g,'')
    if(/(price|amount|cost|salary|balance|rate|total|fee|grade|weight)/.test(n))return {type:'decimal128'}
    if(/(timestamp|_at$|created|updated)/.test(n))return {type:'timestamp'}
    if(/(date|birth|day|_on$)/.test(n))return {type:'date'}
    if(/(^(is|has|can|should)_|flag|^(active|enabled|deleted|valid|available))/.test(n))return {type:'boolean'}
    if(/(^id$|_id$|count|qty|age|num|year|score)/.test(n))return {type:'integer'}
    return {type:'string'}
  }
  if(['INT','INTEGER','SMALLINT','TINYINT','MEDIUMINT'].includes(base))return {type:'integer'}
  if(['BIGINT','LONG'].includes(base))return {type:'long'}
  if(['DECIMAL','NUMERIC','MONEY'].includes(base))return {type:'decimal128'}
  if(['FLOAT','DOUBLE','REAL'].includes(base))return {type:'double'}
  if(['BOOL','BOOLEAN'].includes(base))return {type:'boolean'}
  if(['DATE','DATETIME'].includes(base))return {type:'date'}
  if(['TIMESTAMP','TIMESTAMPTZ'].includes(base))return {type:'timestamp'}
  if(base==='UUID')return {type:'uuid'}
  if(['BLOB','BINARY','VARBINARY','BYTEA'].includes(base))return {type:'binary'}
  if(['JSON','JSONB'].includes(base))return {type:'object'}
  return {type:'string'}
}

function erSource(id:string,name:string,type?:string):NoerSource[]{
  return [{tool:'er',id,name,...(type?{type}:{})}]
}

function uniqueFieldName(base:string,existing:Field[]){
  const taken=new Set(existing.map(f=>f.name.trim().toLowerCase()))
  const clean=base.trim()||'field'
  if(!taken.has(clean.toLowerCase()))return clean
  let i=2
  while(taken.has((clean+'_'+i).toLowerCase()))i++
  return clean+'_'+i
}

function lowerFirst(s:string){return s?s[0].toLowerCase()+s.slice(1):s}

export function erToNoerDraft(erModel:ErInputModel,options:ErToNoerOptions={},uid:(kind:string)=>string){
  const opts:Required<ErToNoerOptions>={
    weakStrategy:options.weakStrategy||'embed',
    oneToOneStrategy:options.oneToOneStrategy||'embed',
    oneToManyStrategy:options.oneToManyStrategy||'ref',
    manyToManyStrategy:options.manyToManyStrategy||'ref-array',
    isaStrategy:options.isaStrategy||'discriminator',
    includeId:options.includeId!==false
  }
  const entities=erModel.entities||[]
  const relationships=erModel.relationships||[]
  const isas=erModel.isas||[]
  const entById=new Map(entities.map(e=>[e.id,e]))
  const notes:string[]=[]
  const warnings:string[]=[]

  function mapAttr(a:ErField,isChild:boolean,singleKey:boolean):Field|null{
    if(a.derived&&!a.derived.stored){
      notes.push('Skipped virtual derived attribute "'+a.name+'" (expression: '+a.derived.expression+')')
      return null
    }
    const id=uid(isChild?'chd':'fld')
    const required=!!(a.key||a.nocard||(a.min??0)>=1)
    const nullable=!required&&!a.multi&&!a.composite
    const isComposite=!!(a.composite||a.children?.length)
    const mappedChildren=isComposite?(a.children||[]).map(c=>mapAttr(c,true,false)).filter((x):x is Field=>!!x):undefined
    if(a.multi){
      const arr:Field={
        id,name:a.name||'items',type:'array',
        itemType:isComposite?'object':mapErType(a.name,a.type).type,
        required,unique:false,key:false,ref:'',
        sources:erSource(a.id,a.name,a.type),
        ...(mappedChildren?{children:mappedChildren}:{})
      }
      if(typeof a.min==='number'&&a.min>0)arr.minItems=a.min
      if(a.max&&a.max!=='N'&&/^\d+$/.test(a.max))arr.maxItems=Number(a.max)
      return arr
    }
    if(isComposite){
      return {
        id,name:a.name||'group',type:'object',
        required,unique:false,key:false,nullable,ref:'',
        sources:erSource(a.id,a.name,a.type),
        children:mappedChildren||[]
      }
    }
    const {type,maxLength}=mapErType(a.name,a.type)
    const f:Field={
      id,name:a.name||'field',type,
      required,
      unique:!isChild&&singleKey&&!!a.key,
      key:false,
      nullable,
      ref:'',
      sources:erSource(a.id,a.name,a.type)
    }
    if(maxLength!==undefined)f.maxLength=maxLength
    return f
  }

  function mapEntityFields(ent:ErEntity,asChild=false):Field[]{
    const keys=(ent.attributes||[]).filter(a=>a.key&&!a.multi&&!a.composite)
    const singleKey=keys.length===1
    if(keys.length>1&&!asChild){
      notes.push('Entity "'+ent.name+'" has composite primary key ('+keys.map(k=>k.name).join(', ')+'): configure a compound unique index in the document store.')
    }
    return (ent.attributes||[]).map(a=>mapAttr(a,asChild,singleKey)).filter((x):x is Field=>!!x)
  }

  // Identify ISA parent-child mapping.
  const isaParentOf=new Map<string,{parentId:string,isa:ErIsa}>()
  for(const isa of isas){
    if(!isa.parentId||!entById.has(isa.parentId))continue
    for(const cid of isa.childIds||[]){
      if(cid!==isa.parentId&&entById.has(cid)&&!isaParentOf.has(cid)){
        isaParentOf.set(cid,{parentId:isa.parentId,isa})
      }
    }
  }

  // Identify weak entity owners (matching er-schema identifying relationship rules).
  const weakOwner=new Map<string,{ownerId:string,rel:ErRelation,ownerMax:string}>()
  const identifyingRels=new Set<string>()
  for(const ent of entities){
    if(!ent.weak)continue
    let pick:{ownerId:string,rel:ErRelation,ownerMax:string,preferred:boolean}|undefined
    for(const rel of relationships){
      const mine=rel.participants.find(p=>p.entityId===ent.id)
      if(!mine||mine.max!=='1')continue
      const others=rel.participants.filter(p=>p.entityId!==ent.id)
      if(others.length!==1||!entById.has(others[0].entityId)||others[0].entityId===ent.id)continue
      const preferred=(mine.min??0)>=1
      if(!pick||(preferred&&!pick.preferred)){
        pick={ownerId:others[0].entityId,rel,ownerMax:others[0].max||'N',preferred}
      }
    }
    if(pick){
      weakOwner.set(ent.id,{ownerId:pick.ownerId,rel:pick.rel,ownerMax:pick.ownerMax})
      identifyingRels.add(pick.rel.id)
    }else{
      warnings.push('Weak entity "'+ent.name+'" has no identifying relationship; created as standalone collection.')
    }
  }

  // Count non-identifying relationship participations per entity (used to avoid embedding shared entities in 1:1/1:N).
  const relCount=new Map<string,number>()
  for(const rel of relationships){
    if(identifyingRels.has(rel.id))continue
    for(const p of rel.participants)relCount.set(p.entityId,(relCount.get(p.entityId)||0)+1)
  }

  // Decide which entities become standalone collections vs folded into ISA parent or embedded.
  const foldedIsaChildren=new Set<string>()
  const embeddedWeakEntities=new Set<string>()
  for(const [cid] of isaParentOf){
    if(opts.isaStrategy==='discriminator')foldedIsaChildren.add(cid)
  }
  for(const [wid,info] of weakOwner){
    if(opts.weakStrategy==='embed'&&!foldedIsaChildren.has(wid)){
      // Avoid embedding if weak entity participates in other non-identifying relationships or cycle exists.
      let cursor:string|undefined=info.ownerId,cyclic=false
      const seen=new Set<string>([wid])
      while(cursor){
        if(seen.has(cursor)){cyclic=true;break}
        seen.add(cursor)
        cursor=weakOwner.get(cursor)?.ownerId
      }
      if(!cyclic)embeddedWeakEntities.add(wid)
    }
  }

  const collections:Collection[]=[]
  const colByEntity=new Map<string,Collection>()
  const addId=(fields:Field[])=>{
    if(!opts.includeId||fields.some(f=>f.name==='_id'))return fields
    return [{id:uid('fld'),name:'_id',type:'objectId',required:true,unique:true,key:true,ref:''},...fields]
  }

  // 1. Create standalone collections.
  for(const ent of entities){
    if(foldedIsaChildren.has(ent.id)||embeddedWeakEntities.has(ent.id))continue
    const col:Collection={
      id:uid('col'),
      name:uniqueColName(ent.name||'collection',collections),
      x:0,y:0,
      fields:addId(mapEntityFields(ent,false)),
      sources:erSource(ent.id,ent.name)
    }
    collections.push(col)
    colByEntity.set(ent.id,col)
  }

  // Resolve effective collection for an entity (walking ISA parent chain if discriminator-folded).
  function effectiveCol(entityId:string):Collection|undefined{
    const seen=new Set<string>()
    let curr:string|undefined=entityId
    while(curr&&!seen.has(curr)){
      seen.add(curr)
      if(colByEntity.has(curr))return colByEntity.get(curr)
      curr=isaParentOf.get(curr)?.parentId
    }
    return undefined
  }

  // 2. Apply ISA hierarchies.
  for(const isa of isas){
    if(!isa.parentId)continue
    const parentCol=effectiveCol(isa.parentId)
    const children=(isa.childIds||[]).map(id=>entById.get(id)).filter((e):e is ErEntity=>!!e)
    if(!parentCol||!children.length)continue
    if(opts.isaStrategy==='discriminator'){
      const overlapping=isa.exclusivity==='o'
      const discName=uniqueFieldName(overlapping?'_types':'_type',parentCol.fields)
      const discField:Field=overlapping
        ?{id:uid('fld'),name:discName,type:'array',itemType:'string',required:isa.totality!=='p',unique:false,key:false,ref:'',enumValues:children.map(c=>c.name)}
        :{id:uid('fld'),name:discName,type:'string',required:isa.totality!=='p',unique:false,key:false,ref:'',enumValues:children.map(c=>c.name)}
      parentCol.fields.push(discField)
      for(const child of children){
        colByEntity.set(child.id,parentCol)
        for(const f of mapEntityFields(child,false)){
          f.name=uniqueFieldName(f.name,parentCol.fields)
          f.required=false
          f.nullable=true
          parentCol.fields.push(f)
        }
      }
      notes.push('ISA "'+(entById.get(isa.parentId)?.name||'?')+'" mapped using discriminator field "'+discName+'" ('+children.map(c=>c.name).join(', ')+').')
    }else{
      for(const child of children){
        const childCol=colByEntity.get(child.id)
        if(!childCol)continue
        childCol.fields.push({
          id:uid('fld'),
          name:uniqueFieldName(lowerFirst(parentCol.name)+'Ref',childCol.fields),
          type:'ref',ref:parentCol.id,required:true,unique:true,key:false,
          sources:erSource(isa.id,isa.name||'ISA')
        })
      }
      notes.push('ISA "'+(entById.get(isa.parentId)?.name||'?')+'" mapped as separate collections referencing '+parentCol.name+'.')
    }
  }

  // 3. Apply weak entities (embed in owner or add owner ref).
  function weakDepth(id:string,seen=new Set<string>()):number{
    if(seen.has(id)||!weakOwner.has(id))return 0
    seen.add(id)
    return 1+weakDepth(weakOwner.get(id)!.ownerId,seen)
  }
  const weakIds=[...weakOwner.keys()].sort((a,b)=>weakDepth(b)-weakDepth(a))
  const embeddedWeakFields=new Map<string,Field>()
  for(const wid of weakIds){
    const ent=entById.get(wid),info=weakOwner.get(wid)
    if(!ent||!info)continue
    const relAttrs=(info.rel.attributes||[]).map(a=>mapAttr(a,true,false)).filter((x):x is Field=>!!x)
    if(embeddedWeakEntities.has(wid)){
      const children=[...mapEntityFields(ent,true),...relAttrs]
      // Attach any already-embedded nested weak entities owned by this weak entity.
      for(const [subId,subInfo] of weakOwner){
        if(subInfo.ownerId===wid&&embeddedWeakFields.has(subId)){
          children.push(embeddedWeakFields.get(subId)!)
        }
      }
      const single=info.ownerMax==='1'
      const embedded:Field={
        id:uid('fld'),
        name:lowerFirst(ent.name||'item'),
        type:single?'object':'array',
        ...(single?{}:{itemType:'object'}),
        required:false,unique:false,key:false,ref:'',
        children,
        sources:erSource(ent.id,ent.name)
      }
      const ownerCol=effectiveCol(info.ownerId)
      if(ownerCol){
        embedded.name=uniqueFieldName(embedded.name,ownerCol.fields)
        ownerCol.fields.push(embedded)
        notes.push('Weak entity "'+ent.name+'" embedded inside "'+ownerCol.name+'.'+embedded.name+'".')
      }else{
        embeddedWeakFields.set(wid,embedded)
      }
    }else{
      const weakCol=colByEntity.get(wid),ownerCol=effectiveCol(info.ownerId)
      if(weakCol&&ownerCol){
        weakCol.fields.push({
          id:uid('fld'),
          name:uniqueFieldName(lowerFirst(ownerCol.name)+'Ref',weakCol.fields),
          type:'ref',ref:ownerCol.id,required:true,unique:false,key:false,
          sources:erSource(info.rel.id,info.rel.name)
        })
        for(const ra of relAttrs){
          ra.name=uniqueFieldName(ra.name,weakCol.fields)
          weakCol.fields.push(ra)
        }
        notes.push('Weak entity "'+ent.name+'" kept as collection referencing "'+ownerCol.name+'".')
      }
    }
  }

  // 4. Map non-identifying relationships.
  for(const rel of relationships){
    if(identifyingRels.has(rel.id))continue
    const parts=rel.participants.map(p=>({p,ent:entById.get(p.entityId),col:effectiveCol(p.entityId)})).filter(x=>x.ent&&x.col)
    if(!parts.length)continue
    const relAttrs=(rel.attributes||[]).map(a=>mapAttr(a,false,false)).filter((x):x is Field=>!!x)

    // Unary (1 participant)
    if(parts.length===1){
      const a=parts[0]
      const isMany=a.p.max!=='1'
      const fname=uniqueFieldName((a.p.role?.trim()?lowerFirst(a.p.role.trim()):lowerFirst(rel.name||a.col!.name))+'Ref',a.col!.fields)
      a.col!.fields.push(isMany
        ?{id:uid('fld'),name:fname,type:'array',itemType:'ref',ref:a.col!.id,required:(a.p.min??0)>=1,unique:false,key:false,sources:erSource(rel.id,rel.name)}
        :{id:uid('fld'),name:fname,type:'ref',ref:a.col!.id,required:(a.p.min??0)>=1,unique:false,key:false,sources:erSource(rel.id,rel.name)})
      continue
    }

    // Binary relationships
    if(parts.length===2){
      const [A,B]=parts
      const aOne=A.p.max==='1',bOne=B.p.max==='1'
      const isSelf=A.col!.id===B.col!.id

      // 1:1
      if(aOne&&bOne){
        const holder=(A.p.min??0)>=(B.p.min??0)?A:B
        const other=holder===A?B:A
        if(opts.oneToOneStrategy==='embed'&&!isSelf&&(relCount.get(other.ent!.id)||0)<=1&&collections.includes(other.col!)){
          const childFields=cloneFieldsForEmbed(other.col!.fields.filter(f=>f.name!=='_id'),uid,[])
          for(const ra of relAttrs)childFields.push({...ra,id:uid('chd')})
          holder.col!.fields.push({
            id:uid('fld'),
            name:uniqueFieldName(lowerFirst(other.p.role?.trim()||other.col!.name),holder.col!.fields),
            type:'object',required:(holder.p.min??0)>=1,unique:false,key:false,ref:'',
            children:childFields,
            sources:erSource(other.ent!.id,other.ent!.name)
          })
          const idx=collections.indexOf(other.col!)
          if(idx>=0)collections.splice(idx,1)
          notes.push('1:1 "'+rel.name+'": embedded "'+other.col!.name+'" into "'+holder.col!.name+'".')
        }else{
          if(opts.oneToOneStrategy==='embed'&&!isSelf){
            notes.push('1:1 "'+rel.name+'": kept "'+other.col!.name+'" as collection (referenced elsewhere) and added unique reference.')
          }
          holder.col!.fields.push({
            id:uid('fld'),
            name:uniqueFieldName(lowerFirst(other.p.role?.trim()||other.col!.name)+'Ref',holder.col!.fields),
            type:'ref',ref:other.col!.id,required:(holder.p.min??0)>=1,unique:true,key:false,
            sources:erSource(rel.id,rel.name)
          })
          for(const ra of relAttrs){
            ra.name=uniqueFieldName(ra.name,holder.col!.fields)
            holder.col!.fields.push(ra)
          }
        }
        continue
      }

      // 1:N (child has max==='1', parent has max!=='1')
      if(aOne!==bOne){
        const childSide=aOne?A:B
        const parentSide=aOne?B:A
        if(opts.oneToManyStrategy==='embed'&&!isSelf&&(relCount.get(childSide.ent!.id)||0)<=1&&collections.includes(childSide.col!)){
          const embeddedKids=cloneFieldsForEmbed(childSide.col!.fields.filter(f=>f.name!=='_id'),uid,[])
          for(const ra of relAttrs)embeddedKids.push({...ra,id:uid('chd')})
          parentSide.col!.fields.push({
            id:uid('fld'),
            name:uniqueFieldName(lowerFirst(childSide.p.role?.trim()||childSide.col!.name),parentSide.col!.fields),
            type:'array',itemType:'object',required:(parentSide.p.min??0)>=1,unique:false,key:false,ref:'',
            children:embeddedKids,
            sources:erSource(childSide.ent!.id,childSide.ent!.name)
          })
          const idx=collections.indexOf(childSide.col!)
          if(idx>=0)collections.splice(idx,1)
          notes.push('1:N "'+rel.name+'": embedded "'+childSide.col!.name+'" array into "'+parentSide.col!.name+'".')
        }else if(opts.oneToManyStrategy==='ref-array'){
          const fname=uniqueFieldName(lowerFirst(childSide.p.role?.trim()||childSide.col!.name)+'Refs',parentSide.col!.fields)
          if(relAttrs.length){
            parentSide.col!.fields.push({
              id:uid('fld'),name:fname,type:'array',itemType:'object',
              required:(parentSide.p.min??0)>=1,unique:false,key:false,ref:'',
              children:[
                {id:uid('chd'),name:lowerFirst(childSide.col!.name)+'Ref',type:'ref',ref:childSide.col!.id,required:true},
                ...relAttrs.map(ra=>({...ra,id:uid('chd')}))
              ],
              sources:erSource(rel.id,rel.name)
            })
          }else{
            parentSide.col!.fields.push({
              id:uid('fld'),name:fname,type:'array',itemType:'ref',ref:childSide.col!.id,
              required:(parentSide.p.min??0)>=1,unique:false,key:false,
              sources:erSource(rel.id,rel.name)
            })
          }
          notes.push('1:N "'+rel.name+'": stored reference array on "'+parentSide.col!.name+'".')
        }else{
          if(opts.oneToManyStrategy==='embed'&&!isSelf){
            notes.push('1:N "'+rel.name+'": kept "'+childSide.col!.name+'" as collection (participates in multiple relationships) and added ref.')
          }
          childSide.col!.fields.push({
            id:uid('fld'),
            name:uniqueFieldName(lowerFirst(parentSide.p.role?.trim()||parentSide.col!.name)+'Ref',childSide.col!.fields),
            type:'ref',ref:parentSide.col!.id,required:(childSide.p.min??0)>=1,unique:false,key:false,
            sources:erSource(rel.id,rel.name)
          })
          for(const ra of relAttrs){
            ra.name=uniqueFieldName(ra.name,childSide.col!.fields)
            childSide.col!.fields.push(ra)
          }
        }
        continue
      }

      // M:N
      if(opts.manyToManyStrategy==='ref-array'){
        const fname=uniqueFieldName(lowerFirst(B.p.role?.trim()||rel.name||B.col!.name),A.col!.fields)
        if(relAttrs.length){
          A.col!.fields.push({
            id:uid('fld'),name:fname,type:'array',itemType:'object',
            required:(A.p.min??0)>=1,unique:false,key:false,ref:'',
            children:[
              {id:uid('chd'),name:lowerFirst(B.col!.name)+'Ref',type:'ref',ref:B.col!.id,required:true},
              ...relAttrs.map(ra=>({...ra,id:uid('chd')}))
            ],
            sources:erSource(rel.id,rel.name)
          })
        }else{
          A.col!.fields.push({
            id:uid('fld'),name:fname,type:'array',itemType:'ref',ref:B.col!.id,
            required:(A.p.min??0)>=1,unique:false,key:false,
            sources:erSource(rel.id,rel.name)
          })
        }
        notes.push('M:N "'+rel.name+'": mapped as reference array on "'+A.col!.name+'" pointing to "'+B.col!.name+'".')
        continue
      }
    }

    // Junction collection (M:N with strategy='collection' OR N-ary 3+ participants)
    const jFields:Field[]=[]
    parts.forEach((side,idx)=>{
      const base=side.p.role?.trim()?lowerFirst(side.p.role.trim()):lowerFirst(side.col!.name)+(parts.filter(x=>x.col!.id===side.col!.id).length>1?'_'+(idx+1):'')
      jFields.push({
        id:uid('fld'),
        name:uniqueFieldName(base+'Ref',jFields),
        type:'ref',ref:side.col!.id,required:true,unique:false,key:false,
        sources:erSource(side.ent!.id,side.ent!.name)
      })
    })
    for(const ra of relAttrs){
      ra.name=uniqueFieldName(ra.name,jFields)
      jFields.push(ra)
    }
    const jCol:Collection={
      id:uid('col'),
      name:uniqueColName(rel.name||'link',collections),
      x:0,y:0,
      fields:addId(jFields),
      sources:erSource(rel.id,rel.name)
    }
    collections.push(jCol)
    notes.push((parts.length>2?parts.length+'-ary':'M:N')+' "'+rel.name+'": created junction collection "'+jCol.name+'".')
  }

  // Arrange collections neatly on a grid.
  const perRow=Math.max(2,Math.ceil(Math.sqrt(Math.max(1,collections.length))))
  collections.forEach((c,i)=>{
    c.x=60+(i%perRow)*340
    c.y=60+Math.floor(i/perRow)*340
  })

  return {
    model:{version:1,name:(erModel.name||'Document model')+' · noER',collections} as NoerModel,
    notes,
    warnings
  }
}

/* ---------------- JSON sample inference (preserved) ---------------- */
type Inferred=Field&{id:string,children?:Inferred[]}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
export function inferDocuments(input:unknown,uid:(kind:string)=>string){
  const rows=Array.isArray(input)?input:[input]
  if(!rows.length||rows.length>1000||!rows.every(record))throw Error('1–1000 JSON objects')
  let count=0
  const lines:string[]=[]
  function type(v:unknown){
    if(v===null)return 'null'
    if(Array.isArray(v))return 'array'
    if(Number.isInteger(v))return 'integer'
    return typeof v
  }
  function infer(values:unknown[]){
    const kinds=new Set(values.map(type))
    if(kinds.has('number'))kinds.delete('integer')
    return kinds.size===1?[...kinds][0]:'mixed'
  }
  function group(objects:Record<string,unknown>[],path:string,depth:number):Inferred[]{
    if(depth>12)throw Error('≤ 12')
    const groups=new Map<string,unknown[]>()
    for(const obj of objects)for(const [name,value] of Object.entries(obj)){
      if(!name.trim()||name.length>120||['__proto__','constructor','prototype'].includes(name))throw Error('JSON key')
      if(!groups.has(name)){
        if(++count>250)throw Error('≤ 250')
        groups.set(name,[])
      }
      groups.get(name)!.push(value)
    }
    return [...groups].map(([name,values])=>{
      const kind=infer(values)
      const field:Inferred={id:uid(depth?'chd':'fld'),name,type:kind,required:false}
      const content=kind==='array'?values.flat():values
      if(kind==='array'){
        const item=infer(content)
        field.itemType=item==='array'?'mixed':item
      }
      const here=path+name+(kind==='array'?'[]':'')
      lines.push(here+' · '+(field.itemType||kind)+' · '+values.length+'/'+objects.length)
      if(kind==='object'||field.itemType==='object')field.children=group(content.filter(record),here+'.',depth+1)
      return field
    })
  }
  const fields=group(rows,'',0)
  if(!fields.length)throw Error('JSON')
  return {fields,lines}
}
