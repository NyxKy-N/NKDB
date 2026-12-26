"""Isolated browser acceptance. Optional NKDB_EVIDENCE folder for full-size PNGs."""
import os
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
out=Path(os.environ.get('NKDB_EVIDENCE',tempfile.mkdtemp()))
out.mkdir(exist_ok=True,parents=True)
sizes=[(375,812),(768,1024),(1366,768),(1920,1080),(2560,1440),(3840,2160)]
def shot(p,name):
    if os.getenv('NKDB_EVIDENCE'):
        p.screenshot(path=str(out/(name+'.png')))

def wall(p,name):
    p.goto(base+'assets/landing/index.html')
    p.wait_for_selector('#intro.active')
    p.evaluate("""()=>{
      window.seek=p=>lenis.scrollTo((trackHeight-H)*(232+p*(19+extra))/lengthInCues,{immediate:true})
      window.readLens=()=>[Number(slider.value),amount.value,selectedMode,wallProgress]
    }""")
    p.wait_for_function('shots.every(s=>s.naturalWidth===2880)')
    def seek(at):
        p.evaluate('p=>seek(p)',at)
        try:
            p.wait_for_function('p=>Math.abs(p-wallProgress)<.002',arg=at)
        except Exception:
            print('missed seek',at,p.evaluate('[scrollY,lenis.limit,trackHeight,H,sec,wallProgress]'))
            raise
        return p.evaluate('readLens()')
    for w,h in sizes:
        p.set_viewport_size(dict(width=w,height=h))
        p.wait_for_function('w=>W===w&&trackHeight===mainTrack.offsetHeight',arg=w)
        dist=p.evaluate('(trackHeight-H)*(19+extra)/lengthInCues/H')
        assert abs(dist-3)<.03,dist
        sequence=[(.06,50,1),(.1,50,1),(.275,75,1),(.45,100,2),(.55,100,2),(.725,50,3),(.9,0,3),(.97,0,3)]
        for at,expected,mode in sequence+sequence[::-1]:
            value,label,active,pos=seek(at)
            assert abs(value-expected)<.5 and label==f'{expected}%' and active==mode,(name,w,at,value,label,active,pos)
        seek(.46)
        slider=p.locator('#effects input')
        box=slider.bounding_box()
        x,y=box['x'],box['y']+box['height']/2
        p.mouse.move(x+box['width']*.95,y)
        p.mouse.down()
        p.mouse.move(x+box['width']*.28,y,steps=4)
        p.mouse.up()
        v=p.evaluate('readLens()[0]')
        assert 5<v<55,v
        assert abs(seek(.463)[0]-v)<1.5
        assert abs(seek(.456)[0]-v)<2
        assert seek(.96)[0]==0
        seek(.35)
        p.wait_for_timeout(500)
        controls=p.locator('#effects')
        assert controls.evaluate('e=>e.getBoundingClientRect().right<=innerWidth+1')
        print(name,w,'lens pass',p.evaluate('[lens?.worker?"worker":lens?"main":"2d", ...Array.from(stage.querySelectorAll("canvas:not([hidden])"),c=>c.width+"x"+c.height)]'),flush=True)
        if name=='chrome' or w==768:shot(p,f'{name}-lens-{w}')
    if name=='chrome':
        p.set_viewport_size(dict(width=1366,height=850))
        p.wait_for_timeout(350)
        p.locator('#effects input').blur()
        for t,title in [(0,'hero'),(12,'posters'),(26.9,'fan'),(32,'tools'),(50.5,'device')]:
            p.evaluate('t=>lenis.scrollTo((trackHeight-H)*scrollAt(t)/lengthInCues,{immediate:true})',t)
            p.wait_for_function('t=>Math.abs(t-sec)<.02&&scrollY<trackHeight',arg=t)
            p.wait_for_timeout(650)
            assert p.evaluate('t=>Math.abs(t-sec)<.02&&scrollY<trackHeight',t),title
            shot(p,title)
    p.close()

def tutorial(p,name):
    p.add_init_script("""localStorage.setItem('designerdb:v1:lang','zh')
    localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full',speed:1,disabled:[]}))""")
    p.goto(base+'#/tools/projects')
    p.wait_for_selector('.nk-workspace-tour')
    p.evaluate("""()=>{
      window.card=document.querySelector('.nk-workspace-tour')
      window.ring=document.querySelector('.nk-workspace-tour-target')
      window.goTour=which=>card.querySelector('.nk-tour-body:not(.nk-tour-old) footer button:'+which+'-child').click()
      window.frames=[]
      function sample(t){
        if(!card.isConnected)return
        const rect=n=>{const r=n.getBoundingClientRect();return [r.left,r.top,r.width,r.height]}
        frames.push([t,...rect(card),...rect(ring),Number(getComputedStyle(card).opacity)])
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    }""")
    p.evaluate('Promise.allSettled(card.getAnimations().map(a=>a.finished))')
    shot(p,'tour-'+name)
    for n in range(1,3):
        p.evaluate("frames=[];goTour('last')")
        p.wait_for_function('!card.hasAttribute("data-moving")')
        data=p.evaluate('frames')
        assert p.evaluate("card===document.querySelector('.nk-workspace-tour')&&ring===document.querySelector('.nk-workspace-tour-target')")
        assert len(data)>4 and min(f[9] for f in data)>.98,(name,n,len(data))
        assert len(set(tuple(f[1:5]) for f in data))>3 and len(set(tuple(f[5:9]) for f in data))>3
        assert p.evaluate('card.scrollWidth<=card.clientWidth+1')
        print(name,'step',n+1,len(data),'frames',round(data[-1][0]-data[0][0]),'ms')
    # Navigate across a route boundary and reverse mid-flight on the same live shell.
    p.evaluate("window.tip=document.querySelector('.nk-tour-pointer');goTour('last')")
    p.wait_for_function("card.dataset.step==='4' && card.hasAttribute('data-moving')")
    p.evaluate("goTour('first')")
    p.wait_for_function("card.dataset.step==='3' && !card.hasAttribute('data-moving')")
    assert p.evaluate("card.isConnected && ring.isConnected && tip.isConnected && !tip.hidden")
    p.evaluate("goTour('first')")
    p.wait_for_timeout(80)
    p.evaluate("goTour('first')")
    p.wait_for_timeout(120)
    p.evaluate("goTour('last')")
    p.set_viewport_size(dict(width=375,height=750))
    p.wait_for_function('!card.hasAttribute("data-moving")')
    p.wait_for_function('card.getBoundingClientRect().right<=innerWidth')
    assert p.evaluate("card.querySelector('small').innerText.endsWith('1 / 6') && card.dataset.step==='2'")
    for mode in ('light','dark','contrast','darkContrast'):
        p.evaluate("""mode=>{WS.set('prefs',{dark:mode.startsWith('dark'),contrast:mode.toLowerCase().includes('contrast')});WS.prefs()}""",mode)
        p.wait_for_timeout(150)
        info=p.evaluate("""()=>[getComputedStyle(card).backgroundColor,getComputedStyle(card).backdropFilter||getComputedStyle(card).webkitBackdropFilter]""")
        if 'contrast' in mode.lower():assert info[1] in (None,'none'),info
        if name=='chrome':shot(p,'tour-'+mode)
    p.evaluate("goTour('first')")
    p.wait_for_timeout(70)
    p.evaluate("card.querySelector('button').click()")
    p.wait_for_timeout(300)
    assert not p.locator('.nk-workspace-tour,.nk-workspace-tour-target').count()
    p.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        for name in os.environ.get('NKDB_BROWSERS','chrome,firefox,webkit').split(','):
            b=pw.chromium.launch(channel='chrome') if name=='chrome' else getattr(pw,name).launch()
            for check in [tutorial,wall]:
                if os.getenv('NKDB_ONLY') and os.getenv('NKDB_ONLY')!=check.__name__:continue
                errors=[]
                p=b.new_page(viewport=dict(width=1366,height=850),service_workers='block',reduced_motion='no-preference')
                p.on('pageerror',lambda e: errors.append(str(e)))
                p.set_default_timeout(10000)
                check(p,name)
                assert not errors,errors
            b.close()
