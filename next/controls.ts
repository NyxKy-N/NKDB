import {reactElement,nativeRef,mount as mountRoot,type UIElement,type UIChild} from './react-ui'
export type Named={id:string,name:string}
export type Data=Record<string,string|number|boolean|undefined>
export type Binding=Data|string
export type Choice=string|[string,string]
export type T=(en:string,it:string,zh:string)=>string
export const bind=(key:Binding)=>({'data-bind':typeof key==='string'?key:JSON.stringify(key)})
export const hint=(text:string)=>reactElement('div',{className:'hint'},text)
export const button=(act:string,label:string,data:Data={},cls='btn btn--sm')=>
  reactElement('button',{type:'button',className:cls,'data-act':act,...data},label)
export const danger='btn btn--sm btn--danger'
export const field=(label:string,control:UIElement)=>reactElement('label',{className:'field'},[reactElement('span',null,label),control])
export const input=(key:Binding,value?:string,placeholder='')=>reactElement('input',{type:'text',...bind(key),placeholder,ref:nativeRef({value:value||''})})
export const check=(label:string,key:Binding,value?:boolean,disabled=false)=>
  reactElement('label',{className:'check'},[reactElement('input',{type:'checkbox',...bind(key),disabled,ref:nativeRef({checked:!!value})}),' '+label])
export const options=(items:Choice[],value:string|number|undefined,attrs:Record<string,Data[string]|import('react').CSSProperties>)=>
  reactElement('select',{...attrs,ref:nativeRef({value:value==null?'':String(value)})},items.map(item=>{
    const [key,label]=typeof item==='string'?[item,item]:item
    return reactElement('option',{key,value:key},label)
  }))
export const section=(title:string,body:UIChild[],badge?:string|number)=>
  reactElement('div',{className:'insp-section'},[
    reactElement('div',{className:'insp-title'},[title,badge!=null?reactElement('span',{className:typeof badge==='string'?'badge':'hint'},String(badge)):null]),...body
  ])
export const actions=(...children:UIChild[])=>reactElement('div',{className:'insp-actions'},children)
export const show=(host:HTMLElement,key:string,children:UIChild[])=>mountRoot(reactElement('div',{className:'insp',key},children),host)
