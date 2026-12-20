import {parentField} from './field-tree'
import type {Field} from './er-types'
type RecordNode={id:string,attributes?:Field[]}
type Model={entities:RecordNode[],relationships:RecordNode[],isas:RecordNode[]}
type Target={ntype:string,id:string,attrOnly?:boolean}
type State={selected:Target|null,selectedAttr:string|null,linkFrom:Target|null}
type Lookup=(type:string,id:string)=>RecordNode|undefined
function locate(owner:RecordNode|undefined,id:string){
  for(const a of owner?.attributes||[]){
    if(a.id===id)return {parent:null}
  }
  const parent=parentField(owner?.attributes||[],id)
  if(parent)return {parent:parent.id}
}
function normalize(state:State,get:Lookup){
  const sel=state.selected
  if(sel){
    const owner=get(sel.ntype,sel.id)
    // A vanished attribute must never turn Delete into a parent deletion.
    if(!owner||(state.selectedAttr?!locate(owner,state.selectedAttr):sel.attrOnly)){
      state.selected=null
      state.selectedAttr=null
    }
  }
  const link=state.linkFrom
  if(link&&!get(link.ntype,link.id))state.linkFrom=null
}
function remove(state:State,get:Lookup,delNode:(kind:string,id:string)=>void,
  delAttr:(kind:string,id:string,field:string)=>void,delChild:(kind:string,id:string,parent:string,field:string)=>void){
  const sel=state.selected
  if(!sel)return
  const attr=state.selectedAttr
  if(!attr){
    if(!sel.attrOnly)delNode(sel.ntype,sel.id)
    return
  }
  const field=locate(get(sel.ntype,sel.id),attr)
  if(!field)return
  const kind=sel.ntype==='entity'?'entity':'rel'
  if(field.parent)delChild(kind,sel.id,field.parent,attr)
  else delAttr(kind,sel.id,attr)
}
function find(model:Model,id:string){
  function visit(fields:Field[]):Field|undefined{
    for(const field of fields){
      if(field.id===id)return field
      if(field.children?.length){
        const found=visit(field.children)
        if(found)return found
      }
    }
  }
  for(const owners of [model.entities,model.relationships]){
    for(const owner of owners){
      const found=visit(owner.attributes||[])
      if(found)return found
    }
  }
}
function all(model:Model){
  return [model.entities,model.relationships,model.isas].flatMap((list,i)=>
    list.map(node=>({ntype:['entity','relationship','isa'][i],node})))
}
const nkRecords={normalize,remove,find,all}
export type { nkRecords }
Object.assign(window,{nkRecords})
export {}
