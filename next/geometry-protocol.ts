export type Box=[number,number,number,number]
export type Stamp={protocol:1,id:number,modelVersion:string}
export type Batch=Stamp&{boxes:Box[]}
export type Solver=WebAssembly.Instance|((input:Box[])=>Box[])
export function sameJob(a:Stamp,b:Stamp){
  return b?.protocol===1&&a.id===b.id&&a.modelVersion===b.modelVersion
}
export function validBoxes(input:Box[],result:Box[]){
  return Array.isArray(result)&&result.length===input.length&&result.every((box,i)=>
    Array.isArray(box)&&box.length===4&&box.every(Number.isFinite)&&box[2]===input[i][2]&&box[3]===input[i][3])
}
