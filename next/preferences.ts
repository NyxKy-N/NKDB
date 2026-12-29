import {cookieChoice,cookieSite,chooseCookies} from './language-cookie'
import {scrub} from './scrub'
import {MotionSettings} from './motion-settings'
import {monitorLabel,openMonitor} from './runtime-monitor'
import {Keymap} from './keymap'
import {useState,Fragment,reactElement,nativeRef,ActionButton,mount as mountRoot,type UIChild} from './react-ui'
import type {Translate} from './projects'

type Toggle='auto'|'dark'|'contrast'|'compact'|'grid'|'dual'
type Preferences=Partial<Record<Toggle,boolean>> & {font?:number,bg?:string}
declare const WS:{
  t:Translate,json<T>(key:string,fallback:T):T,set(key:string,value:unknown):void,prefs():void,
  modules:Record<string,()=>string>,words:string[][]
}
declare const NKStorage:{settings(main:HTMLElement):void}
declare const DDB:{ui:{toast(message:string):void}}

function fold(title:string,body:UIChild){
  return reactElement('details',{className:'ws-fold'},[reactElement('summary',null,title),body])
}

function guideText(t:Translate){
  return [
    [t('Start a workspace','Crea un workspace','创建工作区'),
       t('In Projects choose New project. Switch among designER, translatER, noER and designQT to work on the same workspace.',
         'In Progetti scegli Nuovo progetto. Passa da designER a translatER, noER o designQT per lavorare nello stesso workspace.',
         '在项目页新建项目。切换 designER、translatER、noER 和 designQT 时，数据属于同一个工作区。')],
      [t('Save and restore','Salva e ripristina','保存与恢复'),
       t('Use Save or Ctrl / ⌘ S to save changes. Turn on Auto-save for each workspace separately. Recovery drafts are kept even when it is off. Open Save history to compare or restore versions.',
         'Usa Salva o Ctrl / ⌘ S. Attiva il salvataggio automatico per ogni workspace. Le bozze di recupero restano disponibili anche quando è disattivato. Apri Cronologia salvataggi per confrontare o ripristinare versioni.',
         '点击保存或按 Ctrl / ⌘ S。每个工作区可单独开启自动保存，关闭后仍保留恢复草稿。在保存历史中可以比较或恢复版本。')],
      [t('Connect to a private server','Collega un server privato','连接私人服务器'),
       t('In Projects open Private server. Enter the endpoint, NKDB token and remote workspace name. Connect downloads a separate copy. Create on server publishes a new workspace. Choose manual uploads or smart two-way sync. Disconnect clears this tab’s credentials for the workspace and keeps both copies.',
         'In Progetti apri Server privato. Inserisci indirizzo, token NKDB e nome del workspace remoto. Collega scarica una copia separata. Crea sul server pubblica un nuovo workspace. Scegli il caricamento manuale o la sincronizzazione automatica bidirezionale. Scollega cancella le credenziali del workspace nella scheda e conserva entrambe le copie.',
         '在项目页打开私人服务器，输入地址、NKDB 令牌和远端工作区名称。连接会下载独立副本，可以选择手动上传或智能双向同步。断开后清除此标签页中该工作区的凭据，保留两份数据。')],
      [t('Automatic sync or live editing','Sincronizzazione o collaborazione','自动同步与协作'),
       t('For automatic WebDAV sync use Add cloud. For simultaneous editing open P2P in designER and share the invitation only with participants.',
         'Per sincronizzare automaticamente con WebDAV usa Aggiungi cloud. Per modificare insieme apri P2P in designER e condividi il link solo con i partecipanti.',
         '如需 WebDAV 自动同步，请使用添加云盘。多人实时编辑请在 designER 中打开 P2P，仅向参与者发送邀请链接。')]
  ]
}

function shortcutsText(t:Translate){
  return [
    ['K',t('Command palette','Comandi','命令面板')],
    ['F',t('Find','Cerca','查找')],
    ['C / V',t('Copy / paste','Copia / incolla','复制粘贴')],
    ['Shift + 1',t('Fit diagram','Mostra tutto','适应整图')],
    ['Shift + 2',t('Selection','Selezione','选中范围')],
    ['Esc',t('Exit','Esci','退出')]
  ].map(row=>row.join(' · ')).join('\n')
}

function PreferencesPanel(){
    const [consent,setConsent]=useState(cookieChoice)
    const {t,words}=WS
    const [prefs,setPrefs]=useState(()=>WS.json<Preferences>('prefs',{}))
    const [nickname,setNickname]=useState(()=>WS.json('nickname',''))
    const toggles:[Toggle,string][]=[
      ['auto',t('Follow system','Segui sistema','跟随系统')],
      ['dark',t('Dark mode','Modalità scura','深色模式')],
      ['contrast',t('High contrast','Contrasto alto','高对比度')],
      ['compact',t('Compact','Compatto','紧凑模式')],
      ['grid',t('Grid & snap','Griglia e aggancio','网格吸附')],
      ['dual',t('Bilingual hints','Suggerimenti bilingui','双语提示')]
    ]
    function save(next:Preferences){
      setPrefs(next)
      WS.set('prefs',next)
      WS.prefs()
    }
    function toggle(key:Toggle,event:Event){
      const next={...prefs,[key]:(event.currentTarget as HTMLInputElement).checked}
      if(key==='auto'&&next.auto)next.dark=matchMedia('(prefers-color-scheme: dark)').matches
      if(key==='dark')next.auto=false
      // A transition can start after navigation. Persist synchronously and
      // let its callback apply the latest saved theme, never an old form.
      if(['auto','dark','contrast'].includes(key)&&window.nkMotion){
        setPrefs(next)
        WS.set('prefs',next)
        window.nkMotion.theme(()=>WS.prefs(),event.target as HTMLElement)
      }else save(next)
    }
    function focus(event:Event){
      document.documentElement.classList.add('ws-focus')
      ;(event.currentTarget as HTMLElement).closest('.modal')?.querySelector<HTMLElement>('[data-close]')?.click()
      if(!['er','ra','noer','translater'].includes(document.body.dataset.route||''))location.hash='#/tools/er'
    }
    async function full(){
      try{
        if(document.fullscreenElement)await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
      }catch{DDB.ui.toast(t('Fullscreen unavailable','Schermo intero non disponibile','无法进入全屏'))}
    }
    const guide=guideText(t)
    const [step,setStep]=useState(-1)
    function go(index:number){
      setStep(index)
      requestAnimationFrame(()=>{
        const el=document.querySelector<HTMLElement>('.workspace-prefs .ws-guide li:not([hidden])')
        if(el)window.nkMotion?.enter(el,'lesson')
      })
    }
    return reactElement(Fragment,null,[
      reactElement(MotionSettings,null),
      fold(t('How to use','Guida all’uso','使用指南'),reactElement('div',{className:'ws-guide'},[
        reactElement('button',{'data-workspace-tour':''},t('Workspace tour','Guida al workspace','工作区新手教学')),
        reactElement('div',{className:'ws-row'},step<0?[reactElement('button',{onClick:()=>go(0)},t('Start walkthrough','Avvia guida','逐步演示'))]:[
          reactElement('button',{disabled:!step,onClick:()=>go(step-1)},t('Back','Indietro','上一步')),
          reactElement('span',null,[(step+1)+' / '+guide.length]),
          reactElement('button',{onClick:()=>go((step+1)%guide.length)},step+1===guide.length?t('Replay','Ripeti','重播'):t('Next','Avanti','下一步')),
          reactElement('button',{onClick:()=>go(-1)},t('Show all','Mostra tutto','显示全部'))]),
        step<0?null:reactElement('span',{className:'nk-progress-track'},[
          reactElement('progress',{value:step+1,max:guide.length}),
          reactElement('i',{className:'nk-progress-fill',style:{transform:'scaleX('+(step+1)/guide.length+')'}})
        ]),
        reactElement('ol',null,guide.map(([title,text],i)=>reactElement('li',{key:title,value:i+1,hidden:step>=0&&step!==i},[reactElement('strong',null,title),reactElement('p',null,text)])))
      ])),
      reactElement('article',null,[
        reactElement('h2',null,t('Display','Aspetto','显示')),
        ...toggles.map(([key,label])=>reactElement('label',{key,className:'ws-toggle'},[
          reactElement('input',{type:'checkbox','data-pref':key,ref:nativeRef({checked:!!prefs[key],events:{onInput:(e:Event)=>toggle(key,e)}})}),label])),
        reactElement('div',{className:'ws-row'},[
          reactElement('label',{htmlFor:'font'},[
          reactElement('span',{ref:nativeRef({onHostMounted:node=>{
            const handle=node as HTMLElement
            scrub(handle,handle.parentElement!.querySelector('input')!)
          }})},t('Text size','Dimensione testo','文字大小')+' · '+(prefs.font||14)+' px'),
          reactElement('input',{id:'font',type:'range',min:12,max:21,ref:nativeRef({value:Number(prefs.font)||14,events:{
            onInput:(e:Event)=>save({...prefs,font:(e.currentTarget as HTMLInputElement).valueAsNumber})}})})]),
          reactElement('label',{htmlFor:'bg'},[t('Canvas','Tela','画布底色'),
          reactElement('input',{id:'bg',type:'color',ref:nativeRef({value:prefs.bg||'#fafafc',events:{
            onInput:(e:Event)=>save({...prefs,bg:(e.currentTarget as HTMLInputElement).value})}})})]),
          reactElement(ActionButton,{'data-do':'focus',ref:nativeRef({events:{onClick:focus}})},t('Focus · Esc','Focus · Esc','专注 · Esc')),
          reactElement(ActionButton,{'data-do':'full',ref:nativeRef({events:{onClick:full}})},t('Fullscreen','Schermo intero','全屏'))
        ])
      ]),
      reactElement('article',null,[
        reactElement('h2',null,t('Identity','Profilo','身份')),
        reactElement('label',{htmlFor:'nickname'},t('Nickname','Nome utente','昵称')),
        reactElement('input',{id:'nickname',ref:nativeRef({value:nickname,events:{onInput:(e:Event)=>{
          const value=(e.currentTarget as HTMLInputElement).value
          setNickname(value)
          WS.set('nickname',value)
        }}})})
      ]),
      reactElement('h2',{className:'ws-prefs-group'},t('Controls and terms','Comandi e termini','操作与术语')),
      fold(t('Keyboard shortcuts','Scorciatoie da tastiera','键盘快捷键')+' · ⌘ / Ctrl',reactElement('pre',null,shortcutsText(t))),
      fold(t('Glossary','Glossario','术语表'),[
        reactElement('div',{className:'ws-table'},[reactElement('table',null,[
          reactElement('thead',null,[reactElement('tr',null,['EN','IT','中文'].map(v=>reactElement('th',null,v)))]),
          reactElement('tbody',null,words.map(row=>reactElement('tr',null,row.map(v=>reactElement('td',null,v??'NULL')))))
        ])]),
        reactElement('small',null,words.length+' '+t('rows','righe','行'))
      ]),
      fold(t('Custom shortcuts','Scorciatoie personalizzate','自定义快捷键'),reactElement(Keymap,null)),
      reactElement('button',{type:'button',className:'btn btn--sm nk-monitor-open',ref:nativeRef({events:{onClick:(e:Event)=>openMonitor(e.currentTarget as HTMLElement)}})},monitorLabel()),
      reactElement('h2',{className:'ws-prefs-group'},t('Data and privacy','Dati e privacy','数据与隐私')),
      cookieSite()?fold(t('Cookie preferences','Preferenze cookie','Cookie 偏好'),reactElement('div',{className:'log-cookie-options'},[
        reactElement('p',null,t('An optional cookie remembers your language for 180 days. No ads or tracking.',
          'Un cookie facoltativo ricorda la lingua per 180 giorni. Nessuna pubblicità o tracciamento.',
          '可选 Cookie 会记住你的语言 180 天，不用于广告或追踪。')),
        ...(['necessary','language'] as const).map(choice=>reactElement('label',{className:'ws-toggle'},[
          reactElement('input',{type:'radio',name:'nk-cookie-choice',ref:nativeRef({value:choice,checked:consent===choice,events:{onChange:()=>{
            chooseCookies(choice,document.documentElement.lang.slice(0,2))
            setConsent(cookieChoice())
          }}})}),
          choice==='necessary'?t('Necessary only','Solo necessari','仅必要项'):t('Remember language','Ricorda la lingua','记住语言')
        ]))
      ])):null
    ])
}

export function mountPreferences(main:HTMLElement):void{
  // Settings import/reset can remount into the same dialog. The storage adapter
  // adds sibling sections and a search field outside the React fragment.
  mountRoot(null,main)
  main.replaceChildren()
  mountRoot(reactElement(PreferencesPanel,null),main)
  NKStorage.settings(main)
}
