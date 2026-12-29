import {reactElement,nativeRef,mount as mountRoot} from './react-ui'
import {designIndex,type Row} from './design-index'
import type {Translate} from './projects'

const labels={er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}

export function dependencies(target:HTMLElement,data:unknown,t:Translate){
  const rows=designIndex(data,t)
  const upstream=new Map<Row,Set<Row>>(),downstream=new Map<Row,Set<Row>>()
  const byId=new Map<string,Row|null>()
  for(const row of rows){
    const key=row.tool+':'+row.item.id
    if(row.item.id)byId.set(key,byId.has(key)?null:row)
    upstream.set(row,new Set())
    downstream.set(row,new Set())
  }
  for(const row of rows){
    const connect=(source?:Row|null)=>{
      if(!source)return
      upstream.get(row)!.add(source)
      downstream.get(source)!.add(row)
    }
    for(const source of row.links)connect(source)
    if(row.owner)connect(byId.get(row.tool+':'+row.owner.id))
    if(row.tool==='noer'&&row.item.ref)connect(byId.get('noer:'+row.item.ref))
    if(row.tool==='translater'){
      const fk=row.item._fk
      if(fk?.columnId){
        const column=byId.get('translater:'+fk.columnId)
        if(column&&(!fk.tableId||column.root.id===fk.tableId))connect(column)
      }
      for(const rule of row.item.foreignKeys||[]){
        if(rule.refTableId)connect(byId.get('translater:'+rule.refTableId))
      }
    }
  }
  const name=(row:Row)=>labels[row.tool]+' · '+row.path
  let query='',focus:Row|undefined,limit=24
  function draw(){
    const node=(row:Row)=>reactElement('button',{type:'button',className:'btn btn--sm',onClick:()=>{focus=row;limit=24;draw()}},name(row))
    const result=focus?[]:rows.filter(r=>name(r).toLocaleLowerCase().includes(query))
    const section=(title:string,group:Set<Row>)=>reactElement('section',null,[
      reactElement('strong',null,title+' · '+group.size),...Array.from(group).slice(0,limit).map(node)
    ])
    const more=focus?Math.max(upstream.get(focus)!.size,downstream.get(focus)!.size):result.length
    mountRoot(reactElement('div',{className:'nk-dependency-list'},[
      reactElement('input',{type:'search',placeholder:t('Find an object','Cerca un oggetto','搜索对象'),
        'aria-label':t('Find an object','Cerca un oggetto','搜索对象'),ref:nativeRef({events:{onInput:(event:Event)=>{
          query=(event.target as HTMLInputElement).value.trim().toLocaleLowerCase()
          focus=undefined;limit=24;draw()
        }}})}),
      ...(focus?[
        reactElement('button',{type:'button',className:'btn btn--sm',onClick:()=>{focus=undefined;draw()}},t('All objects','Tutti gli oggetti','全部对象')),
        reactElement('strong',null,name(focus)),...focus.issues.map(issue=>reactElement('p',null,issue)),
        section(t('Upstream','A monte','上游'),upstream.get(focus)!),
        section(t('Downstream','A valle','下游'),downstream.get(focus)!)
      ]:result.slice(0,limit).map(node)),
      more>limit?reactElement('button',{type:'button',className:'btn btn--sm',onClick:()=>{limit+=24;draw()}},t('Show more','Mostra altro','显示更多')):null
    ]),target)
  }
  draw()
}
