const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const mobile=matchMedia('(max-width:760px)'), systemMotion=matchMedia('(prefers-reduced-motion:reduce)')
// Use the saved preference without fetching the editor bundle on the public homepage.
function landingPolicy(){
 let config={}
 try{
  config=JSON.parse(localStorage.getItem('nkdb.motion.v1'))||
    (localStorage.getItem('designerdb:v1:motion')==='off'?{mode:'off'}:{})
 }catch{}
 if(!Array.isArray(config.disabled))config={...config,disabled:[]}
 const root=document.documentElement
 const still=systemMotion.matches||matchMedia('(forced-colors:active)').matches||['off','reduced'].includes(config.mode)||
   window.frameElement?.ownerDocument.documentElement.dataset.roomStatic==='1'
 const hover=!still&&!config.disabled?.includes?.('hover')
 root.toggleAttribute('data-static',still)
 root.toggleAttribute('data-nk-fold',!still&&!config.disabled?.includes?.('page'))
 root.toggleAttribute('data-feedback',hover)
 root.toggleAttribute('data-flourish',hover&&config.mode!=='balanced'&&!config.disabled?.includes?.('decoration'))
 root.style.setProperty('--ui-rate',String(1/Math.max(.5,Math.min(2,Number(config.speed)||1))))
 return still
}
let quiet=landingPolicy()
const reduce={get matches(){return quiet},addEventListener:(...args)=>systemMotion.addEventListener(...args)}
function syncFeedback(){quiet=landingPolicy()}
systemMotion.addEventListener('change',syncFeedback)
window.addEventListener('storage',e=>{if(!e.key||e.key==='nkdb.motion.v1'||e.key==='designerdb:v1:motion')syncFeedback()})
const names=['designER','translatER','noER','designQT'], paths=['er','translater','noer','ra']
const notes=['Map entities and relationships.|绘制实体与关系。|Disegna entità e relazioni.','Turn a model into tables.|将模型转换为表。|Trasforma il modello in tabelle.','Plan document collections.|规划文档集合。|Progetta raccolte di documenti.','Build a query tree.|构建查询树。|Crea un albero di query.']
const make=(tag,parent,text)=>{const e=document.createElement(tag);parent.append(e);if(text)e.dataset.t=text;return e}
const host=window.frameElement?.nkLanding
const hosted=!!host
const embeddedAssets=location.pathname.endsWith('/assets/landing/index.html')
const shotRoot='hd/'
const appURL=hosted?parent.location.href.split('#')[0]:embeddedAssets?new URL('../../',location).href:'http://localhost:4174/'
const languages=['en','zh','it']
function savedLanguage(){
 try{
  const value=localStorage.getItem('motionLang')
  return /^[012]$/.test(value||'')?Number(value):0
 }catch{return 0}
}
let lang=hosted?Math.max(0,languages.indexOf(host.language())):savedLanguage(),chosen=0
for(const [i,anchor] of all('[data-app]').entries()){
 anchor.dataset.entryId='landing-'+i
 anchor.href=appURL+anchor.hash
 if(hosted)anchor.target='_top'
}
if(hosted){
 document.body.classList.add('hosted')
 for(const anchor of all('a[href^="https:"]:not([data-app])')){anchor.target='_blank';anchor.rel='noopener'}
}

let libraryWords=[]
function splitLibrary(){
 const segments=lang===1 && Intl.Segmenter?new Intl.Segmenter('zh',{granularity:'word'}):null
 libraryWords=all('#lib [data-t]').map((line,i)=>{
  const words=[]
  for(const node of [...line.childNodes]){
   if(node.nodeType!==Node.TEXT_NODE)continue
   const parts=segments?Array.from(segments.segment(node.data),p=>p.segment):node.data.split(/(\s+)/)
   const fragment=document.createDocumentFragment()
   for(const text of parts){
    if(!text.trim()){fragment.append(text);continue}
    if(words.length&&/^[，。！？]$/.test(text)){words.at(-1).textContent+=text;continue}
    const word=make('span',fragment)
    word.className=text==='→'?'lib-word go-arrow':'lib-word'
    if(line.tagName==='A'){
     if(text==='→')arrowTrack(word)
     else{word.classList.add('roll-clip');make('span',word).textContent=text}
    }else word.textContent=text
    words.push(word)
   }
   node.replaceWith(fragment)
  }
  // Keep the original breaks, spacing and reading order in every language.
  line.setAttribute('aria-label',line.dataset.t.split('|')[lang].replaceAll('<br>',' '))
  return {line,words,begin:[10,11,11.56,12.16][i],spread:[.84,.39,.49,.21][i]}
 })
}
// A single text node per label. Its shadow rolls into the same clipped line
// so localization, accessible names and pointer targets never duplicate.
function rollingLabel(link,text,arrow=''){
 const clip=document.createElement('span'),ink=document.createElement('span')
 clip.className='roll-clip'
 ink.textContent=text
 clip.append(ink)
 link.replaceChildren(clip)
 if(arrow){
  const icon=make('span',link)
  icon.className='go-arrow'
  icon.textContent=arrow
 }
}
function titleLetters(title){
 const fragment=document.createDocumentFragment()
 title.setAttribute('aria-label',title.dataset.t.split('|')[lang].replaceAll('<br>',' '))
 for(const node of [...title.childNodes]){
  if(node.nodeType!==Node.TEXT_NODE){fragment.append(node);continue}
  const glyphs=Intl.Segmenter?Array.from(new Intl.Segmenter(languages[lang],{granularity:'grapheme'}).segment(node.data),g=>g.segment):node.data
  for(const char of glyphs){
   if(char===' '){fragment.append(' ');continue}
   const part=make('span',fragment)
   part.textContent=char
   part.ariaHidden='true'
  }
 }
 title.replaceChildren(fragment)
}
function arrowTrack(el){
 const ink=make('i',el)
 ink.textContent='→'
 el.replaceChildren(ink)
}
arrowTrack($('header .go-arrow'))
function translate(){
 document.documentElement.lang=['en','zh','it'][lang]
 $('select').selectedIndex=lang
 all('[data-t]').forEach(e=>e.innerHTML=e.dataset.t.split('|')[lang])
 splitLibrary()
 paintDemo()
 const resetButton=$('#reset')
 resetButton.replaceChildren(resetButton.textContent.slice(0,-1))
 make('span',resetButton).textContent='↺'
 for(const a of all('header nav a,footer small a'))rollingLabel(a,a.textContent)
 titleLetters($('#intro h1'))
 const open=$('#export .pill')
 rollingLabel(open,open.textContent.slice(0,-1).trim(),'→')
 arrowTrack(open.querySelector('.go-arrow'))
 $('select').ariaLabel=['Language','语言','Lingua'][lang]
 $('#burger').ariaLabel=['Menu','菜单','Menu'][lang]
}
$('select').onchange=e=>{
 const requested=e.target.selectedIndex
 const apply=()=>{lang=requested;translate()}
 if(hosted){
  host.change(languages[requested])
  // Keep the live headline and the word masks on the old language until
  // the outgoing fade has finished. The selection itself is immediate.
  if(host.translate)return host.translate(apply)
 }else try{localStorage.setItem('motionLang',String(requested))}catch{}
 apply()
}
function choose(i){
 chosen=i
 all('.tool').forEach((el,k)=>{el.classList.toggle('hot',k===i);el.setAttribute('aria-pressed',k===i)})
 launch.href=appURL+'#/tools/'+paths[i]
 if(hosted)launch.target='_top'
 rollingLabel(launch,names[i],'→')
 arrowTrack(launch.querySelector('.go-arrow'))
}
function selectStep(i){
 $('#screen').dataset.name=names[i]
 $('#screen').style.setProperty('--tone',['#bba0ff','#82c3bd','#ecac86','#9faefa'][i])
 all('#steps button').forEach((b,k)=>{b.classList.toggle('hot',k===i);b.setAttribute('aria-pressed',k===i)})
 all('#screen img').forEach((el,k)=>el.classList.toggle('on',i===k))
}
const shots=names.map((name,i)=>{
 const b=make('button',$('#list')); b.textContent=name;b.className='tool';b.dataset.entryId='tool-'+i
 b.onpointerenter=b.onpointermove=e=>{if(!mobile.matches&&e.pointerType==='mouse'&&chosen!==i)choose(i)}
 b.onfocus=()=>{if(b.matches(':focus-visible')&&!mobile.matches)choose(i)}
 b.onclick=e=>{
  if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&chosen!==i&&(mobile.matches||e.pointerType==='touch'||!fineHover.matches)){choose(i);return}
  choose(i)
  openWorkspace(e,launch.hash,i)
 }
 const image=make('img',$('#screen'));image.src=shotRoot+name.toLowerCase()+'.png';image.alt=name
 const action=make('button',$('#steps'))
 make('small',action).textContent='0'+(i+1)
 make('b',action).textContent=name
 make('p',action,notes[i]);action.onclick=()=>selectStep(i)
 return image
})
const launch=make('a',$('#list'));launch.id='launch';launch.dataset.entryId='launch';launch.className='pill'
choose(0);selectStep(0)
// The gallery is hosted in an iframe. GitHub only allows top-level navigation.
// Windows has two installers, so leave the edition choice on the release page.
const releases='https://github.com/NyxKy-N/NKDB/releases/'
const version=document.documentElement.dataset.version||'4.5.0'
for(const [platform,artifact] of [['Windows',''],['macOS','macOS-Universal.zip'],['Docker','docker-linux-amd64.tar.gz']]){
 const a=make('a',$('#downloads'))
 a.href=releases+(artifact?'download/v'+version+'/NKDB-'+version+'-'+artifact:'tag/v'+version)
 a.target='_blank'
 a.rel='noopener noreferrer'
 rollingLabel(a,platform,' ↗')
}
for(const [q,a] of [
 ['Do I need an account?|需要账号吗？|Serve un account?','No. Open Projects to start in your browser.|不需要，打开项目即可在浏览器中开始。|No. Apri Progetti nel browser.'],
 ['How do I keep a copy?|如何备份？|Come salvo una copia?','Export your project as JSON before clearing browser data.|清理浏览器数据前，请将项目导出为 JSON。|Esporta il progetto in JSON prima di cancellare i dati del browser.'],
 ['How do we collaborate?|如何协作？|Come collaboriamo?','Open designER, create a P2P room and send the invitation link to your team.|在 designER 中创建 P2P 房间，将邀请链接分享给同伴。|Crea una stanza P2P in designER e invia il link al gruppo.']
]){
 const d=make('details',$('#faq'));make('summary',d,q);make('p',d,a)
}
const demo=make('button',$('#team article'),'Play local demo|播放本地演示|Avvia demo locale')
demo.className='pill'
const statusLine=make('p',$('#team article'));statusLine.setAttribute('aria-live','polite')
const messages=['Kevin · Select entity|Kevin · 选择实体|Kevin · Seleziona entità','Ada · Edit attribute|Ada · 修改属性|Ada · Modifica attributo','Leo · Save version|Leo · 保存版本|Leo · Salva versione','3 copies in sync · Demo|3 份副本已同步 · 演示|3 copie sincronizzate · Demo']
const team=$('#team'),peers=all('#team aside i')
const focusBox=document.createElement('span')
focusBox.className='demo-focus'
$('#team aside').prepend(focusBox)
let demoTimer,demoStep=-1
function motionOK(){return !reduce.matches&&!document.documentElement.hasAttribute('data-nk-economy')}
function paintDemo(){
 const state=demoStep<0?0:demoStep===3?2:1
 const path=['M6 4L19 12L6 20Z','M12 3a9 9 0 1 1-9 9','M3 11a9 9 0 1 1 2 7M3 4v7h7'][state]
 demo.dataset.state=['idle','playing','replay'][state]
 demo.innerHTML='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path d="'+path+'" stroke="currentColor" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>'+[demo.dataset.t,'Restart demo|重新演示|Riavvia demo','Replay|重播|Riproduci'][state].split('|')[lang]
 statusLine.textContent=demoStep<0?'':messages[demoStep].split('|')[lang]
}
function showDemo(step){
 clearTimeout(demoTimer)
 demoStep=step
 team.dataset.step=step
 paintDemo()
 if(motionOK()&&step>=0){
  statusLine.getAnimations().forEach(a=>a.cancel())
  statusLine.animate([{opacity:0,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:245,easing:'ease-out'})
 }
 peers.forEach((cursor,i)=>{
  const active=step>=i
  gsap.to(cursor,{xPercent:0,x:active?([.205,.008,-.15][i]*cursor.parentNode.clientWidth):0,
   y:active?([.09,-.013,.185][i]*cursor.parentNode.clientHeight):0,
   scale:step===i?1.12:1,opacity:step<0||step===3||step===i?1:.62,
   duration:motionOK()&&step>=0?.58:0,ease:'power3.inOut',overwrite:true})
 })
 if(step>=0&&step<3)demoTimer=setTimeout(()=>showDemo(step+1),1250)
}
demo.onclick=()=>showDemo(0)
window.addEventListener('pagehide',()=>clearTimeout(demoTimer))
const nodes=all('#diagram button'),diagram=$('#diagram')
;['Student|学生|Studente','Course|课程|Corso','Enrols|选课|Segue'].forEach((s,i)=>(nodes[i]||$('#diagram span')).dataset.t=s)
translate()
const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(h,v))
let pos
const badges=nodes.map(()=>{const label=make('small',diagram);label.textContent='(0,N)';return label})
const bar=make('div',diagram)
bar.className='editorbar'
bar.innerHTML='<b>designER</b><span data-t="University|大学|Università"></span><span>ER　/　01</span>'
const legend=make('div',diagram,'● Primary key　○ Attribute|● 主键　○ 属性|● Chiave primaria　○ Attributo')
legend.className='legend'
nodes.forEach((node,i)=>{
 const branch=make('div',diagram)
 branch.className='branch'
 for(const field of (i?['Code|代码|Codice','Title|标题|Titolo']:['ID|学号|Matricola','Name|姓名|Nome']))make('i',branch,field)
})
translate()
function model(){
 badges.forEach((badge,i)=>{
  const branch=diagram.querySelectorAll('.branch')[i]
  branch.style.left=pos[i][0]*100+'%'
  branch.style.top=pos[i][1]*100+'%'
  branch.classList.toggle('below',pos[i][1]>.5)
  badge.style.left=(pos[i][0]+.5)*50+'%'
  badge.style.top=(pos[i][1]+.5)*50+'%'
 })
 nodes.forEach((el,i)=>{el.style.left=pos[i][0]*100+'%';el.style.top=pos[i][1]*100+'%'})
 $('#diagram path').setAttribute('d',pos.map(([x,y])=>'M300 150 L'+600*x+' '+300*y).join(' '))
}
let resetting
function reset(){
 resetting?.kill()
 const home=[[.23,.33],[.77,.67]]
 if(!pos||!motionOK()){pos=home;model();return}
 const from=pos,progress={t:0}
 const icon=$('#reset span')
 icon.getAnimations().forEach(a=>a.cancel())
 icon.animate([{transform:'rotate(0)'},{transform:'rotate(-360deg)'}],{duration:480,easing:'cubic-bezier(.22,.7,.25,1)'})
 resetting=gsap.to(progress,{t:1,duration:.48,ease:'power3.out',onUpdate(){
  pos=home.map((pair,i)=>pair.map((v,j)=>from[i][j]+progress.t*(v-from[i][j])))
  model()
 }})
}
$('#reset').onclick=reset;reset()
nodes.forEach((el,i)=>{
 const move=(x,y)=>{
  resetting?.kill()
  const w=(el.offsetWidth/2+4)/diagram.clientWidth,h=(el.offsetHeight/2+4)/diagram.clientHeight
  pos[i]=[clamp(x,Math.max(w,.18),1-Math.max(w,.18)),clamp(y,Math.max(h,.24),1-Math.max(h,.24))];model()
 }
 let dx,dy
 el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);const r=el.getBoundingClientRect();dx=e.clientX-r.left-r.width/2;dy=e.clientY-r.top-r.height/2}
 el.onpointermove=e=>{if(el.hasPointerCapture(e.pointerId)){const r=diagram.getBoundingClientRect();move((e.clientX-r.left-dx)/r.width,(e.clientY-r.top-dy)/r.height)}}
 el.onkeydown=e=>{if(e.key.startsWith('Arrow')){e.preventDefault();move(pos[i][0]+.04*((e.key==='ArrowRight')-(e.key==='ArrowLeft')),pos[i][1]+.04*((e.key==='ArrowDown')-(e.key==='ArrowUp')))}}
})

// Desktop pointer enhancement. The real select still owns the value,
// labels, typeahead, mobile picker, keyboard and forced-color fallback.
const fineHover=matchMedia('(hover:hover) and (pointer:fine)')
const landingRoot=document.documentElement
const interactive=()=>landingRoot.hasAttribute('data-feedback')&&!document.hidden
const flourish=()=>interactive()&&landingRoot.hasAttribute('data-flourish')&&!landingRoot.hasAttribute('data-nk-economy')
const rate=()=>Number(landingRoot.style.getPropertyValue('--ui-rate'))||1
function installLanguagePicker(select){
 const panel=make('div',document.body)
 panel.id='landing-languages'
 panel.hidden=true
 panel.dataset.lenisPrevent=''
 panel.setAttribute('role','listbox')
 const caption=make('div',panel)
 caption.ariaHidden='true'
 const list=make('div',panel)
 const marker=make('span',list)
 marker.ariaHidden='true'
 const items=['English','简体中文','Italiano'].map((name,i)=>{
  const row=make('button',list)
  row.id='landing-lang-'+i
  row.tabIndex=-1
  row.textContent=name
  row.lang=languages[i]
  row.setAttribute('role','option')
  row.onpointerenter=()=>highlight(i)
  row.onclick=()=>chooseLanguage(i)
  return row
 })
 let index=lang,frame=0,expanded=false,animation
 const anchor=()=>{
  const {left,top,width,height}=select.getBoundingClientRect()
  return {left,top,width,height}
 }
 const pixels=box=>Object.fromEntries(Object.entries(box).map(([k,v])=>[k,v+'px']))
 function position(){
  const start=anchor()
  const width=Math.min(192,innerWidth-16)
  const left=clamp(start.left-(width-start.width)*.5,8,innerWidth-width-8)
  const height=Math.min(start.height+3*42+8,innerHeight-8-start.top)
  const target={left,top:start.top,width,height}
  caption.style.height=start.height+'px'
  caption.style.width=start.width+'px'
  caption.style.left=(start.left-left+start.width/2)+'px'
  Object.assign(list.style,{width:width+'px',height:(height-start.height)+'px'})
  return pixels(target)
 }
 function highlight(i){
  index=i
  panel.setAttribute('aria-activedescendant',items[i].id)
  marker.style.transform='translateY('+i*42+'px)'
  items.forEach((row,n)=>row.classList.toggle('pointed',i===n))
 }
 function toggle(open,focus=false){
  if(open===expanded)return
  expanded=open
  const current=animation?getComputedStyle(panel).clipPath:null
  if(open){
   if($('header').classList.contains('open'))$('#burger').click()
   caption.textContent=select.value
   panel.setAttribute('aria-label',select.ariaLabel)
   items.forEach((row,n)=>row.setAttribute('aria-selected',select.selectedIndex===n))
   highlight(select.selectedIndex)
   panel.hidden=false
   select.setAttribute('aria-controls',panel.id)
   select.style.opacity='0'
   list.scrollTop=0
   panel.tabIndex=-1
   panel.focus({preventScroll:true})
  }else if(focus)select.focus({preventScroll:true})
  select.setAttribute('aria-expanded',open)
  animation?.cancel()
  const target=position()
  target.borderRadius='18px'
  Object.assign(panel.style,target)
  panel.classList.toggle('expanded',open)
  const finish=()=>{
   animation=null
   if(expanded)return
   panel.hidden=true
   select.style.removeProperty('opacity')
   select.removeAttribute('aria-controls')
   select.removeAttribute('aria-expanded')
  }
  if(!interactive()||!panel.animate)return finish()
  const r=anchor(),box=panel.getBoundingClientRect()
  const small='inset(0px '+Math.max(0,box.right-r.left-r.width)+'px '+Math.max(0,box.height-r.height)+'px '+Math.max(0,r.left-box.left)+'px round 18px)'
  const full='inset(0px 0px 0px 0px round 18px)'
  const source=current&&current!=='none'?current:open?small:full
  animation=panel.animate([{clipPath:source},{clipPath:open?full:small}],{duration:(open?225:155)*rate(),easing:'cubic-bezier(.2,.8,.25,1)'})
  animation.onfinish=finish
 }
 function chooseLanguage(i){
  if(!expanded)return
  if(i!==select.selectedIndex){
   select.selectedIndex=i
   select.dispatchEvent(new Event('input',{bubbles:true}))
   select.dispatchEvent(new Event('change',{bubbles:true}))
   caption.textContent=select.value
   if(interactive())caption.animate([{translate:'0 4px',opacity:.25},{}],{duration:182*rate()})
   items.forEach((row,n)=>row.setAttribute('aria-selected',select.selectedIndex===n))
  }
  toggle(false,true)
 }
 select.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='mouse'||e.button!==0||!fineHover.matches||innerHeight<235||
     matchMedia('(forced-colors:active)').matches||!interactive())return
  e.preventDefault()
  toggle(!expanded)
 })
 caption.onclick=()=>toggle(false,true)
 list.onpointerleave=()=>highlight(select.selectedIndex)
 panel.onkeydown=e=>{
  if(!expanded)return
  if(e.key==='Escape'||e.key==='Tab'){toggle(false,true);if(e.key==='Tab')return}
  else if(e.key==='Enter'||e.key===' ')chooseLanguage(index)
  else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key))
    highlight(e.key==='Home'?0:e.key==='End'?2:(index+(e.key==='ArrowDown'?1:2))%3)
  else return
  e.preventDefault()
 }
 document.addEventListener('pointerdown',e=>{
  if(expanded&&!panel.contains(e.target)&&e.target!==select)toggle(false)
 },true)
 document.addEventListener('focusin',e=>{if(expanded&&!panel.contains(e.target))toggle(false)})
 function reposition(){
  if(!expanded||frame)return
  frame=requestAnimationFrame(()=>{
   frame=0
   if(!expanded)return
   if(innerHeight<235||!interactive())return toggle(false,true)
   animation?.cancel()
   Object.assign(panel.style,position())
  })
 }
 window.addEventListener('resize',reposition)
 window.addEventListener('scroll',()=>toggle(false),{passive:true})
 function resetPicker(){
  cancelAnimationFrame(frame)
  frame=0
  expanded=false
  animation?.cancel()
  animation=null
  panel.hidden=true
  panel.classList.remove('expanded')
  select.style.removeProperty('opacity')
  select.removeAttribute('aria-controls')
  select.removeAttribute('aria-expanded')
 }
 window.addEventListener('blur',resetPicker)
 document.addEventListener('visibilitychange',resetPicker)
 systemMotion.addEventListener('change',resetPicker)
}
installLanguagePicker($('header select'))
// Cache geometry only between scrolling/layout changes. A single input frame
// can attract one label, leaving neighbouring hit targets exactly where they are.
function installPointerDetails(){
 const magnets=all('header .pill,#downloads a,#stage .pill,#reset')
 const nav=$('header nav')
 function follow(e){
  const link=e.target.closest('a')
  if(!flourish()||!link||mobile.matches)return
  const b=link.getBoundingClientRect(),r=nav.getBoundingClientRect()
  nav.style.setProperty('--nav-x',(b.x-r.x-6)+'px')
  nav.style.setProperty('--nav-scale',String((b.width+12)/100))
  nav.toggleAttribute('data-point',true)
 }
 for(const type of ['pointerover','focusin'])nav.addEventListener(type,follow)
 for(const type of ['pointerleave','focusout'])nav.addEventListener(type,()=>nav.removeAttribute('data-point'))
 const title=$('#intro h1')
 let frame=0,x=0,y=0,active,boxes,letter
 function reset(){
  boxes=null
  cancelAnimationFrame(frame);frame=0
  if(active){active.removeAttribute('data-pull');active=null}
 }
 function attract(){
  frame=0
  if(!flourish())return reset()
  boxes??=magnets.map(el=>el.getBoundingClientRect())
  let best=-1,distance=35
  for(let i=0;i<boxes.length;i++){
   const box=boxes[i]
   if(!box.width||!box.height||magnets[i].closest('.hide')||magnets[i].closest('section[inert],section:not(.active),[inert]'))continue
   const gap=Math.hypot(x-clamp(x,box.left,box.right),y-clamp(y,box.top,box.bottom))
   if(gap<distance){distance=gap;best=i}
  }
  if(active!==magnets[best]){
   active?.removeAttribute('data-pull')
   active=magnets[best]
  }
  if(!active)return
  const b=boxes[best],falloff=1-distance/35
  active.setAttribute('data-pull','')
  if(active.closest('#downloads')){
   active.style.setProperty('--shine-x',Math.round(x-b.left)+'px')
   active.style.setProperty('--shine-y',Math.round(y-b.top)+'px')
  }
  active.style.setProperty('--mx',((clamp((x-b.left)/b.width)-.5)*3.5*falloff).toFixed(2)+'px')
  active.style.setProperty('--my',((clamp((y-b.top)/b.height)-.5)*3.5*falloff).toFixed(2)+'px')
 }
 window.addEventListener('pointermove',e=>{
  if(!fineHover.matches||e.pointerType!=='mouse'||!flourish())return
  x=e.clientX;y=e.clientY
  if(!frame&&(active||y<145||e.target.closest?.('footer,.pill,#reset')))frame=requestAnimationFrame(attract)
 },{passive:true})
 for(const name of ['scroll','resize','blur','pagehide','pointercancel'])window.addEventListener(name,reset,{passive:true})
 document.addEventListener('visibilitychange',reset)
 document.documentElement.addEventListener('pointerleave',reset)
 $('header select').addEventListener('change',reset)
 // The glyph animation travels only as far as the two nearest neighbours.
 title.addEventListener('pointerover',e=>{
  const glyph=e.target.closest('span')
  if(!glyph||letter===glyph||!fineHover.matches||e.pointerType!=='mouse'||!flourish())return
  letter=glyph
  for(const key of ['nextElementSibling','previousElementSibling']){
   let next=glyph[key]
   for(let n=1;n<=2&&next?.tagName==='SPAN';n++,next=next[key]){
    next.style.setProperty('--lift',n===1?'-2.5px':'-1px')
    next.setAttribute('data-wave','')
   }
  }
  glyph.style.setProperty('--lift','-5px')
  glyph.setAttribute('data-wave','')
 })
 for(const name of ['animationend','animationcancel'])title.addEventListener(name,e=>{
  if(e.animationName==='glyph-lift')e.target.removeAttribute('data-wave')
 })
 title.addEventListener('pointerleave',()=>{letter=null})
}
installPointerDetails()

// Keep the source name selectable and accessible. The transient symbols exist
// only in the painted layer. The tool screen remains the single preview.
function toolTypography(){
 let pending=0,owner,stamp=0,cleanup=0
 const clear=()=>{
  clearTimeout(pending);clearTimeout(cleanup)
  owner?.removeAttribute('data-decode')
  owner=undefined
 }
 const steps=all('#steps button')
 steps.forEach((button,index)=>{
  const label=button.querySelector('b')
  function show(e){
   if(!flourish()||!fineHover.matches||e.pointerType==='touch')return
   clear()
   pending=setTimeout(()=>{
    if(!flourish()||!button.closest('.active')||!button.matches(':hover,:focus-visible'))return
    selectStep(index)
    const now=performance.now()
    if(now-stamp<450)return
    stamp=now
    owner=label
    const name=Array.from(label.textContent),symbols='01{}#πσ'
    let tick=0
    const decode=()=>{
     if(!flourish()||tick>=6||owner!==label)return clear()
     const chars=name.slice(),i=Math.floor((name.length-1)*tick/6)
     for(let j=i;j<Math.min(i+2,name.length);j++)chars[j]=symbols[(tick+j)%symbols.length]
     label.dataset.decode=chars.join('')
     tick++
     cleanup=setTimeout(decode,50*rate())
    }
    decode()
   },120)
  }
  button.addEventListener('pointerenter',show)
  button.addEventListener('focusin',show)
  for(const key of ['pointerleave','focusout','pointercancel','click'])button.addEventListener(key,clear)
 })
 for(const key of ['scroll','blur','pagehide','resize'])window.addEventListener(key,clear,{passive:true})
 document.addEventListener('visibilitychange',clear)
}
toolTypography()
