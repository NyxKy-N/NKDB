export function saveAurora(source?:{x:number,y:number,centered?:boolean},timings?:{intent:number,confirmed:number}):void
export function prepareAurora():void
export function prepareRefraction(loading?:boolean):void
export function beginSaveGPU(source:{x:number,y:number,centered?:boolean}):void
export function primeAuroraMap(source?:{x:number,y:number,centered?:boolean}):void

export type RimConfig={w:number,h:number,ratio:number,standby?:boolean,dark:boolean,accent?:string,source?:{x:number,y:number}}
export function createRim(config:RimConfig):(t:number)=>ImageBitmap
