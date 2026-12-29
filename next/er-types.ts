export type Point={x:number,y:number}
export type View=Point&{s:number}
export type Field={id:string,name:string,labelDir?:string,type:string,key?:boolean,partial?:boolean,multi:boolean,max?:string,derived?:{expression:string,sources:string[],stored:boolean},min?:number,nocard:boolean,composite?:boolean,x?:number|null,y?:number|null,ox?:number,oy?:number,children?:Field[]}
export type FK={id:string,refEntityId:string,refAttrId:string,relId:string,inPk:boolean|null}
export type Owner=Point&{id:string,name:string,type:string,attributes:Field[]}
export type Entity=Owner&{weak:boolean,candidateKeys?:{id:string,name:string,members:string[]}[],fks:FK[]}
export type RelMapping='auto'|'fk-first'|'fk-second'|'merge'
export type Relation=Owner&{identifying?:boolean,mapping?:RelMapping,onDelete?:string,onUpdate?:string,participants:{id:string,entityId:string,labelX?:number,labelY?:number,min:number,max:string,role:string,bendX:number,bendY:number}[]}
export type IsaStrategy='parent-child'|'single-table'|'concrete-subtypes'
export type ConstraintKind='inclusion'|'exclusion'|'equality'|'xor'|'total'|'identifying'
export type SemanticConstraint={id:string,name:string,kind:ConstraintKind,targets:string[],note?:string,logical?:boolean}
export type IsaStrategyAnalysis={
  strategy:IsaStrategy,code:string,applicable:boolean,severity:'ok'|'warn'|'err',
  summary:string,tableDelta:number,resultingTables:string[],removedTables:string[],
  addedColumns:string[],pkFkChanges:string[],nullRisk:string,redundancyRisk:string,
  unpreservedConstraints:string[],warnings:string[]
}
export type Isa=Point&{type:string,id:string,name:string,parentId:string|null,childIds:string[],totality:string,exclusivity:string,strategy?:IsaStrategy}
export type Model={locked:{id:string}[],version:number,name:string,entities:Entity[],relationships:Relation[],isas:Isa[],constraints?:SemanticConstraint[]}
export type Entry={fk:FK,target:Entity,ref:Field,rel?:Relation|null}
export type External={relId:string,rel:Relation,labels:string[]}
export type Target={id:string,ntype:string,attrOnly?:boolean,attrId?:string,participantId?:string}
export type Issue={level:string,msg:string,target?:Target,fix?:string}
export type Schema={tables:unknown[]}
export type State={model:Model,view:View,selected:Target|null,selectedAttr:string|null,linking:string|false|null,linkFrom:(Target&{name:string})|null,tab:string,schema:Schema|null,inspScroll:number,hintCursor:Point|null}
export type Bind={t:string,f:string,id:string,owner:string,ownerId:string,attrId:string,childId:string,pid:string,relId:string}
export type Refresh={keepView?:boolean,keepInspector?:boolean}
export type Geometry=Record<string,Point&{w:number,h:number,ntype?:string}>
export type Draft=Pick<State,'model'|'view'>
type History={resume?(key:string,normalize?:(model:unknown)=>unknown):void,canUndo():boolean,canRedo():boolean,undo():boolean,redo():boolean,push():void,reset():void}
type Live={importTarget():{shared:boolean,current():boolean,apply(m:Model):Promise<boolean>},toggle:()=>void,lease:(id:string|string[])=>boolean,cursor:(p:Point&{selected:string,view:Point,editing:boolean})=>void,active:boolean,guest:boolean,undo?:History,join:()=>void,stop:()=>void,update:(force?:boolean)=>void,suffix:string}
export type Translate=(en:string,it:string,zh:string)=>string
export interface Runtime {
  util:{uid:(p:string)=>string,clone:<T>(v:T)=>T,esc:(v:string)=>string,uniqueName:(base:string,list:string[])=>string,fmtAgo:(t:number)=>string,clamp:(n:number,a:number,b:number)=>number,inField:(e:KeyboardEvent)=>boolean}
  createHistory:(options:{get:()=>Model,set:(m:Model)=>void,limit:number})=>History
  sqlUnlocked:()=>boolean
  liveShare:(button:Element|null,hooks:{renameQueued?:(id:string,before:string,after:string)=>boolean,insertQueued?:(center:Point)=>void,normalizesInput?:boolean,preview:()=>string,peek:()=>Model,get:()=>Model,cursor:(id:string,p:(Point&{name:string})|null)=>void,follow:(id:string)=>void,yieldDrag:(id:string)=>void,busy:()=>unknown,toolbar:()=>void,lock:()=>void,set:(m:Model,first:boolean)=>void,restore:()=>void})=>Live
  ui:{popFrom:(...args:unknown[])=>void,toast:(s:string,status?:string)=>void,confirm:(p:{title:string,message:string,okLabel:string,danger?:boolean})=>Promise<boolean>,
    prompt:(p:{title:string,label:string,value:string,hint?:string})=>Promise<string|null>,
    switchPanel?:(panels:HTMLElement[],target:HTMLElement)=>void,
    modal:(p:{title:string,content?:import('react').ReactNode,body?:string,wide?:boolean,actions?:{label:string,onClick:(close:()=>void)=>void}[]})=>HTMLElement}
  draft:{load:(k:string)=>Draft|null,save:(k:string,d:Draft)=>void}
  store:{save:(k:string,n:string,m:Model)=>boolean,list:(k:string)=>{name:string,savedAt:number}[],load:(k:string,n:string)=>{model:Model,name:string}|null,remove:(k:string,n:string)=>void}
  io:{copy:(s:string)=>Promise<boolean>,download:(a:string,b:string,c:string)=>void,pickFile:(accept:string)=>Promise<{name:string,text:string}|null>}
}
