"""Write the benchmark tables without trimming outliers. Input is an immutable run."""
from pathlib import Path
import json, sys, gzip, statistics as stats
from math import ceil
data=Path("test-results/refactor5")/sys.argv[1]
base=Path.home()/'NKDB-baselines/5.0-eef40a9-20261227'
ports=[4517,4521,4523,4518]
dirs=[base/'reference/next/dist',base/'before-er-cold',base/'before-three',Path('next/dist')]
exams=[base/'reference/next/dist-exam',None,base/'before-three-exam',Path('next/dist-exam')]
raw=[]
failures=[]
for file in sorted(data.glob('*.jsonl')):
    for line in file.read_text(encoding="utf-8").splitlines():
        try:row=json.loads(line)
        except ValueError:
            failures.append(file.name)
            continue
        if 'error' in row:failures.append((file.name,row['error']))
        if 'gaps' in row:
            raw.append(dict(row,series=file.stem))
def percentile(vals,level):
    if vals:return sorted(vals)[ceil(level*len(vals))-1]
def rows(port,phase='cold',route='er'):
    return [r for r in raw if r['port']==port and r['route']==route and r['phase']==phase and
            (phase!='repeat' or 'warm' not in r['series'])]
def gaps(group):
    return [x for r in group for x in r['gaps']]
def mounts(group):
    times=[]
    for r in group:
        events=[e for e in r['events'] if isinstance(e,list)]
        keys=[e[1] for e in events if e[0]=='save']
        seen=[e[2] for e in events if e[:2]==['nk-save-aurora',True]]
        if keys and seen:times.append(seen[0]-keys[0])
    return times
def lifetimes(group):
    result=[]
    for r in group:
        seen=[e[2] for e in r['events'] if isinstance(e,list) and e[0]=='nk-save-aurora']
        if len(seen)==2:result.append(seen[1]-seen[0])
    return result
def metric(group,key):
    return [r.get(key) for r in group if r.get(key)!=None]
def fmt(value):
    if value==None:return '未测量'
    return f'{value:.2f}' if type(value)==float else str(value)
def size(path):
    if path and path.is_dir():return sum(p.stat().st_size for p in path.rglob('*') if p.is_file())/1048576
def gpu(group,key):
    vals=[g[key] for r in group if (g:=(r.get('diagnostics') or {}).get('gpu')) and key in g]
    return stats.median(vals) if vals else None
def record(i):
    port=ports[i]
    group=rows(port)
    a=gaps(group)
    return [len(group),*[percentile(a,q) for q in [.50,.95,.99,1]],
            sum(x>33.3 for x in a),sum(x>33.3 for x in a)/len(group) if group else None,
            percentile(gaps(rows(port,'warmed')),1),percentile(gaps(rows(port,'repeat')),1),
            percentile(mounts(group),.95),percentile(lifetimes(group),.5),None,percentile(metric(group,'crestMax'),1),
            gpu(group,'gpuMs'),percentile(metric(group,'task_ms'),.50),
            percentile([x/1048576 for x in metric(group,'heap')],.50),
            gpu(group,'textures'),size(dirs[i]),size(exams[i])]
columns=[record(i) for i in range(4)]
labels=['冷启动进程数','冷 P50','冷 P95','冷 P99','冷最坏','冷 >33.3 ms 总计','冷 >33.3 ms 每轮',
        '预热后首次最坏','冷播放立即复播最坏','快捷键至挂载 P95','挂载至移除中位','首次原生折射耗时','折射窗口最坏回调',
        'GPU 抽样中位','主线程 TaskDuration 中位','JS 堆中位 MiB','纹理计数','标准版 MiB','Exam MiB']
report=['# 保存动画实测','',
'Windows 11 专业工作站版，i9-13900H，RTX 4060 Laptop GPU，驱动 32.0.16.2101。系统报告 143 Hz，Chrome 无头采样回调通常约 60 Hz。1440×900 DPR 2、完整模式、1×、本地空白工作区、禁用 Service Worker 缓存。每轮新建独立进程，当前与改前交替执行。原始输出在 test-results/refactor5/'+data.name+'。','',
'时间均为 ms。主表为 designER，各进程从发送键盘命令前至观察到画面卸载的所有正 rAF 间隔合并，分位数使用最近秩。快捷键至挂载用捕获 keydown 到 DOM 观察器的时间，包含持久化。主线程时间是 CDP 的累计任务时间，非 CPU 占用率。GPU 项仅为每轮最后可用的光场双通道异步查询样本，未包含后景。原生首次折射、操作到实显和屏幕丢帧无法直接测量。折射窗口最坏回调单列，不能当作 GPU 时间。不同样本量下最坏值与总计不可作为同等统计置信度比较。','',
'|指标|4.5|上轮 5.0|本次改前|本次改后|改后减改前|','|---|---:|---:|---:|---:|---:|']
for label,line in zip(labels,zip(*columns)):
    change=None if None in line[2:] else line[3]-line[2]
    report.append('|'+label+'|'+'|'.join(map(fmt,[*line,change]))+'|')
report.extend(['','## 逐轮数据','','|组别|端口|轮次|阶段|P50|P95|P99|最坏|>16.7|>33.3|>50|>100|长任务|挂载|任务时间|残留节点|GPU 帧累计|','|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'])
for r in raw:
    vals=r['gaps']
    line=[r['series'],r['port'],r['round'],r['phase'],*[percentile(vals,q) for q in [.5,.95,.99,1]],
          *[sum(v>q for v in vals) for q in [16.7,33.3,50,100]],len(r['longTasks']),percentile(mounts([r]),1),
          r['task_ms'],r['residue'],gpu([r],'frames')]
    report.append('|'+'|'.join(map(fmt,line))+'|')
def collect(r,key):
    t=r.get('timing') or {}
    if key=='intent' and t.get('confirmed') and t.get('intent'):return t['confirmed']-t['intent']
    if key=='mount' and t.get('mounted') and t.get('confirmed'):return t['mounted']-t['confirmed']
    if key=='visible' and t.get('mounted') and t.get('firstSweepTick'):return t['firstSweepTick']-t['mounted']
    if key=='main':return r['task_ms']
    if key=='heap':return r['heap']/1048576
    if key=='peak':return max(r['gaps'])
    if key=='crest':return r['crestMax']
    if key=='counts':return r['over']['33.3']
    return ((r.get('diagnostics') or {}).get('gpu') or {}).get(key)
report+=['','## 本次 designER 完全冷启动分段','','从手动保存入口至确认交付包括异步持久化。确认至 append 同步取时间，DOM 观察器的挂载通知会晚于 append。首个光场回调不代表首个可见像素。初始化、提交和等待项有重叠。','',
        '|项目|样本数|P50|P95|最大|','|---|---:|---:|---:|---:|']
for title,key in [('手动保存至确认','intent'),('确认至 append','mount'),('挂载至首个光场回调','visible'),('上下文和 renderer','contextMs'),
                  ('材质编译','compileMs'),('纹理和目标提交','uploadSubmitMs'),('首帧提交','drawSubmitMs'),
                  ('首次绘制到 fence 完成','fenceMs'),('初始化总计','totalMs'),('抽样 GPU 时间','gpuMs'),
                  ('每轮最坏回调','peak'),('折射窗口最坏回调','crest'),('慢帧数','counts'),('任务时间','main'),('JS 堆 MiB','heap')]:
    vals=[v for r in rows(4518) if (v:=collect(r,key)) is not None]
    report.append('|'+title+'|'+str(len(vals))+'|'+'|'.join(fmt(percentile(vals,q)) for q in [.5,.95,1])+'|')
report+=['','## 各入口冷启动与复播','','除设计器主对照外每个入口仅一轮独立进程，保留波动，不能推出稳定收益。单位 ms。','',
        '|页面|改前冷最坏|改后冷最坏|改前复播最坏|改后复播最坏|改前折射窗口|改后折射窗口|','|---|---:|---:|---:|---:|---:|---:|']
for label,route in [('designER','er'),('translatER','translater'),('noER','noer'),('designQT','ra'),('Projects','projects'),('Report','report')]:
    vals=[percentile(gaps(rows(port,ph,route)),1) for ph in ['cold','repeat'] for port in ports[2:]]
    vals.extend(percentile(metric(rows(port,'cold',route),'crestMax'),1) for port in ports[2:])
    report.append('|'+label+'|'+'|'.join(map(fmt,vals))+'|')
report.extend(['','## 资源增量','','单位为字节，gzip 为独立文件压缩。首页首次打开不实例化 Three。离线安装会预取 Worker。','',
               '|文件|改前|改后|改前 gzip|改后 gzip|','|---|---:|---:|---:|---:|'])
for file in ['shell.js','motion.js','aurora-gpu.js','aurora-worker.js','er.js','device-account.js','next.js']:
    ps=[d/'assets/js'/file for d in dirs[-2:]]
    values=[p.read_bytes() if p.exists() else b'' for p in ps]
    report.append('|'+file+'|'+'|'.join(str(len(v)) for v in values+[gzip.compress(x,9) if x else b'' for x in values])+'|')
report+=['','采样失败或错误行记录为 '+str(failures)+'。页面异常记录数为 '+str(sum(len(r["errors"]) for r in raw))+'。']
Path('docs/5.0/cold-start-benchmark.md').write_bytes(('\n'.join(report)+'\n').encode())
print('\n'.join(report[7:25]))
print('samples',len(raw),'errors',failures)
