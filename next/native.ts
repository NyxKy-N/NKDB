import {invoke,isTauri} from '@tauri-apps/api/core'
import {h,render} from 'vue'
type Project={name:string,format:string,data:object}
type WSApi={t:(en:string,it:string,zh:string)=>string,create:(name:string,project:Project)=>Promise<string>}
type RecordRow=[string,string,string]

if(isTauri()){
  const ws=(window as unknown as {WS:WSApi}).WS
  const t=ws.t
  // The workspace owns ordering. Never convert a rejected backup into a saved version.
  let pending=Promise.resolve()
  const warn=()=>alert(t('Local backup failed. Export a copy.','Backup locale non riuscito. Esporta una copia.','本机备份失败，请导出副本。'))
  Object.assign(window,{nkStore(id:string,project:Project){
    const payload=JSON.stringify(project)
    const write=invoke<void>('store_project',{id,payload})
    pending=write.catch(()=>{})
    return write
  }})
  async function browse(){
    try{
      await pending
      const rows=await invoke<RecordRow[]>('list_projects')
      const dialog=document.createElement('dialog')
      dialog.className='ws-dialog'
      const close=()=>dialog.close()
      dialog.onclose=()=>{render(null,dialog);dialog.remove()}
      const restore=async(id:string)=>{
        try{
          const obj=JSON.parse(await invoke<string>('read_project',{id}))
          await ws.create(obj.name+t(' (copy)',' (copia)','（副本）'),obj)
          close()
        }catch{warn()}
      }
      render(h('section',[
        h('h2',t('Restore as copy','Ripristina come copia','恢复为副本')),
        rows.length?rows.map(([id,name,date])=>h('p',[h('button',{class:'btn',onClick:()=>restore(id)},name+(id.startsWith('previous:')?t(' · Previous backup',' · Backup precedente',' · 上一份备份'):'')+' · '+new Date(date).toLocaleString())])):h('p',t('No backups yet','Nessun backup','暂无备份')),
        h('button',{class:'btn',onClick:close},t('Close','Chiudi','关闭'))
      ]),dialog)
      document.body.append(dialog)
      dialog.showModal()
    }catch{warn()}
  }
  new MutationObserver(()=>{
    const nav=document.querySelector('.ws-tabs')
    if(!nav||nav.querySelector('[data-native]'))return
    const host=document.createElement('span')
    host.dataset.native=''
    render(h('button',{class:'btn',onClick:browse},t('Local backups','Backup locali','本机备份')),host)
    nav.append(host)
  }).observe(document.querySelector('#view')!,{subtree:true,childList:true})
}
