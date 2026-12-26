import subprocess,socket,urllib.request as req,urllib.parse as url
from playwright.sync_api import sync_playwright
with socket.socket() as sock:
 sock.bind(('127.0.0.1',0))
 port=sock.getsockname()[1]
origin='http://127.0.0.1:'+str(port)
server=subprocess.Popen(['node','device-service/test-only.mjs',str(port),'web'],stdout=subprocess.PIPE)
try:
 assert server.stdout.readline().strip()==b'READY'
 with sync_playwright() as pw:
  b=pw.chromium.launch(channel='chrome')
  p=b.new_page(locale='zh-CN',service_workers='block',viewport=dict(width=1440,height=900),reduced_motion='reduce')
  p.on('pageerror',lambda e: print('error',str(e)[:80]))
  p.set_default_timeout(9000)
  p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('designerdb:v1:lang','zh');window.open=u=>window.auth=u""")
  p.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done')")
  p.goto('http://localhost:4174/#/login')
  field=p.locator('.nk-account input[type=url]')
  p.locator('.nk-providers').wait_for()

  p.locator('.nk-advanced summary').click()
  p.locator('.nk-advanced input[type=checkbox]').check()
  field.fill(origin)
  p.locator('.nk-account button.btn--primary').click()
  code=p.locator('input[type=password]')
  code.wait_for()
  q=url.parse_qs(url.urlparse(p.evaluate('window.auth')).query)
  with req.urlopen(q['redirect_uri'][0]+'?'+url.urlencode(dict(state=q['state'][0],code=q['code_challenge'][0]))) as r:code.fill(r.read().decode().strip().splitlines()[-1])
  p.locator('.nk-account button.btn--primary').click()
  p.locator('.nk-account[data-page=account] h3').first.wait_for()
  assert p.evaluate("localStorage.getItem('nkdb:account-origin:1')") == origin
  p.locator('.nk-session button').filter(has_text='切换至 NKDB').click()
  p.locator('dialog.nk-confirm [value=ok]').click()
  p.locator('.nk-providers').wait_for()
  assert p.evaluate("localStorage.getItem('nkdb:previous-origin')") == origin
  assert p.evaluate("localStorage.getItem('nkdb:account-origin:1').endsWith('.supabase.co')")
  p.locator('.nk-advanced summary').click()
  p.locator('.nk-advanced button').filter(has_text='返回旧服务').click()
  p.locator('dialog.nk-confirm [value=ok]').click()
  p.locator('.nk-profile').wait_for()
  assert p.evaluate("localStorage.getItem('nkdb:account-origin:1')") == origin
  assert 'Test' in p.locator('.nk-profile').inner_text()
  print('PASS switch and restore trusted private session')
  b.close()
finally:server.terminate();server.wait()
