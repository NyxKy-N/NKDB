"""Observe production worker payloads without exposing a debug API in the app."""
def observe_edges(page):
    page.add_init_script("""(() => {
      const probe=window.edgeFrame={vectors:[],lines:new Float64Array(),patches:0}
      window.Worker=class extends Worker{
        postMessage(data,...rest){
          if(data?.ink&&data.view&&data.seq!==undefined){
            probe.worker=this
            probe.view=data.view
            if(data.lines)probe.lines=data.lines.slice()
            if(data.vectors)probe.vectors=data.vectors
            if(data.changedVectors){
              probe.vectorUpdates=(probe.vectorUpdates||0)+1
              for(const [i,v] of data.changedVectors)probe.vectors[i]=v
            }
            if(data.patch){
              probe.patches++
              for(let i=0;i<data.patch.length;i+=6)
                probe.lines.set(data.patch.slice(i+1,i+6),data.patch[i])
            }
          }
          super.postMessage(data,...rest)
        }
      }
      // A worker can still be presenting a previous frame. Wait for a
      // matching submitted patch, not just two frames of main-thread layout.
      probe.until=async ready=>{
        const started=performance.now()
        while(!ready()){
          if(performance.now()-started>2000)throw Error('Missing matching Canvas edge update')
          await new Promise(resolve=>requestAnimationFrame(resolve))
        }
      }
      probe.position=kind=>{
        const v=probe.vectors.find(v=>kind==='triangle'?v.path.endsWith('Z'):
          kind==='line'?/^M[^Q]+L[^Q]+$/.test(v.path):
          kind==='curve'?v.path.includes('Q'):v.path.includes('a')&&v.bounds[2]-v.bounds[0]>16)
        if(!v)throw Error('Missing '+kind)
        const [l,t,r,b]=v.bounds
        let x=(l+r)/2,y=(t+b)/2
        if(kind==='curve'){
          // Independent path oracle, never added to the application DOM.
          const el=document.createElementNS('http://www.w3.org/2000/svg','path')
          el.setAttribute('d',v.path)
          const p=el.getPointAtLength(el.getTotalLength()/2)
          x=p.x;y=p.y
        }
        // The first canvas can be a hidden guide or a node layer.
        const canvas=document.querySelector('#erCanvas > canvas[data-edge-renderer]')
        if(!canvas?.clientWidth||!canvas.clientHeight)throw Error('Edge frame has no rendered viewport')
        const rect=canvas.getBoundingClientRect(),view=probe.view
        return [rect.x+(x*view.s+view.x)*rect.width/canvas.clientWidth,
                rect.y+(y*view.s+view.y)*rect.height/canvas.clientHeight]
      }
    })()""")


def check_local_then_lose_context(page, selector="#erEdges"):
    # Degrade to a real main-thread raster first. Losing that context must
    # still reconstruct every vector from current model geometry.
    page.wait_for_selector('canvas[data-edge-renderer=local]')
    assert page.locator(selector+'[data-raster]').count()==1
    assert page.evaluate('''()=>{
      const c=document.querySelector('canvas[data-edge-renderer=local]')
      return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x)
    }''')
    page.evaluate("document.querySelector('canvas[data-edge-renderer=local]').dispatchEvent(new Event('contextlost'))")
