export const categories=['page','parallax','shared','nodes','camera','edges','layout','hover','dialog','cursor','collaboration','toast','teaching','decoration'] as const
export const modes=['auto','full','balanced','reduced','off'] as const
export const speeds=[.5,.75,1,1.25,1.5,2]
export const motionKey='nkdb.motion.v1'
export type Category=typeof categories[number]
export type Mode=typeof modes[number]
export type Preferences={mode:Mode,speed:number,disabled:Category[],saveEffect?:'aurora'|'echo'}
export type Entry='card'|'member'|'menu'|'panel'|'dialog'|'toast'|'node'|'row'|'hint'|'lesson'
export type Motion={
  enabled(key:Category):boolean
  ms(duration:number):number
  scene(nodes:number,fields?:number,edges?:number):void
  enter(el:HTMLElement,kind:Entry,origin?:DOMRect|null):void
  exit(el:HTMLElement,origin?:DOMRect|null):void
  move(el:HTMLElement,dx:number,dy:number):void
  cancel(el:HTMLElement):void
  tween(kind:Category,time:number,paint:(t:number)=>void,linear?:boolean):(settle?:boolean)=>void
  own(name:string,dispose:()=>void):()=>void
  edgeProgress(t:number):number
  prepareCheck?():void
  check(path:SVGPathElement):()=>void
  diagnostics():Record<string,unknown>
  count():number
  configure(pref:Preferences):void
  read():Preferences
  preview(el:HTMLElement):void
  prepare(key:string):void
  before():void
  route(key:string,options?:{entered?:boolean}):void
  theme(update:()=>void,el:HTMLElement):void
  track(animation:Animation):Animation
  signal():AbortSignal|undefined
  stop():void
}
declare global {interface Window {nkMotion?:Motion}}
