export function loadRoomTransport(scripts:Record<string,Promise<void>>){
  function load(name:string) {
    return (scripts[name] ||= new Promise<void>((resolve, reject) => {
      const route=location.hash
      const invited=/^#\/tools\/er\?join=[a-f0-9]{32}\.[a-f0-9]{32}$/.test(route)
      function request(retry:boolean){
        const script=document.createElement('script')
        script.onload=()=>{script.onload=script.onerror=null;resolve()}
        script.onerror=()=>{
          script.remove()
          if(invited&&!retry&&navigator.onLine&&location.hash===route){
            window.setTimeout(()=>{
              if(location.hash===route)request(true)
              else {delete scripts[name];reject(Error(name))}
            },180+Math.floor(Math.random()*100))
          }else {delete scripts[name];reject(Error(name))}
        }
        script.src='assets/js/'+name+'.js'+(retry?'?retry=1':'')
        document.head.appendChild(script)
      }
      request(false)
    }));
  }

  const sync=load('sync.min')
  if(typeof window.RTCPeerConnection!=='function')return sync
  return Promise.all([sync,load('peerjs.min').catch(()=>{})])
}
