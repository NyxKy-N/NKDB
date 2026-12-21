import {editorLifetime} from './editor-lifetime'
import {mountSurface} from './er-surface'
import {adaptModel,importModel} from './er-import'

declare const DDB:{util:{uid:(prefix:string)=>string},registerTool(key:string,tool:{title:string,mount:(root:HTMLElement)=>()=>void}):void}
type Point={id:string,x:number,y:number}
declare const WS:{check:(source:unknown)=>void}
declare const nkModels:{er:(source:Record<string,unknown>,uid:(prefix:string)=>string)=>{entities:Point[],relationships:Point[],isas:Point[]}}
function readProject(raw:unknown){
  return importModel(raw,source=>nkModels.er(source,prefix=>DDB.util.uid(prefix)),WS.check)
}
const mount=editorLifetime(root=>mountSurface(root,adaptModel))

Object.assign(window,{DDB_ER_ADAPT:adaptModel,DDB_ER_IMPORT:readProject})
DDB.registerTool('er',{title:'designER · 关系模型',mount})
