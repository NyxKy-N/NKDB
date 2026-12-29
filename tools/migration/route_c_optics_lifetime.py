"""Local-only route and effect resource census, isolated from performance runs."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright


SELECTORS={'er':'#erCanvas','translater':'#trSrc','noer':'#noerCanvas',
           'ra':'#raCanvas','report':'#cover','projects':'#sort'}
OBSERVE="""()=>{
  const d=nkMotion.diagnostics(),gpu=d.gpu
  const temporary=document.querySelectorAll('.nk-wave-surface,.nk-wave-lens,.nk-wave-warm,.nk-save-aurora,#nk-wave-filter').length
  const active=!!window[Symbol.for('nkdb.aurora.gpu')]
  return {temporary,active,tracked:nkMotion.count(),owners:d.owners.length,
    native:d.native,updates:d.updates,gpuState:gpu?.state,
    textures:active?gpu?.textures:null,geometries:active?gpu?.geometries:null,programs:active?gpu?.programs:null,
    gpuMemory:null}
}"""
SETTLED="""()=>!document.querySelector('.nk-wave-surface,.nk-wave-lens,.nk-wave-warm,.nk-save-aurora,#nk-wave-filter')
 && !document.getAnimations().some(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))
 && !window.nkMotion?.count()"""


def run(browser, options, log):
    context=browser.new_context(viewport={'width':1440,'height':900},device_scale_factor=2,
                                locale='en-US',service_workers='block')
    errors=[]
    try:
        page=context.new_page()
        page.on('pageerror',lambda e: errors.append(type(e).__name__))
        page.on('console',lambda e: errors.append('console.error') if e.type=='error' else None)
        page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
           localStorage.setItem('nkdb:workspace-tour:1','done')
           localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
           window.confirmations=0
           new MutationObserver(list=>{
             for(const row of list)for(const e of row.addedNodes)
               if(e.matches?.('.nk-save-aurora'))confirmations++
           }).observe(document,{subtree:true,childList:true})
        """)
        root=f'http://127.0.0.1:{options.port}/#/tools/'
        home='projects' if options.route!='projects' else 'report'
        def visit(route):
            page.goto(root+route)
            page.locator(SELECTORS[route]).wait_for()
            page.wait_for_function(SETTLED)
        visit(home)
        session=context.new_cdp_session(page)
        checkpoints=[]
        for group,count in enumerate((5,20,20,20)):
            for step in range(count):
                visit(options.route)
                before=page.evaluate('confirmations')
                page.keyboard.press('Control+s')
                page.wait_for_function('n=>confirmations>n',arg=before)
                page.wait_for_function('()=>window[Symbol.for("nkdb.aurora.timing")]?.finished===true')
                page.wait_for_function(SETTLED)
                result=page.evaluate(OBSERVE)
                stats=page.evaluate('nkMotion.diagnostics().gpu')
                mounted=page.evaluate('confirmations')-before
                log(dict(group=group,step=step,stage='effect',mounted=mounted,stats=stats,sample=result))
                if errors or mounted!=1 or result['temporary'] or not stats or stats.get('frames',0)<1:
                    raise RuntimeError('missing GPU submission, duplicate, residue or page error')
                if any((result[k] or 0)>limit for k,limit in [('textures',2),('geometries',1),('programs',2)]):
                    raise RuntimeError('GPU lease budget exceeded')
                visit(home)
            # Foreground work is complete. Wait for the real speculative job
            # and lease timer rather than forcing the application to dispose.
            page.wait_for_function("""()=>typeof window[Symbol.for('nkdb.aurora.prepare')]!=='function'
              && !window[Symbol.for('nkdb.aurora.gpu')]""",polling=250,timeout=80000)
            page.wait_for_function(SETTLED)
            session.send('HeapProfiler.collectGarbage')
            current=page.evaluate(OBSERVE)
            current.update(session.send('Memory.getDOMCounters'))
            current['heap']=session.send('Runtime.getHeapUsage')['usedSize']
            log(dict(group=group,stage='idle',sample=current,errors=errors))
            if current['temporary'] or current['active'] or current['tracked'] or errors:
                raise RuntimeError('resource remained after idle')
            if group:checkpoints.append(current)
        growth=[k for k in ('documents','nodes','jsEventListeners','heap')
                if checkpoints[0][k]<checkpoints[1][k]<checkpoints[2][k]]
        log(dict(stage='trend',increasing=growth,gpuMemory=None))
        if growth:raise RuntimeError('growth requires investigation')
    finally:
        context.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path)
    parser.add_argument('--port',type=int,default=4518)
    parser.add_argument('--route',choices=SELECTORS,required=True)
    args=parser.parse_args()
    args.out.parent.mkdir(parents=True,exist_ok=True)
    with args.out.open('x',encoding='utf-8') as stream:
        def log(row):
            print(json.dumps(row),file=stream,flush=True)
        try:
            with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
                log(dict(browser=browser.version,route=args.route,rounds=[5,20,20,20]))
                run(browser,args,log)
        except Exception as error:
            log(dict(failure=type(error).__name__))
            raise SystemExit(1) from None
