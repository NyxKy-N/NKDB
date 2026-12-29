import {profiles,currentProfile,setProfile,type Profile} from './performance-profile'
import {confirmAction} from './dialog-motion'
import {useState,useRef,useLayoutEffect,reactElement,nativeRef} from './react-ui'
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
export function MotionSettings(){
    const [profile,updateProfile]=useState(currentProfile)
    const profileLabels:Record<Profile,Names>={
      auto:['Auto','Automatico','自动'],fast:['High performance','Prestazioni elevate','高性能'],
      balanced:['Balanced','Bilanciato','均衡'],saving:['Power saving','Risparmio energetico','省电'],
      compatibility:['Compatibility','Compatibilità','兼容']
    }
    const t=WS.t,sample=useRef<HTMLElement|null>(null)
    const [config,updateConfig]=useState(()=>window.nkMotion?.read()??readPreferences())
    useLayoutEffect(()=>{
      // Refresh an open settings panel without writing the other tab's change back.
      const sync=()=>updateConfig(window.nkMotion?.read()??readPreferences())
      window.addEventListener('nk:motion',sync)
      return ()=>window.removeEventListener('nk:motion',sync)
    },[])
    function preview(){if(sample.current)window.nkMotion?.preview(sample.current)}
    function save(next:typeof config){
      updateConfig(next)
      window.nkMotion?.configure(next)
      preview()
    }
    const select=(key:'mode'|'speed',name:string,opts:(string|number)[])=>reactElement('label',null,[name,
      reactElement('select',{'data-motion-control':key,ref:nativeRef({value:config[key],events:{onChange:(e:Event)=>{
        const value=(e.target as HTMLSelectElement).value
        save(key==='mode'?{...config,mode:value as Mode}:{...config,speed:Number(value)})
      }}})},opts.map(v=>reactElement('option',{value:v},typeof v==='string'?t(...names[v as Mode]):v+'×')))])
    return reactElement('details',{className:'ws-fold nk-motion-options'},[
      reactElement('summary',null,t('Motion & animation','Movimento e animazioni','动效与动画')),
      reactElement('div',{className:'nk-option-grid'},[
        reactElement('label',null,[t('Performance','Prestazioni','性能'),reactElement('select',{'data-performance':'',ref:nativeRef({value:profile,events:{
          onChange:(e:Event)=>{const next=(e.target as HTMLSelectElement).value as Profile;updateProfile(next);setProfile(next)}}})},
          profiles.map(k=>reactElement('option',{value:k},t(...profileLabels[k]))))]),
        select('mode',t('Mode','Modalità','模式'),[...modes]),
        select('speed',t('Speed','Velocità','速度'),[...speeds]),
        reactElement('label',null,[t('Save animation','Animazione di salvataggio','保存动画'),
          reactElement('select',{'data-motion-control':'saveEffect',ref:nativeRef({value:config.saveEffect??'auto',events:{
            onChange:(e:Event)=>{
              const next={...config}
              const effect=(e.target as HTMLSelectElement).value
              if(effect==='aurora'||effect==='echo')next.saveEffect=effect
              else delete next.saveEffect
              save(next)
            }
          }})},[
            reactElement('option',{value:'auto'},t('Automatic · classic when available','Automatico · classica se disponibile','自动 · 优先经典极光')),
            reactElement('option',{value:'echo'},t('Light ripple','Onda leggera','轻量涟漪')),
            reactElement('option',{value:'aurora'},t('Classic aurora','Aurora classica','经典极光'))
          ])])]),
      reactElement('div',{className:'ws-row'},[
        reactElement('button',{type:'button',ref:nativeRef({events:{onClick:preview}})},t('Preview','Anteprima','预览')),
        reactElement('span',{className:'nk-samples','aria-hidden':'true',ref:nativeRef({setNode:(node:HTMLElement|null)=>{sample.current=node}})},['N','K','D','B'].map(k=>reactElement('b',{'data-sample':''},k))),
        reactElement('button',{type:'button',onClick:async()=>{
          if(!(await confirmAction(t,t('Reset animation settings?','Ripristinare le animazioni?','恢复默认动效设置？'))))return
          save({mode:'auto',speed:1,disabled:[]})
        }},t('Reset','Ripristina','重置'))]),
      reactElement('p',null,t('Saved on this device. Large diagrams and system accessibility settings can limit motion.',
        'Salvato su questo dispositivo. I grandi diagrammi e le preferenze di accessibilità possono ridurre il movimento.',
        '仅保存在本机。大型图和系统无障碍设置可能减少动画。')),
      reactElement('div',{className:'nk-option-grid'},categories.map(k=>reactElement('label',{className:'ws-toggle',key:k},[
        reactElement('input',{type:'checkbox','data-effect':k,disabled:config.mode==='off',ref:nativeRef({checked:!config.disabled.includes(k),events:{
          onChange:(e:Event)=>{
            const disabled=config.disabled.filter(x=>x!==k)
            if(!(e.target as HTMLInputElement).checked)disabled.push(k)
            save({...config,disabled})
          }}})}),t(...labels[k])])))
    ])
}
