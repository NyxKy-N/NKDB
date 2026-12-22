import {allows} from './surface-effect'

export function infoMotion(view:HTMLElement,signal?:AbortSignal){
  if(!signal||signal.aborted)return
  const meter=document.createElement('div')
  meter.className='log-progress'
  meter.ariaHidden='true'
  document.body.append(meter)
  let frame=0
  function paint(){
    frame=0
    meter.hidden=!allows('decoration')
    meter.style.transform='scaleX('+Math.min(1,Math.max(0,scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight)))+')'
  }
  function queue(){if(!frame&&!document.hidden)frame=requestAnimationFrame(paint)}
  const observer=new ResizeObserver(queue)
  observer.observe(view)
  for(const name of ['scroll','resize','nk:motion','nk:room-motion','visibilitychange'])
    window.addEventListener(name,queue,{passive:true,signal})
  signal.addEventListener('abort',()=>{cancelAnimationFrame(frame);observer.disconnect();meter.remove()},{once:true})
  queue()
}
