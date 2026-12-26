export function saveAurora(source?:{x:number,y:number}):void
export function prepareAurora():void

export type RimConfig={w:number,h:number,ratio:number,dark:boolean,accent?:string,source?:{x:number,y:number}}
export function createRim(config:RimConfig):(t:number)=>ImageBitmap
