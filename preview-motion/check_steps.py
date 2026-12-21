"""Slow wheel, spring response, reversible copy and device layout in Chrome."""
from pathlib import Path
import tempfile
from playwright.sync_api import sync_playwright

out = Path(tempfile.gettempdir()) / 'nkref'
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(viewport=dict(width=1158, height=1225), device_scale_factor=1)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto('http://localhost:4188/')
    p.wait_for_function('typeof lenis !== "undefined" && planes.length>0')
    p.wait_for_timeout(650)
    assert p.evaluate("innerWidth===document.documentElement.clientWidth && getComputedStyle(document.documentElement).scrollbarWidth==='none'")

    def goto(t):
        p.evaluate('t=>lenis.scrollTo((mainTrack.offsetHeight-H)*scrollAt(t)/lengthInCues,{immediate:true})',t)
        p.wait_for_function('t=>Math.abs(sec-t)<.04',arg=t,timeout=4000)
        p.wait_for_timeout(160)

    def capture(name):
        p.screenshot(path=out / ('step'+str(name)+'.jpg'),quality=92)

    for amount in (100,120,-100):
        before = p.evaluate('lenis.targetScroll')
        p.mouse.wheel(0,amount)
        p.wait_for_timeout(300)
        steps = p.evaluate('s=>(lenis.targetScroll-s)*1000/lenis.limit',before)
        print('wheel',amount,round(steps,3))
        assert abs(steps-(1 if amount>0 else -1))<.08

    goto(5.4)
    p.wait_for_timeout(850)
    # A trackpad can feed fractional pixels. Verify motion between whole
    # physical pixels and that the spring never reverses scene progress.
    values=p.evaluate("""async()=>{
      const positions=[]
      for(let i=0;i<36;i++){
        window.dispatchEvent(new WheelEvent('wheel',{deltaY:.38,cancelable:true}))
        await new Promise(requestAnimationFrame)
        positions.push(sec)
      }
      return positions
    }""")
    assert len(set(values))>20 and values==sorted(values),values
    # A compositor stall must not consume the next entire wheel notch.
    jump=p.evaluate("""()=>{
        const before=lenis.animatedScroll
        lenis.scrollTo(before+100,{lerp:.078})
        tickGallery(0,250)
        const distance=lenis.animatedScroll-before
        lenis.scrollTo(before,{immediate:true,force:true})
        return distance
    }""")
    assert 0<jump<25,jump
    p.wait_for_timeout(750)
    p.evaluate("""window.samples=[];window.take=()=>{
        samples.push(planes.reduce((v,q)=>Math.abs(q.flex)>Math.abs(v)?q.flex:v,0))
        if(samples.length<360)requestAnimationFrame(take)
    };take()""")
    p.mouse.wheel(0,100)
    p.wait_for_timeout(1100)
    print('spring',p.evaluate('[Math.max(...samples), samples.at(-1),samples.length]'))
    assert p.evaluate('Math.max(...samples)>.008 && planes.every(q=>Math.abs(q.flex)<.006)')
    p.evaluate("""()=>{
        window.spin=[]
        for(const y of [100,100,100,100,-100]){
            const before=lenis.targetScroll
            window.dispatchEvent(new WheelEvent('wheel',{deltaY:y,cancelable:true}))
            spin.push((lenis.targetScroll-before)*1000/lenis.limit)
        }
    }""")
    print('burst',p.evaluate('spin'))
    assert p.evaluate('spin[3]>spin[0] && Math.abs(spin[4]+1)<.01')
    for t in (0,5.5,8,10.6,12.9,26.95,51):
        goto(t)
        capture(t)
    for lang in (0,1,2):
        p.select_option('select',index=lang)
        counts=[]
        for t in (9.9,10.65,11.8,12.9,10.65):
            goto(t)
            counts.append(p.evaluate('libraryWords.flatMap(l=>l.words).filter(w=>w.progress>.5).length'))
        print('words',lang,counts)
        assert 0==counts[0]<counts[1]<counts[2]<counts[3] and counts[1]==counts[-1]
    for w,h in ((1440,900),(390,844),(844,390)):
        p.set_viewport_size(dict(width=w,height=h))
        p.wait_for_timeout(350)
        for t in (12.9,51):
            goto(t)
            capture(f'{w}-{t}')
    # Releasing the stage at the footer must preserve its screen position.
    for offset in (-5,0,20,110,0,-12):
        top = p.evaluate("""d=>{
            lenis.scrollTo(mainTrack.offsetHeight-H+d,{immediate:true})
            render(0,0)
            return stage.getBoundingClientRect().top
        }""",offset)
        assert abs(top+max(0,offset))<1,(offset,top)
    p.emulate_media(reduced_motion='reduce')
    goto(10.3)
    assert p.evaluate("libraryWords.every(l=>l.words.every(w=>w.progress===1))")
    assert not errors,errors
    browser.close()
    with pw.chromium.launch(channel='chrome',args=['--disable-webgl']) as fallback:
        for scale in (.48,1.25,2):
            p=fallback.new_page(viewport=dict(width=1158,height=1225),device_scale_factor=scale)
            p.add_init_script("""delete window.Worker
                const nativeContext=HTMLCanvasElement.prototype.getContext
                HTMLCanvasElement.prototype.getContext=function(type,...args){
                  return type.includes('webgl') ? null : nativeContext.call(this,type,...args)
                }""")
            p.on('pageerror',lambda e: errors.append(str(e)))
            p.goto('http://localhost:4188/')
            p.wait_for_timeout(450)
            assert p.evaluate('!lens')
            p.mouse.wheel(0,100)
            p.wait_for_timeout(320)
            value=p.evaluate('lenis.targetScroll*1000/lenis.limit')
            print('Canvas2D',scale,round(value,3))
            assert abs(value-1)<.08
            goto(5.5)
            assert p.evaluate('planes.some(q=>Math.abs(q.bend)>.012)')
            p.close()
        assert not errors,errors
    print('OK')
