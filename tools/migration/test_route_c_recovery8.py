"""D1 / D5. Local synthetic records only. Crash just the disposable renderer."""
import asyncio
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.async_api import Error, async_playwright

from route_c_boot_diagnostics import watch_boot


async def run(pw, base, mode, exam):
    origin = urlsplit(base)
    if origin.scheme != 'http' or origin.hostname not in ('localhost', '127.0.0.1') or origin.username or origin.password or origin.query or origin.fragment:
        raise ValueError('Local build required')
    with TemporaryDirectory(prefix='nkdb-recovery8-') as profile:
        async def open_profile():
            ctx = await pw.chromium.launch_persistent_context(Path(profile), channel='chrome',
                service_workers='block', reduced_motion='reduce')
            ctx.set_default_timeout(12000)
            await ctx.route('**/*', lambda route: route.continue_()
                            if urlsplit(route.request.url).netloc == origin.netloc else route.abort())
            await ctx.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
                localStorage.setItem('nkdb:workspace-tour:1','done')""")
            return ctx

        async def projects(ctx):
            page = await ctx.new_page()
            report = watch_boot(page)
            try:
                await page.goto(base.rstrip('/')+'/#/tools/projects')
                await page.locator('#nk-save').wait_for()
            except Exception:
                report('#nk-save')
                raise
            assert await page.evaluate("window.NKDB_EDITION==='exam'") == exam
            return page

        ctx = await open_profile()
        try:
            page = await projects(ctx)
            assert await page.evaluate("""async()=>{
                WS.registry.change('local',{auto:false})
                await WS.file(WS.id+'/db', Uint8Array.of(7,8))
                if(!WS.save('notes',{text:'baseline'}))return false
                await WS.saveLocal('initial')
                return !WS.hasUnsaved() && (await WS.file(WS.id+'/history')).length===1
            }""")
            peer = await projects(ctx)
            assert await peer.evaluate("WS.get('notes').text==='baseline'")
            assert await page.evaluate("WS.save('notes',{text:'pending'})")
            await page.locator('[data-recover-drafts]').wait_for()
            if mode == 'D1':
                # Keep the transaction active with chained reads until a second
                # tab emulates an older writer that did not use navigator.locks.
                await page.evaluate("""()=>{
                    const put=IDBObjectStore.prototype.put
                    IDBObjectStore.prototype.put=function(value,key){
                        const req=put.call(this,value,key)
                        if(key===WS.id+'/history'){
                            IDBObjectStore.prototype.put=put
                            const end=performance.now()+12000
                            const pump=()=>{
                                window.holding=true
                                if(window.interrupt||performance.now()>end)this.transaction.abort()
                                else this.get(key).onsuccess=pump
                            }
                            req.onsuccess=pump
                        }
                        return req
                    }
                }""")
                await page.locator('#nk-save').click()
                await page.wait_for_function('window.holding')
                assert await peer.evaluate("""()=>{
                    const slot=DDB.draft.key('notes'), draft=JSON.parse(localStorage.getItem(slot))
                    if(draft.data.text!=='pending')return false
                    draft.data.text='other-window'
                    localStorage.setItem(slot, JSON.stringify(draft))
                    return true
                }""")
                await page.wait_for_function("JSON.parse(localStorage.getItem(DDB.draft.key('notes'))).data.text==='other-window'")
                await page.evaluate("window.interrupt=true")
                await page.locator('#nk-save[data-save-phase=retry]').wait_for()
                assert await page.evaluate("""async()=>WS.hasUnsaved()&&WS.get('notes').text==='pending'&&
                    !document.querySelector('.nk-save-aurora')&&await WS.saveLocal().then(()=>false,()=>true)""")
            else:
                await peer.evaluate("""()=>new Promise(held=>{
                    navigator.locks.request('nkdb:catalog',()=>new Promise(release=>{
                        window.unlock=release;held()
                    }))
                })""")
                await page.keyboard.press('Control+s')
                await peer.wait_for_function("""async()=>(await navigator.locks.query()).pending.some(q=>q.name==='nkdb:catalog')""")
                assert await page.evaluate("WS.hasUnsaved()&&!document.querySelector('.nk-save-aurora')")
                cdp = await ctx.new_cdp_session(page)
                crashed = asyncio.Event()
                page.on('crash', lambda _: crashed.set())
                task = asyncio.create_task(cdp.send('Page.crash'))
                try:
                    await asyncio.wait_for(crashed.wait(), 10)
                finally:
                    if not task.done():
                        task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                await peer.evaluate("unlock()")
            print(mode, 'interrupted before checkpoint confirmation', flush=True)
        finally:
            await ctx.close()

        ctx = await open_profile()
        try:
            page = await projects(ctx)
            expected = 'other-window' if mode == 'D1' else 'baseline'
            assert await page.evaluate("""async expected=>{
                const history=await WS.file(WS.id+'/history')
                return WS.list().length===1&&WS.get('notes').text===expected&&history.length===1&&
                    history[0].obj.data.notes.text==='baseline'&&history[0].obj.database==='Bwg='&&
                    Array.from(await WS.file(WS.id+'/db')).join(',')==='7,8'
            }""", expected)
            await page.locator('[data-recover-drafts]').click()
            sheet = page.locator('dialog.nk-drafts[open]')
            await sheet.evaluate('d=>Promise.allSettled(d.getAnimations().map(a=>a.finished))')
            await sheet.locator('.nk-confirm').click()
            await page.wait_for_function('WS.list().length===2')
            assert await page.evaluate("""async expected=>{
                const copy=await WS.readProject(WS.list().find(row=>row.id!==WS.id).id)
                return copy.database==='Bwg=' && copy.data.notes.text==='pending'&&
                    WS.get('notes').text===expected && (await WS.file(WS.id+'/history')).length===1
            }""", expected)
            if mode == 'D5':
                assert await page.evaluate("""async()=>{
                    if(!WS.save('notes',{text:'pending'}))return false
                    await WS.saveLocal('retry')
                    await WS.saveLocal('retry')
                    const h=await WS.file(WS.id+'/history')
                    return h.length===2&&h[0].obj.data.notes.text==='pending'&&!WS.hasUnsaved()
                }""")
            print('PASS', mode, 'full restart, preserved original, history, attachment and recovery copy', flush=True)
        finally:
            await ctx.close()


async def main():
    if not __debug__:
        raise RuntimeError('Assertions required')
    failures = []
    async with async_playwright() as pw:
        for edition, base in [('standard', os.environ.get('TEST_URL','http://localhost:4174/')),
                              ('exam', os.environ.get('EXAM_URL','http://localhost:4519/'))]:
            for mode in ('D1','D5'):
                print(edition, mode, flush=True)
                try:
                    await run(pw, base, mode, edition == 'exam')
                except (AssertionError, Error, TimeoutError) as error:
                    failures.append((edition, mode))
                    print(type(error).__name__, str(error)[:250], flush=True)
    if failures:
        raise SystemExit(str(failures))


if __name__ == '__main__':
    asyncio.run(main())
