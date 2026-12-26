declare const __EXAM__:boolean
/** Read legacy designerdb.io items without mutating the source archive. */
type RecordValue=Record<string,unknown>
type Point={id:string,x:number,y:number}
type Diagram={entities:Point[],relationships:Point[],isas:Point[]}
type Field={
  id:string,name:string,type:string,key:boolean,partial:boolean,multi:boolean,
  min:number,nocard:boolean,composite:boolean,x:null,y:null,children:Field[]
}
type Endpoint={id:string,entityId:string,min:number,max:string,role:string}
type NodeBase=Point&{name:string,attributes:Field[]}
type Entity=NodeBase&{type:'entity',weak:boolean}
type Relationship=NodeBase&{type:'relationship',participants:Endpoint[]}
type Generalization=Point&{
  type:'isa',name:string,parentId:string,childIds:string[],totality:'t'|'p',exclusivity:'e'|'o'
}

function record(value:unknown):value is RecordValue{
  return !!value&&typeof value==='object'&&!Array.isArray(value)
}
function key(id:unknown){
  if(typeof id==='string'||typeof id==='number')return String(id)
  return ''
}
function cardinality(value:unknown){
  const found=/^\(?\s*([01])\s*[_,:;]\s*([1nN])\s*\)?$/.exec(String(value??'').trim())
  if(found)return {min:Number(found[1]),max:found[2].toUpperCase()}
}
function attribute(item:RecordValue,id:string):Field{
  const name=String(item._name||'attr'),identifier=!!item._identifier
  const schema=__EXAM__?undefined:(window as Window&{ERSCHEMA?:{guessType?:(name:string)=>string}}).ERSCHEMA
  const card=cardinality(item._cardinality)
  const plain=!card||(card.min===1&&card.max==='1')
  return {
    id:'a_er'+id,name,type:__EXAM__?'':schema?.guessType?.(name)||(identifier?'INT':'VARCHAR(64)'),
    key:identifier,partial:false,multi:card?.max==='N',min:plain?0:card.min,
    nocard:plain,composite:false,x:null,y:null,children:[]
  }
}

function convert(items:unknown[]){
  const entities=new Map<string,Entity>(),relationships=new Map<string,Relationship>()
  const attrs=new Map<string,Field>(),children=new Map<string,Set<string>>()
  const seenParticipations=new Set<string>(),seenGeneralizations=new Set<string>()
  const attrParents=new Map<string,string>()
  const isas:Generalization[]=[]
  const rows=items.filter(record)
  // Resolve references in a second pass so item order never controls ownership.
  for(const item of rows){
    const id=key(item._id)
    const base={name:String(item._name||item.__type),x:Number(item._x)||0,y:Number(item._y)||0}
    switch(item.__type){
      case 'Entity':
        if(!id||entities.has(id)||relationships.has(id))throw Error('Duplicate or missing entity ID')
        entities.set(id,{...base,id:'ent_er'+id,type:'entity',weak:!!item._weak,attributes:[]})
        break
      case 'Relationship':
        if(!id||relationships.has(id)||entities.has(id))throw Error('Duplicate or missing relationship ID')
        relationships.set(id,{...base,id:'rel_er'+id,type:'relationship',attributes:[],participants:[]})
        break
      case 'Attribute':
        if(!id||attrs.has(id))throw Error('Duplicate or missing attribute ID')
        attrs.set(id,attribute(item,id))
        attrParents.set(id,key(item._parentId))
        break
      case 'GeneralizationChild':{
        const gen=key(item._generalizationId)
        const list=children.get(gen)??new Set<string>()
        list.add(key(item._entityId))
        children.set(gen,list)
        break
      }
    }
  }
  for(const item of rows){
    const id=key(item._id)
    switch(item.__type){
      case 'Participation':{
        if(!id||seenParticipations.has(id))throw Error('Duplicate or missing participation ID')
        seenParticipations.add(id)
        const rel=relationships.get(key(item._relationshipId)),entity=entities.get(key(item._entityId))
        if(!rel||!entity)continue
        if(item._externalIdentifier)entity.weak=true
        const card=cardinality(item._cardinality)??{min:0,max:'N'}
        rel.participants.push({id:'p_er'+id,entityId:entity.id,...card,role:String(item._role||'')})
        break
      }
      case 'Attribute':{
        const owner=key(item._parentId),field=attrs.get(id)!
        const node=entities.get(owner)??relationships.get(owner)
        if(node)node.attributes.push(field)
        else{
          const parent=attrs.get(owner)
          if(!parent)continue
          let curr:string|undefined=owner
          const seen=new Set([id])
          while(curr){
            if(seen.has(curr))throw Error('Circular attribute nesting')
            seen.add(curr)
            curr=entities.has(curr)||relationships.has(curr)?undefined:attrParents.get(curr)
          }
          parent.composite=true
          field.key=false
          parent.children.push(field)
        }
        break
      }
      case 'Generalization':{
        if(!id||seenGeneralizations.has(id))throw Error('Duplicate or missing generalization ID')
        seenGeneralizations.add(id)
        const parent=entities.get(key(item._entityId))
        if(!parent)continue
        const childIds:string[]=[]
        for(const child of children.get(id)??[]){
          const entity=entities.get(child)
          if(entity){
            if(entity.id===parent.id)throw Error('Self-parent generalization')
            childIds.push(entity.id)
          }
        }
        if(!childIds.length)continue
        const kind=String(item._type||'t_e')
        isas.push({id:'isa_er'+id,type:'isa',name:'ISA',x:0,y:0,parentId:parent.id,childIds,
          totality:kind[0]==='t'?'t':'p',exclusivity:kind[2]==='e'?'e':'o'})
      }
    }
  }
  return {version:1,name:'Imported .er model',entities:[...entities.values()],relationships:[...relationships.values()],isas}
}

export function adaptModel(raw:unknown):unknown{
  if(!record(raw))return raw
  const wrapped=record(raw.erDesign)?raw.erDesign.model:null
  const source=record(wrapped)?wrapped:record(raw.model)&&(raw.model.itemsArray||raw.model.entities)?raw.model:raw
  if(Array.isArray(source.itemsArray))return convert(source.itemsArray)
  return Array.isArray(source.entities)?source:raw
}

export function importModel<T extends Diagram>(raw:unknown,normalize:(source:RecordValue)=>T,check:(source:unknown)=>void):T{
  const data=record(raw)&&record(raw.data)?raw.data.er:undefined
  const source=adaptModel(data||raw)
  if(!record(source)||!Array.isArray(source.entities))throw Error('ER')
  const relationships=source.relationships??[]
  if(!Array.isArray(relationships)||!(source.entities.length||relationships.length))throw Error('ER')
  const originals:unknown[]=[...source.entities,...relationships]
  if(!originals.every(record))throw Error('Invalid ER node')
  check(source)
  const model=normalize(source)
  const nodes=[...model.entities,...model.relationships,...model.isas]
  if(new Set(nodes.map(node=>node.id)).size!==nodes.length)throw Error('Duplicate ID')
  const partIds=new Set<string>()
  for(const rel of model.relationships as (Point&{participants?:{id?:string}[]})[]){
    for(const p of rel.participants||[]){
      if(!p?.id||partIds.has(p.id))throw Error('Duplicate ID')
      partIds.add(p.id)
    }
  }
  originals.forEach((point,i)=>{
    if(point.x==null||point.y==null){
      nodes[i].x=40+i%4*270
      nodes[i].y=40+Math.floor(i/4)*190
    }
  })
  return model
}
