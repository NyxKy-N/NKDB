// Run only with a disposable copy. No connection to the old HTTP server.
const {app, BrowserWindow, session}=require('electron')
const fs=require('node:fs'),path=require('node:path')
const root=process.argv.at(-1)
if(!path.basename(root).startsWith('nkdb-import-'))throw Error('Missing private staging directory')
app.setPath('userData',root)
if(process.platform==='darwin')app.dock?.hide()
app.disableHardwareAcceleration()
const seed=process.argv.includes('--fixture')
async function read(seed){
  if(seed)localStorage.setItem('designerdb:v1:draft:notes',JSON.stringify({kind:'notes',data:{text:location.port==='17874'?'旧项目':'第二份'}}))
  const rows=[]
  for(const key of Object.keys(localStorage)){
    if(key==='deepdb:2:projects'||/^designerdb:v1:(draft|index|er|noer|ra|translater|sql|nf|documents|study|notes|layout|report):/.test(key))
      rows.push({key,value:localStorage.getItem(key),revision:0})
  }
  if(seed||(await indexedDB.databases()).some(d=>d.name==='deepDB-studio')){
    const db=await new Promise((ok,no)=>{
      const q=indexedDB.open('deepDB-studio')
      q.onupgradeneeded=()=>q.result.createObjectStore('files')
      q.onerror=no;q.onsuccess=()=>ok(q.result)
    })
    await new Promise((ok,no)=>{
      const tx=db.transaction('files',seed?'readwrite':'readonly')
      tx.oncomplete=ok;tx.onabort=no
      const store=tx.objectStore('files')
      if(seed){
        store.put(new Uint8Array([0,127,255]),'local/db')
        store.put([{label:'Legacy',obj:{database:{value:'AH//'}}}],'local/history')
      }
      const q=store.openCursor()
      q.onsuccess=()=>{
        const c=q.result
        if(!c)return
        const k=c.key
        if(typeof k==='string'&&/^[^/]+\/(history|db)$/.test(k)){
          const v=c.value
          let value
          if(k.endsWith('/db')){
            if(!(v instanceof Uint8Array||v instanceof ArrayBuffer))return tx.abort()
            const b=new Uint8Array(v),parts=[]
            for(let i=0;i<b.length;i+=16000)parts.push(String.fromCharCode(...b.subarray(i,i+16000)))
            value=btoa(parts.join(''))
          }else{
            if(!Array.isArray(v))return tx.abort()
            const pool=[],index=new Map()
            for(const r of v){
              const d=r.obj?.database?.value
              if(typeof d!=='string')continue
              if(!index.has(d))index.set(d,pool.push(d)-1)
              r.obj.database={pool:index.get(d)}
            }
            value=JSON.stringify({pool,rows:v})
          }
          rows.push({key:'file:'+k,value,revision:0})
        }
        c.continue()
      }
    })
    db.close()
  }
  return rows
}
app.whenReady().then(async()=>{
  const s=session.defaultSession
  s.protocol.handle('http',()=>new Response('<!doctype html>',{headers:{'content-type':'text/html','content-security-policy':"default-src 'none'"}}))
  const w=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
  let result=[]
  for(let port=17872;port<=17892;port++){
    if(seed&&port!==17874&&port!==17875)continue
    await w.loadURL('http://127.0.0.1:'+port+'/index.html')
    const rows=await w.webContents.executeJavaScript('('+read+')('+seed+')')
    if(!rows.length)continue
    result.push(rows)
  }
  s.flushStorageData()
  fs.writeFileSync(path.join(root,'snapshot.json'),JSON.stringify(result))
  app.quit()
}).catch(()=>app.exit(1))
setTimeout(()=>app.exit(2),60000).unref()
