import {defineComponent,h,KeepAlive,onBeforeUnmount,onMounted,render,shallowRef} from 'vue'

import layouts from 'virtual:layouts'
const components=Object.fromEntries(Object.entries(layouts).map(([name,view])=>[
  name,defineComponent({name:'Workspace'+name,props:{isFull:Boolean},render:view})
]))
function layout(host:HTMLElement,key:string,isFull:boolean){
  render(h(components[key],{isFull}),host)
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
