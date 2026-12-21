"""Round-trip a synthetic 3.0.9 workspace through the actual 4.0 web shell.
The two builds run on a single intercepted origin in an ephemeral profile.
"""
import io
import mimetypes
import subprocess
import zipfile
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
legacy = zipfile.ZipFile(io.BytesIO(subprocess.check_output(
    ['git','archive','--format=zip','v3.0.9','assets','index.html','webmanifest.json'],cwd=root)))
url='http://localhost:41309/'
current=False
def serve(route):
    parsed=urlparse(route.request.url)
    name=parsed.path.lstrip('/') or 'index.html'
    if parsed.netloc!='localhost:41309' or '..' in name or '\\' in name:
        return route.abort()
    try:
        data=(root/'next'/'dist'/name).read_bytes() if current else legacy.read(name)
    except (KeyError,FileNotFoundError):
        return route.fulfill(status=404,body='')
    mime='text/javascript' if name.endswith('.js') else mimetypes.guess_type(name)[0] or 'application/octet-stream'
    route.fulfill(body=data,content_type=mime)

with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome') as browser:
        p=browser.new_page(service_workers='block')
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.set_default_timeout(10000)
        p.route('**/*',serve)
        p.goto(url+'#/about')
        p.wait_for_function("window.WS && window.DEEPDB_VERSION==='3.0.9'")
        original=p.evaluate("""async()=>{
          const name='È · 数据 · 09'
          const er={name,entities:[{id:'one',name,x:200,y:300,attributes:[
            {id:'a',name:'address',composite:true,children:[{id:'street',name:'路',min:0,max:1}]}],fks:[]}],
            relationships:[],isas:[]}
          WS.save('er',{model:er})
          WS.save('translater',{tables:[{id:'one',name,attrs:[{name:'id',pk:true}]}]})
          WS.save('noer',{model:{name,collections:[{id:'one',name,fields:[],x:80,y:90}],links:[]}})
          WS.save('ra',{model:{name,nodes:[{id:'one',name,x:10,y:15}],edges:[]}})
          await WS.file(WS.id+'/db',new Uint8Array([0,5,39,80,254]))
          await WS.snapshot('3.0.9 / one')
          er.entities[0].name='new name'
          WS.save('er',{model:er})
          await WS.snapshot('3.0.9 / two')
          return WS.pack()
        }""")
        assert original['database'] and len(original['history'])>=2
        assert all(original['data'][k] for k in ('er','noer','ra','translater'))
        current=True
        p.reload()
        p.wait_for_function('window.WS && window.NKDB_NEXT')
        def check():
            after=p.evaluate('WS.pack()')
            for k in ['data','database','name','format']:
                assert original[k]==after[k],k
            assert all(row in after['history'] for row in original['history'])
        check()
        p.evaluate("WS.snapshot('v4 checkpoint')")
        p.reload()
        p.wait_for_function('window.WS && window.NKDB_NEXT')
        check()
        assert not errors,errors
        print('PASS v3.0.9 four drafts, database bytes and manual snapshots on upgrade and second boot')
