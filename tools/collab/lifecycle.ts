export type Phase='IDLE'|'CONNECTING'|'SYNCING'|'READY'|'RESTORING'|'RECONNECTING'|'OFFLINE'|'CLOSED'
type EventCode=Phase|'SUBSCRIBE_FAILED'|'SUBSCRIBED'|'PAINT_FAILED'|'CHECKPOINT_FAILED'|'RESTORE_FAILED'|'RESTORE_VERIFIED'
let epoch=0
export class Lifecycle {
  readonly epoch=++epoch
  private readonly controller=new AbortController()
  private trace:{code:EventCode,ms:number}[]=[]
  private prior:Phase='IDLE'
  private linked=false
  private job?:{id:string,result:Promise<boolean>}
  constructor(){this.transition('CONNECTING')}
  get restoring(){return !!this.job}
  get phase():Phase{return this.controller.signal.aborted?'CLOSED':this.job?'RESTORING':this.prior}
  diagnostics(){return {phase:this.phase,epoch:this.epoch,events:this.trace.map(e=>({...e}))}}
  note(code:EventCode){
    if(this.trace.length>=64)this.trace.shift()
    this.trace.push({code,ms:Math.round(performance.now())})
  }
  private transition(phase:Phase){
    if(this.prior!==phase){this.prior=phase;this.note(phase)}
  }
  network(online:boolean,linked:boolean,ready:boolean,pending:boolean){
    if(this.controller.signal.aborted)return
    this.linked ||= linked
    this.transition(!online&&!linked?'OFFLINE':!linked?(this.linked?'RECONNECTING':'CONNECTING'):
      !ready||pending?'SYNCING':'READY')
  }
  run(id:string,apply:()=>Promise<boolean>){
    this.assertActive()
    if(this.job){
      if(this.job.id===id)return this.job.result
      throw Error('Restore already running')
    }
    this.note('RESTORING')
    const result=Promise.resolve().then(()=>{this.assertActive();return apply()})
      .then(ok=>{this.assertActive();this.note(ok?'RESTORE_VERIFIED':'RESTORE_FAILED');return ok},
        error=>{if(!this.controller.signal.aborted)this.note('RESTORE_FAILED');throw error})
      .finally(()=>{this.job=undefined})
    this.job={id,result}
    return result
  }
  assertActive(){this.controller.signal.throwIfAborted()}
  close(){this.controller.abort();this.transition('CLOSED')}
}
