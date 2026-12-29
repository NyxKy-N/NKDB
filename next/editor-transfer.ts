export type Destination='translater'|'noer'
export type Context={project:string,room:boolean,guest:boolean}
export type Delivery={model:unknown,current:()=>boolean}
type Pending={to:Destination,model:unknown,current:()=>boolean}

// Only one explicit send may be in flight. Detached editors cannot consume
// it, and there is no persisted or window-addressable copy of a project.
export function editorTransfer(context:()=>Context){
  let pending:Pending|undefined
  function send(to:Destination,read:()=>unknown){
    const original=read()
    const snapshot=JSON.stringify(original)
    const source=JSON.stringify(context())
    pending={to,model:JSON.parse(snapshot),current:()=>{
      if(source!==JSON.stringify(context()))return false
      const now=read()
      return now===original&&snapshot===JSON.stringify(now)
    }}
  }
  function navigate(hash:string){
    if(pending&&hash!=='#/tools/'+pending.to)pending=undefined
  }
  function take(route:string){
    const entry=pending
    pending=undefined
    if(!entry||route!==entry.to)return
    if(!entry.current())return null
    return {model:entry.model,current:entry.current}
  }
  return {send,navigate,take,clear:()=>{pending=undefined}}
}
