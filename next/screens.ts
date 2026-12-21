import {defineComponent,h,KeepAlive,onBeforeUnmount,onMounted,render,shallowRef} from 'vue'

import layouts from 'virtual:layouts'
declare const WS:{t:(en:string,it:string,zh:string)=>string}
const SharedTools=defineComponent({
  props:{active:{type:String,required:true}},
  setup(props){
    const t=WS.t
    return ()=>h('nav',{class:'room-switch',hidden:true,'data-i18n-skip':'',
      'aria-label':t('Shared tools','Strumenti condivisi','共享工具'),onClick:(e:Event)=>e.stopPropagation()},[
      ...Object.entries({er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}).map(([key,name])=>
        h('a',{href:'#/tools/'+key,'aria-current':key===props.active?'page':undefined},name)),
      props.active==='translater'?[
        h('button',{'data-history':'undo'},t('Undo','Annulla','撤销')),
        h('button',{'data-history':'redo'},t('Redo','Ripeti','重做'))
      ]:null
    ])
  }
})
function toggleSource(event:Event){
  const button=event.currentTarget as HTMLElement
  const source=button.closest('.tr-body')?.querySelector('.tr-src')
  if(source)button.setAttribute('aria-expanded',String(source.classList.toggle('show-source')))
}
const components=Object.fromEntries(Object.entries(layouts).map(([name,view])=>[
  name,defineComponent({name:'Workspace'+name,components:{SharedTools},props:{isFull:Boolean,capture:{type:Function,required:true}},setup:()=>({t:WS.t,toggleSource}),render:view})
]))
function layout(host:HTMLElement,key:string,isFull:boolean){
  // The controller mounts inside the workspace's mounted hook. String
  // refs are queued until after that hook; function refs run during patch.
  const refs:Record<string,Element>=Object.create(null)
  const capture=(name:string,el:Element|null)=>{
    if(el)refs[name]=el
    else delete refs[name]
  }
  const view=h(components[key],{isFull,capture})
  render(view,host)
  return refs
}
Object.assign(window,{nkLayout:layout})
type Setup=(element:HTMLElement)=>unknown
const shell=document.createElement('div')
shell.style.display='contents'
const Workspace=defineComponent({
  name:'WorkspaceScreen',
  props:{setupScreen:{type:Function,required:true}},
  setup(props){
    const host=shallowRef<HTMLElement>()
    let cleanup:unknown
    onMounted(()=>{cleanup=props.setupScreen(host.value!)})
    onBeforeUnmount(()=>{if(typeof cleanup==='function')cleanup()})
    return ()=>h('div',{ref:host,class:'view-tool',style:{height:'100%'}})
  }
})
// A room may span four editors. Keep component instances and their undo stacks
// alive when moving between tools, while detaching the inactive DOM.
function show(view:HTMLElement,key:string,setupScreen:Setup){
  view.append(shell)
  render(h(KeepAlive,null,{default:()=>h(Workspace,{key,setupScreen})}),shell)
}
Object.assign(window,{nkScreen:show})
