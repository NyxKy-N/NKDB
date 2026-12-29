"""Local verification of the scripted DOM input. Never loads a user profile."""
import argparse
from pathlib import Path
import json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

HERE=Path(__file__).resolve().parent
def run(base,engine):
    assert __debug__ and urlparse(base).hostname in ('localhost','127.0.0.1')
    with sync_playwright() as pw:
        browser = pw.webkit.launch() if engine=='webkit' else pw.chromium.launch(channel='chrome')
        ctx=browser.new_context(viewport={'width':1340,'height':850},service_workers='block',locale='en-US')
        ctx.add_init_script(path=HERE/'driver.js')
        def step(mode,generation,offset=64,pid=None):
            events=[]
            plan=dict(mode=mode,generation=generation,offset=offset,pid=pid)
            def process(data):
                if data['event'] in ['failed','saved']:
                    print(data,flush=True)
                if data['event'] in ['failed','done']: events.append(data)
                return json.dumps(plan)
            page=ctx.new_page()
            page.expose_function('qaEditorPhase',process)
            page.on('pageerror',lambda e: print('Page error',e,flush=True))
            page.goto(base+'#/tools/projects')
            for _ in range(1200):
                if events:break
                page.wait_for_timeout(100)
            if not events or events[-1]['event']!='done':
                print('failed',page.url,page.evaluate('''() => ({ws:!!window.WS, html:document.body.innerText.slice(0,350)})'''),flush=True)
                raise AssertionError(plan)
            page.close()
            print('PASS',mode,generation,flush=True)
            return events[-1]
        one=step('edit','Original')
        assert step('open','Original')['rows']==one['rows']
        two=step('edit','Revised',-64)
        assert step('open','Revised')['rows']==two['rows']
        recovered=step('copy','Original')
        assert step('open','Original',pid=recovered['copy'])['rows']==one['rows']
        assert step('open','Revised',pid=two['pid'])['rows']==two['rows']
        browser.close()
        print('PASS',engine,'all four scripted DOM edits, save, reopen, restore and both projects')
if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--base',default='http://localhost:4174/')
    args.add_argument('--engine',choices=['chromium','webkit'],default='chromium')
    p=args.parse_args()
    run(p.base,p.engine)
