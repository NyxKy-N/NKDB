import {h,render,type VNode} from 'vue'
import {mountEdges} from './edges'
type Item={id:string,name:string}
type Model={entities:(Item&{attributes:unknown[]})[],relationships:(Item&{participants:unknown[]})[],isas:(Item&{childIds:string[]})[]}
type Target={ntype:string,id:string,attrId?:string}
type Issue={level:string,msg:string,target?:Target}
type Translate=(en:string,it:string,zh:string)=>string

function mountPanels(root:HTMLElement,t:Translate){
  let showingOverview=false
  const tree=root.querySelector<HTMLElement>('#erOutline')!
  const checks=root.querySelector<HTMLElement>('#erTabChecks')!
  const locate=({ntype,id,attrId}:Target)=>({'data-attr-id':attrId,'data-act':'locate','data-ntype':ntype,'data-id':id})
  return {
    overview(box:HTMLElement,m:Model&{name:string},count:number|null){
      if(!showingOverview)box.replaceChildren()
      showingOverview=true
      const data=[
        [t('Model name','Nome modello','模型名'),m.name],
        [t('Entities','Entità','实体'),m.entities.length],
        [t('Relationships','Associazioni','关系'),m.relationships.length],
        ['ISA',m.isas.length]
      ]
      if(count!==null)data.push([t('Checks','Controlli','检查'),count])
      render(h('div',{class:'insp'},[
        h('div',{class:'insp-empty'},t('Select a diagram element to edit it.','Seleziona un elemento per modificarlo.','点击画布元素编辑属性。')),
        h('div',{class:'insp-section'},[
          h('div',{class:'insp-title'},t('Current model','Modello corrente','当前模型')),
          h('div',{class:'kv-list'},data.map(([key,value])=>h('div',{class:'kv'},[h('span',{class:'k'},key),h('span',{class:'v'},value)])))
        ]),
        h('div',{class:'insp-section'},[
          h('div',{class:'insp-title'},t('Editing','Modifica','编辑')),
          h('div',{class:'hint'},t('Use the toolbar to add entities. Double-click a name to rename it.','Usa la barra per aggiungere entità. Fai doppio clic su un nome per modificarlo.','通过工具栏添加实体，双击名称即可修改。'))
        ])
      ]),box)
    },
    clearOverview(box:HTMLElement){if(showingOverview)render(null,box);showingOverview=false},
    outline(m:Model,selection?:Target){
      const row=(item:Item,ntype:string,name:string,count:string)=>h('button',{
        ...locate({ntype,id:item.id}),key:ntype+':'+item.id,
        class:['outline-item',selection?.ntype===ntype&&selection.id===item.id?'active':'']
      },[h('span',{class:'oi-name'},name),h('span',{class:'oi-meta'},count)])
      const rows=[
        ...m.entities.map(e=>row(e,'entity',e.name,String(e.attributes.length))),
        ...m.relationships.map(r=>row(r,'relationship','◇ '+r.name,r.participants.length+t(' sides',' estremi','端'))),
        ...m.isas.map(a=>row(a,'isa','△ '+a.name,a.childIds.length+t(' children',' figli',' 子')))
      ]
      // A fragment keeps existing delegated editor actions and list styling.
      render(h(Fragment,null,rows.length?rows:[h('div',{class:'hint'},t('Add an element above to begin.','Aggiungi un elemento per iniziare.','点击上方按钮添加元素。'))]),tree)
    },
    checks(m:Model,issues:Issue[],tables:number,options?:VNode){
      const stats=[
        [t('Entities','Entità','实体'),m.entities.length],
        [t('Relationships','Relazioni','关系'),m.relationships.length],
        ['ISA',m.isas.length],
        [t('Attributes','Attributi','属性'),m.entities.reduce((n,e)=>n+e.attributes.length,0)],
        [t('Generated tables','Tabelle generate','生成表'),tables]
      ]
      render(h('div',{class:'insp'},[
        h('div',{class:'insp-section'},[
          h('div',{class:'insp-title'},[t('Model checks','Controlli del modello','模型检查')+' ',h('span',{class:'hint'},issues.length)]),
          options,
          issues.length?h('div',{class:'check-list'},issues.map(c=>h('div',{class:['check-item',c.level]},[
            h('span',{class:'cdot'}),h('span',{class:'cmsg'},[h('small',{class:'hint'},(c.level==='err'?t('Error','Errore','错误'):c.level==='warn'?t('Warning','Avviso','警告'):c.level==='suggestion'?t('Suggestion','Suggerimento','建议'):t('Info','Info','信息'))+' · '),c.msg]),
            c.target?h('button',{class:'cgo',...locate(c.target)},t('Locate','Trova','定位')):null
          ]))):h('div',{class:'check-ok'},t('✓ No issues found.','✓ Nessun problema.','✓ 没有发现问题。'))
        ]),
        h('div',{class:'insp-section'},[
          h('div',{class:'insp-title'},t('Overview','Riepilogo','模型概况')),
          h('div',{class:'kv-list'},stats.map(([label,value])=>h('div',{class:'kv'},[h('span',{class:'k'},label),h('span',{class:'v'},value)])))
        ])
      ]),checks)
    },
    destroy(){render(null,tree);if(checks)render(null,checks)}
  }
}
import {Fragment} from 'vue'
Object.assign(window,{nkPanels:mountPanels,nkEdges:mountEdges})
type Collection=Item&{fields:{type:string}[]}
function collections(host:HTMLElement,items:Collection[],active:string,t:Translate){
  render(h(Fragment,null,items.length?items.map(c=>{
    const refs=c.fields.filter(f=>f.type==='ref').length
    return h('div',{key:c.id,class:['outline-item',c.id===active?'active':''],'data-act':'locate','data-id':c.id},[
      h('span',{class:'oi-name'},c.name),
      h('span',{class:'oi-meta'},c.fields.length+(refs?' · '+refs+' ref':'')),
      h('button',{class:'icon-x del','data-act':'del-col','data-id':c.id,title:t('Delete collection','Elimina raccolta','删除集合'),
        style:'border:0;background:transparent;color:var(--muted);cursor:pointer'},'✕')
    ])
  }):[h('div',{class:'hint'},t('No collections','Nessuna raccolta','还没有集合'))]),host)
}
function algebra(host:HTMLElement,rows:{id:string,depth:number,text:string}[],active:string,t:Translate){
  render(h(Fragment,null,rows.length?rows.map(row=>h('div',{
    key:row.id,class:['outline-item',active===row.id?'active':''],'data-act':'locate','data-id':row.id,
    style:{paddingLeft:(8+row.depth*12)+'px'}
  },[h('span',{class:'oi-name','data-i18n':'1'},row.text)])):[h('div',{class:'store-empty'},t('No nodes','Nessun nodo','还没有节点'))]),host)
}
function validation(host:HTMLElement,issues:{lv:string,msg:string}[]|null,t:Translate){
  if(!issues){render(null,host);return}
  const errors=issues.filter(x=>x.lv==='err').length
  const warnings=issues.filter(x=>x.lv==='warn').length
  const label=errors||warnings?
    t('Errors','Errori','错误')+' '+errors+' · '+t('Warnings','Avvisi','警告')+' '+warnings:
    t('Ready to export','Pronto per esportare','可以导出')
  render(h(Fragment,null,[
    h('div',{class:['tr-done-head',errors?'err':warnings?'warn':'ok'],role:'status'},label),
    h('ul',{class:'tr-issues'},issues.map(x=>h('li',{class:['tr-issue',x.lv]},[h('span',{class:'tr-dot'}),h('span',x.msg)])))
  ]),host)
}
function room(host:HTMLElement,tools:Record<string,string>,active:string){
  render(h(Fragment,null,Object.entries(tools).map(([key,name])=>h('a',{
    key,href:'#/tools/'+key,'aria-current':active===key?'page':undefined
  },name))),host)
}
declare const __EXAM__:boolean
Object.assign(window,{nkTools:{collections,algebra,validation:__EXAM__?undefined:validation,room}})

export type { mountPanels }
