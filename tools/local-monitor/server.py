import json,re,time,html
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import os,psutil,ast,socket,math,functools
ui=Path(__file__).resolve().parent
os.chdir(ui.parents[1])
r=Path(os.environ.get('TEMP','/tmp'))/'nk4-rc28'
psutil.cpu_percent()

labels=dict(extreme2='10000 实体修复复测',extra='旧版对照',latest='自动模式初测',full='完整动效初测',balanced='标准动效',reduced='轻量动效',off='关闭动效',throttle='CPU 二倍限速',complex='复杂拓扑',extreme='10000 实体极限测试',soak2500='2500 实体持续操作',soak5000='5000 实体压力测试',**{'room-soak':'三人持续编辑'},full2='完整动效复测',auto2='自动模式复测')
followup={
 'prior-host':'历史版本房主', 'prior-guest':'历史版本来宾', 'feedback':'缩放画面反馈',
 **{'opt-'+n:'新版 · '+n for n in ('quota_reopen','interaction','large','edit','board','shapes','selection_motion','test_draft_recovery','test_save_sync','test_storage','test_tabs_offline')},
 **{'exam-final-'+n:'Exam · '+n for n in ('large','edit','compatibility')},
 'candidate-final':'新版大图基准'
}
labels.update(followup)
limits=json.loads(Path(__file__).with_name('rc1.json').read_text(encoding='utf8'))
labels.update(long31='RC1 31 / endurance',room31='RC1 31 / collaboration endurance')
labels.update(render33='RC1 33 / render',feedback33='RC1 33 / feedback',long33='RC1 33 / endurance',room33='RC1 33 / collaboration endurance')
labels.update(render32='RC1 32 / render',feedback32='RC1 32 / feedback')
labels.update(render31='RC1 31 / render',feedback31='RC1 31 / feedback')
labels.update(render30='RC1 30 / render',feedback30='RC1 30 / feedback')
labels.update(render29='当前集成 · 大图基准',feedback29='当前集成 · 缩放反馈')
labels.update(render39='第39轮 · 大图十轮')
def name(x):
 m=re.fullmatch(r'ab-(new|end|rc|opt|view|burst|tail|notice|round|candidate|invite|localrc|unified|prefetch|integrated|transport|audit[0-9]+[a-z]?-)(\d+)-(join|dense)',x)
 if m and m[1].startswith('audit'):return x
 if m:return {'audit39-':'第39轮','transport':'RC1 33 retry','integrated':'RC1 33','prefetch':'RC1 32 preload','unified':'RC1 32','localrc':'RC1 31','invite':'RC1 30 preload','candidate':'RC1 30','new':'基线','end':'集成','rc':'复测','opt':'节点复用','view':'可见区域','burst':'并发绘制','tail':'分批到达','notice':'成员通知','round':'当前集成'}[m[1]]+(' · 十人加入' if m[3]=='join' else ' · 三人密集图')+' · '+m[2]+'/10'
 return html.escape(labels.get(x,x))
import subprocess,threading,urllib.parse
cache={}
lock=threading.Lock()
root=ui.parents[1]
source=re.compile(r'(?:next|tools/collab|tools/local-monitor|assets)/(?:[\w-]+/)*[\w-][\w.-]*\.(?:ts|mjs|js|rs|css|py|cjs|html)')
sensitive=re.compile(r'(?i)password|passwd|credential|secret|token|authorization|cookie|(?:api|access|private)[_-]?key|join=|Bearer\s+|://[^/\s]+@|[?&#](?:key|auth|sig|invite|room)=|(?:gh[pousr]_|github_pat_|sk-)[\w-]{12,}')
def redact(lines):
 result=[]
 private=False
 for line in lines:
  private=private or bool(re.search(r'-----BEGIN [A-Z ]*PRIVATE KEY',line))
  prefix=line[:1] if line.startswith(('+','-',' ')) else ''
  result.append(prefix+' [已隐藏敏感字段]' if private or sensitive.search(line) else line)
  if private and re.search(r'-----END [A-Z ]*PRIVATE KEY',line):private=False
 return result
def stamp(f):
 if not isinstance(f,str) or not source.fullmatch(f) or '.min.' in f or sensitive.search(f):return None
 path=root/f
 try:
  if path.resolve()!=path or path.is_symlink():return None
  if not path.exists():return (0,0)
  st=path.stat()
  if path.is_file() and st.st_nlink==1 and st.st_size<1000000:return (st.st_mtime_ns,st.st_size)
 except (OSError,RuntimeError):pass
def git(*args):
 return subprocess.check_output(['git','--literal-pathspecs','-c','core.quotepath=false',*args],cwd=root,stderr=subprocess.DEVNULL,timeout=8).decode('utf8','replace')
def diff(*args):
 return git('diff','--no-ext-diff','--no-textconv','--no-color','--no-renames',*args)
def hunks(raw):
 match=re.search(r'^@@ ',raw,re.M)
 return redact(raw[match.start():].splitlines()) if match else []
def diffs():
 with lock:
  if time.monotonic()-cache.get("at",-100)<2:return cache['data']
  base='0689f54'
  head=git('rev-parse','--short','HEAD').strip()
  owners={f:e['agent'] for e in events() if e.get('agent') for f in e.get('files',[]) if isinstance(f,str) and source.fullmatch(f)}
  tracked=diff('--name-only','-z',base,'--','next','tools/collab','tools/local-monitor','assets').split('\0')
  # Never read arbitrary untracked files. Require an explicit activity record.
  new=git('ls-files','-z','--others','--exclude-standard','--','next','tools/collab','tools/local-monitor').split('\0')
  stats={f:st for f in tracked if (st:=stamp(f))}
  fresh={f:st for f in new if f in owners and (st:=stamp(f)) and st!=(0,0) and st[1]<250000}
  signature=(head,stats,fresh)
  if cache.get('signature')==signature:
   data={**cache['data'],'owners':owners}
   cache.update(at=time.monotonic(),data=data)
   return data
  all_stats={**stats,**fresh}
  paths=sorted(all_stats,key=lambda f:-all_stats[f][0])
  def timestamp(f):return time.strftime('%H:%M:%S',time.localtime(all_stats[f][0]/1e9))
  additions={}
  for f in fresh:
   if stamp(f)!=fresh[f]:continue
   try:content=(root/f).read_text(encoding='utf8',errors='replace').splitlines()
   except OSError:continue
   lines=['@@ -0,0 +1,'+str(len(content))+' @@']+redact('+'+line for line in content)
   additions[f]=dict(kind='新增',lines=lines,plus=len(content),minus=0,time=timestamp(f))
  data={'owners':owners,'head':head}
  for ref in (base,'HEAD'):
   items=additions.copy()
   if stats:
    raw=diff('--unified=3',ref,'--',*stats)
    for part in re.split(r'^diff --git a/',raw,flags=re.M)[1:]:
     path=part.split(' b/',1)[0]
     if path not in stats:continue
     lines=hunks(part)
     items[path]={'kind':'新增' if 'new file mode' in part[:200] else '删除' if 'deleted file mode' in part[:200] else '修改','lines':lines,'plus':sum(l.startswith('+') for l in lines),'minus':sum(l.startswith('-') for l in lines),'time':timestamp(path)}
   data[ref]={k:items[k] for k in paths if k in items}
  cache.update(at=time.monotonic(),data=data,signature=signature)
  return data

@functools.lru_cache(maxsize=96)
def readlog(f,mtime):
 result=[]
 try:lines=f.read_text(errors='replace').splitlines()
 except OSError:return []
 for l in lines:
  try:
   if l.startswith('{'):
    x=json.loads(l)
    if 'size' in x:result.append(x)
   elif l.startswith('Transport counters '):
    x=json.loads(l[l.index('{'):])
    result.append({k:x.get(k) for k in ('people','received_bytes','sent_messages','received_messages','sent_fragments','received_fragments','consistent')})
   elif l.startswith(('Local relay','Guest timing')):
    x=ast.literal_eval(l[l.index('{'):])
    result.append({k:max(x[k]) if isinstance(x[k],list) else x[k] for k in ('join_ms','navigation_ms','initial_sync_ms','partition_repairs','preview_ms','editable_ms','batch_ms','sent_bytes') if k in x and (not isinstance(x[k],list) or all(v!=None for v in x[k]))})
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

from statistics import median
def events():
 result=[]
 for path in (r/'activity').glob('*.jsonl'):
  for line in path.read_text(encoding="utf-8").splitlines():
   try:
    event=json.loads(line)
    if isinstance(event,dict) and 'ts' in event:result.append(event)
   except ValueError:pass
 return sorted(result,key=lambda e:e['ts'])
def commits():
 return [x.split('|',2) for x in git('log','--format=%ct|%h|%s','0689f54..HEAD').splitlines() if not re.search(r'(?i)secret|token|password|credential|://|join=',x)]

def log_start(stat):
 return getattr(stat,'st_birthtime',stat.st_ctime)

def queue_eta(finished,now,active=None):
 # Keep labels and order aligned with candidate.py. Use completed wall times only.
 def estimate(keys):
  values=[]
  for key in keys:
   try:stat=(r/(key+'.log')).stat()
   except OSError:continue
   duration=stat.st_mtime-log_start(stat)
   if 0<duration<3600:values.append(duration)
  return median(values) if values else None
 jobs=[]
 costs={}
 for scenario in ('join','dense'):
  recent=[f'ab-rc{i}-{scenario}' for i in range(1,11) if finished.get(f'ab-rc{i}-{scenario}')==0]
  costs[scenario]=estimate(recent) or estimate([f'ab-end{i}-{scenario}' for i in range(1,11)])
 for i in range(1,11):
  for scenario,cost in costs.items():jobs.append((f'ab-rc{i}-{scenario}',cost))
 for n in ('zoom_settle','render_profiles','shared_view','motion','guides','large','quota_reopen','edit','board'):
  if not any((root/folder/('test_'+n+'.py')).exists() for folder in ('next','tools/studio')):continue
  jobs.append(('retest-'+n,estimate(['motion-retest'] if n=='motion' else ['retest-test_'+n,'test_'+n])))
 for mode,prior in (('full','full'),('auto','latest')):
  jobs.append((mode+'2',estimate([prior]) or estimate(['latest','full','balanced','off','reduced'])))
 cost=estimate(['limit-check'])
 jobs.extend([('extreme2',cost*10 if cost else None),('soak2500',1800),('soak5000',900),('room-soak',300)])
 for i in range(1,11):
  for scenario,cost in costs.items():jobs.append((f'ab-opt{i}-{scenario}',cost))
 for k in followup:
  alias=k.removeprefix('opt-')
  prior=['auto2'] if k=='candidate-final' else [alias,'retest-'+alias,'test_'+alias,k.replace('exam-final-','exam-'),k.replace('prior-','previous-')]
  jobs.append((k,estimate([a for a in prior if a!=k])))
 for i in range(1,11):
  for scenario,cost in costs.items():jobs.append((f'ab-view{i}-{scenario}',cost))
 for i in range(1,11):jobs.append((f'ab-burst{i}-join',costs['join']))
 for i in range(1,11):jobs.append((f'ab-tail{i}-join',costs['join']))
 for i in range(1,11):jobs.append((f'ab-notice{i}-join',costs['join']))
 for i in range(1,11):jobs.append((f'ab-notice{i}-dense',costs['dense']))
 for i in range(1,11):
  for scenario in ('join','dense'):jobs.append((f'ab-integrated{i}-{scenario}',costs[scenario]))
 jobs.extend([('render33',estimate(['candidate-final'])),('feedback33',estimate(['feedback']))])
 queue=[]
 for key,cost in jobs:
  if key in finished:continue
  if cost and (active is None or key in active):
   try:stat=(r/(key+'.log')).stat()
   except OSError:pass
   else:
    if active is not None or now-stat.st_mtime<180:
     cost=max(1,cost-max(0,now-log_start(stat)))
  queue.append([name(key),max(1,round(cost)) if cost else None])
 return dict(seconds=sum(t or 0 for _,t in queue),unknown=sum(t is None for _,t in queue),unfinished=len(queue),queue=queue)

def batches():
 result=[]
 for script in r.glob('*.py'):
  match=re.fullmatch(r'[a-z]+(\d+)',script.stem)
  if not match:continue
  try:
   src=script.read_text(encoding='utf8')
   if "run(" not in src:continue
   jobs=[]
   prefix=None
   for loop in ast.parse(src).body:
    if not isinstance(loop,ast.For) or not isinstance(loop.target,ast.Name):continue
    seq=loop.iter
    if isinstance(seq,ast.Call) and isinstance(seq.func,ast.Attribute) and seq.func.attr=='split' and isinstance(seq.func.value,ast.Constant):
     values=str(seq.func.value.value).split()
    elif isinstance(seq,(ast.Tuple,ast.List)):
     values=[v.value for v in seq.elts if isinstance(v,ast.Constant) and isinstance(v.value,str)]
    else:continue
    for call in ast.walk(loop):
     if not isinstance(call,ast.Call) or not isinstance(call.func,ast.Name) or call.func.id!='run' or not call.args:continue
     arg=call.args[0]
     if not isinstance(arg,ast.BinOp) or not isinstance(arg.op,ast.Add) or not isinstance(arg.left,ast.Constant) or not isinstance(arg.right,ast.Name) or arg.right.id!=loop.target.id:continue
     stem=str(arg.left.value)
     key=re.fullmatch(r'([a-z]+\d+-)([\w-]*)',stem)
     if not key or prefix and prefix!=key[1]:continue
     prefix=key[1]
     jobs.extend(key[2]+v for v in values if re.fullmatch(r'[\w-]+',v) and ('if not file.exists()' not in src or (root/'next'/('test_'+v+'.py')).exists()))
   rows=[]
   for n in jobs:
    path=r/(prefix+n+'.log')
    if not path.exists():continue
    st=path.stat()
    rows.append([n,st.st_mtime,round(max(0,st.st_mtime-log_start(st)),2)])
   if rows:result.append(dict(id=prefix[:-1],jobs=jobs,rows=rows))
  except (OSError,UnicodeError,SyntaxError):continue
 return result

def live_suite():
 # Only structured exit records, never infer success from a log file.
 paths=[p for p in r.glob('suite*.txt') if re.fullmatch(r'suite[0-9]+',p.stem)]
 if not paths:return None
 path=max(paths,key=lambda p:p.stat().st_mtime_ns)
 rows={}
 for line in path.read_text(encoding='utf-8-sig',errors='replace').splitlines():
  m=re.fullmatch(r'([a-zA-Z0-9_.-]+) (-?[0-9]+)',line)
  if not m:continue
  key=m[1]
  log=r/(key+'.log')
  ts=log.stat().st_mtime if log.exists() else None
  rows[key]=[int(m[2]),ts]
 return dict(id=path.stem[5:],ts=path.stat().st_mtime,rows=rows)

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
 suite=live_suite()
 if suite:groups['stages'].extend((key,v[0]) for key,v in suite['rows'].items())
 finished=dict(groups['stages'])
 logs={}
 for p in r.glob('*.log'):
  if re.fullmatch(r'(render|memory)[0-9]+[a-z]?',p.stem):labels[p.stem]=p.stem
  if not (suite and p.stem in suite['rows']) and p.stem not in labels and not re.fullmatch('ab-(new|end|rc|opt|view|burst|tail|notice|round|candidate|invite|localrc|unified|prefetch|integrated|transport|audit[0-9]+[a-z]?-)[0-9]+-(join|dense)|retest-[a-z_]+',p.stem):continue
  try:logs[p.stem]=p.stat()
  except OSError:continue
 files={k:st.st_mtime for k,st in logs.items()}
 active=[k for k in files if k not in finished and now-files[k]<180]
 latest=max(active or [k for k in files if k in finished],key=files.get,default='waiting')
 def samples(k):
  if k not in logs:return []
  st=logs[k]
  return readlog(r/(k+'.log'),(st.st_mtime_ns,st.st_size))
 last=samples(latest)
 current=last[-1] if last else {}
 canvas=max((k for k in files if k in labels and k!='room-soak' and any('fps' in x for x in samples(k))),key=files.get,default='')
 frame=[x for x in samples(canvas) if 'fps' in x]
 if frame:
  frame=[x for x in frame if x['size']==frame[-1]['size']]
 fields=['fps','input','zoom','slowPct','rss','heap']
 stats={field:[round((max(x[field]) if field=='zoom' else x[field])/(1048576 if field in ('rss','heap') else 1),2) for x in frame[-60:] if field in x] for field in fields}
 stats['zoom95']=p95([n for x in frame for n in x['zoom']])
 stats['input95']=p95([x['input'] for x in frame])
 stats['samples']=len(frame)
 stats['size']=frame[-1]['size'] if frame else 0
 stats['source']=name(canvas)
 if frame:
  row=frame[-1]
  stats.update(workers=row.get('workers'),nodes=row.get('domNodes'),peak=max(row.get('frameMs') or [None]))
  intervals=sorted(row.get('frameMs',[]))
  if intervals:stats['p99']=intervals[math.ceil(.99*len(intervals))-1]
 stats['age']=round(now-files.get(canvas,now))
 network={}
 for tag in ('join','dense'):
  audits=sorted({m[1] for k in files if (m:=re.fullmatch(r'ab-(audit[0-9]+[a-z]?-)[0-9]+-'+tag,k)) and finished.get(k)==0})
  for part in (*audits,'transport','integrated','prefetch','unified','localrc','invite','candidate','round','notice','tail','burst','view','opt','rc','end','new'):
   keys=[k for k in files if re.fullmatch(f'ab-{part}[0-9]+-{tag}',k) and finished.get(k)==0]
   if not keys:continue
   rows=[x for k in sorted(keys,key=files.get) for x in samples(k)]
   network[tag+'-'+part]={'rounds':len(keys),'time':time.strftime('%H:%M:%S',time.localtime(max(files[k] for k in keys))),'values':{key:[x[key] for x in rows if x.get(key) is not None] for key in ('preview_ms','join_ms','editable_ms','batch_ms','sent_bytes','navigation_ms','initial_sync_ms','partition_repairs','received_bytes','sent_messages','received_messages','sent_fragments','received_fragments','consistent')}}
   entry=network[tag+'-'+part]
   entry.update(source=part.rstrip('-'),ts=max(files[k] for k in keys))
   if entry['ts']>network.get(tag,{}).get('ts',0):network[tag]=entry
 code=diffs()
 files_changed=code['0689f54']
 ram=psutil.virtual_memory()
 details={}
 for key,mtime in files.items():
  details[name(key)]=[int(mtime),round(max(0,(now if key in active else mtime)-log_start(logs[key])))]
 summary={}
 for k in ('before','latest','full','balanced','reduced','off','auto2','full2','throttle','complex','extreme2'):
  f=r/(k+'.log')
  if not f.exists():continue
  if k in logs:rows=samples(k)
  else:
   try:st=f.stat()
   except OSError:continue
   rows=readlog(f,(st.st_mtime_ns,st.st_size))
  for size in (2500,5000,10000):
   group=[x for x in rows if x.get('size')==size]
   cold=[x['cold'] for x in group if 'cold' in x]
   if not cold:continue
   summary[('旧版基线' if k=='before' else name(k))+' · '+str(size)]=dict(count=len(cold),render=p95([x['render'] for x in cold]),first=p95([x['first'] for x in cold]),drag=p95([x['drag'] for x in cold]),zoom=p95([v for x in group for v in x.get('zoom',[])]),fps=round(sum(x['fps'] for x in cold)/len(cold),1))
 stats['nodes']=next((n for x in reversed(samples(canvas)) if (n:=x.get('domNodes',x.get('performance',{}).get('Nodes'))) is not None),None)
 stats['workers']=next((x.get('workers') for x in reversed(samples(canvas)) if 'workers' in x),None)
 stats['renderer']=next((x.get('renderer') for x in reversed(samples(canvas)) if 'renderer' in x),None)
 return dict(suite=suite,events=events(),commits=commits(),details=details,summary=summary,eta=queue_eta(finished,now,active),also=[name(k) for k in active if k!=latest],recent=[(k,[l for l in v['lines'] if l.startswith(('+','-'))][:6]) for k,v in list(files_changed.items())[:1]],clock=time.strftime('%H:%M:%S'),cpu=psutil.cpu_percent(interval=.15),memory=ram.percent,ram=round(ram.available/2**30,1),
  ports=[check(4174),check(4175)],active=name(latest),step=current.get('step'),size=current.get('size'),run=current.get('run'),age=round(now-files.get(latest,now)),elapsed=current.get('elapsed'),total=({2500:1800,5000:900}.get(current.get('size')) if latest in ('long31','long33') else {'soak2500':1800,'soak5000':900}.get(latest)),
  limits=limits,done=not active,stats=stats,network=network,reg=reg,tests=[[name(k),v] for g in ('collabfinal','faultphase','stages') for k,v in groups[g]],
  git=dict(head=code['head'],dirty=len(code['HEAD']),rows=[[k,v['plus'],v['minus'],v['time'],k in code['HEAD']] for k,v in files_changed.items()]))

last_time=-100
last_snapshot={}
measure_lock=threading.Lock()
def snapshot():
 global last_time,last_snapshot
 with measure_lock:
  if time.monotonic()-last_time>=2:
   last_snapshot=metrics()
   last_snapshot['batches']=batches()
   last_time=time.monotonic()
  return last_snapshot

class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  if self.headers.get('Sec-Fetch-Site')=='cross-site' and self.path not in ('/','/code','/status'):return self.send_error(403)
  host_header=self.headers.get("Host","")
  host_name=host_header.rsplit(":",1)[0].strip("[]") if ":" in host_header else host_header
  local_hosts={"127.0.0.1","localhost"}
  for addresses in psutil.net_if_addrs().values():
   local_hosts.update(address.address.split("%",1)[0] for address in addresses if address.family in (socket.AF_INET,socket.AF_INET6))
  if not host_header.endswith(f":{self.server.server_port}") or host_name not in local_hosts:return self.send_error(403)
  if self.path=='/events':
   self.send_response(200)
   self.send_header('Content-Type','text/event-stream; charset=utf-8')
   self.send_header('Cache-Control','no-store')
   self.end_headers()
   prev={}
   try:
    while True:
     data=snapshot()
     patch={k:v for k,v in data.items() if prev.get(k)!=v}
     self.wfile.write(('data: '+json.dumps(patch)+'\n\n').encode())
     self.wfile.flush()
     prev=data
     time.sleep(3)
   except (ConnectionError,OSError):pass
   return
  if self.path in ('/','/status'):content=(ui/'dashboard.html').read_text(encoding='utf8')
  elif self.path=='/code':content=(ui/'code.html').read_text(encoding='utf8')
  elif self.path=='/metrics':content=json.dumps(snapshot())
  elif self.path.startswith('/context?'):
   args=urllib.parse.parse_qs(self.path.split('?',1)[1])
   ref=args.get('ref',[''])[0];path=args.get('file',[''])[0]
   if ref not in ('HEAD','0689f54') or stamp(path) is None:return self.send_error(404)
   item=diffs()[ref].get(path)
   if item is None:return self.send_error(404)
   lines=item['lines'] if item['kind']=='新增' else hunks(diff('--unified=100000',ref,'--',path))
   content=json.dumps(lines or item['lines'])
  elif self.path=='/diff':content=json.dumps(diffs())
  else:return self.send_error(404)
  body=content.encode()
  self.send_response(200);self.send_header('Content-Type',('application/json' if self.path.split('?')[0] in ('/diff','/metrics','/context') else 'text/html')+'; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('X-Frame-Options','SAMEORIGIN');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def log_message(self,*a):pass
if __name__=='__main__':ThreadingHTTPServer((os.environ.get('NKDB_MONITOR_HOST','127.0.0.1'),4176),Handler).serve_forever()
