import {readFileSync} from 'node:fs'
import {parseFragment} from 'parse5'

const quote=JSON.stringify
// Insert the edition's commands into the React tree before code generation.
// Controllers only receive handles for operations requiring editor state.
function editorCommands(tree,name,exam){
  const attr=(node,key)=>node.attrs?.find(a=>a.name===key)?.value
  const find=(node,key,value)=>{
    if(attr(node,key)===value)return node
    for(const child of node.childNodes||[]){
      const result=find(child,key,value)
      if(result)return result
    }
  }
  const button=(ref,labels,action,options={})=>({
    nodeName:'nk-command',ref,labels,action,options
  })
  const file=find(tree,'class','dd-file-pop')
  const after=(parent,key,value,...items)=>{
    const index=parent.childNodes.findIndex(node=>attr(node,key)===value)
    if(index<0)throw Error('Missing '+name+' action '+value)
    parent.childNodes.splice(index+1,0,...items)
  }
  const svg=button('exportSvgBtn',['Export SVG','Esporta SVG','导出 SVG'],name==='translater'?null:'export-svg')
  const png=button('exportPngBtn',['Export PNG','Esporta PNG','导出 PNG'],name==='translater'?null:'export-png')
  const code=button('codeExportBtn',['Export Code…','Esporta codice…','导出代码…'],name==='noer'?'export-code':null,{hidden:name==='translater'})
  if(name==='er'){
    after(file,'data-act','export-png',button('exportNotationBtn',['Export Notation SVG…','Esporta SVG notazione…','导出其他记法 SVG…'],'export-notation-svg'))
    return
  }
  file.childNodes.push(button('commentsBtn',['Comments','Commenti','评论'],'comments'))
  if(name==='translater'){
    const exports=find(find(tree,'class','dd-file-menu tr-exports'),'class','dd-file-pop')
    if(!exam){
      after(file,'data-tr','import',
        button('ddlButton',['Import DDL','Importa DDL','导入 DDL'],null,{hidden:true}),
        button('diagramImportBtn',['Import DBML / Mermaid…','Importa DBML / Mermaid…','导入 DBML / Mermaid…'],null,{hidden:true}),
        button('lab',['SQLite · 4NF','SQLite · 4NF','SQLite · 4NF'],null,{hidden:true}))
      exports.childNodes.push(code)
    }
    exports.childNodes.push(svg,png)
    const add=find(tree,'data-tr','add-table')
    const list=add.parentNode.childNodes
    list.splice(list.indexOf(add),0,button('viewButton',['Table view','Vista tabella','表格视图'],null,
      {className:'btn btn--sm tr-view-toggle','aria-pressed':'false'}))
    return
  }
  file.childNodes.push(button('viewsBtn',['Saved views','Viste salvate','保存视角'],'saved-views'))
  if(name==='ra')after(file,'data-act','export-json',svg,png)
  else if(exam)after(file,'data-act','export-json',svg)
  else{
    after(file,'data-act','export-json',code)
    file.childNodes.push(
      button('samplesBtn',['Infer from JSON samples','Da documenti JSON','从 JSON 样本推断'],'infer-json'),
      button('fromErBtn',['From ER model…','Da modello ER…','从 ER 模型生成…'],'from-er'))
  }
}
const reactNames=new Map(Object.entries({
  class:'className','stroke-linecap':'strokeLinecap','stroke-linejoin':'strokeLinejoin','stroke-width':'strokeWidth'
}))
function emit(node){
  if(node.nodeName==='nk-command'){
    const props={type:'button',className:'btn btn--sm','data-i18n-skip':'',...node.options}
    if(node.action)props['data-act']=node.action
    const handler=node.action&&node.action!=='comments'?'undefined':'()=>invoke('+quote(node.ref)+')'
    return "createElement(Command,{onClick:"+handler+",button:"+quote(props)+",labels:"+quote(node.labels)+",capture:el=>capture("+quote(node.ref)+",el)})"
  }
  if(node.nodeName==='#comment')return ''
  if(node.nodeName==='#text'){
    if(!node.value.trim())return ''
    return node.value.split(/(\{\{.*?\}\})/g).filter(Boolean).map(v=>
      v.startsWith('{{')?'('+v.slice(2,-2)+')':quote(v.replace(/\s+/g,' '))).join('+')
  }
  const attributes=new Map(node.attrs.map(a=>[a.name,a.value]))
  if(node.tagName==='shared-tools')return 'createElement(SharedTools,{active:'+quote(attributes.get('active'))+'})'
  const fields=[]
  if(attributes.get('class')?.split(/\s+/).includes('tool'))fields.push('onClick:command','onInput:input','onDoubleClick:doubleClick')
  if(attributes.has('data-tr-out-toggle'))fields.push("onClick:()=>invoke('trOutToggle')")
  if(attributes.get('data-tr')==='undo')fields.push("onClick:()=>invoke('trUndo')")
  if(attributes.get('data-tr')==='redo')fields.push("onClick:()=>invoke('trRedo')")
  if(attributes.get('bind-ref')?.includes("capture('dialect'"))fields.push("onChange:()=>invoke('dialect')")
  for(const [name,value] of attributes){
    if(name==='data-repeat')continue
    if(name.startsWith('bind-'))fields.push(quote(name.slice(5))+':('+value+')')
    else if(name==='data-toggle-source')fields.push('onClick:toggleSource')
    // Intercept before the native canvas listener can begin a pan.
    else if(name==='data-stop-pointer')fields.push('onPointerDownCapture:e=>e.stopPropagation()')
    else if(name==='data-stop-click')fields.push('onClickCapture:e=>e.stopPropagation()')
    else if(name==='data-close-escape')fields.push("onKeyDown:e=>{if(e.key==='Escape'){e.currentTarget.open=false;e.currentTarget.firstElementChild.focus()}}")
    else if(name==='hidden'||name==='disabled')fields.push(name+':true')
    else fields.push(quote(reactNames.get(name)??name)+':'+quote(value))
  }
  const children=node.childNodes.map(emit).filter(Boolean)
  const element='createElement('+[quote(node.tagName),'{'+fields.join(',')+'}',...children].join(',')+')'
  return attributes.has('data-repeat')?"['KV','Wide-column','Graph'].map(mode=>"+element+")":element
}
// Only the selected edition is read. No template parser or evaluated strings ship to the browser.
export function mountViews(_out,exam){
  const entries=['er','ra','noer','translater'].map(name=>{
    const file=new URL('./layouts/'+name+(exam?'.exam':'')+'.html',import.meta.url)
    const tree=parseFragment(readFileSync(file,'utf8'))
    editorCommands(tree,name,exam)
    return name+':({t,SharedTools,isFull,capture,toggleSource,invoke,command,input,doubleClick})=>createElement(Fragment,null,'+tree.childNodes.map(emit).filter(Boolean).join(',')+')'
  })
  return {name:'nkdb-layouts',resolveId(id){if(id==='virtual:layouts')return '\0'+id},
    load(id){if(id==='\0virtual:layouts')return `import {createElement,Fragment,useSyncExternalStore} from 'react'
      function subscribe(update){
        window.addEventListener('ddb:lang',update)
        return ()=>window.removeEventListener('ddb:lang',update)
      }
      function Command({button,labels,capture,onClick}){
        const label=useSyncExternalStore(subscribe,()=>WS.t(...labels))
        return createElement('button',{...button,ref:capture,onClick},label)
      }
      export default {`+entries.join(',')+'}'}}
}
