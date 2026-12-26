import {h,render,type VNode} from 'vue'
import {springOpen} from './container-motion'
import {effect} from './surface-effect'
import {mountEdges} from './edges'
type Item={id:string,name:string}
type Model={entities:(Item&{attributes:unknown[]})[],relationships:(Item&{participants:unknown[]})[],isas:(Item&{childIds:string[]})[]}
type Target={ntype:string,id:string,attrId?:string,participantId?:string}
type Issue={level:string,msg:string,target?:Target,fix?:string}
type Translate=(en:string,it:string,zh:string)=>string

function mountPanels(tree:HTMLElement,checks:HTMLElement,t:Translate){
  let showingOverview=false
  // The model labels are user data. Count suffixes and empty hints use t().
  tree.dataset.i18nSkip=''
  type Row={id:string,kind:string,name:string,count:string,active:boolean,vnode:VNode}
  let query='',type=''
  const filter=()=>{
    const find=t('Search model','Cerca nel modello','搜索模型')
    const options=[['',t('All','Tutti','全部')],['entity',t('Entities','Entità','实体')],['relationship',t('Relations','Relazioni','关系')],['isa','ISA']]
    const index=options.findIndex(([key])=>key===type)
    function choose(key:string){
      if(type===key)return
      const mark=tree.querySelector<HTMLElement>('.nk-outline-track i')
      const from=mark?.getBoundingClientRect()
      type=key
      draw()
      if(!mark||!from||!mark.isConnected)return
      const to=mark.getBoundingClientRect()
      if(to.width)effect(mark,'hover',[{transform:'translateX('+(from.x-to.x)+'px) scaleX('+from.width/to.width+')'},{transform:'none'}],215,springOpen)
    }
    return h('div',{key:'filters',class:'nk-outline-filter'},[
      h('input',{type:'search',placeholder:find,'aria-label':find,value:query,onInput:(e:Event)=>{
        query=(e.target as HTMLInputElement).value
        draw()
      }}),
      h('div',{class:'nk-outline-track',role:'group','aria-label':t('Filter by type','Filtra per tipo','按类型筛选')},[
        h('i',{'aria-hidden':'true',style:{gridColumn:String(index+1)}}),
        ...options.map(([key,title],i)=>h('button',{key,title,type:'button',style:{gridColumn:String(i+1)},
          'aria-pressed':type===key,onClick:()=>choose(key)},title))
      ])
    ])
  }
  function draw(){
    const term=query.trim().toLowerCase()
    const rows=term||type?previous.filter(r=>(!type||type===r.kind)&&r.name.toLowerCase().includes(term)):previous
    const children=[filter()]
    if(!rows.length)children.push(h('div',{class:'hint'},previous.length?t('No matches','Nessun risultato','无匹配结果'):t('Add an element above to begin.','Aggiungi un elemento per iniziare.','点击上方按钮添加元素。')))
    if(rows.length<=256)children.push(...rows.map(r=>r.vnode))
    else{
      for(let start=0;start<rows.length;){
        const kind=rows[start].kind
        let end=start
        while(end<rows.length&&end<start+32&&rows[end].kind===kind)end++
        children.push(h('div',{key:'chunk:'+kind+':'+rows[start].id,style:{
          display:'grid',gap:'2px',minWidth:0,contentVisibility:'auto',
          containIntrinsicBlockSize:'auto '+(32*(end-start)-2)+'px'
        }},rows.slice(start,end).map(r=>r.vnode)))
        start=end
      }
    }
    render(h(Fragment,null,children),tree)
  }
  let previous:Row[]=[]
  let byKey=new Map<string,Row>()
  const locate=({ntype,id,attrId,participantId}:Target)=>({'data-participant-id':participantId,'data-attr-id':attrId,'data-act':'locate','data-ntype':ntype,'data-id':id})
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
      ]),box)
    },
    clearOverview(box:HTMLElement){if(showingOverview)render(null,box);showingOverview=false},
    outline(m:Model,selection?:Target){
      const rows:Row[]=[]
      let changed=false
      function add(item:Item,kind:string,name:string,count:string){
        const old=byKey.get(kind+':'+item.id)
        if(old!==previous[rows.length])changed=true
        const active=selection?.ntype===kind&&selection.id===item.id
        if(old&&old.id===item.id&&old.kind===kind&&old.name===name&&old.count===count&&old.active===active){
          rows.push(old)
          return
        }
        changed=true
        rows.push({id:item.id,name,kind,count,active,vnode:h('button',{
          ...locate({ntype:kind,id:item.id}),key:kind+':'+item.id,
          class:['outline-item',active?'active':'']
        },[h('span',{class:'oi-name'},name),h('span',{class:'oi-meta'},count)])})
      }
      const sides=t(' sides',' estremi','端'),children=t(' children',' figli',' 子')
      for(const e of m.entities)add(e,'entity',e.name,String(e.attributes.length))
      for(const r of m.relationships)add(r,'relationship','◇ '+r.name,r.participants.length+sides)
      for(const a of m.isas)add(a,'isa','△ '+a.name,a.childIds.length+children)
      if(!changed&&rows.length&&rows.length===previous.length)return
      previous=rows
      byKey=new Map(rows.map(row=>[row.kind+':'+row.id,row]))
      draw()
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
            h('span',{class:'cdot'}),h('span',{class:'cmsg'},[h('small',{class:'hint'},(c.level==='err'?t('Error','Errore','错误'):c.level==='warn'?t('Warning','Avviso','警告'):c.level==='suggestion'?t('Suggestion','Suggerimento','建议'):t('Info','Info','信息'))+' · '),c.msg,c.fix?h('span',{class:'nk-resolution'},c.fix):null]),
            c.target?h('button',{class:'cgo',...locate(c.target)},t('Locate','Trova','定位')):null
          ]))):h('div',{class:'check-ok',key:'ok'},[
            h('svg',{'aria-hidden':'true',viewBox:'0 0 24 24',width:17,height:17},[
              h('path',{d:'M4 13L10 19L21 5',pathLength:'1','stroke-dasharray':'1',
                onVnodeMounted:({el})=>{if(el instanceof Element)effect(el,'nodes',[{strokeDashoffset:1},{strokeDashoffset:0}],200,'cubic-bezier(.22,1,.36,1)')}})
            ]),t('No issues found.','Nessun problema.','没有发现问题。')
          ])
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
type DocField={type:string,itemType?:string,children?:DocField[]}
type Collection=Item&{fields:DocField[]}
function countRefs(items:DocField[],depth=0):number{
  if(depth>32)return 0
  let n=0
  for(const f of items){
    if(f.type==='ref'||(f.type==='array'&&f.itemType==='ref'))n++
    if((f.type==='object'||(f.type==='array'&&f.itemType==='object'))&&f.children?.length)n+=countRefs(f.children,depth+1)
  }
  return n
}
function collections(host:HTMLElement,items:Collection[],active:string,t:Translate){
  render(h(Fragment,null,items.length?items.map(c=>{
    const refs=countRefs(c.fields)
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
declare const __EXAM__:boolean
Object.assign(window,{nkTools:{collections,algebra,validation:__EXAM__?undefined:validation}})

export type { mountPanels }
