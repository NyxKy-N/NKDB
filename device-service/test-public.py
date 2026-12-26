"""Exercise the staged SDK with local Auth and Edge responses. Never log request bodies."""
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse, parse_qs
from base64 import urlsafe_b64encode
from hashlib import sha256
import time, json, uuid, os
base='http://localhost:4174/'
uid=str(uuid.uuid4())
def enc(v):return urlsafe_b64encode(v).decode().rstrip('=')
def jwt(v):return enc(json.dumps(v).encode())
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 for provider in ['google','github']:
  ctx=b.new_context(locale='en-US',service_workers='block')
  p=ctx.new_page()
  p.set_default_timeout(10000)
  errors=[]
  p.on('pageerror',lambda e:errors.append(type(e).__name__))
  p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('designerdb:v1:lang','en');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')""")
  values={'scenario':'cancel','count':0,'providers':[provider]}
  def intercept(route):
   r=route.request;u=urlparse(r.url);q=parse_qs(u.query)
   def user():
    return dict(id=uid,aud='authenticated',email='demo@example.invalid',app_metadata=dict(provider=provider),user_metadata=dict(full_name='Ada Demo'),identities=[dict(provider=x,identity_id=x) for x in values['providers']])
   if u.path=='/auth/v1/authorize':
    assert q['provider']==[provider] and q['redirect_to']==[base] and q['code_challenge_method'][0].lower()=='s256'
    values['challenge']=q['code_challenge'][0]
    suffix='?error=access_denied' if values['scenario']=='cancel' else '?code=fixture'
    route.fulfill(status=302,headers={'Location':base+suffix})
   elif u.path=='/auth/v1/token':
    assert enc(sha256(r.post_data_json['code_verifier'].encode()).digest())==values['challenge']
    if values['scenario']=='failure':return route.fulfill(status=400,json={'error':'invalid_grant'})
    values['count']+=1
    token=jwt({'alg':'HS256'})+'.'+jwt({'sub':uid,'exp':int(time.time())+3600})+'.ZmFrZQ'
    route.fulfill(json=dict(access_token=token,token_type='bearer',expires_in=3600,refresh_token='test',user=user()))
   elif u.path=='/functions/v1/nkdb-device':
    data=r.post_data_json['body']
    assert data['account']==uid and data['op']=='poll' and not set(data)-set('pub nonce op active observer at account name os lan'.split())
    route.fulfill(json=dict(now=1000000,devices=[dict(id=enc(sha256(urlsafe_b64decode_pad(data['pub'])).digest()),name='Studio',os='Windows',status='trusted',seen=0)],signals=[]))
   elif u.path=='/auth/v1/logout':route.fulfill(status=204)
   elif u.path=='/auth/v1/user':route.fulfill(json=user())
   elif u.path=='/auth/v1/user/identities/authorize':
    values['challenge']=q['code_challenge'][0]
    values['providers'].append(q['provider'][0])
    route.fulfill(json=dict(url='https://github.com/login/oauth/authorize?state=demo&redirect_uri=https://'+u.hostname+'/auth/v1/callback'))
   elif u.path=='/auth/v1/user/identities/github':
    values['providers'].remove('github');route.fulfill(json={})
   else:route.fulfill(status=400,json={})
  def urlsafe_b64decode_pad(s):
   from base64 import urlsafe_b64decode
   return urlsafe_b64decode(s+'==')
  ctx.route('https://*.supabase.co/**',intercept)
  ctx.route('https://github.com/**',lambda r:r.fulfill(status=302,headers={'Location':base+'?code=link'}))
  p.goto(base+'#/login')
  for case in ['cancel','failure','success']:
   values['scenario']=case
   with p.expect_navigation(wait_until='domcontentloaded'):
    p.locator('.nk-providers button').nth(int(provider=='github')).click()
   if case!='success':
    p.locator('.nk-account [role=alert]').wait_for()
    assert p.evaluate("!location.search&&!localStorage.getItem('nkdb:oauth:pending')") and values['count']==0
    print(provider,case,'PASS',flush=True)
  p.locator('.nk-security').wait_for()
  assert not p.evaluate("localStorage.getItem('nkdb:public:auth')")
  assert values['count']==1 and p.url==base+'#/account'
  p.locator('.nk-save-aurora').wait_for()
  p.reload()
  p.locator('.nk-security').wait_for()
  assert values['count']==1 and not p.locator('.nk-save-aurora').count()
  if provider=='google':
   p.get_by_role('button',name='Link GitHub',exact=True).click()
   p.get_by_role('button',name='Unlink GitHub',exact=True).click()
   p.locator('dialog.nk-confirm [value=ok]').click()
   p.get_by_role('button',name='Link GitHub',exact=True).wait_for()
   assert values['count']==2 and values['providers']==['google']
  second=ctx.new_page()
  second.goto(base+'#/devices')
  second.locator('.nk-device-card').first.wait_for(timeout=9000)
  assert 'undefined' not in second.locator('.nk-device-card').first.inner_text()
  assert not second.locator('.nk-save-aurora').count()
  p.get_by_role('button',name='Sign out / switch',exact=True).click()
  p.locator('.nk-providers').wait_for()
  second.locator('.nk-providers').wait_for(timeout=9000)
  assert not second.locator('.nk-device-card').count()
  p.evaluate("""()=>{localStorage.setItem('nkdb:oauth:pending',JSON.stringify({id:'local',until:Date.now()+60000,redirect:location.origin+'/'}));sessionStorage.setItem('nkdb:oauth:pending:owner','local')}""")
  second.evaluate("dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))")
  second.goto(base+'?code=foreign')
  second.wait_for_function('!location.search')
  assert p.evaluate("JSON.parse(localStorage.getItem('nkdb:oauth:pending')).id==='local'")
  second.close()
  p.evaluate("""()=>localStorage.setItem('nkdb:oauth:pending',JSON.stringify({id:'local',until:1,redirect:location.origin+'/'}))""")
  p.goto(base+'?code=expired')
  p.locator('.nk-account [role=alert]').wait_for()
  assert not p.evaluate("location.search||localStorage.getItem('nkdb:oauth:pending')")
  assert values['count']==(2 if provider=='google' else 1)
  print(provider,'PASS multi-tab logout and expired callback',flush=True)
  assert not errors,errors
  print(provider,'PASS exchange, restore, single rim',flush=True)
  ctx.close()
 b.close()
