import {h,render,type VNode,type VNodeChild} from 'vue'
export type Named={id:string,name:string}
export type Data=Record<string,string|number|boolean|undefined>
export type Binding=Data|string
export type Choice=string|[string,string]
export type T=(en:string,it:string,zh:string)=>string
export const bind=(key:Binding)=>({'data-bind':typeof key==='string'?key:JSON.stringify(key)})
export const hint=(text:string)=>h('div',{class:'hint'},text)
export const button=(act:string,label:string,data:Data={},cls='btn btn--sm')=>
  h('button',{type:'button',class:cls,'data-act':act,...data},label)
export const danger='btn btn--sm btn--danger'
export const field=(label:string,control:VNode)=>h('label',{class:'field'},[h('span',label),control])
export const input=(key:Binding,value?:string,placeholder='')=>h('input',{type:'text',...bind(key),value:value||'',placeholder})
export const check=(label:string,key:Binding,value?:boolean,disabled=false)=>
  h('label',{class:'check'},[h('input',{type:'checkbox',...bind(key),checked:!!value,disabled}),' '+label])
export const options=(items:Choice[],value:string|number|undefined,attrs:Data)=>
  h('select',{...attrs,value:value==null?'':String(value)},items.map(item=>{
    const [key,label]=typeof item==='string'?[item,item]:item
    return h('option',{key,value:key},label)
  }))
export const section=(title:string,body:VNodeChild[],badge?:string|number)=>
  h('div',{class:'insp-section'},[
    h('div',{class:'insp-title'},[title,badge!=null?h('span',{class:typeof badge==='string'?'badge':'hint'},String(badge)):null]),...body
  ])
export const actions=(...children:VNodeChild[])=>h('div',{class:'insp-actions'},children)
export const show=(host:HTMLElement,key:string,children:VNodeChild[])=>render(h('div',{class:'insp',key},children),host)
