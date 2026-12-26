import type {Collection,Field} from './noer-schema'

export function finiteNumber(v:unknown):v is number{return typeof v==='number'&&Number.isFinite(v)}
export function nonNegInt(v:unknown):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=0}

export function multiple(value:number,step:number){
  if(!Number.isFinite(step)||step<=0)return false
  const n=value/step
  return Number.isFinite(n)&&Math.abs(n-Math.round(n))<=Math.min(1e-8,Math.abs(n)*Number.EPSILON*4)
}

const sampleLimits={nodes:10000,depth:16,string:65536,items:1024,bytes:1048576,ms:150}
export type SampleLimits=Partial<typeof sampleLimits>&{signal?:AbortSignal}
export function sampleCandidate(col:Collection,targets?:Map<string,string>,options:SampleLimits={}):Record<string,unknown>{
  const limit={...sampleLimits}
  for(const key of Object.keys(limit) as (keyof typeof limit)[]){
    const value=options[key]
    if(value!==undefined&&nonNegInt(value))limit[key]=Math.min(value,limit[key])
  }
  const deadline=performance.now()+limit.ms
  let nodes=0,bytes=0,oidCounter=17
  function charge(depth:number,size=1){
    options.signal?.throwIfAborted()
    bytes+=size
    if(++nodes>limit.nodes||depth>limit.depth||bytes>limit.bytes||performance.now()>=deadline)throw Error('JSON · budget')
  }
  function sampleNumeric(f:Field,isInt:boolean,idx:number):number{
    const min=Math.max(f.minimum??-Infinity,f.exclusiveMinimum??-Infinity)
    const max=Math.min(f.maximum??Infinity,f.exclusiveMaximum??Infinity)
    const valid=(v:unknown):v is number=>finiteNumber(v)&&(!isInt||Number.isSafeInteger(v))&&
      v>=min&&v<=max&&v!==f.exclusiveMinimum&&v!==f.exclusiveMaximum&&(f.multipleOf===undefined||multiple(v,f.multipleOf))
    if(!idx&&!f.uniqueItems)for(const v of [f.example,f.defaultValue])if(valid(v))return v
    let step=f.multipleOf??1
    if(isInt&&step>0&&Number.isFinite(step)&&!Number.isInteger(step)){
      // For a reduced multiple p/q, valid integers are exactly multiples of p.
      const [digits,exponent='0']=String(step).split('e')
      const places=(digits.split('.')[1]?.length??0)-Number(exponent)
      const numerator=BigInt(digits.replace('.',''))
      let a=numerator,b=10n**BigInt(places)
      while(b)[a,b]=[b,a%b]
      step=Number(numerator/a)
    }
    if(!(step>0&&Number.isFinite(step)))throw Error(f.name+' · multipleOf')
    if(!isInt&&!f.multipleOf&&Number.isFinite(min)&&Number.isFinite(max)){
      const v=min+(max-min)*((idx+1)/(idx+2))
      if(valid(v))return v
    }
    const sign=Number.isFinite(min)?1:Number.isFinite(max)?-1:1
    const start=Number.isFinite(min)?Math.ceil(min/step):Number.isFinite(max)?Math.floor(max/step):1
    // Skip an excluded bound before applying the item offset. Applying it
    // afterwards produced identical first and second values in unique arrays.
    const offset=(start*step===f.exclusiveMinimum||start*step===f.exclusiveMaximum)?1:0
    for(let i=0;i<256;i++){
      const v=(start+sign*(offset+idx+i))*step
      if(valid(v))return v
      if(!isInt&&!f.multipleOf&&valid(v+sign*.5))return v+sign*.5
    }
    for(const v of [min,max,0])if(valid(v))return v
    throw Error(f.name+' · minimum / maximum / multipleOf')
  }

  function sampleDate(idx:number){
    return new Date(Date.UTC(2026,0,15+idx)).toISOString().slice(0,10)
  }
  function sampleString(f:Field,idx:number):string{
    const min=f.minLength??0,max=f.maxLength??limit.string
    if(!nonNegInt(min)||!nonNegInt(max)||min>limit.string||min>max)throw Error(f.name+' · minLength / maxLength / budget')
    const suffix=idx>0?String(idx+1):''
    const fmt=f.format?.trim()
    let base:string
    if(fmt==='email')base='user'+suffix+'@example.com'
    else if(fmt==='uri')base='https://example.com/'+(f.name.replace(/[^a-zA-Z0-9_-]/g,'')||'item')+(suffix?'/'+suffix:'')
    else if(fmt==='uuid')base='550e8400-e29b-41d4-a716-44665544'+String(idx).padStart(4,'0')
    else if(fmt==='date')base=sampleDate(idx)
    else if(fmt==='date-time')base=sampleDate(idx)+'T10:30:00.000Z'
    else if(fmt==='ipv4')base='192.0.2.'+String(1+(idx%200))
    else if(fmt==='ipv6')base='2001:db8::'+String(idx+1)
    else if(fmt==='hostname')base='app'+suffix+'.example.com'
    else{
      const clean=f.name.toLowerCase().replace(/[^a-z0-9_]/g,'')||'sample'
      base=clean+(suffix?'_'+suffix:'_sample')
    }
    const hint=f.example??f.defaultValue
    if(!idx&&!f.uniqueItems&&typeof hint==='string')base=hint
    if(base.length>2*limit.string)throw Error(f.name+' · budget')
    const chars=Array.from(base)
    if(chars.length>max)base=chars.slice(0,max).join('')
    if(chars.length<min)base+='a'.repeat(min-chars.length)
    if(f.uniqueItems&&idx&&!fmt&&max<chars.length)base=idx.toString(36).padStart(Math.max(1,min),'0')
    if(base.length>2*limit.string)throw Error(f.name+' · budget')
    return base
  }

  function sampleScalar(type:string,f:Field,idx:number):unknown{
    const val=scalarValue(type,f,idx)
    if(typeof val==='string'&&val.length>limit.string&&Array.from(val).length>limit.string)throw Error(f.name+' · budget')
    charge(0,typeof val==='string'?val.length:1)
    return val
  }
  function scalarValue(type:string,f:Field,idx:number):unknown{
    if(Array.isArray(f.enumValues)&&f.enumValues.length){
      return f.enumValues[idx%f.enumValues.length]
    }
    if(type==='ref'){
      const refKind=targets?.get(f.ref||'')||(f.ref===col.id?(col.fields.find(x=>x.name==='_id'||x.key)?.type):undefined)||'objectId'
      return sampleScalar(refKind==='ref'?'objectId':refKind,{...f,type:refKind},idx)
    }
    switch(type){
      case 'objectId':return '507f1f77bcf86cd79943'+(oidCounter++).toString(16).padStart(4,'0')
      case 'uuid':return '550e8400-e29b-41d4-a716-44665544'+String(idx).padStart(4,'0')
      case 'date':return sampleDate(idx)+(f.format==='date'?'':'T10:30:00.000Z')
      case 'timestamp':return sampleNumeric({...f,example:f.example??1768473000},true,idx)
      case 'binary':return idx?btoa('Hello'+idx):'SGVsbG8='
      case 'boolean':return (typeof f.defaultValue==='boolean'?f.defaultValue:true)===(idx%2===0)
      case 'null':return null
      case 'integer':
      case 'long':return sampleNumeric(f,true,idx)
      case 'number':
      case 'double':
      case 'decimal128':return sampleNumeric(f,false,idx)
      case 'string':return sampleString(f,idx)
      case 'array':return []
      case 'object':return {}
      case 'mixed':{
        const kind=f.itemTypes?.filter(k=>k!=='mixed')[0]
        return kind?sampleScalar(kind,{...f,type:kind},idx):f.example??f.defaultValue??'sample'
      }
      default:return 'sample'
    }
  }

  function sampleField(f:Field,depth:number,idx=0):unknown{
    charge(depth,f.name.length+2)
    if(f.type==='object'){
      const obj:Record<string,unknown>=Object.create(null)
      for(const ch of f.children||[]){
        if(ch.name.trim())obj[ch.name]=sampleField(ch,depth+1,idx)
      }
      return obj
    }
    if(f.type==='array'){
      const minI=nonNegInt(f.minItems)?f.minItems:0
      const maxI=nonNegInt(f.maxItems)?f.maxItems:undefined
      const count=maxI===0?0:Math.min(maxI??Infinity,Math.max(minI,1))
      if(count<minI||count>limit.items)throw Error(f.name+' · minItems / maxItems / budget')
      const safeCount=count
      const itemKind=f.itemType||'string'
      const arr:unknown[]=[]
      const itemField={...f,type:itemKind}
      if(f.uniqueItems&&f.enumValues?.length){
        const distinct=new Map<string,unknown>()
        for(const value of f.enumValues){
          charge(depth+1)
          distinct.set(JSON.stringify(value),value)
          if(distinct.size===count)break
        }
        itemField.enumValues=[...distinct.values()]
      }
      for(let i=0;i<safeCount;i++){
        charge(depth+1)
        if(itemKind==='object'){
          const itemObj:Record<string,unknown>=Object.create(null)
          for(const ch of f.children||[]){
            if(ch.name.trim())itemObj[ch.name]=sampleField(ch,depth+1,i)
          }
          arr.push(itemObj)
        }else{
          arr.push(sampleScalar(itemKind,itemField,i))
        }
      }
      return arr
    }
    return sampleScalar(f.type,f,idx)
  }

  const doc:Record<string,unknown>=Object.create(null)
  const disc=col.discriminator?.trim()||''
  const variants=(col.variants||[]).filter(v=>v&&typeof v.value==='string'&&v.value.length>0)
  if(disc&&variants.length){
    const chosen=variants[0]
    const allVariantNames=new Set<string>()
    for(const v of variants)for(const vf of v.fields||[])if(vf.name.trim())allVariantNames.add(vf.name)
    const chosenNames=new Set((chosen.fields||[]).map(f=>f.name))
    for(const bf of col.fields||[]){
      if(!bf.name.trim()||bf.name===disc)continue
      if(allVariantNames.has(bf.name)&&!chosenNames.has(bf.name))continue
      doc[bf.name]=sampleField(bf,0)
    }
    doc[disc]=chosen.value
    for(const vf of chosen.fields||[]){
      if(vf.name.trim()&&vf.name!==disc)doc[vf.name]=sampleField(vf,0)
    }
  }else{
    for(const f of col.fields||[]){
      if(f.name.trim())doc[f.name]=sampleField(f,0)
    }
  }
  charge(0)
  if(new TextEncoder().encode(JSON.stringify(doc,null,2)).length>limit.bytes)throw Error('JSON · budget')
  charge(0)
  return doc
}
