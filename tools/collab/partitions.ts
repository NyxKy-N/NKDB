// Optional encrypted v6 extension. Unknown control kinds are ignored by
// previous clients. The sender falls back to the unmodified v1 seed.
export const OFFER=19, ACCEPT=20, STATE_V2=21, REPAIR=22
type Send=(to:string,packet:Uint8Array)=>unknown
type Frames=Uint8Array[]
type Stream={parts:Frames,recipients:Map<string,number>,until:number}
type Timer=ReturnType<typeof setTimeout>
type Retry={id:number,round:number,tail:boolean,waited?:boolean,timer?:Timer}

export function partitions(send:Send,missing:(peer:string,id:number)=>number[]|undefined) {
  const delayed=new Map<string,Timer>()
  const accepted=new Set<string>()
  const recent=new Map<number,Stream>()
  // A fragmented edit may arrive between two pieces of the seed. Track
  // repairs by transfer too, so another completion cannot cancel the seed.
  const requests=new Map<string,Map<number,Retry>>()
  let cleanup:Timer|undefined
  function prune(){
    const now=performance.now()
    for(const [id,item] of recent)if(item.until<=now)recent.delete(id)
    cleanup=recent.size?setTimeout(prune,1000):undefined
  }
  function stop(peer:string,id?:number){
    const active=requests.get(peer)
    if(!active)return
    if(id===undefined){
      for(const retry of active.values())clearTimeout(retry.timer)
      active.clear()
    }else{
      clearTimeout(active.get(id)?.timer)
      active.delete(id)
    }
    if(!active.size)requests.delete(peer)
  }
  function release(peer:string){
    stop(peer)
    clearTimeout(delayed.get(peer))
    delayed.delete(peer)
    accepted.delete(peer)
    for(const item of recent.values())item.recipients.delete(peer)
  }
  function clear(){
    for(const id of requests.keys())stop(id)
    for(const timer of delayed.values())clearTimeout(timer)
    clearTimeout(cleanup)
    cleanup=undefined
    accepted.clear()
    delayed.clear()
    recent.clear()
  }
  return {
    clear, release,
    offer(peer:string,legacy:()=>void){
      if(delayed.has(peer))return
      // A v6 client without this extension retries discovery at 320 ms.
      // Leave room for encoding and transmitting its conventional seed.
      delayed.set(peer,setTimeout(()=>{
        delayed.delete(peer)
        legacy()
      },190))
      send(peer,Uint8Array.of(OFFER))
    },
    accept(peer:string){
      if(!delayed.has(peer))return false
      clearTimeout(delayed.get(peer))
      delayed.delete(peer)
      return true
    },
    request(peer:string){
      if(accepted.size>=64&&!accepted.has(peer))return
      accepted.add(peer)
      send(peer,Uint8Array.of(ACCEPT))
    },
    expecting(peer:string){return accepted.has(peer)},
    // Reuse encrypted-channel framing. Retain at most two immutable sets
    // of compressed fragments, never the clear project or invitation.
    remember(peer:string,parts:Frames){
      if(parts.length<2||parts[0][0]!==11)return
      const first=parts[0]
      const id=new DataView(first.buffer,first.byteOffset).getUint32(2)
      const now=performance.now()
      let item=recent.get(id)
      if(!item||item.parts!==parts){
        if(recent.size>=2)recent.delete(recent.keys().next().value!)
        item={parts,recipients:new Map(),until:now+6000}
        recent.set(id,item)
      }
      item.recipients.set(peer,0)
      item.until=now+6000
      cleanup??=setTimeout(prune,1000)
    },
    // Requests only address the requesting peer's own recent seed.
    // Reject invalid indices, duplicates and repeat bursts in their entirety.
    replay(peer:string,body:Uint8Array){
      if(body.length<6||body.length>196||body.length%2)return
      const view=new DataView(body.buffer,body.byteOffset,body.byteLength)
      const item=recent.get(view.getUint32(0))
      if(!item||item.until<=performance.now())return
      const count=item.recipients.get(peer)
      if(count===undefined||count>=4)return
      const out:Frames=[]
      let last=-1
      for(let pos=4;pos<body.length;pos+=2){
        const index=view.getUint16(pos)
        if(index<=last||index>=item.parts.length)return
        last=index
        out.push(item.parts[index])
      }
      item.recipients.set(peer,count+1)
      return out
    },
    // A partial sequence has no model visibility. Ask for gaps after the
    // burst settles. The ordinary HELLO timer still covers a lost offer or
    // an entirely lost seed, as well as an expired fragment cache.
    progress(peer:string,id:number,complete:boolean,tail=false){
      if(!accepted.has(peer))return
      if(complete){stop(peer,id);return}
      const active=requests.get(peer)??new Map<number,Retry>()
      let retry=active.get(id)
      if(!retry){
        // Bound timer ownership even if a peer repeatedly begins transfers.
        if(active.size>=4)return
        retry={id,round:0,tail}
        active.set(id,retry)
        requests.set(peer,active)
      }
      const job=retry
      job.tail ||= tail
      // An initial gap is cheap to report. Repeating it too quickly races
      // the host while it builds the next guest's canvas or checkpoint.
      function schedule(delay=job.round===0 ? (job.tail?120:520) : Math.min(2000,1600*2**(job.round-1))){
        clearTimeout(job.timer)
        if(job.round>=4)return stop(peer,id)
        job.timer=setTimeout(()=>{
          const offsets=missing(peer,id)
          if(!offsets?.length)return stop(peer,id)
          // A short final frame may overtake an entire backlogged burst.
          // Give broad gaps one extra window, not repeated near-full replays.
          if(job.tail && offsets.length>2 && !job.waited){
            job.waited=true
            return schedule(1580)
          }
          const packet=new Uint8Array(5+offsets.length*2)
          packet[0]=REPAIR
          const view=new DataView(packet.buffer)
          view.setUint32(1,id)
          offsets.forEach((v,i)=>view.setUint16(5+i*2,v))
          job.round++
          send(peer,packet)
          schedule()
        // Until the last frame arrives, unobserved offsets could still
        // be queued behind the encrypted transport. Give them time.
        },delay)
      }
      schedule()
    }
  }
}
