import {hostFor,type UIElement} from './react-ui'

import type {Field,Entity,Relation} from './er-types'
export type Group=[key:string,items:HTMLElement[],ids:string[],root:string]
type View=Pick<Field,'id'|'name'|'type'|'min'|'max'|'nocard'>&{classes:string,kind:string,owner:string,rootKind:string,root:string,vnode:UIElement}
type AttributeNodes={
  attribute:(a:Field,cls:string[],kind:string,owner:string,rootKind:string,root:string,defer:boolean)=>UIElement
  prepareAttribute:(el:HTMLElement,name:string,card:string,owner:string,rootKind:string,type?:string)=>void
  fieldPages:(host:HTMLElement,items:UIElement[])=>void
  layer:(host:HTMLElement,items:UIElement[])=>void
}

// Cache scalar values, never model references. Undo and remote restores may
// replace the entire object tree without changing the displayed attributes.
export function attributeLayer(host:HTMLElement,nkNodes:AttributeNodes){
  const views:View[]=[],elements=new Map<string,HTMLElement>()
  let groups:Group[]=[]
  let paged=false
  function update(model:{entities:Entity[],relationships:Relation[]},cache:Record<string,unknown>,keys:(kind:string,id:string)=>{total:number},external:(owner:Entity)=>unknown[],defer=false){
    const lazy=defer&&!views.length
    let cursor=0,dirty=false
    function visit(node:Entity|Relation,entity:boolean){
      if(!node.attributes.length)return
      const root=node.id,rootKind=entity?'entity':'relationship'
      const isWeak=entity&&'weak' in node&&node.weak
      const akIds=new Set<string>()
      if(entity&&'candidateKeys' in node&&node.candidateKeys?.length){
        for(const ck of node.candidateKeys)for(const mid of ck.members||[])akIds.add(mid)
      }
      let keyCount:number|undefined
      function field(a:Field,kind:string,owner:string){
        const {id,name,type,min,max,nocard}=a
        const cls=['er-attr-node']
        if(a.derived)cls.push('is-derived')
        if(a.multi)cls.push('is-multi')
        if(isWeak&&(a.key||a.partial)){
          cls.push('is-partial')
        }else if(a.key){
          keyCount??=keys(rootKind,root).total+(entity&&"fks" in node?external(node).length:0)
          cls.push(keyCount>1?'is-key-white':'is-key')
        }
        if(akIds.has(a.id))cls.push('is-ak')
        if(a.children?.length)cls.push('is-composite')
        const classes=cls.join(' '),index=cursor++,old=views[index]
        if(old&&old.id===id&&old.name===name&&old.type===type&&old.classes===classes&&old.kind===kind&&
          old.owner===owner&&old.rootKind===rootKind&&old.root===root&&old.max===max&&old.min===min&&old.nocard===nocard)return
        views[index]={id,name,type,min,max,nocard,classes,kind,owner,rootKind,root,
          vnode:nkNodes.attribute(a,cls,kind,owner,rootKind,root,lazy)}
        dirty=true
      }
      function visitField(a:Field,kind:string,owner:string){
        field(a,kind,owner)
        if(a.children)for(const child of a.children)visitField(child,'attr',a.id)
      }
      for(const a of node.attributes)visitField(a,entity?'entity':'rel',root)
    }
    for(const node of model.entities)visit(node,true)
    for(const node of model.relationships)visit(node,false)
    if(!dirty&&views.length===cursor)return groups
    views.length=cursor
    if(!elements.size)paged=defer&&views.length>1000
    const render=paged?nkNodes.fieldPages:nkNodes.layer
    render(host,views.map(v=>v.vnode))
    const index=new Map<string,Group>(),parents:Group[]=[],children:Group[]=[]
    elements.clear()
    for(const {kind,owner,id,root,vnode,name,type,nocard,min,max,classes,rootKind} of views){
      const el=hostFor(vnode)
      if(!(el instanceof HTMLElement))throw Error('Missing attribute view')
      if(lazy)nkNodes.prepareAttribute(el,(classes.includes('is-derived')?'ƒ ':'')+name,nocard?'':'('+(max!==undefined?String(min||0)+','+max:classes.includes('is-multi')?String(min||0)+',N':'0,1')+')',owner,rootKind,type)
      elements.set(id,el)
      const key=kind+':'+owner
      let group=index.get(key)
      if(!group){
        group=[key,[],[],root]
        index.set(key,group)
        const list=kind==='attr'?children:parents
        list.push(group)
      }
      group[1].push(el)
      group[2].push(id)
    }
    for(const key of Object.keys(cache))if(!index.has(key))delete cache[key]
    groups=parents.concat(children)
    return groups
  }
  return {elements,update}
}
