// A draft is not an authenticated binding. Only the recovery service may
// persist an explicitly authorised temporary token alongside a connection ID.
export function connectionDraft(server:string,room:string,base:string){
  let endpoint=''
  try{
    const url=new URL(server.trim(),base)
    if(!url.username&&!url.password&&!url.search&&!url.hash&&/^https?:$/.test(url.protocol))
      endpoint=server.trim()
  }catch{/* Leave incomplete input in its control until it is a valid URL. */}
  return {server:endpoint,room:/^[a-zA-Z0-9_-]{1,120}$/.test(room)?room:'',linked:false}
}

export function storeConnectionDraft(storage:Pick<Storage,'getItem'|'setItem'>,key:string,draft:ReturnType<typeof connectionDraft>){
  try{
    const raw=storage.getItem(key)
    // An in-flight reconnection may have completed while this page was open.
    if(raw){
      const current=JSON.parse(raw)
      if(current?.uid||current?.linked)return
    }
    storage.setItem(key,JSON.stringify(draft))
  }catch{/* Denied storage or quota must not prevent manual connection. */}
}
