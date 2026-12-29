import type {SaveTiming} from './save-controls'

type Feedback='default'|'control'
type Room={saveTogether:(name?:string)=>Promise<{saved:number,total:number}|undefined>}
type Hooks={
  owner:()=>string,epoch:()=>number,dirty:()=>boolean,linked:()=>boolean,
  room:()=>Room|undefined,prepare:()=>void,flush:()=>void,
  local:(label?:string,timing?:SaveTiming)=>Promise<boolean|undefined>,
  upload:()=>Promise<void>,confirmed:(feedback:Feedback)=>void,
  uploadFailed:()=>void,failed:()=>void,state:()=>void
}

// Exactly one in-flight request per workspace window. The owner and revision
// belong to the click, not to whichever project is open when an upload ends.
export function savePipeline(h:Hooks){
  let active:{owner:string,epoch:number,result:Promise<boolean>}|undefined
  async function persist(owner:string,label?:string,timing?:SaveTiming){
    h.prepare()
    if(owner!==h.owner())return false
    const room=h.room()
    if(room){
      h.flush()
      const result=await room.saveTogether(label)
      return !!result&&result.saved===result.total&&room===h.room()&&owner===h.owner()
    }
    const linked=h.linked()
    const current=()=>owner===h.owner()&&linked===h.linked()
    if(!await h.local(label,timing)||h.dirty()||!current())return false
    if(linked){
      try{await h.upload()}
      catch{
        if(current())h.uploadFailed()
        return false
      }
      if(h.dirty()||!current())return false
    }
    return true
  }
  function save(label?:string,feedback:Feedback='default',timing?:SaveTiming):Promise<boolean>{
    if(active)h.flush()
    const owner=h.owner(),epoch=h.epoch()
    if(active){
      if(active.owner===owner&&active.epoch===epoch)return active.result
      return active.result.then(():Promise<boolean>|boolean=>
        owner===h.owner()&&epoch===h.epoch()&&h.dirty()&&save(label,feedback,timing))
    }
    // Register before blur and flush, which can synchronously trigger another request.
    let finish!:(ok:boolean)=>void
    const result=new Promise<boolean>(resolve=>{finish=resolve})
    active={owner,epoch,result}
    async function run(){
      let ok=false
      try{
        const shared=!!h.room()
        const persisted=await persist(owner,label,timing)
        // The user can switch project during an asynchronous checkpoint.
        ok=persisted&&owner===h.owner()&&(shared||!h.dirty())
        if(ok&&!shared)h.confirmed(feedback)
      }catch{
        // A rendering exception cannot undo an acknowledged transaction.
        if(!ok)h.failed()
      }finally{
        active=undefined
        finish(ok)
        h.state()
      }
    }
    void run()
    h.state()
    return result
  }
  return {save,get pending(){return active?.result}}
}
