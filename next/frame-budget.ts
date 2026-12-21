// Both independently lazy-loaded canvas bundles share a single window queue.
// Input and edge dispatch remain immediate. Only auxiliary work may roll over.
type Job={priority:0|1|2|3,run:()=>void,deadline:number}
function scheduler(){
  const jobs=new Map<number,Job>()
  let sequence=0,frame=0,last=0,period=1000/60,finish=0
  function request(){if(!frame)frame=requestAnimationFrame(flush)}
  function flush(now:number){
    frame=0
    const dt=now-last
    if(last&&dt>=4&&dt<=20)period+=.15*(dt-period)
    last=now
    finish=performance.now()+period*.7
    try{
      const batch=[...jobs].sort((a,b)=>a[1].priority-b[1].priority)
      for(const [id,job] of batch){
        if(!jobs.has(id))continue
        const time=performance.now()
        if(job.priority>=2&&time>=finish&&time<job.deadline)continue
        jobs.delete(id)
        job.run()
      }
    }finally{
      if(jobs.size)request()
    }
  }
  return {
    add(priority:Job['priority'],run:Job['run']){
      const id=++sequence
      jobs.set(id,{priority,run,deadline:performance.now()+(priority===3?120:48)})
      request()
      return id
    },
    cancel(id:number){
      jobs.delete(id)
      if(!jobs.size&&frame){cancelAnimationFrame(frame);frame=0}
    },
    remaining:()=>Math.max(0,finish-performance.now())
  }
}
const scope=window as Window&{nkCanvasBudget?:ReturnType<typeof scheduler>}
export const budget=scope.nkCanvasBudget??=scheduler()
