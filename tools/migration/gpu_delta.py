"""Compare immutable paired frame logs including every observed interval."""
from collections import defaultdict
from pathlib import Path
from math import ceil
import json
import sys
import hashlib

source=Path("test-results/refactor5")/sys.argv[1]
groups=defaultdict(list)
failures=[]
for path in source.glob("*.jsonl"):
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            r=json.loads(line)
        except ValueError:
            failures.append(path.name)
            continue
        if r.get("error"):
            failures.append(path.name)
        if "gaps" not in r:
            continue
        if r["errors"] or r["residue"]:
            failures.append((path.name,r["round"],r["build"]))
        if path.stem=="warm" and r["phase"]=="repeat":
            r["phase"]="warm-repeat"
        events=[e for e in r["events"] if isinstance(e,list)]
        key=next(e[1] for e in events if e[0]=="save")
        mounted=next(e[2] for e in events if e[:2]==["nk-save-aurora",True])
        r["mount"]=mounted-key
        r["gpu"]=r["diagnostics"]["gpu"] or {}
        r["clock"]=r["timeline"].get("active")
        r["max"]=max(r["gaps"])
        r["pre"]=sum(e[0]=="gap" and not e[4] for e in events)
        r["during"]=sum(e[0]=="gap" and bool(e[4]) for e in events)
        groups[r["phase"],r["route"],r["build"]].append(r)

def percentile(vals,q=0.95):
    v=sorted(n for n in vals if n is not None)
    if v:return v[ceil(q*len(v))-1]

def show(v):
    if v is None:return "—"
    if isinstance(v,float):return f"{v:.2f}"
    return str(v)

def row(*cells):
    print("|"+"|".join(map(show,cells))+"|")

def head(names):
    row(*names.split())
    row(*(["---"]*len(names.split())))

def delta(r,k1,k2):
    t=r["timing"]
    if k1 in t and k2 in t:return t[k2]-t[k1]

def stat(batch):
    g=[x for r in batch for x in r["gaps"]]
    return (len(batch),*[percentile(g,q) for q in [.5,.95,.99,1]],
            sum(x>33.3 for x in g),sum(x>50 for x in g),sum(x>100 for x in g),
            sum(len(r["longTasks"]) for r in batch),
            percentile(r["mount"] for r in batch),percentile((r["crestMax"] for r in batch),1),
            percentile((r["task_ms"] for r in batch),.5),percentile((r["heap"]/1048576 for r in batch),1))
def pairs():
    for phase in ["cold","repeat","warmed","warm-repeat"]:
        for route in ["er","ra","noer","translater","projects","report"]:
            a=groups.get((phase,route,"before"),[])
            b=groups.get((phase,route,"after"),[])
            if not (a or b):continue
            if [r["round"] for r in a]!=[r["round"] for r in b]:failures.append((phase,route))
            yield phase,route,a,b
data=list(pairs())
sample=data[0][2][0]
print("# 冷进程、按键与光场交接对照")
print()
print("本机 Windows，i9-13900H，Chrome",sample["browser"],sample["renderer"],"。1440×900，DPR 2，完整模式，1×。两版各自新建浏览器进程及空配置，关闭服务工作线程，按轮交替先后次序。启动后定位同一可见入口，发送 Ctrl+S，采到画布移除。每进程第二次保存计为复播。预热分组另起独立进程，等预热完成再首次触发。")
print()
print("冻结前版在 4524，当前构建在 4518。原始记录位于",source.as_posix(),"。本轮以同批回调频率为准，上一批约 60 Hz 的结果另见 [历史记录](cold-start-benchmark.md)。系统电源状态未固定。")
print()
print("间隔单位 ms，按组汇总全部正 rAF 间隔，以最近秩报告分位数。慢帧和长任务列为总数。挂载以捕获键盘事件到 MutationObserver 为准，包含实际保存。折射窗口为进入 898–1432 ms 的回调间隔，含跨过窗口的帧。主线程列是 CDP 的 TaskDuration 增量中位数，堆为结束时最大 JS 堆 MiB。不能从这些值推算屏幕实显、原生折射 GPU 耗时、显存总量或 CPU 占用。")
print()
head("阶段 页面 构建 进程 P50 P95 P99 最坏 >33.3 >50 >100 长任务 挂载P95 折射最坏 主线程 堆")
for phase,route,a,b in data:
    for label,batch in [("前",a),("后",b)]:row(phase,route,label,*stat(batch))
print()
print("## 冷启动分段")
print()
print("按键到申请锁、获得锁、完成持久化、业务确认和 DOM 插入分别记时。除时钟前与时钟内的慢帧总数外，以下为各自的 P95，不能相加。时钟前指大间隔结束时尚未看到正数的动画时间。GPU 样本为最后可用的一次着色查询。")
print()
head("页面 构建 时钟前 时钟内 申请前 锁等待 锁内写入 确认至插入 插入至观察 挂载至首个正时钟 挂载至彩光 上下文 编译 GPU样本")
for phase,route,a,b in data:
    if phase!="cold":continue
    for label,batch in [("前",a),("后",b)]:
        row(route,label,sum(r["pre"] for r in batch),sum(r["during"] for r in batch),
            *[percentile(delta(r,x,y) for r in batch) for x,y in [
                ("intent","requested"),("requested","acquired"),("acquired","persisted"),("confirmed","mounted")]],
            percentile(r["mount"]-delta(r,"intent","mounted") for r in batch),
            percentile(r["clock"]-r["timing"]["mounted"] for r in batch if r["clock"] is not None),
            percentile(delta(r,"mounted","firstSweepTick") for r in batch),
            *[percentile(r["gpu"].get(k) for r in batch) for k in ["contextMs","compileMs","gpuMs"]])
print()
print("## 各轮峰值与延迟分布")
print()
print("每个序列保留原始轮次顺序。总间隔列为每轮全部超过 33.3 ms 的间隔之和的中位数，包含浏览器启动重叠，不代表丢帧时间。另列每轮最长间隔结束时的动画时钟，未开始与 0 均写 0。")
print()
head("页面 构建 每轮最坏 每轮慢帧数 最坏结束时钟 总间隔 每轮挂载")
for phase,route,a,b in data:
    if phase!="cold":continue
    for label,batch in [("前",a),("后",b)]:
        def sequence(values):return " / ".join(str(round(x,1)) for x in values)
        def end(r):
            events=[e for e in r["events"] if isinstance(e,list) and e[0]=="gap"]
            return (max(events,key=lambda e:e[2]-e[1])[4] or 0) if events else 0
        row(route,label,sequence(r["max"] for r in batch),sequence(r["over"]["33.3"] for r in batch),
            sequence(end(r) for r in batch),percentile((sum(g for g in r["gaps"] if g>33.3) for r in batch),.5),
            sequence(r["mount"] for r in batch))
print()
print("## 超过 33.3 ms 的间隔落在哪一步")
print()
print("每格为次数和该组最长间隔（ms）。按回调到达时能观察到的最新里程碑归类，跨阶段间隔只计一次，未截短。测试从发送快捷键之前开始，第一列也计入原始总数。窗口边界仍按动画时钟。不能据此把整个间隔归因到结束时所处的阶段。")
print()
head("页面 构建 按键前 按键至观察 挂载后时钟未动 正时钟至898ms 898ms起")
for phase,route,a,b in data:
    if phase!="cold":continue
    for label,batch in [("前",a),("后",b)]:
        splits=[[] for _ in range(5)]
        for r in batch:
            events=[e for e in r["events"] if isinstance(e,list)]
            key=next(e[1] for e in events if e[0]=="save")
            mount=next(e[2] for e in events if e[0]=="nk-save-aurora" and e[1])
            for event in events:
                if event[0]!="gap":continue
                _,start,end,arrival,clock=event
                stage=(0 if arrival<key else 1 if arrival<mount else 2 if not clock
                       else 3 if clock<898 else 4)
                splits[stage].append(end-start)
        assert sum(map(len,splits))==sum(r["over"]["33.3"] for r in batch)
        row(route,label,*(f"{len(part)} / {max(part):.1f}" if part else "0 / —" for part in splits))
print()
print("## 独立进程明细")
print()
head("阶段 页面 轮次 构建 最坏 慢帧 挂载 活动最坏 折射最坏 画布尺寸 提交端 着色帧 移位事件 残留")
for phase,route,a,b in data:
    for r in sorted(a+b,key=lambda r:r["round"]):
        row(phase,route,r["round"],r["build"],r["max"],r["over"]["33.3"],r["mount"],r["activeMax"],
            r["crestMax"],"×".join(map(str,r["size"])),r["gpu"].get("presenter","2d" if r["build"]=="before" else "—"),
            r["gpu"].get("frames"),len(r["shifts"]),r["residue"])
print()
print("## 构建与采样核对")
print()
head("构建 资源 字节 SHA256")
for name,base in [("前",Path.home()/"NKDB-baselines/5.0-eef40a9-20261227/before-gl4"),("后",Path(sys.argv[2]) if len(sys.argv)>2 else Path("next/dist"))]:
    for js in ["workspace","next","aurora-gpu","aurora-worker","motion"]:
        buf=(base/"assets/js"/(js+".js")).read_bytes()
        row(name,js,len(buf),hashlib.sha256(buf).hexdigest())
print()
print("采样或清理异常",failures or "无")
if failures:sys.exit(1)
