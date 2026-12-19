type Popup={scale:number,shift:number,open:number,close:number}
declare const DDB:{ui:{popFrom:(panel:HTMLElement,source:Element,mode:'open'|'close',done:(()=>void)|null,options:Popup)=>void}}
type Menu=HTMLDetailsElement
const selector='.dd-file-menu'
const options={scale:.92,shift:.28,open:200,close:145}
const touch=()=>innerWidth<=900||matchMedia('(hover: none), (pointer: coarse)').matches
const modal=()=>document.querySelector('#modalHost .modal-backdrop')
function closest(target:EventTarget|null){return target instanceof Element?target.closest<Menu>(selector):null}

export function bindFileMenus(){
  const state=new WeakMap<Menu,{closing:boolean,pinned:boolean,timer?:number}>()
  function get(d:Menu){
    if(!state.has(d))state.set(d,{closing:false,pinned:false})
    return state.get(d)!
  }
  function show(d:Menu,pinned:boolean){
    const s=get(d)
    clearTimeout(s.timer)
    if(s.closing||d.classList.contains('is-open'))return
    s.pinned=pinned
    d.open=true
    d.classList.add('is-open')
    const pop=d.querySelector<HTMLElement>('.dd-file-pop')
    if(!pop)return
    if(innerWidth<=760){
      pop.style.setProperty('left','12px','important')
      pop.style.setProperty('right','auto','important')
      pop.style.setProperty('width','min(280px, calc(100vw - 24px))','important')
    }else for(const key of ['left','right','width'])pop.style.removeProperty(key)
    DDB.ui.popFrom(pop,d.querySelector('.dd-file-sum')||d,'open',null,options)
  }
  function close(d:Menu){
    const s=get(d)
    clearTimeout(s.timer)
    if(s.closing||!d.classList.contains('is-open'))return
    if(modal()){
      document.addEventListener('ddb:modal-close',()=>close(d),{once:true})
      return
    }
    const finish=()=>{s.closing=false;s.pinned=false;d.classList.remove('is-open');d.open=false}
    const pop=d.querySelector<HTMLElement>('.dd-file-pop')
    if(!pop)return finish()
    s.closing=true
    DDB.ui.popFrom(pop,d.querySelector('.dd-file-sum')||d,'close',finish,options)
  }
  const closeAll=()=>{if(!modal())document.querySelectorAll<Menu>(selector+'.is-open').forEach(close)}
  document.addEventListener('click',e=>{
    if(!(e.target instanceof Element))return
    const d=closest(e.target)
    if(d&&e.target.closest('.dd-file-sum')){
      e.preventDefault()
      if(get(d).closing)return
      if(!d.classList.contains('is-open'))show(d,true)
      else if(!get(d).pinned)get(d).pinned=true
      else close(d)
    }else if(d&&e.target.closest('.dd-file-pop button, .dd-file-pop a'))setTimeout(()=>close(d),0)
    else closeAll()
  })
  document.addEventListener('pointerenter',e=>{
    if(touch()||!(e.target instanceof Element)||!e.target.closest('.dd-file-sum'))return
    const d=closest(e.target)
    if(d)show(d,false)
  },true)
  document.addEventListener('pointerout',e=>{
    const d=closest(e.target)
    if(!d||touch()||closest(e.relatedTarget)===d)return
    const s=get(d)
    clearTimeout(s.timer)
    s.timer=window.setTimeout(()=>{if(!d.matches(':hover'))close(d)},160)
  })
  document.addEventListener('pointerover',e=>{
    const d=closest(e.target)
    if(d)clearTimeout(get(d).timer)
  })
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAll()})
  document.addEventListener('contextmenu',e=>{
    if(touch()&&e.target instanceof Element&&e.target.closest('.dd-menu-btn,.dd-file-sum,.dd-file-pop button,.dd-file-pop a,.dd-link,.ddq,.tab,.side-toggle,.m-quick .btn,.btn'))e.preventDefault()
  },true)
}
