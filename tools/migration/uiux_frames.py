"""Isolated foreground Chrome probe for actual editor actions, not display refresh measurements."""
from uiux_capture import new,go,settled,resize,server,errors,sync_playwright,phase

def probe(p,case,action):
    p.evaluate("""()=>{
      const frames=[],tasks=[],widths=[]
      let previous=0,id
      const area=document.querySelector('.tool-canvas')
      const observer=new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>Math.round(e.duration))))
      observer.observe({entryTypes:['longtask']})
      const loop=now=>{
        if(previous)frames.push(now-previous)
        previous=now
        if(area)widths.push(area.offsetWidth)
        id=requestAnimationFrame(loop)
      }
      id=requestAnimationFrame(loop)
      window.endSample=()=>{
        cancelAnimationFrame(id)
        observer.disconnect()
        frames.sort((a,b)=>a-b)
        return {frames:frames.length,p95:+frames[Math.ceil(frames.length*.95)-1]?.toFixed(1),worst:+frames.at(-1)?.toFixed(1),
          over33:frames.filter(t=>t>33).length,longTasks:tasks,steps:new Set(widths).size,
          widths:widths.filter((v,i)=>!i||v!==widths[i-1]).slice(0,40)}
      }
    }""")
    p.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))")
    action()
    settled(p)
    print(phase,case,p.evaluate('endSample()'),flush=True)

with sync_playwright() as pw,pw.chromium.launch(channel='chrome',headless=False) as b:
    p=new(b,1440,900,fixed=False)
    go(p,'projects')
    p.evaluate("""async()=>{
      const entities=Array.from({length:180},(_,i)=>({
        id:'e'+i,name:'Item'+i,x:420*(i%15),y:300*Math.floor(i/15),
        attributes:Array.from({length:5},(_,j)=>({id:'a'+i+'_'+j,name:'field'+j})),fks:[]
      }))
      WS.save('er',{model:{name:'Large',entities,relationships:[],isas:[]},view:{x:50,y:50,s:.35}})
      await WS.saveLocal()
    }""")
    go(p,'er')
    p.locator('#erEdges[data-raster]').wait_for(state='attached')
    settled(p)
    print('Chrome',b.version,'DPR',p.evaluate('devicePixelRatio'),'nodes',p.locator('#erNodes [data-node]').count())
    def drag():
        rect=p.locator('#erNodes [data-node]').first.bounding_box()
        x,y=rect['x']+rect['width']/2,rect['y']+rect['height']/2
        p.mouse.move(x,y)
        p.mouse.down()
        p.mouse.move(x+110,y+85,steps=38)
        p.mouse.up()
    probe(p,'drag',drag)
    p.keyboard.press('Escape')
    def zoom():
        box=p.locator('#erCanvas').bounding_box()
        p.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2)
        for i in [1,-1]*6:p.mouse.wheel(0,i*90)
    probe(p,'zoom',zoom)
    def menu():
        p.locator('.dd-file-sum').first.click()
        settled(p)
        p.keyboard.press('Escape')
    probe(p,'menu',menu)
    def stretch():
        for w in [*range(1440,1000,-12),*range(1000,1441,12)]:p.set_viewport_size(dict(width=w,height=768))
    probe(p,'resize',stretch)
    for start,end in [(1024,1025),(1219,1220),(1355,1356),(1340,1339),(1204,1203)]:
        resize(p,start,768)
        probe(p,f'{start}-{end}',lambda:p.set_viewport_size(dict(width=end,height=768)))
    print('errors',errors)
    assert not errors
server.shutdown()
