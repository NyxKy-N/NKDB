import type {Translate} from './projects'

// Keep the dialog in the top layer and the pointer captured. Native HTML drag/drop
// cannot target a canvas outside a modal and is not reliable for touch or pen.
export function placementDialog(box:HTMLDialogElement,canvas:HTMLElement,t:Translate){
  let active=false,ignoreClick=false
  const hint=t('Drag onto the canvas or click to insert','Trascina sulla tela o fai clic per inserire','拖到画布，或点击插入')
  function gesture(label:string,place:(e?:PointerEvent)=>void){
    return {title:hint,'data-placement':label,style:{touchAction:'none',cursor:'grab',userSelect:'none'},
      onClick:()=>{if(!active&&!ignoreClick)place()},
      onPointerdown:(e:PointerEvent)=>{
        if(active||!e.isPrimary||e.button!==0)return
        const handle=e.currentTarget as HTMLElement
        handle.setPointerCapture(e.pointerId)
        const abort=new AbortController(), options={signal:abort.signal}
        const preview=document.createElement('span')
        preview.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;background:var(--ink,#1d1d27);color:var(--paper,#fff);padding:6px 12px;border-radius:8px;max-width:18rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
        preview.textContent=label
        const css=document.createElement('style')
        css.textContent='.nk-components[data-placing]{opacity:0!important}.nk-components[data-placing]::backdrop{background:transparent!important;backdrop-filter:none!important}'
        let moved=false
        active=true
        function inside(p:PointerEvent){
          const r=canvas.getBoundingClientRect()
          return canvas.isConnected&&!canvas.closest('[inert]')&&p.clientX>=r.left&&p.clientX<r.right&&p.clientY>=r.top&&p.clientY<r.bottom
        }
        function end(){
          abort.abort()
          active=false
          if(moved){ignoreClick=true;setTimeout(()=>{ignoreClick=false},0)}
          preview.remove();css.remove();delete box.dataset.placing
          if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId)
        }
        handle.addEventListener('pointermove',p=>{
          if(p.pointerId!==e.pointerId)return
          if(!moved){
            if(Math.hypot(p.clientX-e.clientX,p.clientY-e.clientY)<5)return
            moved=true;box.dataset.placing='';document.body.append(css,preview)
          }
          preview.style.left=(p.clientX+10)+'px';preview.style.top=(p.clientY+12)+'px'
          preview.style.opacity=inside(p)?'1':'.4'
        },options)
        handle.addEventListener('pointerup',p=>{
          if(p.pointerId!==e.pointerId)return
          const ok=moved&&box.open&&inside(p)
          end()
          if(ok)place(p)
        },options)
        for(const name of ['pointercancel','lostpointercapture'])handle.addEventListener(name,end,options)
        window.addEventListener('blur',end,options)
        box.addEventListener('close',end,options)
        // Cancel only the drag. The containing dialog stays available.
        box.addEventListener('keydown',event=>{
          if(event.key!=='Escape'||event.isComposing)return
          event.preventDefault()
          event.stopPropagation()
          end()
        },{...options,capture:true})
        box.addEventListener('cancel',e=>{e.preventDefault();e.stopImmediatePropagation();end()},{...options,capture:true})
      }}
  }
  return {hint,gesture}
}
