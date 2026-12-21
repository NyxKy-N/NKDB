const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const mobile=matchMedia('(max-width:760px)'), reduce=matchMedia('(prefers-reduced-motion:reduce)')
const names=['designER','translatER','noER','designQT'], paths=['er','translater','noer','ra']
const notes=['Map entities and relationships.|绘制实体与关系。|Disegna entità e relazioni.','Turn a model into tables.|将模型转换为表。|Trasforma il modello in tabelle.','Plan document collections.|规划文档集合。|Progetta raccolte di documenti.','Build a query tree.|构建查询树。|Crea un albero di query.']
const make=(tag,parent,text)=>{const e=document.createElement(tag);parent.append(e);if(text)e.dataset.t=text;return e}
const host=window.frameElement?.nkLanding
const hosted=!!host
const embeddedAssets=location.pathname.endsWith('/assets/landing/index.html')
const shotRoot='hd/'
const appURL=hosted?parent.location.href.split('#')[0]:embeddedAssets?new URL('../../',location).href:'http://localhost:4174/'
const languages=['en','zh','it']
let lang=hosted?Math.max(0,languages.indexOf(host.language())):Number(localStorage.motionLang)||0,chosen=0
for(const anchor of all('[data-app]')){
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
    word.className='lib-word'
    word.textContent=text
    words.push(word)
   }
   node.replaceWith(fragment)
  }
  // Keep the original breaks, spacing and reading order in every language.
  line.setAttribute('aria-label',line.dataset.t.split('|')[lang].replaceAll('<br>',' '))
  return {line,words,begin:[10,11,11.56,12.16][i],spread:[.84,.39,.49,.21][i]}
 })
}
function translate(){
 document.documentElement.lang=['en','zh','it'][lang]
 $('select').selectedIndex=lang
 all('[data-t]').forEach(e=>e.innerHTML=e.dataset.t.split('|')[lang])
 splitLibrary()
 $('select').ariaLabel=['Language','语言','Lingua'][lang]
 $('#burger').ariaLabel=['Menu','菜单','Menu'][lang]
}
$('select').onchange=e=>{lang=e.target.selectedIndex;if(hosted)host.change(languages[lang]);else localStorage.motionLang=lang;translate()}
function choose(i){
 chosen=i
 all('.tool').forEach((el,k)=>{el.classList.toggle('hot',k===i);el.setAttribute('aria-pressed',k===i)})
 launch.href=appURL+'#/tools/'+paths[i]
 if(hosted)launch.target='_top'
 launch.textContent=names[i]+' →'
}
function selectStep(i){
 $('#screen').dataset.name=names[i]
 $('#screen').style.setProperty('--tone',['#bba0ff','#82c3bd','#ecac86','#9faefa'][i])
 all('#steps button').forEach((b,k)=>{b.classList.toggle('hot',k===i);b.setAttribute('aria-pressed',k===i)})
 all('#screen img').forEach((el,k)=>el.classList.toggle('on',i===k))
}
const shots=names.map((name,i)=>{
 const b=make('button',$('#list')); b.textContent=name;b.className='tool'
 b.onpointermove=e=>{if(e.pointerType==='mouse'&&(e.movementX||e.movementY)&&chosen!==i)choose(i)}
 b.onfocus=b.onclick=()=>choose(i)
 const image=make('img',$('#screen'));image.src=shotRoot+name.toLowerCase()+'.png';image.alt=name
 const action=make('button',$('#steps'))
 make('small',action).textContent='0'+(i+1)
 make('b',action).textContent=name
 make('p',action,notes[i]);action.onclick=()=>selectStep(i)
 return image
})
const launch=make('a',$('#list'));launch.id='launch';launch.className='pill'
choose(0);selectStep(0)
// The gallery is hosted in an iframe. GitHub only allows top-level navigation.
// Windows has two installers, so leave the edition choice on the release page.
const releases='https://github.com/NyxKy-N/NKDB/releases/'
const version=document.documentElement.dataset.version||'4.0.1'
for(const [platform,artifact] of [['Windows',''],['macOS','macOS-Universal.zip'],['Docker','docker-linux-amd64.tar.gz']]){
 const a=make('a',$('#downloads'))
 a.href=releases+(artifact?'download/v'+version+'/NKDB-'+version+'-'+artifact:'tag/v'+version)
 a.target='_blank'
 a.rel='noopener noreferrer'
 a.textContent=platform+' ↗'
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
let timer,phase=0
function play(){
 clearTimeout(timer)
 const messages=['Kevin · Select entity|Kevin · 选择实体|Kevin · Seleziona entità','Ada · Edit attribute|Ada · 修改属性|Ada · Modifica attributo','Leo · Save version|Leo · 保存版本|Leo · Salva versione','3 copies in sync · Demo|3 份副本已同步 · 演示|3 copie sincronizzate · Demo']
 statusLine.dataset.t=messages[phase];statusLine.innerHTML=messages[phase].split('|')[lang]
 all('aside i').forEach((c,i)=>gsap.to(c,{left:[19,46,68][i]+(phase===i?6:0)+'%',top:[36,63,18][i]+(phase===i?10:0)+'%',scale:phase===i?1.18:1,opacity:phase===3||phase===i?1:.55,duration:reduce.matches?0:.65,overwrite:true}))
 if(phase++<3)timer=setTimeout(play,1250)
}
demo.onclick=()=>{phase=0;play()}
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
function reset(){pos=[[.23,.33],[.77,.67]];model()}
$('#reset').onclick=reset;reset()
nodes.forEach((el,i)=>{
 const move=(x,y)=>{
  const w=(el.offsetWidth/2+4)/diagram.clientWidth,h=(el.offsetHeight/2+4)/diagram.clientHeight
  pos[i]=[clamp(x,Math.max(w,.18),1-Math.max(w,.18)),clamp(y,Math.max(h,.24),1-Math.max(h,.24))];model()
 }
 let dx,dy
 el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);const r=el.getBoundingClientRect();dx=e.clientX-r.left-r.width/2;dy=e.clientY-r.top-r.height/2}
 el.onpointermove=e=>{if(el.hasPointerCapture(e.pointerId)){const r=diagram.getBoundingClientRect();move((e.clientX-r.left-dx)/r.width,(e.clientY-r.top-dy)/r.height)}}
 el.onkeydown=e=>{if(e.key.startsWith('Arrow')){e.preventDefault();move(pos[i][0]+.04*((e.key==='ArrowRight')-(e.key==='ArrowLeft')),pos[i][1]+.04*((e.key==='ArrowDown')-(e.key==='ArrowUp')))}}
})
