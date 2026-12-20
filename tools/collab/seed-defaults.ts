// Frozen wire order. Only normalized ER attributes and participants in a
// new room seed opt in. Never pack text CRDTs, list identities or keys.
export const seedDefaults = [
  ['labelX',0],['labelY',0],['labelDir',''],['bendX',0],['bendY',0],
  ['type','AUTO'],['key',false],['partial',false],['multi',false],['min',0],
  ['nocard',false],['composite',false],['x',null],['y',null],['ox',null],['oy',null],
] as const
const bits=new Map<string,number>(seedDefaults.map(([name],index)=>[name,1<<index]))
export function defaultBit(name:string){return bits.get(name)??0}
export function seedMask(row:Record<string,unknown>){
  let mask=0
  for(let i=0;i<seedDefaults.length;i++){
    const [key,value]=seedDefaults[i]
    if(row[key]===value)mask|=1<<i
  }
  return mask
}
