import {Fragment,h,render,type VNode} from 'vue'
import type {Translate} from './projects'

type Summary={at:number,author?:string,label:string,manual?:boolean,recovery?:boolean}

export function historyView(body:HTMLElement, pid:string, versions:Summary[], t:Translate){
  const button=(command:string,label:string)=>h('button',{'data-do':command,type:'button'},label)
  const manual:VNode[]=[],automatic:VNode[]=[]
  versions.forEach(({label,at,author,manual:saved,recovery},index)=>{
    const target=recovery||(saved??label!=='Auto')?manual:automatic
    const action=(command:string,name:string)=>button(command+':'+index+':'+pid,name)
    target.push(h('section',{key:index},[
      h('b',label),h('small',(author||'')+' · '+new Date(at).toLocaleString()),
      h('div',{class:'ws-row'},[
        action('graph',t('ER changes','Modifiche ER','图形对比')),
        action('diff',t('Compare','Confronta','对比')),
        action('restore',t('Restore','Ripristina','恢复')),
        action('removeVersion',t('Delete locally','Elimina in locale','删除本地版本'))
      ]),
      h('div',{'data-diff':index})
    ]))
  })
  const size=new Blob([JSON.stringify(versions)]).size
  render(h(Fragment,[
    h('small',versions.length+' / 30 · '+t('History in export','Cronologia esportata','导出时历史大小')+' '+(size/1048576).toFixed(2)+' MiB'),
    h('strong',t('Manual saves','Salvataggi manuali','手动保存')),
    ...(manual.length?manual:[h('p',t('No saves yet','Nessun salvataggio','暂无手动版本'))]),
    ...(automatic.length?[
      h('details',{class:'ws-fold'},[h('summary',t('Automatic','Automatici','自动保存')),...automatic]),
      button('trimVersions:'+pid,t('Clear local autosaves','Elimina salvataggi automatici locali','清理本地自动版本'))
    ]:[])
  ]),body)
}

export function compareView(box:Element,changes:string,databaseChanged:boolean,t:Translate){
  const suffix=databaseChanged?'\n'+t('Database changed','Database modificato','数据库有变更'):''
  render(h(Fragment,[
    h('small',t('− Saved / + Current','− Salvato / + Attuale','− 历史版本 / + 当前项目')),
    h('pre',changes.slice(0,30000)+(changes.length>30000?'…':'')+suffix)
  ]),box)
}
