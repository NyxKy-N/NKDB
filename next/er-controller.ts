import {mountSurface} from './er-surface.mjs'
import {adaptModel,importModel} from './er-import'

declare const DDB:{util:{uid:(prefix:string)=>string},registerTool(key:string,tool:{title:string,mount:(root:HTMLElement)=>()=>void}):void}
type Point={id:string,x:number,y:number}
declare const WS:{check:(source:unknown)=>void}
declare const nkModels:{er:(source:Record<string,unknown>,uid:(prefix:string)=>string)=>{entities:Point[],relationships:Point[],isas:Point[]}}
function readProject(raw:unknown){
  return importModel(raw,source=>nkModels.er(source,prefix=>DDB.util.uid(prefix)),WS.check)
}
const sessions=new WeakMap<HTMLElement,()=>void>()
function mount(root:HTMLElement){
  sessions.get(root)?.()
  const dispose=mountSurface(root,adaptModel)
  function close(){
    if(sessions.get(root)!==close)return
    sessions.delete(root)
    dispose()
  }
  sessions.set(root,close)
  return close
}

Object.assign(window,{DDB_ER_ADAPT:adaptModel,DDB_ER_IMPORT:readProject})
DDB.registerTool('er',{title:'designER · 关系模型',mount})
