// PeerJS signalling subset for browser tests only. Never relay application data.
import {WebSocketServer} from 'ws'
const server=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:128*1024})
const clients=new Map()
let drop=process.env.NKDB_RTC_DROP
server.on('listening',()=>console.log(server.address().port))
server.on('connection',(socket,request)=>{
  const id=new URL(request.url,'http://127.0.0.1').searchParams.get('id')
  if(!id||clients.has(id)){
    socket.send(JSON.stringify({type:'ID-TAKEN'}))
    return socket.close()
  }
  clients.set(id,socket)
  socket.on('close',()=>clients.delete(id))
  socket.on('error',()=>socket.close())
  socket.on('message',bytes=>{
    try {
      const {type,dst,payload}=JSON.parse(bytes.toString())
      if(!['OFFER','ANSWER','CANDIDATE','LEAVE'].includes(type))return
      if(type==='OFFER' && id!==clients.keys().next().value && drop===(dst.endsWith('-entry')?'lookup':'dial')){
        drop=undefined
        console.log('dropped')
        return
      }
      const target=clients.get(dst)
      if(target?.readyState===1)target.send(JSON.stringify({type,dst,payload,src:id}))
      else if(type==='OFFER')socket.send(JSON.stringify({type:'EXPIRE',src:dst,dst:id}))
    }catch{socket.close()}
  })
  socket.send(JSON.stringify({type:'OPEN'}))
})
process.stdin.resume()
process.stdin.on('end',()=>process.exit(0))
