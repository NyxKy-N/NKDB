"""Read-only local build identity checks, followed by isolated desktop/narrow previews."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import hashlib,json,sys
dist=Path(__file__).resolve().parents[2]/'next/dist'
home='http://localhost:4174/'
visible='--visible' in sys.argv
with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome',headless=not visible) as browser:
        ctx=browser.new_context()
        ctx.route('**/*',lambda route:route.continue_() if route.request.url.startswith(home) else route.abort())
        ctx.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','en')""")
        page=ctx.new_page()
        page.set_default_timeout(20000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('response',lambda r: errors.append((r.status,r.url.split('?')[0])) if r.status>=400 else None)
        page.on('console',lambda m:errors.append(m.text[:120]) if m.type=='error' else None)
        files=['index.html','sw.js','assets/css/bundle.css','assets/js/version.js','assets/js/next.js','assets/js/workspace.js','assets/js/aurora-gpu.js','assets/js/shell.js','assets/js/motion.js']
        files.extend('assets/js/'+p.name for p in (dist/'assets/js').iterdir() if p.name.endswith(('worker.js','.wasm')))
        seal=(dist/'sw.js').read_text(encoding='utf-8').split('const integrity = ',1)[1]
        resources,_=json.JSONDecoder().raw_decode(seal)
        assert resources and './index.html' in resources
        files.extend(path[2:] for path in resources if path!='./' and path[2:] not in files)
        for f in files:
            r=ctx.request.get(home+('' if f=='index.html' else f))
            assert r.ok and r.body()==(dist/f).read_bytes(),f
        print('matched',len(files),'local resources',browser.version,flush=True)
        for width in (390,1024,2560,1440):
            page.set_viewport_size(dict(width=width,height=900))
            page.goto(home)
            page.frame_locator('#nk-landing').locator('#intro.active').wait_for()
            page.goto(home+'#/tools/projects')
            page.locator('#sort').wait_for()
            page.evaluate("document.fonts.ready")
            page.wait_for_selector('[data-shared-view]',state='detached')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            print(width,page.title(),errors,flush=True)
        page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
        page.reload()
        page.wait_for_selector('#sort')
        assert page.evaluate("!!navigator.serviceWorker.controller")
        cached=page.evaluate("""async paths=>{
            const names=(await caches.keys()).filter(n=>n.startsWith("nkdb-"))
            if(names.length!==1)throw Error("Expected one isolated NKDB cache")
            const cache=await caches.open(names[0])
            return Promise.all(paths.map(async path=>{
                const r=await cache.match(new URL(path,location.href))
                if(!r?.ok)throw Error("Missing offline resource "+path)
                return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
                    await r.arrayBuffer())),n=>n.toString(16).padStart(2,"0")).join("")
            }))
        }""",[f for f in files if f!='sw.js'])
        for f,sha in zip((f for f in files if f!='sw.js'),cached,strict=True):
            assert sha==hashlib.sha256((dist/f).read_bytes()).hexdigest(),f
        print("matched",len(cached),"direct offline cache entries",flush=True)
        for f in files:
            sha=page.evaluate("""async f=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
                await (await fetch(f)).arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('')""",f)
            assert sha==hashlib.sha256((dist/f).read_bytes()).hexdigest(),f
        for route,selector in [('er','#erCanvas'),('translater','#trSrc'),('noer','#noerCanvas'),
                               ('ra','#raCanvas'),('report','#cover'),('settings','.nk-motion-options'),('projects','#sort')]:
            page.goto(home+'#/tools/'+route)
            page.locator(selector).first.wait_for()
            print('preview',route,errors,flush=True)
        if page.locator('.nk-motion-options').first.is_visible():
            page.keyboard.press('Escape')
        page.wait_for_function("""()=>document.body.dataset.route==='projects'&&
            !document.querySelector('dialog[open],.modal-backdrop,[data-shared-view]')&&
            document.querySelector('#nk-save:enabled')""")
        print('save ready',page.evaluate("nkMotion.diagnostics()"),flush=True)
        page.evaluate("nkMotion.configure({mode:'full',speed:1,disabled:[],saveEffect:'echo'})")
        page.keyboard.press("Control+s")
        page.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='echo'")
        page.locator('.nk-save-aurora').wait_for(state='detached')
        print('preview ripple',page.evaluate('nkMotion.diagnostics()'),flush=True)
        page.evaluate("nkMotion.configure({...nkMotion.read(),saveEffect:'aurora'})")
        page.keyboard.press("Control+s")
        page.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='three'")
        page.locator('.nk-save-aurora').wait_for(state='detached')
        print('preview GPU',page.evaluate('nkMotion.diagnostics()'),flush=True)
        page.evaluate("nkMotion.configure({mode:'full',speed:1,disabled:[]})")
        print('worker-controlled',page.evaluate('!!navigator.serviceWorker.controller'),'resource comparison complete',errors,flush=True)
        assert not errors
        if visible:page.wait_for_event('close',timeout=0)
