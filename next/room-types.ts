import type {Translate} from './projects'
export type Model=Record<string,unknown>
export type Camera={x:number,y:number,s:number}
export type Cursor=import('./peer-motion').Timing & {tool:string,name:string,x:number,y:number,editing:boolean,selected:string,view:Camera}
export type Editor={
  root:HTMLElement
  snapshot():unknown
  restore(value:unknown):void
  busy():boolean
  read():Model|null
  write(value:Model|null):void
  source?(er:Model|null):void
  follow?(view:Camera):void
  view?():Camera
  cancelDrag?(id:string):void
}
export type Binding=Editor & {until?:number,composing?:boolean,local?:Model|null,last?:Model|null}
export type Entry={at:number,author:string,what:string}
export type Version={id:string,at:number,author:string,label:string}
type Member={name:string,id:string,leader:boolean,admin:boolean,tool:string,turn:boolean,direct:boolean,ms?:number}
type History={undo():void,redo():void,canUndo():boolean,canRedo():boolean}
export type Room={
  link:string,phase:string,host:boolean,admin:boolean,undo:History,viewsPending:boolean
  acknowledgements?:{saved:number,total:number}
  storage:{pending:boolean,failed:boolean,reason?:string,savedAt?:number}
  toolEdit(key:string,prev:Model|null|undefined,next:Model|null):Model|null|undefined
  applied(key:string):void
  history(key:string):History
  checkpoint():Promise<void>
  saveTogether(label?:string,restored?:boolean):Promise<{saved:number,total:number}>
  sourceReader?():()=>Model
  currentER():Model
  diagnostics():unknown
  cursor(p:Omit<Cursor,'name'>):void
  announce():void
  stop():void
  roster():Member[]
  events():Entry[]
  versions():Version[]
  versionData(id:string):{er:Model}
  restoreVersion(id:string):Promise<boolean>
  readonly erRevision:number
  replaceER(target:Model,expected:number,label:string):Promise<boolean>
  shareView(all?:boolean):Promise<string>
  revoke():void
  lease(id:string|string[]):boolean
  transfer(id:string):void
  remove(id:string):void
  grant(id:string,state:boolean):void
  ping():void
  initTools():void
  update(typing?:boolean):boolean|undefined
}
export type HostEditor={
  renameQueued?(id:string,before:string,after:string):boolean
  insertQueued?(center:{x:number,y:number}):void
  get():Model
  normalizesInput?:boolean
  peek?():Model
  cursor(id:string,p:Cursor|null):void
  follow(id:string):void
  set(value:Model,first:boolean):void
  busy():unknown
  preview():string
  yieldDrag(id:string|string[]):void
  toolbar():void
  restore():void
  lock():void
}
type Callbacks=HostEditor & {
  overview?(model:import('../tools/collab/overview').Overview,request:(x:number,y:number,requestId?:number)=>void):void
  tile?(model:import('../tools/collab/overview').Overview):void
  historyFull():void
  initial(key:string):Model|null
  receive(key:string,value:Model|null):void
  status(ready:boolean,count:number,direct:number,relay:boolean,isHost:boolean,turns:number,syncing:boolean):void
  checkpointChanged?():void
  networkError():void
  fail():void
  removed():void
  vault(ok:boolean):void
  persistSharedSave?(name:string):Promise<boolean>
  saved(name:string,ok:boolean):void
}
export type App={
  util:{inField(e:KeyboardEvent):boolean}
  ui:{toast(s:string,kind?:string,ms?:number):void,prompt(o:{title:string,label:string,hint:string,value:string}):Promise<string|null>}
  draft:{load(key:string):{tables?:unknown,model?:Model}|null,save(key:string,obj:Model):void,clear(key:string):void}
  collabScripts?:Record<string,Promise<void>>
}
export type Workspace={
  t:Translate
  check(o:unknown):void
  json(k:string,v:string):string
  set(k:string,v:string):void
  ask(question:string,value?:string,secret?:boolean):Promise<string|null>
  manualSave(label:string):Promise<unknown>
  extras():Promise<{QRCode:{toDataURL(value:string,options:{width:number}):Promise<string>}}>
  compareER(a:Model,b:Model,title:string):void
}
export type Runtime=Window & typeof globalThis & {
  startCollab:(ui:Callbacks,invite?:string)=>Promise<Room>
  deepdbDesktop?:object
}
export const peerColor=(id:string)=>'hsl('+(parseInt(id.slice(0,6),16)%360)+' 65% 36%)'
