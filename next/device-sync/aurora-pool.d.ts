export function prepareWorkerScript(primeContext?:boolean):void
export function stopAurora(navigating?:boolean):void
export function ownSweep(dispose:()=>void,signal:AbortSignal):void
export function watchDensity(cancel:()=>void,signal:AbortSignal):void
export function acquireGPU(config:{w:number,h:number,width:number,height:number,[key:string]:unknown},
  receive?:(data:unknown)=>void):{
    readonly current:boolean
    readonly available:boolean
    readonly warm:boolean
    send(id:number,t:number):boolean
    release():void
    presented(presenter:string):void
  }|undefined
