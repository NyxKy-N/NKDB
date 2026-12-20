import json,re,time,html
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import os,psutil,ast,socket,math,functools
ui=Path(__file__).resolve().parent
os.chdir(ui.parents[1])
r=Path(os.environ.get('TEMP','/tmp'))/'nk4-rc28'
psutil.cpu_percent()

labels=dict(extreme2='10000 实体修复复测',extra='旧版对照',latest='自动模式初测',full='完整动效初测',balanced='标准动效',reduced='轻量动效',off='关闭动效',throttle='CPU 二倍限速',complex='复杂拓扑',extreme='10000 实体极限测试',soak2500='2500 实体持续操作',soak5000='5000 实体压力测试',**{'room-soak':'三人持续编辑'},full2='完整动效复测',auto2='自动模式复测')
def name(x):
 m=re.fullmatch(r'ab-(new|end|rc)(\d+)-(join|dense)',x)
 if m:return {'new':'基线','end':'集成','rc':'复测'}[m[1]]+(' · 十人加入' if m[3]=='join' else ' · 三人密集图')+' · '+m[2]+'/10'
 return html.escape(labels.get(x,x))
import subprocess,threading
cache={}
lock=threading.Lock()
def git(*args):
 return subprocess.check_output(['git','-c','core.quotepath=false',*args],stderr=subprocess.DEVNULL,timeout=8).decode('utf8','replace')
def diffs():
 with lock:
  if time.monotonic()-cache.get("at",-100)<2:return cache['data']
  base='0689f54'
  head=git('rev-parse','--short','HEAD').strip()
  paths=[f for f in git('diff','--name-only',base,'--','next','tools/collab','tools/local-monitor','assets').splitlines() if re.fullmatch(r'(?:next|tools/collab|tools/local-monitor|assets)/(?:[\w-]+/)*[\w.-]+\.(?:ts|mjs|js|rs|css|py|cjs|html)',f) and '.min.' not in f and Path(f).is_file() and not Path(f).is_symlink()]
  # Include new source files before the first local commit, without enumerating user documents.
  fresh=[f for f in git('ls-files','--others','--exclude-standard','--','next','tools/collab','tools/local-monitor').splitlines() if re.fullmatch(r'(?:next|tools/collab|tools/local-monitor)/[\w.-]+\.(?:ts|mjs|js|rs|css|py|cjs|html)',f) and Path(f).is_file() and not Path(f).is_symlink() and Path(f).stat().st_size<250000]
  paths.extend(fresh)
  paths.sort(key=lambda f:-Path(f).stat().st_mtime)
  data={}
  for ref in (base,'HEAD'):
   items={}
   if paths:
    raw=git('diff','--no-ext-diff','--no-textconv','--no-color','--unified=3',ref,'--',*paths)
    for part in raw.split('diff --git a/')[1:]:
     path=part.split(' b/',1)[0]
     if path not in paths:continue
     lines=part[part.index('@@ '):].splitlines() if '@@ ' in part else []
     lines=[l[:1]+' [已隐藏敏感字段]' if re.search(r'(?i)(?:token|password|credential|secret|#.*join=|Bearer\s+|://[^/ ]+@)',l) else l for l in lines]
     items[path]={'lines':lines,'plus':sum(l.startswith('+') for l in lines),'minus':sum(l.startswith('-') for l in lines),'time':time.strftime('%H:%M:%S',time.localtime(Path(path).stat().st_mtime))}
   for f in fresh:
    content=Path(f).read_text(encoding='utf8',errors='replace').splitlines()
    lines=['@@ -0,0 +1,'+str(len(content))+' @@']+['+'+('[已隐藏敏感字段]' if re.search(r'(?i)token|password|credential|secret|join=|Bearer\s+',l) else l) for l in content]
    items[f]=dict(lines=lines,plus=len(content),minus=0,time=time.strftime('%H:%M:%S',time.localtime(Path(f).stat().st_mtime)))
   data[ref]={k:items[k] for k in paths if k in items}
  data['head']=head
  cache.update(at=time.monotonic(),data=data)
  return data

@functools.lru_cache(maxsize=160)
def readlog(f,mtime):
 result=[]
 for l in f.read_text(errors='replace').splitlines():
  try:
   if l.startswith('{'):
    x=json.loads(l)
    if 'size' in x:result.append(x)
   elif l.startswith(('Local relay','Guest timing')):
    x=ast.literal_eval(l[l.index('{'):])
    result.append({k:max(x[k]) if isinstance(x[k],list) else x[k] for k in ('join_ms','preview_ms','editable_ms','batch_ms','sent_bytes') if k in x and (not isinstance(x[k],list) or all(v!=None for v in x[k]))})
   elif l.startswith('SOAK '):
    _,step,delay,mb=l.split()
    result.append(dict(step=int(step),batch_ms=int(delay),heap=float(mb)*1048576))
  except (ValueError,SyntaxError,TypeError):pass
 return result
def p95(values):
 return round(sorted(values)[math.ceil(len(values)*.95)-1],1) if values else None
def check(port):
 try:
  with socket.create_connection(('localhost',port),timeout=.15):return True
 except OSError:return False
def metrics():
 now=time.time()
 groups={}
 for g in ('regression','collabfinal','faultphase','stages'):
  f=r/(g+'.txt')
  groups[g]=[(l.split()[0],int(l.split()[1])) for l in f.read_text().splitlines() if re.fullmatch(r'[\w-]+ \d+',l)] if f.exists() else []
 fixed=set()
 for key,file,mark in [('test_motion','motion-retest.log','PASS 100 routes'),('test_responsive','viewport.log','2560 []'),('test_recovery_backup-node','backup-retest.log','PASS plain and password')]:
  if (r/file).exists() and mark in (r/file).read_text(errors='replace'):fixed.add(key)
 reg=[(k,'retested' if k in fixed and v else 'failed' if v else 'passed') for k,v in groups['regression']]
 finished=dict(groups['stages'])
 files={p.stem:p.stat().st_mtime for p in r.glob('*.log') if p.stem in labels or re.fullmatch('ab-(new|end|rc)[0-9]+-(join|dense)|retest-[a-z_]+',p.stem)}
 active=[k for k in files if k not in finished and k!='extreme' and now-files[k]<180]
 latest=max(active or files,key=files.get,default='waiting')
 files.setdefault(latest,now)
 def samples(k):return readlog(r/(k+'.log'),files[k]) if k in files and k!='waiting' else []
 last=samples(latest)
 current=last[-1] if last else {}
 canvas=max((k for k in files if k in labels and k!='room-soak' and any('fps' in x for x in samples(k))),key=files.get,default='')
 frame=[x for x in samples(canvas) if 'fps' in x]
 fields=['fps','input','zoom','slowPct','rss','heap']
 stats={field:[round((max(x[field]) if field=='zoom' else x[field])/(1048576 if field in ('rss','heap') else 1),2) for x in frame[-60:] if field in x] for field in fields}
 stats['zoom95']=p95([n for x in frame for n in x['zoom']])
 stats['input95']=p95([x['input'] for x in frame])
 stats['samples']=len(frame)
 stats['size']=frame[-1]['size'] if frame else 0
 stats['source']=name(canvas)
 stats['age']=round(now-files.get(canvas,now))
 network={}
 for tag in ('join','dense'):
  for part in ('rc','end','new'):
   keys=[k for k in files if re.fullmatch(f'ab-{part}[0-9]+-{tag}',k) and finished.get(k)==0]
   if not keys:continue
   rows=[x for k in sorted(keys,key=files.get) for x in samples(k)]
   network[tag]={'rounds':len(keys),'time':time.strftime('%H:%M:%S',time.localtime(max(files[k] for k in keys))),'values':{key:[x[key] for x in rows if key in x] for key in ('preview_ms','join_ms','editable_ms','batch_ms','sent_bytes')}}
   break
 code=diffs()
 files_changed=code['0689f54']
 ram=psutil.virtual_memory()
 return dict(also=[name(k) for k in active if k!=latest],recent=[(k,[l for l in v['lines'] if l.startswith(('+','-'))][:6]) for k,v in list(files_changed.items())[:1]],clock=time.strftime('%H:%M:%S'),cpu=psutil.cpu_percent(interval=.15),memory=ram.percent,ram=round(ram.available/2**30,1),
  ports=[check(4174),check(4175)],active=name(latest),step=current.get('step'),size=current.get('size'),run=current.get('run'),age=round(now-files[latest]),elapsed=current.get('elapsed'),total={'soak2500':1800,'soak5000':900}.get(latest),
  done=latest in finished,stats=stats,network=network,reg=reg,tests=[[name(k),v] for g in ('collabfinal','faultphase','stages') for k,v in groups[g]],
  git=dict(head=code['head'],dirty=len(code['HEAD']),rows=[[k,v['plus'],v['minus'],v['time'],k in code['HEAD']] for k,v in files_changed.items()]))

class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  if self.headers.get('Sec-Fetch-Site')=='cross-site' and self.path in ('/diff','/metrics'):return self.send_error(403)
  if self.headers.get("Host") not in ("127.0.0.1:4176","localhost:4176"):return self.send_error(403)
  if self.path in ('/','/status'):content=(ui/'dashboard.html').read_text(encoding='utf8')
  elif self.path=='/code':content=(ui/'code.html').read_text(encoding='utf8')
  elif self.path=='/metrics':content=json.dumps(metrics())
  elif self.path=='/diff':content=json.dumps(diffs())
  else:return self.send_error(404)
  body=content.encode()
  self.send_response(200);self.send_header('Content-Type',('application/json' if self.path in ('/diff','/metrics') else 'text/html')+'; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('X-Frame-Options','SAMEORIGIN');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def log_message(self,*a):pass
if __name__=='__main__':ThreadingHTTPServer(('127.0.0.1',4176),Handler).serve_forever()
