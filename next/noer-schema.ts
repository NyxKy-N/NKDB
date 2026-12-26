import {sampleCandidate,nonNegInt,finiteNumber,multiple,type SampleLimits} from './noer-sample'
export type {SampleLimits}
import {guessType} from './field-type'
export type NoerSource={tool:'er'|'translater'|'noer'|'ra',id:string,name:string,type?:string}
export type NoerIndexKind='single'|'compound'|'multikey'|'ttl'|'text'|'partial'|'hashed'|'2dsphere'|'wildcard'
export type NoerIndexOrder=1|-1|'text'|'hashed'|'2dsphere'
export type NoerIndexKey={field:string,order:NoerIndexOrder}
export type NoerIndex={
  id:string
  name?:string
  kind:NoerIndexKind
  keys:NoerIndexKey[]
  unique?:boolean
  sparse?:boolean
  expireAfterSeconds?:number
  partialFilter?:string
}
export type NoerShardKeyField={field:string,strategy:'ranged'|'hashed'}
export type NoerShardKey={fields:NoerShardKeyField[],unique?:boolean}
export type NoerVariant={id:string,value:string,label?:string,fields:Field[]}
export type Field={
  id?:string
  name:string
  type:string
  itemType?:string
  itemNullable?:boolean
  itemTypes?:string[]
  required?:boolean
  key?:boolean
  unique?:boolean
  nullable?:boolean
  children?:Field[]
  ref?:string
  sources?:NoerSource[]
  multipleOf?:number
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
export type Collection={
  id:string
  name:string
  x:number
  y:number
  fields:Field[]
  sources?:NoerSource[]
  indexes?:NoerIndex[]
  shardKey?:NoerShardKey
  additionalProperties?:boolean
  validationLevel?:'strict'|'moderate'
  validationAction?:'error'|'warn'
  discriminator?:string
  variants?:NoerVariant[]
}
export type NoerModel={version?:number,name:string,collections:Collection[]}
export type DocumentSchemaOptions={
  additionalProperties?:boolean
  discriminator?:string
  variants?:NoerVariant[]
}

type Schema=Record<string,unknown>
const json:Record<string,string>={integer:'integer',long:'integer',double:'number',decimal128:'number',date:'string',timestamp:'integer',objectId:'string',uuid:'string',binary:'string',boolean:'boolean',string:'string',number:'number',null:'null'}
const bson:Record<string,string>={integer:'int',long:'long',double:'double',decimal128:'decimal',date:'date',timestamp:'timestamp',objectId:'objectId',uuid:'binData',binary:'binData',boolean:'bool',string:'string',number:'number',null:'null'}
const numericKinds=/*#__PURE__*/new Set(['integer','long','double','decimal128','number','timestamp'])
const stringKinds=/*#__PURE__*/new Set(['string','objectId','uuid','date','binary'])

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

// References are stored identifiers, never recursively expanded target documents.
export function documentSchemaWithNotes(
  fields:Field[],
  mongo:boolean,
  targets:Map<string,string>,
  collectionName='',
  options?:DocumentSchemaOptions
){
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
    if(type==='mixed'){
      const res:Schema={}
      if(Array.isArray(f.enumValues)&&f.enumValues.length)res.enum=f.nullable&&!f.enumValues.includes(null)?[...f.enumValues,null]:f.enumValues
      return res
    }
    if(!Object.hasOwn(types,type))throw Error(type)
    const result:Schema={[key]:types[type]}
    if(!mongo){
      if(type==='objectId')result.pattern='^[a-fA-F0-9]{24}$'
      if(type==='uuid')result.format='uuid'
      if(type==='date'&&!f.format)result.anyOf=[{format:'date'},{format:'date-time'}]
      else if(type==='date')result.format=f.format
      if(type==='binary')result.contentEncoding='base64'
    }
    if(numericKinds.has(type)){
      if(f.multipleOf!==undefined){
        if(!finiteNumber(f.multipleOf)||f.multipleOf<=0)throw Error(childPath+' · multipleOf > 0')
        result.multipleOf=f.multipleOf
      }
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
        withNull(value,array?f.itemNullable:f.nullable)
      }else{
        value=scalar(kind,array?{...f,nullable:f.itemNullable}:f,childPath)
        if(array&&kind==='mixed'&&f.itemTypes?.length){
          const choices=f.itemTypes.map(type=>{
            if(type==='object'||type==='array')return {[key]:type}
            if(!Object.hasOwn(types,type))throw Error(childPath)
            return {[key]:types[type]}
          })
          if(f.itemNullable)choices.push({[key]:'null'})
          value.anyOf=choices
        }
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

  const disc=options?.discriminator?.trim()||''
  const variants=(options?.variants||[]).filter(v=>v&&typeof v.value==='string'&&v.value.length>0)
  const hasPoly=!!disc&&variants.length>0
  const rootAdditional=hasPoly&&options?.additionalProperties===false?undefined:options?.additionalProperties
  const schema=object(fields,0,'$',rootAdditional)

  if(hasPoly){
    const allVariantNames=new Set<string>()
    for(const v of variants)for(const vf of v.fields||[])if(vf.name.trim())allVariantNames.add(vf.name)
    const baseDisc=fields.find(f=>f.name===disc)
    const variantOnlyNames=new Set<string>()
    for(const v of variants){
      for(const vf of v.fields||[]){
        const baseMatch=fields.find(bf=>bf.name===vf.name)
        // Exclude subtype-only fields from sibling branches, but keep real shared base fields
        if(!baseMatch||(!baseMatch.required&&baseMatch.nullable))variantOnlyNames.add(vf.name)
      }
    }
    const oneOf:Schema[]=variants.map(v=>{
      const ownNames=new Set((v.fields||[]).map(vf=>vf.name))
      const discField:Field={
        name:disc,type:'string',required:true,enumValues:[v.value],
        ...(baseDisc?.description?{description:baseDisc.description}:{})
      }
      let branchFields:Field[]
      if(options?.additionalProperties===false){
        const sharedBase=fields.filter(bf=>bf.name!==disc&&!ownNames.has(bf.name)&&!variantOnlyNames.has(bf.name))
        branchFields=[...sharedBase,discField,...(v.fields||[]).filter(vf=>vf.name!==disc)]
      }else{
        branchFields=[discField,...(v.fields||[]).filter(vf=>vf.name!==disc)]
      }
      const branch=object(branchFields,0,'$',options?.additionalProperties===false?false:undefined)
      if(v.label&&v.label.trim())branch.title=v.label.trim()
      return branch
    })
    if(baseDisc&&!baseDisc.required){
      // Partial ISA: permit parent-only documents when discriminator is absent
      const parentFields=fields.filter(bf=>bf.name!==disc&&!variantOnlyNames.has(bf.name))
      const parentBranch=object(parentFields,0,'$',options?.additionalProperties===false?false:undefined)
      parentBranch.not={required:[disc]}
      oneOf.push(parentBranch)
    }
    schema.oneOf=oneOf
    if(options?.additionalProperties===false){
      notes.push((collectionName||'collection')+' · additionalProperties: false applied inside each polymorphic oneOf branch so variant fields validate cleanly')
    }
  }

  return {
    schema:mongo?{$jsonSchema:schema}:{$schema:'https://json-schema.org/draft/2020-12/schema',...schema},
    notes
  }
}

export function collectionSchemaWithNotes(col:Collection,mongo:boolean,targets:Map<string,string>){
  return documentSchemaWithNotes(col.fields,mongo,targets,col.name,{
    additionalProperties:col.additionalProperties,
    discriminator:col.discriminator,
    variants:col.variants
  })
}

export function documentSchema(fields:Field[],mongo:boolean,targets:Map<string,string>,options?:DocumentSchemaOptions){
  return documentSchemaWithNotes(fields,mongo,targets,'',options).schema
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

/* ---------------- Extended Reference Pattern ---------------- */
let extSeq=0
const defaultUid=(kind:string)=>kind+'_'+(++extSeq).toString(36)

export type ExtendedEmbedResult=
  |{ok:false,error:string}
  |{
    ok:true
    model:NoerModel
    collections:Collection[]
    snapshotFieldName:string
    snapshotPath:string
    refPath:string
    copiedFields:string[]
    targetCollection:string
    warnings:string[]
    summary:string
  }

function locateFieldByPathOrId(
  items:Field[],
  query:string,
  dotPrefix='',
  bracketPrefix='',
  depth=0
):{parentList:Field[],index:number,field:Field,dotPath:string,bracketPath:string,depth:number}|null{
  if(depth>32)return null
  for(let i=0;i<items.length;i++){
    const f=items[i]
    const dotPath=dotPrefix?dotPrefix+'.'+f.name:f.name
    const bracketPath=bracketPrefix?bracketPrefix+'.'+f.name:f.name
    if(f.id===query||dotPath===query||bracketPath===query){
      return {parentList:items,index:i,field:f,dotPath,bracketPath,depth}
    }
    if(f.children?.length){
      const nextBracket=bracketPath+(f.type==='array'?'[]':'')
      const hit=locateFieldByPathOrId(f.children,query,dotPath,nextBracket,depth+1)
      if(hit)return hit
    }
  }
  return null
}

export function convertRefToExtendedEmbed(
  model:NoerModel,
  sourceColId:string,
  fieldPath:string,
  pickedFieldIds:string[],
  uid:(kind:string)=>string=defaultUid
):ExtendedEmbedResult{
  const nextModel:NoerModel=structuredClone(model)
  const col=nextModel.collections.find(c=>c.id===sourceColId)
  if(!col)return {ok:false,error:'Source collection not found'}
  const located=locateFieldByPathOrId(col.fields,fieldPath)
  if(!located)return {ok:false,error:'Reference field not found'}
  const {parentList,index,field,dotPath,depth}=located
  const isArray=field.type==='array'&&field.itemType==='ref'
  if(field.type!=='ref'&&!isArray)return {ok:false,error:'Selected field is not a reference'}
  if(!field.ref)return {ok:false,error:'Reference field has no target collection'}
  const target=nextModel.collections.find(c=>c.id===field.ref)
  if(!target)return {ok:false,error:'Referenced target collection no longer exists'}
  const pickedSet=new Set((pickedFieldIds||[]).filter(Boolean))
  if(!pickedSet.size)return {ok:false,error:'Select at least one target field for the snapshot'}
  const selected=target.fields.filter(f=>(f.id&&pickedSet.has(f.id))||pickedSet.has(f.name))
  if(!selected.length)return {ok:false,error:'None of the selected target fields exist in "'+target.name+'"'}
  if(depth+1+maxSubtreeDepth(selected)>32){
    return {ok:false,error:'Snapshot embedding exceeds maximum nesting depth (32)'}
  }

  const droppedUnique:string[]=[]
  const cloned=cloneFieldsForEmbed(selected,uid,droppedUnique)
  const snapshotName=uniqueFieldName(field.name+'_snapshot',parentList)
  const snapshotField:Field=isArray
    ?{
      id:uid(depth?'chd':'fld'),
      name:snapshotName,
      type:'array',
      itemType:'object',
      required:false,
      unique:false,
      key:false,
      ref:'',
      ...(field.maxItems!==undefined?{maxItems:field.maxItems}:{}),
      description:'Extended reference snapshot array from '+target.name,
      children:cloned
    }
    :{
      id:uid(depth?'chd':'fld'),
      name:snapshotName,
      type:'object',
      required:false,
      unique:false,
      key:false,
      ref:'',
      description:'Extended reference snapshot from '+target.name,
      children:cloned
    }

  // Keep original ref field intact and insert snapshot sibling directly after it.
  parentList.splice(index+1,0,snapshotField)

  const prefix=dotPath.includes('.')?dotPath.slice(0,dotPath.lastIndexOf('.')+1):''
  const snapshotPath=prefix+snapshotName+(isArray?'[]':'')
  const refPath=dotPath+(isArray?'[]':'')
  const copiedFields=cloned.map(f=>f.name)
  const warnings:string[]=[
    'Write synchronization required: updates to '+copiedFields.map(n=>target.name+'.'+n).join(', ')+' must be propagated to '+col.name+'.'+snapshotPath+'.'
  ]
  if(droppedUnique.length){
    warnings.push('Unique flags removed on embedded snapshot fields: '+droppedUnique.join(', '))
  }
  if(isArray&&field.maxItems===undefined){
    warnings.push('Snapshot array "'+snapshotName+'" has no maxItems bound; consider bounding it to avoid 16MB document growth.')
  }
  return {
    ok:true,
    model:nextModel,
    collections:nextModel.collections,
    snapshotFieldName:snapshotName,
    snapshotPath,
    refPath,
    copiedFields,
    targetCollection:target.name,
    warnings,
    summary:'Keep '+col.name+'.'+refPath+' (ref → '+target.name+') + add '+col.name+'.'+snapshotPath+' { '+copiedFields.join(', ')+' }'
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
    const inferred=guessType(attrName)
    return inferred.startsWith('VARCHAR')?{type:'string'}:mapErType(attrName,inferred)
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

  // Count non-identifying relationship participations per entity (used to avoid embedding shared entities).
  const relCount=new Map<string,number>()
  for(const rel of relationships){
    if(identifyingRels.has(rel.id))continue
    for(const p of rel.participants)relCount.set(p.entityId,(relCount.get(p.entityId)||0)+1)
  }
  const isaParents=new Set<string>()
  for(const {parentId} of isaParentOf.values())isaParents.add(parentId)

  // Decide which entities become standalone collections vs folded into ISA parent or embedded.
  const foldedIsaChildren=new Set<string>()
  const embeddedWeakEntities=new Set<string>()
  for(const [cid] of isaParentOf){
    if(opts.isaStrategy==='discriminator')foldedIsaChildren.add(cid)
  }
  for(const [wid,info] of weakOwner){
    if(opts.weakStrategy==='embed'&&!foldedIsaChildren.has(wid)&&!isaParentOf.has(wid)&&!isaParents.has(wid)&&(relCount.get(wid)||0)===0){
      // Avoid embedding if weak entity participates in other non-identifying relationships, ISA, or cycle exists.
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
  const protectedIds=new Set<string>()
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
      const attachPolymorphic=!overlapping&&!parentCol.discriminator
      if(attachPolymorphic){
        parentCol.discriminator=discName
        parentCol.variants=parentCol.variants||[]
      }
      for(const child of children){
        colByEntity.set(child.id,parentCol)
        const variantFields:Field[]=[]
        for(const f of mapEntityFields(child,false)){
          f.name=uniqueFieldName(f.name,parentCol.fields)
          if(attachPolymorphic)variantFields.push(structuredClone(f))
          f.required=false
          f.nullable=true
          parentCol.fields.push(f)
        }
        if(attachPolymorphic){
          parentCol.variants!.push({
            id:uid('var'),
            value:child.name,
            label:child.name,
            fields:variantFields
          })
        }
      }
      notes.push('ISA "'+(entById.get(isa.parentId)?.name||'?')+'" mapped using discriminator field "'+discName+'" ('+children.map(c=>c.name).join(', ')+')'+(overlapping?'.':' with polymorphic oneOf variants.'))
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
        protectedIds.add(parentCol.id)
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
        protectedIds.add(ownerCol.id)
        for(const ra of relAttrs){
          ra.name=uniqueFieldName(ra.name,weakCol.fields)
          weakCol.fields.push(ra)
        }
        notes.push('Weak entity "'+ent.name+'" kept as collection referencing "'+ownerCol.name+'".')
      }
    }
  }

  // Track effective-collection participations and live incoming refs so Step 4 never deletes a referenced collection.
  const colRelCount=new Map<string,number>()
  for(const rel of relationships){
    if(identifyingRels.has(rel.id))continue
    for(const p of rel.participants){
      const c=effectiveCol(p.entityId)
      if(c)colRelCount.set(c.id,(colRelCount.get(c.id)||0)+1)
    }
  }
  function hasAnyRefTo(targetId:string):boolean{
    for(const c of collections){
      let found=false
      walkFields(c.fields,f=>{
        if((f.type==='ref'||(f.type==='array'&&f.itemType==='ref'))&&f.ref===targetId)found=true
      })
      if(found)return true
    }
    return false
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
      protectedIds.add(a.col!.id)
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
        const otherReferenced=protectedIds.has(other.col!.id)||hasAnyRefTo(other.col!.id)
        const otherShared=(colRelCount.get(other.col!.id)||0)>1
        if(opts.oneToOneStrategy==='embed'&&!isSelf&&!otherReferenced&&!otherShared&&collections.includes(other.col!)){
          const childFields=cloneFieldsForEmbed(other.col!.fields.filter(f=>f.name!=='_id'),uid,[])
          for(const ra of relAttrs)childFields.push({...ra,id:uid('chd')})
          holder.col!.fields.push({
            id:uid('fld'),
            name:uniqueFieldName(lowerFirst(other.p.role?.trim()||other.col!.name),holder.col!.fields),
            type:'object',required:(holder.p.min??0)>=1,unique:false,key:false,ref:'',
            children:childFields,
            sources:erSource(other.ent!.id,other.ent!.name)
          })
          if(!hasAnyRefTo(other.col!.id)){
            const idx=collections.indexOf(other.col!)
            if(idx>=0)collections.splice(idx,1)
            notes.push('1:1 "'+rel.name+'": embedded "'+other.col!.name+'" into "'+holder.col!.name+'".')
          }else{
            notes.push('1:1 "'+rel.name+'": copied "'+other.col!.name+'" fields into "'+holder.col!.name+'" while keeping referenced collection "'+other.col!.name+'" intact.')
          }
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
          protectedIds.add(other.col!.id)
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
        const childReferenced=protectedIds.has(childSide.col!.id)||hasAnyRefTo(childSide.col!.id)
        const childShared=(colRelCount.get(childSide.col!.id)||0)>1
        if(opts.oneToManyStrategy==='embed'&&!isSelf&&!childReferenced&&!childShared&&collections.includes(childSide.col!)){
          const embeddedKids=cloneFieldsForEmbed(childSide.col!.fields.filter(f=>f.name!=='_id'),uid,[])
          for(const ra of relAttrs)embeddedKids.push({...ra,id:uid('chd')})
          parentSide.col!.fields.push({
            id:uid('fld'),
            name:uniqueFieldName(lowerFirst(childSide.p.role?.trim()||childSide.col!.name),parentSide.col!.fields),
            type:'array',itemType:'object',required:(parentSide.p.min??0)>=1,unique:false,key:false,ref:'',
            children:embeddedKids,
            sources:erSource(childSide.ent!.id,childSide.ent!.name)
          })
          if(!hasAnyRefTo(childSide.col!.id)){
            const idx=collections.indexOf(childSide.col!)
            if(idx>=0)collections.splice(idx,1)
            notes.push('1:N "'+rel.name+'": embedded "'+childSide.col!.name+'" array into "'+parentSide.col!.name+'".')
          }else{
            notes.push('1:N "'+rel.name+'": copied "'+childSide.col!.name+'" fields into "'+parentSide.col!.name+'" array while keeping referenced collection "'+childSide.col!.name+'" intact.')
          }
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
          protectedIds.add(childSide.col!.id)
          notes.push('1:N "'+rel.name+'": stored reference array on "'+parentSide.col!.name+'".')
        }else{
          if(opts.oneToManyStrategy==='embed'&&!isSelf){
            notes.push('1:N "'+rel.name+'": kept "'+childSide.col!.name+'" as collection ('+(childReferenced?'referenced elsewhere':'participates in multiple relationships')+') and added ref.')
          }
          childSide.col!.fields.push({
            id:uid('fld'),
            name:uniqueFieldName(lowerFirst(parentSide.p.role?.trim()||parentSide.col!.name)+'Ref',childSide.col!.fields),
            type:'ref',ref:parentSide.col!.id,required:(childSide.p.min??0)>=1,unique:false,key:false,
            sources:erSource(rel.id,rel.name)
          })
          protectedIds.add(parentSide.col!.id)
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
        protectedIds.add(B.col!.id)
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
      protectedIds.add(side.col!.id)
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

/* ---------------- Semantic format helpers (ReDoS-safe) ---------------- */
const RE_OBJECT_ID=/^[a-fA-F0-9]{24}$/
const RE_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RE_EMAIL=/^[^\s@]+@[^\s@.]+\.[^\s@]{2,}$/
const RE_BASE64=/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

function validCalendarDate(y:number,m:number,d:number):boolean{
  if(m<1||m>12||d<1||d>31)return false
  const dt=new Date(Date.UTC(y,m-1,d))
  return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d
}
function isIsoDate(s:string):boolean{
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  return !!m&&validCalendarDate(+m[1],+m[2],+m[3])
}
function isIsoDateTime(s:string):boolean{
  const m=/^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/.exec(s)
  if(!m||!validCalendarDate(+m[1],+m[2],+m[3]))return false
  const hh=+m[4],mm=+m[5],ss=+m[6]
  if(hh>23||mm>59||ss>60)return false
  if(m[7]&&(+m[8]>23||+m[9]>59))return false
  return true
}
function isValidEmail(s:string):boolean{
  if(!s||s.length>254)return false
  const at=s.indexOf('@')
  if(at<=0||at!==s.lastIndexOf('@'))return false
  const local=s.slice(0,at),domain=s.slice(at+1)
  if(local.length>64||domain.length>253||domain.startsWith('.')||domain.endsWith('.')||domain.includes('..'))return false
  return RE_EMAIL.test(s)
}
function isValidUri(s:string,strictWeb=false):boolean{
  if(!s||/\s/.test(s))return false
  if(strictWeb&&!/^(?:https?|ftp|wss?):\/\/\S+$/i.test(s))return false
  try{
    const u=new URL(s)
    return /^[a-zA-Z][a-zA-Z0-9+.-]*:$/.test(u.protocol)
  }catch{return false}
}
function isValidIpv4(s:string):boolean{
  const parts=s.split('.')
  return parts.length===4&&parts.every(p=>/^(?:0|[1-9]\d{0,2})$/.test(p)&&Number(p)<=255)
}
function isValidIpv6(s:string):boolean{
  if(!s||s.length>45)return false
  const dbl=s.split('::')
  if(dbl.length>2)return false
  const countGroups=(part:string,allowV4:boolean):number=>{
    if(!part)return 0
    const segs=part.split(':')
    let count=0
    for(let i=0;i<segs.length;i++){
      const seg=segs[i]
      if(allowV4&&i===segs.length-1&&seg.includes('.')){
        if(!isValidIpv4(seg))return -1
        count+=2
      }else{
        if(!/^[0-9a-fA-F]{1,4}$/.test(seg))return -1
        count+=1
      }
    }
    return count
  }
  const left=countGroups(dbl[0],dbl.length===1)
  if(left<0)return false
  if(dbl.length===1)return left===8
  const right=countGroups(dbl[1],true)
  return right>=0&&left+right<8
}
function isValidHostname(s:string):boolean{
  if(!s||s.length>253||s.endsWith('.'))return false
  return s.split('.').every(l=>l.length>=1&&l.length<=63&&/^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(l))
}
function checkFormat(fmt:string,val:string):boolean{
  switch(fmt){
    case 'email':return isValidEmail(val)
    case 'uri':return isValidUri(val,false)
    case 'uuid':return RE_UUID.test(val)
    case 'date':return isIsoDate(val)
    case 'date-time':return isIsoDateTime(val)
    case 'ipv4':return isValidIpv4(val)
    case 'ipv6':return isValidIpv6(val)
    case 'hostname':return isValidHostname(val)
    default:return true
  }
}

/* ---------------- Dot-Path Inspection & Physical Diagnostics ---------------- */
export type DotPathEntry={
  path:string
  field:Field
  effectiveType:string
  isArray:boolean
  arrayAncestors:string[]
  depth:number
  fromVariant?:string
}

export function collectDotPaths(col:Collection):DotPathEntry[]{
  const out:DotPathEntry[]=[]
  const seen=new Set<string>()
  function visit(items:Field[],prefix:string,arrAnc:string[],depth:number,fromVariant?:string){
    if(depth>32)return
    for(const f of items){
      const name=(f.name||'').trim()
      if(!name)continue
      const path=prefix?prefix+'.'+name:name
      const isArray=f.type==='array'
      const effectiveType=isArray?(f.itemType||'mixed'):f.type
      const nextArr=isArray?[...arrAnc,path]:arrAnc
      if(!seen.has(path)){
        seen.add(path)
        out.push({path,field:f,effectiveType,isArray,arrayAncestors:nextArr,depth,fromVariant})
      }
      if(f.children?.length&&(f.type==='object'||(isArray&&f.itemType==='object'))){
        visit(f.children,path,nextArr,depth+1,fromVariant)
      }
    }
  }
  visit(col.fields||[],'',[],1)
  for(const v of col.variants||[]){
    visit(v.fields||[],'',[],1,v.value)
  }
  return out
}

function utf8Bytes(s:string):number{
  let bytes=0
  for(let i=0;i<s.length;i++){
    const code=s.charCodeAt(i)
    if(code<0x80)bytes+=1
    else if(code<0x800)bytes+=2
    else if(code>=0xd800&&code<=0xdbff){bytes+=4;i++}
    else bytes+=3
  }
  return bytes
}

export type BsonEstimate={
  typicalBytes:number
  maxBytes:number
  unboundedPaths:string[]
  risk:'low'|'medium'|'high'
  notes:string[]
}

const BSON_LIMIT=16*1024*1024
const BSON_WARN=8*1024*1024

export function estimateBsonSize(col:Collection):BsonEstimate{
  const unboundedPaths:string[]=[]
  const notes:string[]=[]

  function scalarBytes(type:string,f:Field):{typ:number,max:number}{
    switch(type){
      case 'null':return {typ:0,max:0}
      case 'boolean':return {typ:1,max:1}
      case 'integer':return {typ:4,max:4}
      case 'long':
      case 'double':
      case 'number':
      case 'date':
      case 'timestamp':return {typ:8,max:8}
      case 'objectId':
      case 'ref':return {typ:12,max:12}
      case 'decimal128':return {typ:16,max:16}
      case 'uuid':return {typ:21,max:21}
      case 'binary':{
        const maxLen=nonNegInt(f.maxLength)?f.maxLength:65536
        const typLen=Math.min(1024,maxLen)
        return {typ:5+typLen,max:5+maxLen}
      }
      case 'string':{
        if(Array.isArray(f.enumValues)&&f.enumValues.length){
          const lens=f.enumValues.filter(v=>v!==null).map(v=>utf8Bytes(String(v)))
          const avg=lens.length?Math.round(lens.reduce((a,b)=>a+b,0)/lens.length):12
          const mx=lens.length?Math.max(...lens):12
          return {typ:5+avg,max:5+mx}
        }
        const fmtDefault=f.format==='email'?28:f.format==='uri'?64:f.format==='uuid'?36:f.format==='date'?10:f.format==='date-time'?24:f.format==='ipv4'?15:f.format==='ipv6'?39:32
        const exLen=typeof f.example==='string'?utf8Bytes(f.example):fmtDefault
        const minL=nonNegInt(f.minLength)?f.minLength:0
        const maxL=nonNegInt(f.maxLength)?f.maxLength:undefined
        const typLen=maxL!==undefined?Math.min(maxL,Math.max(minL,exLen)):Math.max(minL,exLen)
        const maxLen=maxL!==undefined?4*maxL:Math.max(minL*4,exLen,256)
        return {typ:5+typLen,max:5+maxLen}
      }
      case 'mixed':return {typ:64,max:1024}
      default:return {typ:32,max:256}
    }
  }

  function docBytes(items:Field[],prefix:string,depth:number):{typ:number,max:number}{
    if(depth>32)return {typ:5,max:5}
    let typ=5,max=5
    for(const f of items){
      const name=f.name||'field'
      const path=prefix?prefix+'.'+name:name
      const keyOverhead=1+utf8Bytes(name)+1
      if(f.type==='object'){
        const sub=docBytes(f.children||[],path,depth+1)
        typ+=keyOverhead+sub.typ
        max+=keyOverhead+sub.max
      }else if(f.type==='array'){
        const itemKind=f.itemType||'mixed'
        const itemSz=itemKind==='object'
          ?docBytes(f.children||[],path,depth+1)
          :scalarBytes(itemKind,f)
        const minI=nonNegInt(f.minItems)?f.minItems:0
        const maxI=nonNegInt(f.maxItems)?f.maxItems:undefined
        const typCount=maxI!==undefined
          ?Math.min(maxI,Math.max(minI,Math.min(5,Math.ceil((minI+maxI)/2)||1)))
          :Math.max(minI,5)
        let maxCount:number
        if(maxI!==undefined){
          maxCount=maxI
        }else{
          unboundedPaths.push(path)
          notes.push(path+' is an unbounded array<'+itemKind+'> without maxItems; unchecked growth risks the 16MB BSON limit')
          maxCount=Math.max(minI,itemKind==='object'||itemKind==='ref'?1000:100)
        }
        // BSON array overhead: 5B envelope + ~4B per element index key
        typ+=keyOverhead+5+typCount*(4+itemSz.typ)
        max+=keyOverhead+5+maxCount*(2+String(Math.max(0,maxCount-1)).length+itemSz.max)
      }else{
        const s=scalarBytes(f.type,f)
        typ+=keyOverhead+s.typ
        max+=keyOverhead+s.max
      }
    }
    return {typ,max}
  }

  const base=docBytes(col.fields||[],'',0)
  let typicalBytes=base.typ
  let maxBytes=base.max

  if(col.variants?.length){
    const baseNames=new Set((col.fields||[]).map(f=>f.name))
    let bestVarTyp=0,bestVarMax=0
    for(const v of col.variants){
      const extra=(v.fields||[]).filter(f=>!baseNames.has(f.name))
      if(!extra.length)continue
      const sub=docBytes(extra,'',0)
      bestVarTyp=Math.max(bestVarTyp,sub.typ-5)
      bestVarMax=Math.max(bestVarMax,sub.max-5)
    }
    typicalBytes+=bestVarTyp
    maxBytes+=bestVarMax
  }

  if(maxBytes>=BSON_LIMIT){
    notes.unshift('Estimated maximum BSON document size exceeds MongoDB 16MB limit ('+(maxBytes/(1024*1024)).toFixed(2)+' MB)')
  }else if(maxBytes>=BSON_WARN){
    notes.unshift('Estimated maximum BSON document size exceeds 8MB warning threshold ('+(maxBytes/(1024*1024)).toFixed(2)+' MB)')
  }

  const risk:'low'|'medium'|'high'=
    maxBytes>=BSON_LIMIT||typicalBytes>=BSON_WARN?'high'
    :maxBytes>=BSON_WARN||unboundedPaths.length>0?'medium'
    :'low'

  return {typicalBytes,maxBytes,unboundedPaths,risk,notes}
}

export type CollectionDiagnostic={
  level:'err'|'warn'|'info'
  code:
    |'invalid-field-name'
    |'bson-16mb-exceeded'
    |'bson-8mb-warning'
    |'unbounded-array'
    |'nesting-depth'
    |'field-count'
    |'index-empty'
    |'index-parallel-arrays'
    |'index-ttl-invalid'
    |'index-ttl-expire-missing'
    |'index-partial-json'
    |'index-hashed-array'
    |'index-missing-field'
    |'shard-missing-field'
    |'shard-array-field'
    |'shard-monotonic'
    |'shard-low-cardinality'
    |'unindexed-ref'
  path?:string
  detail?:string
  fieldId?:string
  childId?:string
}

export function diagnoseCollection(col:Collection):CollectionDiagnostic[]{
  const out:CollectionDiagnostic[]=[]
  const dotPaths=collectDotPaths(col)
  const byPath=new Map(dotPaths.map(e=>[e.path,e]))

  // 1. Field name validity ($ prefix or '.' in name), nesting depth > 4, total field count > 100
  let maxDepth=0
  let totalFields=0
  function scanFields(items:Field[],prefix:string,depth:number,topFid?:string){
    if(depth>32)return
    for(const f of items){
      totalFields++
      if(depth>maxDepth)maxDepth=depth
      const name=f.name||''
      const path=prefix?prefix+'.'+name:name
      const fid=topFid||f.id
      const chid=topFid?f.id:undefined
      if(name.startsWith('$')||name.includes('.')){
        out.push({level:'err',code:'invalid-field-name',path,detail:name,fieldId:fid,childId:chid})
      }
      if(f.type==='array'&&(f.itemType==='object'||f.itemType==='ref')&&f.maxItems===undefined){
        out.push({level:'warn',code:'unbounded-array',path,detail:'array<'+f.itemType+'>',fieldId:fid,childId:chid})
      }
      if(f.children?.length&&(f.type==='object'||(f.type==='array'&&f.itemType==='object'))){
        scanFields(f.children,path,depth+1,fid)
      }
    }
  }
  scanFields(col.fields||[],'',1)
  for(const v of col.variants||[]){
    scanFields(v.fields||[],'',1)
  }
  if(maxDepth>4){
    out.push({level:'warn',code:'nesting-depth',detail:String(maxDepth)})
  }
  if(totalFields>100){
    out.push({level:'info',code:'field-count',detail:String(totalFields)})
  }

  // 2. 16MB / 8MB BSON estimation
  const bsonEst=estimateBsonSize(col)
  if(bsonEst.maxBytes>=BSON_LIMIT){
    out.push({level:'err',code:'bson-16mb-exceeded',detail:(bsonEst.maxBytes/(1024*1024)).toFixed(2)+' MB'})
  }else if(bsonEst.maxBytes>=BSON_WARN){
    out.push({level:'warn',code:'bson-8mb-warning',detail:(bsonEst.maxBytes/(1024*1024)).toFixed(2)+' MB'})
  }

  // 3. Index diagnostics
  const indexedPrefixes=new Set<string>()
  let hasWildcardAll=false
  const wildcardPrefixes:string[]=[]
  for(const idx of col.indexes||[]){
    const idxLabel=idx.name?.trim()||idx.keys.map(k=>k.field).join(', ')||idx.id
    if(!idx.keys?.length){
      out.push({level:'err',code:'index-empty',detail:idxLabel})
      continue
    }
    const firstField=(idx.keys[0].field||'').trim()
    if(firstField)indexedPrefixes.add(firstField)
    if(idx.kind==='wildcard'){
      for(const k of idx.keys){
        const kf=(k.field||'').trim()
        if(kf==='$**'||!kf)hasWildcardAll=true
        else if(kf.endsWith('.$**'))wildcardPrefixes.push(kf.slice(0,-4))
      }
    }

    // Parallel array multikey check
    const arrayPaths=new Set<string>()
    for(const k of idx.keys){
      const kf=(k.field||'').trim()
      if(!kf||kf==='$**'||kf.endsWith('.$**'))continue
      const entry=byPath.get(kf)
      if(!entry){
        out.push({level:'warn',code:'index-missing-field',path:kf,detail:idxLabel})
      }else{
        for(const ap of entry.arrayAncestors)arrayPaths.add(ap)
        if((idx.kind==='hashed'||k.order==='hashed')&&entry.arrayAncestors.length>0){
          out.push({level:'err',code:'index-hashed-array',path:kf,detail:idxLabel})
        }
      }
    }
    if(arrayPaths.size>=2){
      out.push({level:'err',code:'index-parallel-arrays',path:[...arrayPaths].join(', '),detail:idxLabel})
    }

    // TTL index checks
    if(idx.kind==='ttl'){
      if(idx.keys.length!==1){
        out.push({level:'err',code:'index-ttl-invalid',detail:idxLabel+' (must have exactly 1 field)'})
      }else{
        const kf=(idx.keys[0].field||'').trim()
        const entry=byPath.get(kf)
        if(kf==='_id'){
          out.push({level:'err',code:'index-ttl-invalid',path:kf,detail:idxLabel+' (_id cannot be TTL)'})
        }else if(!entry||(entry.effectiveType!=='date'&&entry.effectiveType!=='timestamp')){
          out.push({level:'err',code:'index-ttl-invalid',path:kf,detail:idxLabel+' (requires date or timestamp)'})
        }
      }
      if(idx.expireAfterSeconds===undefined){
        out.push({level:'warn',code:'index-ttl-expire-missing',detail:idxLabel})
      }else if(!Number.isSafeInteger(idx.expireAfterSeconds)||idx.expireAfterSeconds<0){
        out.push({level:'err',code:'index-ttl-invalid',detail:idxLabel+' (expireAfterSeconds must be ≥ 0)'})
      }
    }

    // Partial filter JSON check
    if(idx.kind==='partial'&&idx.partialFilter?.trim()){
      try{
        const parsed=JSON.parse(idx.partialFilter)
        if(!record(parsed))out.push({level:'err',code:'index-partial-json',detail:idxLabel})
      }catch{
        out.push({level:'err',code:'index-partial-json',detail:idxLabel})
      }
    }
  }

  // 4. Shard key diagnostics
  const sk=col.shardKey
  if(sk?.fields?.length){
    const lead=sk.fields[0]
    if(lead.field?.trim())indexedPrefixes.add(lead.field.trim())
    let allLowCard=true
    for(const sf of sk.fields){
      const fname=(sf.field||'').trim()
      const entry=byPath.get(fname)
      if(!fname||!entry){
        out.push({level:'err',code:'shard-missing-field',path:fname||'?'})
        allLowCard=false
        continue
      }
      if(entry.arrayAncestors.length>0){
        out.push({level:'err',code:'shard-array-field',path:fname})
      }
      const isLowCard=entry.effectiveType==='boolean'
        ||(Array.isArray(entry.field.enumValues)&&entry.field.enumValues.length>0&&entry.field.enumValues.length<=3)
      if(!isLowCard)allLowCard=false
    }
    const leadEntry=byPath.get((lead.field||'').trim())
    if(lead.strategy==='ranged'&&leadEntry&&(lead.field==='_id'||leadEntry.effectiveType==='objectId'||leadEntry.effectiveType==='timestamp')){
      out.push({level:'warn',code:'shard-monotonic',path:lead.field})
    }
    if(allLowCard){
      out.push({level:'warn',code:'shard-low-cardinality',path:sk.fields.map(f=>f.field).join(', ')})
    }
  }

  // 5. Unindexed ref / array<ref> fields
  function checkRefs(items:Field[],prefix:string,depth:number,topFid?:string){
    if(depth>32)return
    for(const f of items){
      const name=f.name||''
      const path=prefix?prefix+'.'+name:name
      const fid=topFid||f.id
      const chid=topFid?f.id:undefined
      const isRef=f.type==='ref'||(f.type==='array'&&f.itemType==='ref')
      if(isRef&&name.trim()){
        const covered=!!f.unique
          ||indexedPrefixes.has(path)
          ||hasWildcardAll
          ||wildcardPrefixes.some(wp=>path===wp||path.startsWith(wp+'.'))
        if(!covered){
          out.push({level:'info',code:'unindexed-ref',path,fieldId:fid,childId:chid})
        }
      }
      if(f.children?.length&&(f.type==='object'||(f.type==='array'&&f.itemType==='object'))){
        checkRefs(f.children,path,depth+1,fid)
      }
    }
  }
  checkRefs(col.fields||[],'',1)

  return out
}

/* ---------------- Live JSON Sample Validator & Mock Generator ---------------- */
export type ValidationError={path:string,message:string}
export type ValidationResult={ok:boolean,errors:ValidationError[]}

function canonicalKey(v:unknown):string{
  if(v===null||typeof v!=='object')return JSON.stringify(v)
  if(Array.isArray(v))return '['+v.map(canonicalKey).join(',')+']'
  const obj=v as Record<string,unknown>
  return '{'+Object.keys(obj).sort().map(k=>JSON.stringify(k)+':'+canonicalKey(obj[k])).join(',')+'}'
}

export function validateDocument(col:Collection,doc:unknown,targets?:Map<string,string>):ValidationResult{
  const errors:ValidationError[]=[]
  if(!record(doc)){
    return {ok:false,errors:[{path:'$',message:'Document root must be a JSON object'}]}
  }

  // Check arbitrary mixed values before recursive canonicalisation for enum/uniqueItems.
  let remaining=100000
  function bounded(value:unknown,depth:number):boolean{
    if(--remaining<0||depth>64)return false
    if(!value||typeof value!=='object')return true
    for(const key in value){
      if(Object.prototype.hasOwnProperty.call(value,key)&&!bounded((value as Record<string,unknown>)[key],depth+1))return false
    }
    return true
  }
  if(!bounded(doc,0))return {ok:false,errors:[{path:'$',message:'JSON validation limit exceeded (64 levels / 100000 values)'}]}

  function validateScalar(val:unknown,type:string,f:Field,path:string){
    if(type==='mixed'){
      if(Array.isArray(f.enumValues)&&f.enumValues.length){
        const ok=f.enumValues.some(e=>canonicalKey(e)===canonicalKey(val))
        if(!ok)errors.push({path,message:'Value must be one of: '+f.enumValues.map(e=>JSON.stringify(e)).join(', ')})
      }
      return
    }
    if(type==='ref'){
      const refKind=targets?.get(f.ref||'')||(f.ref===col.id?(col.fields.find(x=>x.name==='_id'||x.key)?.type):undefined)
      if(refKind&&refKind!=='ref'){
        validateScalar(val,refKind,{...f,type:refKind},path)
        return
      }
      const validDefault=(typeof val==='string'&&val.length>0)||(typeof val==='number'&&Number.isSafeInteger(val))
      if(!validDefault)errors.push({path,message:'Expected a reference identifier (objectId, string, or integer)'})
      return
    }
    let typeOk=true
    switch(type){
      case 'array':typeOk=Array.isArray(val);break
      case 'object':typeOk=record(val);break
      case 'string':typeOk=typeof val==='string';break
      case 'boolean':typeOk=typeof val==='boolean';break
      case 'null':typeOk=val===null;break
      case 'integer':typeOk=typeof val==='number'&&Number.isInteger(val);break
      case 'long':
      case 'timestamp':typeOk=typeof val==='number'&&Number.isSafeInteger(val);break
      case 'number':
      case 'double':
      case 'decimal128':typeOk=typeof val==='number'&&Number.isFinite(val);break
      case 'objectId':typeOk=typeof val==='string'&&RE_OBJECT_ID.test(val);break
      case 'uuid':typeOk=typeof val==='string'&&RE_UUID.test(val);break
      case 'date':typeOk=typeof val==='string'&&(isIsoDateTime(val)||isIsoDate(val));break
      case 'binary':typeOk=typeof val==='string'&&RE_BASE64.test(val);break
      default:typeOk=false
    }
    if(!typeOk){
      errors.push({path,message:'Expected type '+type+', got '+(val===null?'null':Array.isArray(val)?'array':typeof val)})
      return
    }
    if(numericKinds.has(type)&&typeof val==='number'){
      if(f.multipleOf!==undefined&&!multiple(val,f.multipleOf))errors.push({path,message:'multipleOf · '+f.multipleOf})
      if(finiteNumber(f.minimum)&&val<f.minimum)errors.push({path,message:'Value '+val+' is less than minimum '+f.minimum})
      if(finiteNumber(f.maximum)&&val>f.maximum)errors.push({path,message:'Value '+val+' exceeds maximum '+f.maximum})
      if(finiteNumber(f.exclusiveMinimum)&&val<=f.exclusiveMinimum)errors.push({path,message:'Value '+val+' must be > '+f.exclusiveMinimum})
      if(finiteNumber(f.exclusiveMaximum)&&val>=f.exclusiveMaximum)errors.push({path,message:'Value '+val+' must be < '+f.exclusiveMaximum})
    }
    if(stringKinds.has(type)&&typeof val==='string'){
      let length=0
      for(const _ of val)length++
      if(nonNegInt(f.minLength)&&length<f.minLength)errors.push({path,message:'Length '+length+' is shorter than minLength '+f.minLength})
      if(nonNegInt(f.maxLength)&&length>f.maxLength)errors.push({path,message:'Length '+length+' exceeds maxLength '+f.maxLength})
      if(f.pattern!==undefined&&f.pattern!==''){
        const check=safePattern(f.pattern)
        if(!check.ok){
          errors.push({path,message:'Unsafe/invalid schema pattern: '+check.reason})
        }else if(!new RegExp(f.pattern).test(val)){
          errors.push({path,message:'Value does not match pattern '+f.pattern})
        }
      }
      if(f.format&&f.format.trim()&&!checkFormat(f.format.trim(),val)){
        errors.push({path,message:'Value does not match format "'+f.format.trim()+'"'})
      }
    }
    if(Array.isArray(f.enumValues)&&f.enumValues.length){
      const ok=f.enumValues.some(e=>canonicalKey(e)===canonicalKey(val))
      if(!ok)errors.push({path,message:'Value must be one of: '+f.enumValues.map(e=>JSON.stringify(e)).join(', ')})
    }
  }

  function validateField(val:unknown,f:Field,path:string,depth:number){
    if(depth>32){
      errors.push({path,message:'Maximum nesting depth (32) exceeded'})
      return
    }
    if(val===null){
      if(f.nullable||f.type==='null')return
      if(f.type==='mixed')return validateScalar(val,'mixed',f,path)
      errors.push({path,message:'Value cannot be null (field is not nullable)'})
      return
    }
    if(f.type==='object'){
      if(!record(val)){
        errors.push({path,message:'Expected object, got '+(Array.isArray(val)?'array':typeof val)})
        return
      }
      validateObject(val,f.children||[],path,depth+1,f.additionalProperties)
      return
    }
    if(f.type==='array'){
      if(!Array.isArray(val)){
        errors.push({path,message:'Expected array, got '+typeof val})
        return
      }
      if(nonNegInt(f.minItems)&&val.length<f.minItems)errors.push({path,message:'Array has '+val.length+' items; minimum is '+f.minItems})
      if(nonNegInt(f.maxItems)&&val.length>f.maxItems)errors.push({path,message:'Array has '+val.length+' items; maximum is '+f.maxItems})
      if(f.uniqueItems){
        const seen=new Set<string>()
        val.forEach((item,i)=>{
          const k=canonicalKey(item)
          if(seen.has(k))errors.push({path:path+'['+i+']',message:'Duplicate item violates uniqueItems'})
          else seen.add(k)
        })
      }
      const itemKind=f.itemType||'mixed'
      val.forEach((item,i)=>{
        const itemPath=path+'['+i+']'
        if(item===null&&f.itemNullable)return
        if(itemKind==='mixed'&&f.itemTypes?.length){
          const actual=Array.isArray(item)?'array':item===null?'null':Number.isInteger(item)?'integer':typeof item
          if(!f.itemTypes.includes(actual)&&!(actual==='integer'&&f.itemTypes.includes('number'))){
            errors.push({path:itemPath,message:'Expected '+f.itemTypes.join(' | ')})
            return
          }
        }
        if(itemKind==='object'){
          if(!record(item))errors.push({path:itemPath,message:'Expected object item'})
          else validateObject(item,f.children||[],itemPath,depth+1,f.additionalProperties)
        }else if(item===null){
          if(itemKind==='mixed')validateScalar(item,'mixed',f,itemPath)
          else if(itemKind!=='null')errors.push({path:itemPath,message:'Array item cannot be null'})
        }else{
          validateScalar(item,itemKind,{...f,type:itemKind,nullable:false},itemPath)
        }
      })
      return
    }
    validateScalar(val,f.type,f,path)
  }

  function validateObject(obj:Record<string,unknown>,items:Field[],path:string,depth:number,additional?:boolean,extraAllowed?:Set<string>){
    const allowed=new Set<string>(extraAllowed||[])
    for(const f of items){
      if(!f.name.trim())continue
      allowed.add(f.name)
      const childPath=path+'.'+f.name
      if(!Object.hasOwn(obj,f.name)||obj[f.name]===undefined){
        if(f.required)errors.push({path:childPath,message:'Missing required field'})
        continue
      }
      validateField(obj[f.name],f,childPath,depth)
    }
    if(additional===false){
      for(const k of Object.keys(obj)){
        if(!allowed.has(k))errors.push({path:path+'.'+k,message:'Additional property "'+k+'" is not allowed'})
      }
    }
  }

  const disc=col.discriminator?.trim()||''
  const variants=(col.variants||[]).filter(v=>v&&typeof v.value==='string'&&v.value.length>0)
  if(disc&&variants.length){
    const baseDisc=(col.fields||[]).find(f=>f.name===disc)
    const variantOnlyNames=new Set<string>()
    for(const v of variants){
      for(const vf of v.fields||[]){
        if(!vf.name.trim())continue
        const baseMatch=(col.fields||[]).find(bf=>bf.name===vf.name)
        if(!baseMatch||(!baseMatch.required&&baseMatch.nullable))variantOnlyNames.add(vf.name)
      }
    }
    const rawDisc=doc[disc]
    const matched=typeof rawDisc==='string'?variants.find(v=>v.value===rawDisc):undefined
    if(!matched){
      if(baseDisc&&!baseDisc.required&&(rawDisc===undefined||rawDisc===null)){
        const parentFields=(col.fields||[]).filter(bf=>bf.name!==disc&&!variantOnlyNames.has(bf.name))
        validateObject(doc,parentFields,'$',0,col.additionalProperties)
      }else{
        // Validate base fields first, then report discriminator mismatch
        validateObject(doc,col.fields||[],'$',0,undefined)
        errors.push({
          path:'$.'+disc,
          message:'Discriminator "'+disc+'" must match one of: '+variants.map(v=>JSON.stringify(v.value)).join(', ')
        })
      }
    }else{
      const ownNames=new Set((matched.fields||[]).map(f=>f.name))
      // Merge shared base fields + matched variant fields (variant definition takes precedence)
      const sharedBase=(col.fields||[]).filter(bf=>!ownNames.has(bf.name)&&!variantOnlyNames.has(bf.name))
      const effectiveFields=[...sharedBase,...(matched.fields||[])]
      const extraAllowed=new Set<string>([disc])
      validateObject(doc,effectiveFields,'$',0,col.additionalProperties,extraAllowed)
    }
  }else{
    validateObject(doc,col.fields||[],'$',0,col.additionalProperties)
  }

  return {ok:errors.length===0,errors}
}

export function generateSampleDocument(col:Collection,targets?:Map<string,string>,options:SampleLimits={}):Record<string,unknown>{
  const start=performance.now()
  const doc=sampleCandidate(col,targets,options)
  const check=validateDocument(col,doc,targets)
  if(!check.ok)throw Error(check.errors[0].path+' · '+check.errors[0].message)
  options.signal?.throwIfAborted()
  if(performance.now()-start>=Math.min(options.ms??150,150))throw Error('JSON · budget')
  return doc
}

/* ---------------- JSON sample inference (preserved + semantic detection) ---------------- */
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
  function refineStringKind(values:string[]):{type:string,format?:string}{
    if(!values.length||values.some(s=>s.length===0))return {type:'string'}
    if(values.every(s=>RE_OBJECT_ID.test(s)))return {type:'objectId'}
    if(values.every(s=>RE_UUID.test(s)))return {type:'uuid',format:'uuid'}
    if(values.every(s=>isIsoDateTime(s)))return {type:'date',format:'date-time'}
    if(values.every(s=>isIsoDate(s)))return {type:'date',format:'date'}
    if(values.every(s=>isIsoDateTime(s)||isIsoDate(s)))return {type:'date'}
    if(values.every(s=>isValidEmail(s)))return {type:'string',format:'email'}
    if(values.every(s=>isValidUri(s,true)))return {type:'string',format:'uri'}
    return {type:'string'}
  }
  function infer(values:unknown[]):{type:string,format?:string,nullable?:boolean}{
    const kinds=new Set(values.map(type))
    const hasNull=kinds.has('null')
    if(hasNull&&kinds.size>1)kinds.delete('null')
    if(kinds.has('number'))kinds.delete('integer')
    const base=kinds.size===1?[...kinds][0]:'mixed'
    const nonNull=hasNull?values.filter(v=>v!==null):values
    if(base==='string'&&nonNull.length){
      return {...refineStringKind(nonNull as string[]),...(hasNull?{nullable:true}:{})}
    }
    return {type:base,...(hasNull&&base!=='null'?{nullable:true}:{})}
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
      const inferred=infer(values)
      const kind=inferred.type
      const field:Inferred={id:uid(depth?'chd':'fld'),name,type:kind,required:false,...(inferred.nullable?{nullable:true}:{}),...(inferred.format?{format:inferred.format}:{})}
      const content=kind==='array'?values.filter(Array.isArray).flat():values
      if(kind==='array'){
        const item=infer(content)
        field.itemType=item.type==='array'?'mixed':item.type
        if(item.nullable)field.itemNullable=true
        if(field.itemType==='mixed'&&content.length){
          const kinds=new Set(content.map(type))
          kinds.delete('null')
          if(kinds.has('number'))kinds.delete('integer')
          field.itemTypes=[...kinds]
        }
        if(item.format&&(field.itemType==='string'||field.itemType==='date'))field.format=item.format
      }
      const here=path+name+(kind==='array'?'[]':'')
      lines.push(here+' · '+(field.itemTypes?.join(' | ')||field.itemType||kind)+(field.itemNullable?' | null':'')+(field.format?' ('+field.format+')':'')+' · '+values.length+'/'+objects.length)
      if(kind==='object'||field.itemType==='object')field.children=group(content.filter(record),here+'.',depth+1)
      return field
    })
  }
  const fields=group(rows,'',0)
  if(!fields.length)throw Error('JSON')
  const sample:Collection={id:'sample',name:'sample',x:0,y:0,fields}
  for(const [index,row] of rows.entries()){
    const check=validateDocument(sample,row)
    if(!check.ok)throw Error('['+index+']'+check.errors[0].path)
  }
  return {fields,lines}
}
