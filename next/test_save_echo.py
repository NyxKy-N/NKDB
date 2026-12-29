"""Lightweight save confirmation, interrupted playback and bounded resources."""
import os
from playwright.sync_api import sync_playwright


base = os.getenv('TEST_URL', 'http://localhost:4174/').rstrip('/')
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    page = browser.new_page(service_workers='block', viewport=dict(width=1440, height=900))
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
        Object.defineProperty(navigator,'deviceMemory',{value:8})
        localStorage.setItem('nkdb.motion.v1',JSON.stringify({saveEffect:'echo'}))
        window.probe={samples:[],peak:0,workers:[],primers:0}
        window.Worker=new Proxy(Worker,{construct(target,args){
          if(/aurora-(gpu|worker)/.test(String(args[0])))probe.workers.push(String(args[0]))
          return Reflect.construct(target,args)
        }})
        window.echo=()=>document.querySelector('.nk-save-aurora')
        window.timing=()=>window[Symbol.for('nkdb.aurora.timing')]
        new MutationObserver(list=>{
          for(const row of list)for(const el of row.addedNodes){
            if(el.matches?.('.nk-wave-warm,.nk-wave-lens,#nk-wave-filter'))probe.primers++
            if(!el.matches?.('.nk-save-aurora'))continue
            const animations=el.getAnimations()
            const {persisted,confirmed,mounted}=timing()
            probe.samples.push({tag:el.tagName,rim:!!document.querySelector(".nk-save-rim rect"),animations:animations.length,persisted,confirmed,mounted})
            probe.peak=Math.max(probe.peak,document.querySelectorAll('.nk-save-aurora').length)
          }
        }).observe(document,{subtree:true,childList:true})
    """)
    page.goto(base + '/#/tools/projects')
    page.locator('#nk-save').wait_for()
    page.evaluate("""async()=>{
      WS.registry.change('local',{auto:false})
      WS.save('notes',{text:'save echo'})
      await new Promise(resolve=>navigator.locks.request('nkdb:catalog',()=>new Promise(release=>{
        window.unlockSave=release
        resolve()
      })))
    }""")
    page.keyboard.press('Control+s')
    page.wait_for_function("document.querySelector('#nk-save').dataset.savePhase==='saving'")
    assert page.evaluate("""()=>!probe.samples.length && WS.hasUnsaved() && !timing()?.confirmed &&
      !document.querySelector('.nk-save-aurora,[data-nk-saved]')""")
    page.evaluate('unlockSave()')
    page.wait_for_function('()=>probe.samples.length===1')
    first = page.evaluate('probe.samples[0]')
    assert first['persisted'] <= first['confirmed'] <= first['mounted'], first
    assert page.evaluate("""()=>!WS.hasUnsaved() &&
        JSON.parse(localStorage.getItem(DDB.draft.key('notes'))).data.text==='save echo'""")

    def settled():
        page.wait_for_function("""()=>!echo() && !document.querySelector('[data-nk-saved]') &&
          !nkMotion.diagnostics().owners.includes('animejs') && !WS.hasUnsaved()""")

    settled()
    page.keyboard.press('Control+s')
    page.wait_for_function('()=>!!echo()')
    page.evaluate('window.previous=timing()')
    for _ in range(3):
        page.keyboard.press('Control+s')
    page.wait_for_function("""()=>timing()!==previous &&
        document.querySelector('#nk-save').dataset.savePhase==='saved'""")
    settled()
    for action in ('blur', 'resize', 'off', 'room', 'route', 'pagehide'):
        page.keyboard.press('Control+s')
        page.wait_for_function("""()=>{
          const a=echo()?.getAnimations()[0]
          if(!a || a.playState!=='running' || !(a.currentTime>0))return false
          window.playing=a
          return true
        }""")
        if action == 'resize':
            page.set_viewport_size(dict(width=1280, height=800))
        elif action == 'off':
            page.evaluate("nkMotion.configure({...nkMotion.read(),mode:'off'})")
        elif action == 'room':
            page.evaluate("""()=>{
              document.documentElement.dataset.roomStatic='1'
              dispatchEvent(new Event('nk:room-motion'))
            }""")
        elif action == 'route':
            page.evaluate("location.hash='#/tools/translater'")
            page.locator('#trSrc').wait_for()
        else:
            page.evaluate('type=>dispatchEvent(new Event(type))', action)
        page.wait_for_function("()=>!echo() && playing.playState==='idle'")
        if action in ('off', 'room'):
            assert page.evaluate("()=>nkMotion.count()===0 && !document.getAnimations().length"), action
            page.evaluate("""()=>{
              delete document.documentElement.dataset.roomStatic
              dispatchEvent(new Event('nk:room-motion'))
              nkMotion.configure({...nkMotion.read(),mode:'auto'})
            }""")
        if action != 'pagehide':
            settled()
        print('PASS interruption', action, flush=True)

    probe = page.evaluate('probe')
    assert probe['peak'] == 1 and not probe['workers'] and not probe['primers'], probe
    assert all(s['tag'] == 'DIV' and s['animations'] == 1 and s['rim'] for s in probe['samples']), probe
    assert not errors, errors
    print('PASS held write, repeat, singleton, one timeline, no animation worker')
