import type {Entity,Field} from './er-types'

export function identifierFields(entity:Entity){
  const leaves=new Map<string,{name:string,eligible:boolean,field:Field}>()
  const seen=new Set<Field>()
  function visit(items:Field[],prefix:string,required:boolean,depth:number){
    if(depth>64)return
    for(const field of items){
      if(seen.has(field))continue
      seen.add(field)
      const name=prefix+field.name
      const eligible=required&&!field.multi&&(!field.derived||field.derived.stored)&&(field.nocard||field.min!==0)
      if(field.children?.length)visit(field.children,name+'.',eligible,depth+1)
      else if(!field.composite)leaves.set(field.id,{field,name,eligible})
    }
  }
  visit(entity.attributes,'',true,0)
  return leaves
}

export function primaryKeyLeafIds(entity:Entity){
  const out:string[]=[]
  const seen=new Set<Field>()
  function collectLeaves(items:Field[],depth:number,outLeaves:Field[]){
    if(depth>64)return
    for(const item of items){
      if(seen.has(item))continue
      seen.add(item)
      if(item.multi)continue
      if(item.children?.length)collectLeaves(item.children,depth+1,outLeaves)
      else if(!item.composite)outLeaves.push(item)
    }
  }
  for(const attr of entity.attributes||[]){
    if(attr.multi)continue
    if(attr.composite||attr.children?.length){
      const kids:Field[]=[]
      collectLeaves(attr.children||[],1,kids)
      const keyed=kids.filter(c=>c.key)
      if(keyed.length)out.push(...keyed.map(c=>c.id))
      else if(attr.key)out.push(...kids.filter(c=>!(c.derived&&!c.derived.stored)).map(c=>c.id))
    }else if(attr.key){
      out.push(attr.id)
    }
  }
  return out
}

export function inspectKeys(entity:Entity){
  const leaves=identifierFields(entity)
  const primary=primaryKeyLeafIds(entity)
  const signatures=new Set<string>()
  if(!entity.weak&&!entity.fks?.some(f=>f.inPk)&&primary.length)signatures.add(JSON.stringify(primary.sort()))
  const names=new Set<string>()
  return (Array.isArray(entity.candidateKeys)?entity.candidateKeys:[]).map(rawKey=>{
    const key=rawKey&&typeof rawKey==='object'?rawKey:{id:'',name:'',members:[]}
    const rawName=typeof key.name==='string'?key.name:''
    const members=Array.isArray(key.members)?key.members.filter((m):m is string=>typeof m==='string'):[]
    const name=rawName.trim().toLowerCase()
    const signature=JSON.stringify([...members].sort())
    const error=!name||!members.length||!Array.isArray(key.members)||members.length!==key.members.length?'empty'
      :new Set(members).size!==members.length?'repeat'
      :members.some(id=>!leaves.has(id))?'missing'
      :members.some(id=>!leaves.get(id)?.eligible)?'optional'
      :names.has(name)||signatures.has(signature)?'duplicate':null
    if(!error){names.add(name);signatures.add(signature)}
    return {key,error}
  })
}
export function keyMessage(error:string,t:(en:string,it:string,zh:string)=>string){
  switch(error){
    case 'empty':return t('Enter a name and select fields.','Inserisci un nome e seleziona i campi.','请输入名称并选择字段。')
    case 'repeat':return t('Repeated member','Componente ripetuto','标识符成员重复')
    case 'missing':return t('Missing field','Campo mancante','字段不存在')
    case 'optional':return t('Use required single-valued fields.','Usa campi obbligatori a valore singolo.','请选择必填的单值字段。')
    default:return t('Duplicate name or key combination','Nome o combinazione duplicata','名称或标识符组合重复')
  }
}
