import {reactElement,nativeRef,useState,useSyncExternalStore,createStore} from './react-ui'
import type {Translate} from './er-types'
type Layer={name:string,ids:string[],hidden?:boolean}
type Options={world:HTMLElement,t:Translate,project:()=>string|null,load:(key:string)=>unknown,save:(key:string,data:Layer[])=>void,
  select:(ids:string[])=>void,lock:(ids:string[],value:boolean)=>void,locked:(id:string)=>boolean,valid:(id:string)=>boolean}
export function boardLayers(o:Options){
  const {world,t}=o
  const style=document.createElement('style')
  world.append(style)
  let project:string|null|undefined
  const model=createStore<Layer[]>(()=>[])
  function apply(){
    const rules:string[]=[]
    for(const [index,row] of model.getState().entries()){
      const selectors=row.ids.flatMap(id=>{
        const key=CSS.escape(id)
        return ['#erWorld [data-node="'+key+'"]','#erWorld [data-nid="'+key+'"]']
      })
      if(selectors.length)rules.push(selectors.join(',')+'{'+(row.hidden?'visibility:hidden!important':'z-index:'+(index+1))+'}')
    }
    style.textContent=rules.join('\n')
  }
  function sync(){
    if(project===o.project())return
    project=o.project()
    const value=project?o.load('erLayers:'+project):[]
    model.setState(Array.isArray(value)?value.filter(r=>r&&typeof r.name==='string'&&Array.isArray(r.ids)&&r.ids.every((id:unknown)=>typeof id==='string')):[],true)
    apply()
  }
  function menu(selection:string[],close:()=>void){
    sync()
    const scope=project
    return reactElement(function LayerList(){
      const layers=useSyncExternalStore(model.subscribe,model.getState)
      const [name,setName]=useState('')
      const [error,setError]=useState('')
      function update(rows:Layer[]){
        if(scope!==o.project())return
        try{
          if(scope){
            const key='erLayers:'+scope
            o.save(key,rows)
            if(JSON.stringify(o.load(key))!==JSON.stringify(rows))throw Error()
          }
          model.setState(rows,true);apply();setError('');setName('')
        }catch{setError(t('Cannot save layer','Impossibile salvare il livello','无法保存图层'))}
      }
      const button=(label:string,onClick:()=>void,disabled=false)=>reactElement('button',{type:'button',disabled,ref:nativeRef({events:{onClick}})},label)
      const title=t('Selection layers','Livelli di selezione','选区图层')
      return reactElement('details',{'data-board-layers':''},[
        reactElement('summary',null,title+' · '+layers.length),
        reactElement('p',{className:'ct-hint'},t('Visibility and order are personal. Position locks edit the diagram.','Visibilità e ordine personali. I blocchi modificano il diagramma.','显隐和顺序仅自己可见，位置锁会修改模型。')),
        reactElement('input',{placeholder:title,'aria-label':title,maxLength:80,ref:nativeRef({value:name,events:{onInput:(e:Event)=>setName((e.target as HTMLInputElement).value)}})}),
        button(t('Group selection','Raggruppa selezione','选区建组'),()=>update([...layers,{name:name.trim(),ids:selection}]),
          !selection.length||!name.trim()||layers.some(r=>r.name===name.trim())),
        error?reactElement('p',{role:'alert'},error):null,
        ...layers.map((row,i)=>{
          const ids=row.ids.filter(o.valid),locked=ids.length>0&&ids.every(o.locked)
          const rest=layers.filter(v=>v!==row)
          return reactElement('div',{key:row.name},[
            reactElement('strong',null,row.name+' · '+ids.length+'/'+row.ids.length),
            reactElement('div',{className:'ct-grid'},[
              button(t('Select','Seleziona','选中'),()=>{close();o.select(ids)},!ids.length||row.hidden),
              button(row.hidden?t('Show','Mostra','显示'):t('Hide','Nascondi','隐藏'),()=>update(layers.map(v=>v===row?{...row,hidden:!row.hidden}:v))),
              button(locked?t('Unlock','Sblocca','解锁'):t('Lock position','Blocca posizione','锁定位置'),()=>{close();o.lock(ids,!locked)},!ids.length),
              button(t('Bring to front','Porta in primo piano','置顶'),()=>update([...rest,row]),i===layers.length-1),
              button(t('Ungroup','Separa','取消分组'),()=>update(rest))
            ])
          ])
        })
      ])
    },null)
  }
  return {sync,menu,destroy:()=>style.remove()}
}
