import type {VNode} from 'vue'

type Field={id:string,name:string,key?:boolean,multi?:boolean,nocard?:boolean,min?:number,children?:Field[]}
type Owner={id:string,weak?:boolean,attributes:Field[]}
type Group=[key:string,items:HTMLElement[],ids:string[]]
type View=Pick<Field,'id'|'name'|'min'|'nocard'>&{classes:string,kind:string,owner:string,rootKind:string,root:string,vnode:VNode}
declare const nkNodes:{
  attribute:(a:Field,cls:string[],kind:string,owner:string,rootKind:string,root:string)=>VNode
  layer:(host:HTMLElement,items:VNode[])=>void
}

// Cache scalar values, never model references. Undo and remote restores may
// replace the entire object tree without changing the displayed attributes.
export function attributeLayer(host:HTMLElement){
  const views:View[]=[],elements=new Map<string,HTMLElement>()
  let groups:Group[]=[]
  function update(model:{entities:Owner[],relationships:Owner[]},cache:Record<string,unknown>,keys:(kind:string,id:string)=>{total:number},external:(owner:Owner)=>string[]){
    let cursor=0,dirty=false
    function visit(node:Owner,entity:boolean){
      if(!node.attributes.length)return
      const root=node.id,rootKind=entity?'entity':'relationship'
      const keyCount=keys(rootKind,root).total+(entity?external(node).length:0)
      function field(a:Field,kind:string,owner:string){
        const {id,name,min,nocard}=a
        const cls=['er-attr-node']
        if(a.multi)cls.push('is-multi')
        if(a.key)cls.push(keyCount>1?'is-key-white':entity&&node.weak?'is-partial':'is-key')
        if(a.children?.length)cls.push('is-composite')
        const classes=cls.join(' '),index=cursor++,old=views[index]
        if(old&&old.id===id&&old.name===name&&old.classes===classes&&old.kind===kind&&
          old.owner===owner&&old.rootKind===rootKind&&old.root===root&&old.min===min&&old.nocard===nocard)return
        views[index]={id,name,min,nocard,classes,kind,owner,rootKind,root,
          vnode:nkNodes.attribute(a,cls,kind,owner,rootKind,root)}
        dirty=true
      }
      for(const a of node.attributes){
        field(a,entity?'entity':'rel',root)
        for(const child of a.children??[])field(child,'attr',a.id)
      }
    }
    for(const node of model.entities)visit(node,true)
    for(const node of model.relationships)visit(node,false)
    if(!dirty&&views.length===cursor)return groups
    views.length=cursor
    nkNodes.layer(host,views.map(v=>v.vnode))
    const index=new Map<string,Group>(),parents:Group[]=[],children:Group[]=[]
    elements.clear()
    let el=host.firstElementChild
    for(const {kind,owner,id} of views){
      if(!(el instanceof HTMLElement))throw Error('Missing attribute view')
      elements.set(id,el)
      const key=kind+':'+owner
      let group=index.get(key)
      if(!group){
        group=[key,[],[]]
        index.set(key,group)
        const list=kind==='attr'?children:parents
        list.push(group)
      }
      group[1].push(el)
      group[2].push(id)
      el=el.nextElementSibling
    }
    for(const key of Object.keys(cache))if(!index.has(key))delete cache[key]
    groups=parents.concat(children)
    return groups
  }
  return {elements,update}
}
