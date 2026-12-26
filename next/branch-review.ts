import {createRecoveryMerge} from './recovery-merge'
import {showDialog} from './dialog-motion'
import type {Translate} from './projects'

type Snapshot={data:Record<string,unknown>,database?:string}
type Choice={select:HTMLSelectElement}

export async function reviewBranch<T extends Snapshot>(base:T,main:T,branch:T,caption:string,t:Translate,
  kinds:string[],check:(v:unknown)=>void,signal:AbortSignal){
  const dialog=document.createElement('dialog')
  dialog.className='ws-dialog nk-branch-review'
  const form=document.createElement('form')
  form.method='dialog'
  const title=document.createElement('h2')
  title.textContent=t('Merge into a new copy','Unisci in una nuova copia','合并到新副本')
  dialog.setAttribute('aria-label',title.textContent)
  const note=document.createElement('p')
  note.textContent=caption+' · '+t('Both original projects stay unchanged.','Entrambi i progetti originali rimangono invariati.','两个原项目都将保留。')
  form.append(title,note)
  const changes=kinds.filter(k=>JSON.stringify(base.data[k])!==JSON.stringify(branch.data[k]))
  if(base.database!==branch.database)changes.push('database')
  const include=new Map<string,HTMLInputElement>()
  const options=document.createElement('div')
  options.className='ws-row'
  for(const key of changes){
    const label=document.createElement('label')
    const box=document.createElement('input')
    box.type='checkbox'
    box.checked=true
    include.set(key,box)
    label.append(box,' '+key)
    options.append(label)
  }
  const conflicts=document.createElement('section')
  const buttons=document.createElement('div')
  buttons.className='ws-row'
  const make=(key:string,label:string)=>{
    const button=document.createElement('button')
    button.value=key
    button.className=key==='merge'?'btn btn--primary':'btn'
    button.textContent=label
    buttons.append(button)
    return button
  }
  make('cancel',t('Cancel','Annulla','取消'))
  const apply=make('merge',t('Create copy','Crea copia','创建副本'))
  const merger=createRecoveryMerge({kinds,check})
  const choices=new Map<string,Choice>()
  let result:T|undefined
  function pick(path:string[],left:unknown,right:unknown){
    const id=JSON.stringify(path)
    let item=choices.get(id)
    if(!item){
      const label=document.createElement('label')
      const select=document.createElement('select')
      label.append(path.map(key=>key==='#order'?t('Order','Ordine','顺序'):key).join(' / '),select)
      function text(v:unknown){
        if(v===undefined)return t('Deleted','Eliminato','已删除')
        if(path[0]==='database')return 'SQLite'
        if(Array.isArray(v))return v.slice(0,8).map(String).join(' → ').slice(0,120)+(v.length>8?'…':'')
        if(v&&typeof v==='object'){
          const row=v as Record<string,unknown>
          return String(row.name??row.id??t('Keep object','Mantieni oggetto','保留对象')).slice(0,140)
        }
        return JSON.stringify(v).slice(0,140)
      }
      select.add(new Option(t('Choose a value','Scegli un valore','选择保留的值'),''))
      select.add(new Option(t('Parent','Origine','源项目')+' · '+text(left),'left'))
      select.add(new Option(t('Branch','Ramo','分支')+' · '+text(right),'right'))
      select.onchange=e=>{e.stopPropagation();evaluate()}
      conflicts.append(label)
      item={select}
      choices.set(id,item)
    }
    return item.select.value==='right'?'right':'left'
  }
  const warning=document.createElement('p')
  warning.setAttribute('role','status')
  function evaluate(){
    warning.textContent=''
    warning.hidden=true
    const remote:Snapshot={data:{...base.data},database:base.database}
    for(const [key,box] of include)if(box.checked){
      if(key==='database')remote.database=branch.database
      else if(Object.hasOwn(branch.data,key))remote.data[key]=branch.data[key]
      else delete remote.data[key]
    }
    const selected=[...include.values()].some(box=>box.checked)
    result=undefined
    apply.disabled=true
    try{
      const merged=merger.mergeProject({data:base.data,database:base.database},main,remote,
        (path,left,right)=>pick(path,left,right)==='right'?right:left,pick)
      if(selected&&[...choices.values()].every(item=>item.select.value)){
        result=merged
        apply.disabled=false
      }
    }catch{
      warning.hidden=false
      warning.textContent=t('Structural conflict. Deselect the affected model or resolve it in the branch.',
        'Conflitto strutturale. Deseleziona il modello o correggi il ramo.','结构冲突，请取消选择受影响的模型或先在分支内解决。')
    }
  }
  options.onchange=()=>{choices.clear();conflicts.replaceChildren();evaluate()}
  form.append(options,conflicts,warning,buttons)
  if(signal.aborted)return
  dialog.append(form)
  document.body.append(dialog)
  evaluate()
  const cancel=()=>dialog.close()
  signal.addEventListener('abort',cancel,{once:true})
  try{
    const confirmed=await new Promise<boolean>(resolve=>showDialog(dialog,undefined,v=>resolve(v==='merge')))
    if(confirmed&&!signal.aborted)return result
  }finally{signal.removeEventListener('abort',cancel);dialog.remove()}
}
