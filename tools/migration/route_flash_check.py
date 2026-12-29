"""Probe visible route changes with Chrome screencasts and computed opacity samples."""
import argparse
import base64
import io
import json
from pathlib import Path

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright


READY = dict(projects='#sort', report='#cover', er='#erCanvas', translater='#trSrc', noer='#noerCanvas', ra='#raCanvas')
SETTLED = """()=>!document.querySelector('[data-shared-view],.nk-morph') &&
    !document.getAnimations().some(a=>a.playState==='running' &&
      Number.isFinite(a.effect?.getComputedTiming().endTime)) && nkMotion.count()===0"""
PROBE = """()=>{
    const view=document.querySelector('#view')
    window.samples=[]
    function sample(t){
      const style=getComputedStyle(view)
      samples.push({t,route:document.body.dataset.route,opacity:+style.opacity,
        empty:!view.firstElementChild||style.visibility==='hidden'||style.display==='none',
        layers:document.querySelectorAll('[data-shared-view]').length,
        animations:view.getAnimations().map(a=>a.id)})
      window.nextProbe=requestAnimationFrame(sample)
    }
    nextProbe=requestAnimationFrame(sample)
}"""


def check(browser, port, out, dark, width):
    theme = 'dark' if dark else 'light'
    page = browser.new_page(viewport=dict(width=width, height=900), device_scale_factor=1,
                            locale='en-US', service_workers='block')
    errors, frames = [], []
    page.on('pageerror', lambda e: errors.append(type(e).__name__))
    page.on('console', lambda m: errors.append('console.error') if m.type == 'error' else None)
    page.add_init_script("""
      localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
    """)
    page.goto(f'http://127.0.0.1:{port}/#/tools/projects')
    page.locator('#sort').wait_for()
    page.evaluate('dark=>DDB_BOOT.theme({auto:false,dark,contrast:false})', dark)
    page.evaluate('document.fonts.ready')
    page.wait_for_function(SETTLED)
    # DOM readiness can precede the first composite. Verify the starting
    # workspace is actually painted before subscribing to transition frames.
    initial = page.screenshot(path=out / f'{theme}-initial.png')
    with Image.open(io.BytesIO(initial)) as image:
        body = image.crop((0, image.height//8, image.width, image.height))
        assert ImageStat.Stat(body.convert('L')).stddev[0] >= 1, 'blank initial workspace'
    session = page.context.new_cdp_session(page)
    step = 'initial'

    def collect(event):
        session.send('Page.screencastFrameAck', dict(sessionId=event['sessionId']))
        with Image.open(io.BytesIO(base64.b64decode(event['data']))) as image:
            gray = image.convert('L')
            stats = ImageStat.Stat(gray)
            # Include the toolbar but exclude the permanent header, which
            # might remain fully visible while the entire editor is blank.
            workspace = ImageStat.Stat(gray.crop((0, gray.height//8, gray.width, gray.height)))
            blank = stats.stddev[0] < 1 or workspace.stddev[0] < 1
            if blank:
                image.save(out / f'{theme}-blank-{len(frames)}.png')
            frames.append(dict(at=event['metadata']['timestamp'], step=step, blank=blank,
                               mean=round(stats.mean[0], 2), contrast=round(workspace.stddev[0], 2)))

    session.on('Page.screencastFrame', collect)
    session.send('Page.startScreencast', dict(format='png', maxWidth=384, maxHeight=240))
    page.evaluate(PROBE)
    # Chrome can deliver a cached startup frame on subscription. Preserve
    # it in the capture and record actual input time independently.
    page.evaluate("""()=>{window.firstClick=0;addEventListener('pointerdown',()=>{
        firstClick=(performance.timeOrigin+performance.now())/1000
    },{once:true,capture:true})}""")
    current = 'projects'
    for route in ['er', 'translater', 'noer', 'ra', 'projects', 'report', 'projects']:
        step = current+'-'+route
        if current in ('projects', 'report'):
            page.locator(f'.ws-shell aside a[href="#/tools/{route}"]').first.click()
        else:
            page.locator('[data-menu-trigger]').click()
            page.locator(f'.nk-nav-options a[href="#/tools/{route}"]').click()
        page.locator(READY[route]).first.wait_for()
        page.wait_for_function(SETTLED)
        current = route
    step = 'rapid'
    # Dispatch link activation in the first eligible frame of each new
    # workspace, before the previous transition can settle.
    interrupted = page.evaluate("""async()=>{
      const history=[]
      for(const to of ['report','projects','report','projects','er']){
        await new Promise(resolve=>requestAnimationFrame(resolve))
        history.push({to,animating:nkMotion.count()>0||!!document.querySelector('[data-shared-view]')})
        await new Promise((resolve,reject)=>{
          const alarm=setTimeout(()=>{
            removeEventListener('nk:route-ready',ready)
            reject(Error('Rapid route did not finish: '+to))
          },12000)
          function ready(){
            if(document.body.dataset.route!==to)return
            clearTimeout(alarm)
            removeEventListener('nk:route-ready',ready)
            resolve()
          }
          addEventListener('nk:route-ready',ready)
          document.querySelector('.ws-shell aside a[href="#/tools/'+to+'"]').click()
        })
      }
      return history
    }""")
    page.locator('#erCanvas').wait_for()
    page.wait_for_function(SETTLED)
    page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    session.send('Page.stopScreencast')
    session.detach()
    samples = page.evaluate('()=>{cancelAnimationFrame(nextProbe);return samples}')
    residue = page.evaluate("""()=>({layers:document.querySelectorAll('[data-shared-view],.nk-morph').length,
        running:nkMotion.count(),route:document.body.dataset.route,
        opacity:+getComputedStyle(document.querySelector('#view')).opacity})""")
    first_click = page.evaluate('firstClick')
    page.context.close()
    drops = [i for i, (a, b) in enumerate(zip(samples, samples[1:]), 1)
             if a['route'] == b['route'] and a['opacity'] - b['opacity'] > .25]
    minimum = min(s['opacity'] for s in samples)
    blank = sum(f['blank'] for f in frames)
    empty = sum(s['empty'] for s in samples)
    ok = (len(frames) >= 8 and not (drops or blank or empty or errors) and
          any(r['animating'] for r in interrupted) and minimum >= .5 and
          residue == dict(layers=0, running=0, route='er', opacity=1))
    result = dict(width=width, theme=theme, ok=ok, frames=len(frames), blank=blank, empty=empty,
                  firstClick=first_click, blankAfterClick=sum(f['blank'] and f['at']>=first_click for f in frames),
                  minOpacity=minimum, drops=drops, interrupted=interrupted, residue=residue, errors=errors)
    (out / (theme+'.json')).write_text(json.dumps(dict(result=result, frames=frames, samples=samples)))
    print(json.dumps(result), flush=True)
    return ok


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('port', type=int)
    parser.add_argument('out', type=Path)
    parser.add_argument('--width', type=int, default=1440)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=False)
    with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
        results = [check(browser, args.port, args.out, dark, args.width) for dark in (False, True)]
    raise SystemExit(int(not all(results)))
