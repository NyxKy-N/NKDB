import {profiles,currentProfile,setProfile,type Profile} from './performance-profile'
import {confirmAction} from './dialog-motion'
import {defineComponent,h,reactive,ref} from 'vue'
import {categories,modes,speeds,type Category,type Mode} from './motion-api'
import {readPreferences} from './motion-policy'
import type {Translate} from './projects'
declare const WS:{t:Translate}
type Names=[string,string,string]
const labels:Record<Category,Names>={
  parallax:['Home parallax','Parallasse della home','首页视差'],
  shared:['Shared transitions','Transizioni condivise','共享元素转场'],
  page:['Pages and panels','Pagine e pannelli','页面和面板'],
  nodes:['Nodes and fields','Nodi e campi','节点和字段'],
  camera:['Canvas camera','Movimento della tela','画布镜头'],
  edges:['Connections','Collegamenti','连线绘制'],
  layout:['Automatic layout','Layout automatico','自动布局'],
  hover:['Hover and press','Passaggio e pressione','悬停和按下'],
  dialog:['Dialogs and menus','Finestre e menu','弹窗和菜单'],
  cursor:['Smooth remote cursors','Cursori remoti fluidi','远端光标平滑'],
  collaboration:['Collaboration hints','Avvisi di collaborazione','协作提示'],
  toast:['Notifications','Notifiche','通知'],
  teaching:['Tutorials','Dimostrazioni','教学演示'],
  decoration:['Decorative effects','Effetti decorativi','装饰动效']
}
const names:Record<Mode,Names>={
  auto:['Auto','Automatico','自动'],full:['Full','Completo','完整'],balanced:['Balanced','Bilanciato','均衡'],
  reduced:['Reduced','Ridotto','减少'],off:['Off','Disattivato','关闭']
}
export const MotionSettings=defineComponent({
  setup(){
    const profile=ref(currentProfile())
    const profileLabels:Record<Profile,Names>={
      auto:['Auto','Automatico','自动'],fast:['High performance','Prestazioni elevate','高性能'],
      balanced:['Balanced','Bilanciato','均衡'],saving:['Power saving','Risparmio energetico','省电'],
      compatibility:['Compatibility','Compatibilità','兼容']
    }
    const t=WS.t,config=reactive(window.nkMotion?.read()??readPreferences()),sample=ref<HTMLElement>()
    function preview(){if(sample.value)window.nkMotion?.preview(sample.value)}
    function save(){
      window.nkMotion?.configure(config)
      preview()
    }
    const select=(key:'mode'|'speed',name:string,opts:(string|number)[])=>h('label',[name,
      h('select',{'data-motion-control':key,value:config[key],onChange:(e:Event)=>{
        const value=(e.target as HTMLSelectElement).value
        if(key==='mode')config.mode=value as Mode
        else config.speed=Number(value)
        save()
      }},opts.map(v=>h('option',{value:v},typeof v==='string'?t(...names[v as Mode]):v+'×')))])
    return ()=>h('details',{class:'ws-fold nk-motion-options'},[
      h('summary',t('Motion & animation','Movimento e animazioni','动效与动画')),
      h('div',{class:'nk-option-grid'},[
        h('label',[t('Performance','Prestazioni','性能'),h('select',{'data-performance':'',value:profile.value,
          onChange:(e:Event)=>{profile.value=(e.target as HTMLSelectElement).value as Profile;setProfile(profile.value)}},
          profiles.map(k=>h('option',{value:k},t(...profileLabels[k]))))]),
        select('mode',t('Mode','Modalità','模式'),[...modes]),
        select('speed',t('Speed','Velocità','速度'),[...speeds])]),
      h('div',{class:'ws-row'},[
        h('button',{type:'button',onClick:preview},t('Preview','Anteprima','预览')),
        h('span',{ref:sample,class:'nk-samples','aria-hidden':'true'},['N','K','D','B'].map(k=>h('b',{'data-sample':''},k))),
        h('button',{type:'button',onClick:async()=>{
          if(!(await confirmAction(t,t('Reset animation settings?','Ripristinare le animazioni?','恢复默认动效设置？'))))return
          Object.assign(config,{mode:'auto',speed:1,disabled:[]})
          save()
        }},t('Reset','Ripristina','重置'))]),
      h('p',t('Saved on this device. Large diagrams and system accessibility settings can limit motion.',
        'Salvato su questo dispositivo. I grandi diagrammi e le preferenze di accessibilità possono ridurre il movimento.',
        '仅保存在本机。大型图和系统无障碍设置可能减少动画。')),
      h('div',{class:'nk-option-grid'},categories.map(k=>h('label',{class:'ws-toggle',key:k},[
        h('input',{type:'checkbox','data-effect':k,checked:!config.disabled.includes(k),disabled:config.mode==='off',
          onChange:(e:Event)=>{
            config.disabled=config.disabled.filter(x=>x!==k)
            if(!(e.target as HTMLInputElement).checked)config.disabled.push(k)
            save()
          }}),t(...labels[k])])))
    ])
  }
})
