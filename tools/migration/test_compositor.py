"""Exercise the optional card compositor and its context recovery on synthetic data."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import subprocess
root=Path(__file__).resolve().parents[2]
bundle=subprocess.check_output(['node','-e',"""process.stdout.write(require('esbuild').buildSync({
  entryPoints:['../packages/renderer/card-presentation.ts'],bundle:true,format:'iife',
  globalName:'Renderer',write:false}).outputFiles[0].text)"""],cwd=root/'next').decode()
with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome') as browser:
        p=browser.new_page(service_workers='block')
        p.route('**/*',lambda r:r.fulfill(body='<body></body>',content_type='text/html'))
        p.goto('http://localhost/')
        p.add_script_tag(content=bundle)
        p.set_default_timeout(10000)
        p.evaluate("""()=>{
          const s=window.source=document.createElement('canvas')
          document.body.append(s)
          sessionStorage.setItem('nkdb:5:renderer','webgl2')
          const ctx=s.getContext('2d')
          ctx.fillStyle='red'
          ctx.fillRect(0,0,300,75)
          ctx.fillStyle='blue'
          ctx.fillRect(0,75,300,75)
          window.view=Renderer.cardPresentation(s)
          window.layer=s.nextElementSibling
          window.gl=layer.getContext('webgl2')
          window.verify=()=>{
            view.present()
            const px=new Uint8Array(4)
            gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px)
            if(!source.hidden||layer.hidden||px.join()!=='0,0,255,255')throw Error('Incorrect bottom row')
            gl.readPixels(0,149,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px)
            if(px.join()!=='255,0,0,255')throw Error('Incorrect top row')
          }
          verify()
          window.ext=gl.getExtension('WEBGL_lose_context')
          layer.addEventListener('webglcontextrestored',()=>window.restored=true)
          ext.loseContext()
        }""")
        p.wait_for_function('!source.hidden && layer.hidden')
        p.evaluate('ext.restoreContext()')
        p.wait_for_function('window.restored')
        assert p.evaluate('()=>{verify();view.hide();view.dispose();return source.hidden&&!layer.isConnected}')
        print('PASS WebGL2 orientation, loss, 2D fallback, recovery and disposal')
