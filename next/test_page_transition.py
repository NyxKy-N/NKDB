"""Verify the painted page planes, including a real return above the new view."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
init = """
localStorage.setItem('nkdb:welcome:4','seen')
localStorage.setItem('nkdb:workspace-tour:1','done')
localStorage.setItem('designerdb:v1:lang','zh')
localStorage.setItem('nkdb.motion.v1','{"mode":"full","speed":1}')
window.pages=[]
window.login=[]
window.hold=false
const original=Element.prototype.animate
Element.prototype.animate=function(frames, opts){
  const a=original.call(this,frames,opts)
  if(this.matches('.nk-print,.nk-hero-title span,.nk-hero-title em,.nk-hero-title p,.nk-login-layout .nk-account-body')){
    login.push([a.effect.getTiming().duration,a.effect.getTiming().delay])
  }
  if(a.id.startsWith('nk-page-')){
    pages.push(a)
    if(hold){
      a.pause()
      a.currentTime=a.effect.getTiming().duration*.18
    }
  }
  return a
}
window.sample=async fraction=>{
  for(const a of pages)a.currentTime=a.effect.getTiming().duration*fraction
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
  return Object.fromEntries(pages.map(a=>{
    const f=a.effect,s=getComputedStyle(f.target,f.pseudoElement||null)
    const matrix=new DOMMatrixReadOnly(s.transform==='none'?'':s.transform)
    return [a.id.slice(8),{duration:f.getTiming().duration,plane:f.pseudoElement,
      z:+s.zIndex,opacity:+s.opacity,x:matrix.e,scale:matrix.a,mask:s.clipPath,
      hits:s.pointerEvents,play:a.playState}]
  }))
}
window.settle=async()=>{
  for(const a of pages)if(a.playState==='paused')a.play()
  for(let i=0,quiet=0;i<320;i++){
    await new Promise(requestAnimationFrame)
    if(nkMotion.count()||document.querySelector('[data-nk-page],[data-shared-view],.nk-nav-flight')||
       document.getAnimations().some(a=>isFinite(a.effect.getComputedTiming().endTime)))quiet=0
    else if(++quiet===3){pages.length=0;return}
  }
  throw Error('A page or navigation effect remained after the transition')
}
"""


def sample(p, kind, duration, fraction=.18):
    p.wait_for_function('k=>pages.some(a=>a.id==="nk-page-"+k)', arg=kind)
    planes = p.evaluate('f=>sample(f)', fraction)
    assert planes[kind]['duration'] == duration and planes[kind]['play'] == 'paused', planes
    assert p.evaluate("""()=>getComputedStyle(view).opacity==='1' &&
        getComputedStyle(view).transform==='none' && document.documentElement.scrollWidth<=innerWidth""")
    return planes


def menu(p, target):
    p.locator('[data-menu-trigger]').click()
    p.locator('.nk-nav-options a[href="#/tools/'+target+'"]').click()


def check(browser, width, fallback=False):
    p = browser.new_page(service_workers='block', viewport=dict(width=width, height=900))
    p.set_default_timeout(10000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script(init)
    if fallback:
        p.add_init_script("Object.defineProperty(document,'startViewTransition',{value:undefined})")
    p.goto(base+'#/tools/projects')
    p.locator('#sort').wait_for()
    assert p.evaluate("pages.some(a=>a.id==='nk-page-enter' && a.effect.getTiming().duration===320)")
    p.evaluate('settle()')
    p.evaluate('hold=true')
    if not fallback:
        for target, sign in [('report', 1), ('projects', -1)]:
            p.locator('.ws-shell aside a[href="#/tools/'+target+'"]').first.click()
            main = sample(p, 'workspace', 250)['workspace']
            assert main['x']*sign > 0 and .35 < main['opacity'] < 1, main
            p.evaluate('settle()')
    for i in range(2):
        p.locator('.ws-shell aside a[href="#/tools/translater"]').first.click()
        planes = sample(p, 'enter', 380)
        entering = planes['enter']
        if fallback:
            assert 'mask' in planes and entering['scale'] < 1 and not entering['plane'], planes
        else:
            assert entering['plane'] == '::view-transition-new(root)' and entering['z'] > planes['out']['z'], planes
            assert entering['hits'] == 'none' and planes['out']['opacity'] == 1, planes
            assert entering['scale'] < 1 and entering['mask'].startswith('inset('), planes
            later = p.evaluate('sample(.43)')['enter']
            assert entering['scale'] < later['scale'] and entering['mask'] != later['mask'], later
        if i:
            # Browser traversal must interrupt a paused reveal, with no second click.
            p.evaluate('pages.length=0;history.back()')
        else:
            p.evaluate('settle()')
            for target, sign in [('noer', 1), ('ra', 1), ('er', -1)]:
                if width < 641:
                    p.evaluate('k=>location.hash="#/tools/"+k', target)
                else:
                    menu(p, target)
                planes = sample(p, 'sibling', 205)
                assert planes['sibling']['x']*sign > 0, planes
                if not fallback:
                    assert planes['out']['x']*sign < 0 and planes['out']['opacity'] == 1, planes
                p.evaluate('settle()')
            if width < 641:
                p.evaluate("location.hash='#/tools/projects'")
            else:
                menu(p, 'projects')
        planes = sample(p, 'return', 320)
        if fallback:
            assert 'mask' in planes and planes['mask']['hits'] == 'none', planes
        else:
            outgoing = planes['out']
            assert outgoing['z'] > planes['return']['z'] and outgoing['opacity'] > .5, planes
            assert outgoing['scale'] < 1 and outgoing['mask'].startswith('inset('), planes
            assert p.evaluate('sample(.42)')['out']['scale'] < outgoing['scale']
        p.evaluate('settle()')
    p.evaluate("nkMotion.configure({mode:'balanced',speed:2,disabled:[]});location.hash='#/tools/er'")
    sample(p, 'enter', 128)
    p.keyboard.press('Escape')
    assert p.evaluate("pages.every(a=>a.playState==='idle') && !document.querySelector('[data-nk-page]')")
    p.evaluate('settle()')
    for mode, disabled, dest in [('off', [], 'ra'), ('reduced', [], 'er'), ('full', ['page'], 'ra'), ('full', ['shared'], 'er')]:
        p.evaluate("""([mode,disabled,k])=>{nkMotion.configure({mode,speed:1,disabled})
            location.hash='#/tools/'+k}""", [mode, disabled, dest])
        p.wait_for_function("k=>document.body.dataset.route===k", arg=dest)
        assert p.evaluate("pages.length===0 && !document.querySelector('[data-nk-page]')")
        p.evaluate('settle()')
    if width == 1440:
        # A partial implementation can expose the API but reject pseudo-elements.
        # It must mount once and immediately switch to the live content effect.
        p.evaluate("""()=>{
          window.commits=0
          addEventListener('nk:route-ready',()=>commits++)
          nkMotion.configure({mode:'full',speed:1,disabled:[]})
          document.documentElement.animate=()=>{throw Error('Missing pseudo animation')}
          location.hash='#/tools/projects'
        }""")
        planes = sample(p, 'return', 320)
        assert not planes['return']['plane'] and p.evaluate('commits===1'), planes
        p.evaluate('delete document.documentElement.animate')
        p.emulate_media(reduced_motion='reduce')
        p.wait_for_function("pages.every(a=>a.playState==='idle')")
        p.evaluate('settle()')
        p.emulate_media(reduced_motion='no-preference')
        p.wait_for_function("nkMotion.enabled('shared')")
        p.locator('.ws-shell aside a[href="#/tools/er"]').first.click()
        sample(p, 'enter', 380)
        p.evaluate("""()=>{
          document.documentElement.dataset.roomStatic='1'
          window.dispatchEvent(new Event('nk:room-motion'))
        }""")
        p.wait_for_function('!nkMotion.count() && !document.getAnimations().length')
        assert p.evaluate("!document.querySelector('[data-nk-page],[data-shared-view]')")
        p.evaluate("""()=>{
          delete document.documentElement.dataset.roomStatic
          window.dispatchEvent(new Event('nk:room-motion'))
          pages.length=0
        }""")
        p.locator('[data-menu-trigger]').click()
        p.locator('.nk-nav-options a[href="#/account"]').click()
        p.locator('.nk-providers').wait_for()
        sample(p, 'enter', 380)
        p.evaluate('settle()')
        hero = p.evaluate('login')
        assert [d for t,d in hero if t==610] == [0,35,70,105,140,175], hero
        assert [d for t,d in hero if t==520] == [0,65,130] and hero.count([425,55])==1, hero
        print('PASS capture failure, system reduction, room interruption and login scene', flush=True)
    assert not errors, errors
    p.close()
    print('PASS', width, 'fallback' if fallback else 'native', 'revisit, direction, return, interruption and policy', flush=True)


with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    check(browser, 1440)
    check(browser, 390)
    check(browser, 1024, True)
