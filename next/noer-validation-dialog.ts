import {generateSampleDocument,validateDocument,type Collection} from './noer-schema'
import type {Translate} from './projects'

type ValidationUI={
  toast:(message:string,status?:string)=>void
  modal:(props:{title:string,body:string,wide?:boolean,onMount:(panel:HTMLElement,close:()=>void)=>void})=>void
}

// Resolve references at validation time so an open inspector never caches a stale key type.
export function validationDialog(col:Collection,collectionKeyMap:()=>Map<string,string>,ui:ValidationUI,
  t:Translate,esc:(value:string)=>string,copy:(text:string)=>Promise<boolean>){
  ui.modal({
    title:t('Validate JSON sample · ','Valida esempio JSON · ','校验 JSON 样本 · ')+col.name,
    wide:true,
    body:'<div style="display:grid;gap:10px">'
      +'<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">'
      +'<button type="button" class="btn btn--sm" data-vj-gen>'+esc(t('Generate sample','Genera esempio','生成示例'))+'</button>'
      +'<button type="button" class="btn btn--sm btn--primary" data-vj-run>'+esc(t('Validate','Valida','校验'))+'</button>'
      +'<button type="button" class="btn btn--sm" data-vj-copy>'+esc(t('Copy JSON','Copia JSON','复制 JSON'))+'</button>'
      +'</div>'
      +'<textarea data-vj-input spellcheck="false" style="width:100%;min-height:220px;font-family:var(--mono);font-size:12px;line-height:1.45;padding:10px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--surface);color:var(--ink);box-sizing:border-box;resize:vertical"></textarea>'
      +'<div data-vj-out style="display:grid;gap:6px;max-height:180px;overflow:auto;padding:8px 10px;border-radius:var(--radius-sm);border:1px solid var(--border);background:var(--surface)"></div>'
      +'<div style="display:flex;justify-content:flex-end">'
      +'<button type="button" class="btn" data-vj-close>'+esc(t('Close','Chiudi','关闭'))+'</button>'
      +'</div></div>',
    onMount(panel,close){
      const ta=panel.querySelector<HTMLTextAreaElement>('[data-vj-input]')!
      const out=panel.querySelector<HTMLElement>('[data-vj-out]')!
      const genBtn=panel.querySelector<HTMLButtonElement>('[data-vj-gen]')!
      const runBtn=panel.querySelector<HTMLButtonElement>('[data-vj-run]')!
      const copyBtn=panel.querySelector<HTMLButtonElement>('[data-vj-copy]')!
      const closeBtn=panel.querySelector<HTMLButtonElement>('[data-vj-close]')!
      out.setAttribute('role','status')

      const runCheck=()=>{
        out.replaceChildren()
        let parsed:unknown
        try{
          if(ta.value.length>2**20||new TextEncoder().encode(ta.value).length>2**20)throw Error('JSON > 1 MiB')
          parsed=JSON.parse(ta.value)
        }catch(err){
          const msg=document.createElement('div')
          msg.style.cssText='color:var(--danger);font-size:12.5px;font-weight:600'
          msg.textContent=t('JSON syntax error: ','Errore sintassi JSON: ','JSON 语法错误：')+(err instanceof Error?err.message:String(err))
          out.append(msg)
          return
        }
        const res=validateDocument(col,parsed,collectionKeyMap())
        if(res.ok){
          const pass=document.createElement('div')
          pass.style.cssText='color:var(--ok);font-size:12.5px;font-weight:600'
          pass.textContent='✓ '+t('Valid document for collection "'+col.name+'".','Documento valido per la collezione "'+col.name+'".','校验通过：该 JSON 文档符合集合「'+col.name+'」的模式约束。')
          out.append(pass)
        }else{
          const head=document.createElement('div')
          head.style.cssText='color:var(--danger);font-size:12.5px;font-weight:600'
          head.textContent='✕ '+t(res.errors.length+' validation error(s)','Errori di validazione: '+res.errors.length,'发现 '+res.errors.length+' 处校验错误')
          out.append(head)
          let cursor=0
          const more=document.createElement('button')
          more.type='button'
          more.className='btn btn--sm'
          more.textContent=t('Show more errors','Mostra altri errori','显示更多错误')
          const appendPage=()=>{
            const page=res.errors.slice(cursor,cursor+50)
            cursor+=page.length
            const batch=document.createDocumentFragment()
            for(const e of page){
              const row=document.createElement('div')
              row.style.cssText='display:flex;gap:8px;align-items:baseline;font-size:12px;border-top:1px solid var(--border);padding-top:4px'
              const pathEl=document.createElement('code')
              pathEl.style.cssText='font-family:var(--mono);font-weight:600;color:var(--ink);white-space:normal;overflow-wrap:anywhere'
              pathEl.textContent=e.path
              const msgEl=document.createElement('span')
              msgEl.style.cssText='color:var(--danger);overflow-wrap:anywhere'
              msgEl.textContent=e.message
              row.append(pathEl,msgEl)
              batch.append(row)
            }
            out.insertBefore(batch,more)
            if(cursor>=res.errors.length)more.remove()
          }
          more.onclick=appendPage
          out.append(more)
          appendPage()
        }
      }

      const generate=()=>{
        try{
          ta.value=JSON.stringify(generateSampleDocument(col,collectionKeyMap()),null,2)
          runCheck()
        }catch(error){
          out.textContent=t('Cannot generate a valid sample. Check constraints and size limits.','Impossibile generare un esempio valido. Controlla vincoli e limiti.','无法生成有效示例，请检查约束和生成上限。')+' '+(error instanceof Error?error.message:'')
        }
      }
      genBtn.onclick=generate
      ta.oninput=()=>out.replaceChildren()
      runBtn.onclick=runCheck
      copyBtn.onclick=()=>{
        void copy(ta.value).then(ok=>ui.toast(ok?t('Copied JSON','JSON copiato','已复制 JSON'):t('Copy failed','Copia non riuscita','复制失败'),ok?'ok':'err'))
      }
      closeBtn.onclick=close
      generate()
    }
  })
}
