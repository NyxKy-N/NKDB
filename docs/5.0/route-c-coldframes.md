# 冷启动光场交接排查

## 问题

2026-12-27，Windows，`refactor/nkdb-5.0`。首次保存可能遇到浏览器启动栅格繁忙和 WebGL 初始化尚未结束。要求保留真实内容折射、分辨率、时钟、所有有效采样、按键与提交机制，不以预播、延迟输入或移动量测窗口改善数字。

## 已有证据

以下是**本次交接优化之前**的实测。输入为 `test-results/refactor5/rc1359paired/*-cold.jsonl` 中各页的 after、cold、accepted 条目。浏览器 159.0.8154.113，1440×900，DPR 2，Playwright 触发。每页 10 个独立 Chrome 进程。按 `timing.firstFieldBackend` 和 `diagnostics.gpu.presenter` 对照。

|页面|首帧由 Three 提交|备用 Worker 提交|前台 Canvas 提交|最终 GPU 帧通过普通 2D 上下文拷贝|
|---|---:|---:|---:|---:|
|designER|9|1|0|1|
|translatER|7|2|1|3|
|noER|0|9|1|10|

designER 最长回调间隔 1326.4 ms，十轮最坏间隔都在前 3 段。Worker 上下文初始化耗时范围 1092–1499 ms。历史独立对照 `test-results/refactor5/gl6-trace.jsonl` 的无保存、无预热 ER 已出现 691.4 ms 回调间隔，其中 661.7 ms 与 GPU 栅格刷新重叠。两批不同环境不能直接相减。时间重叠不能证明是 GPU 初始化造成了整个间隔。

noER 有 6/10 轮首次光场提交距波前时钟首次采样超过 50 ms。此前备用线程返回有效位图时 `presentBitmap(bitmap,false)` 会在前台画布上选择 2D 上下文。浏览器画布一旦选定上下文类型，后续 GL 帧不能切换到直接转移，只能沿用 2D 拷贝。已向主智能体报告。

## 改动和回滚

- `next/device-sync/aurora-pool.js` 的租约通过 current 检查是否仍持有当前画布。关闭、替换、释放及驱动失败后不再允许按这个租约选取转移通道。
- `next/device-sync/aurora.js` 中，仍有有效 GPU 租约且收到真实备用帧时才复用直接位图转移。不支持时继续使用原 2D 逻辑。显式暂停寻帧、阻止 Worker 加载或 WebGL 缺失均保留原回退。若 CPU 已在主线程提交首帧，则保留 2D 路径。GL 已可用时不再重复排队备用绘制。
- 备用线程在响应 ready 前准备等尺寸路径、笔刷和色带，不绘制或传输额外占位帧。法线 PNG 的原始数据及编码规则不变，平台存在原生字节编码方法时直接使用，其他平台沿用原实现。保留三次超时后的可取消空闲任务和同尺寸初始化保护。
- 计时增加 firstFollow、cpuStarted、cpuReady、firstFieldPresenter、firstGpuSubmit。用于区分初始化、首个有效位图和接管。它们不表示实际屏幕呈现时间。没有改变观察器、按键或渲染计时起点。
- 回滚时只撤回上述函数内新增分支和相应断言。不要替换整份文件，避免覆盖前序调度、设备密度和所有权修复。

## 验证状态与下一步

当前为源码阶段。主进程正在采集冻结对照，本次补丁没有混入运行中的构建。补丁后的数字、像素一致性、GPU 恢复、实际节省和设备覆盖尚未实测。按现有本地目录和端口，在主批次结束后集中执行下列命令，保留原日志并为新结果使用独立路径。

```powershell
npm --prefix next run build
npm --prefix next run exam
npm --prefix next test -- aurora-reuse aurora-ownership
python next/test_save_origin.py
python next/test_save_rim.py
python tools/migration/normal_map.py
python tools/migration/live_transfer.py
python tools/migration/test_aurora_gpu.py
```

使用 4518 当前构建和 4524 冻结构建。设备不支持时单列，禁止把无数据当成功。仍需独立核查首次栅格、光场交接与物理呈现。发布不适用，未提交、推送或发布。

## 16:54 补充排查，build8 的 65 轮堆增长

### 问题与待办

原 `test-results/refactor5/route-c-1359/lifetime8.jsonl` 在 25、45、65 轮的 JS 堆为 8,437,192、8,588,776、8,695,264 字节。尽管 DOM 和监听计数稳定，连续增长仍触发原门禁。本次查找增长来自哪些对象类型，未修改产品或原测试标准。

### 当前进度和验证结果

使用 Chrome 159.0.8154.113，1440×900，DPR 2，隔离配置，`tools/migration/route_c_heap.py` 调用原有 `route_c_optics_lifetime.run`。每次切换到 ER、保存、等待真实结束，再回到 Projects。每组等待空闲租约释放并执行原有回收检查。每次原测量完成后额外通过 CDP 在内存中汇总，未写入堆快照原文、对象值、应用字符串或地址。

证据文件 `test-results/refactor5/rc-cold-heap-1646/counts.jsonl` 仅含计数、白名单类名、字节数和测试状态。每个分类的数组分别是节点数和自身字节数。新对照独立于原轮次，仍返回 `RuntimeError`，退出码 1。

|完成轮数|JS 堆字节|V8 code 自身字节|object 节点|closure 节点|Global handles 根边|PerformanceResourceTiming|
|---:|---:|---:|---:|---:|---:|---:|
|5|7,597,972|3,884,296|7,010|13,631|694|39|
|25|8,408,212|4,641,712|7,477|13,631|704|140|
|45|8,563,128|4,785,140|7,477|13,631|701|241|
|65|8,669,536|4,883,652|7,477|13,631|704|250|

四次检查均显示 8 份文档、1245 个 DOM 节点、2356 个监听，`gpuState=DISPOSED`。临时光层、当前租约、动效跟踪、所有者、原生动画和更新数均为零。CanvasRenderingContext2D 数为 4，ImageBitmapRenderingContext 为 1，AbortSignal 为 54，Promise 为 16。当前 Playwright 的 waitForFunctionExpression 在 finally 释放内部轮询句柄，原脚本等待表达式返回布尔值。未见全局句柄或上述应用对象的持续增长。

25→65 轮 JS 堆增量 261,324 字节，V8 code 节点自身字节增加 241,940，数值相当于前者的 92.6%。这两个量在不同采集时点取得，不能直接扣除或推断精确归因。V8 code 也包含编译元数据。结果与运行时持续编译相符，未能证明具体驱动、原生对象或 GPU 显存无泄漏。原连续增长检查仍保留失败。

### 工作现场、恢复、测试与发布命令

沿用主交接 Windows 工作目录和分支。当前仅新增独立诊断脚本与本节。恢复可在干净的测量目录直接运行原命令，既有证据无需清理。选择新的输出路径，确认 4518 指向目标构建。

```powershell
python tools/migration/route_c_optics_lifetime.py test-results/refactor5/heap-followup/lifetime.jsonl --port 4518 --route er
python tools/migration/route_c_heap.py test-results/refactor5/heap-followup/counts.jsonl --port 4518 --route er
```

上面为独立复现命令，实际输出目录见本节。发布命令不适用，未执行。

### 下一步计划

可在相同构建上另做不打开 GPU 光场的路由对照和更长的稳定期采样，独立记录 V8 code、浏览器资源时间条目、原生内存与显存。没有实测证据支持清空全局性能记录、强制关闭预热或改动原门禁。

## 18 时补查首次保存后、GPU 空闲期内的画布持有

旧构建在本机隔离 ER 页面、Chrome 1440 × 900、DPR 2 运行。诊断目录为 `test-results/refactor5/rc-heap-182244`。20 轮真实路由往返和保存中，第 1 到第 20 次采样的 native 类别出现 PerformanceResourceTiming +98、NavigationHistoryEntry +38、PerformanceSoftNavigation +38 及编译结构增量。浏览器记录会随导航增加，不能据此推断应用监听器泄漏。

另一次检查使用 WeakRef 记录首次冷启动的回调、租约对象和光场画布。旧构建 generation=1、warm=false，保存结束且 pool.current 为空，强制 GC 后三个对象仍全部存活。关闭该池再 GC 后三个对象都消失。Worker 的长寿命事件处理器与首次 lease 共用了词法环境，使回调和画布可能被持有到池关闭。将租约创建移到独立的 leaseGPU 函数，保留复用、定时释放与上下文丢失处理。

回归命令为 `python tools/migration/test_aurora_retention.py`，可用 TEST_URL 指向其他本机构建。要求同一个池保持存活、有真实帧提交、回调和租约及画布全部可回收。原有 65 次测试等到池已关闭才采样，不覆盖这段时间。该修复不能说明池关闭后仍有的 JS 堆增长已消失。

本次标准版 4518 实测通过，退出 0。原始输出见 `test-results/refactor5/rc-heap-182244/after.log`，内容为 `{'samePool': True, 'submitted': True, 'retained': [False, False, False]}`。

## 18:37 起的回收门禁复查和两种独立对照

本批沿用 4518 的标准版构建及空白浏览器配置。结果目录为 [rc-retained-1837](../../test-results/refactor5/rc-retained-1837/)。本轮多项测试并发，不使用本组采样评估帧率或耗时。保持原始门禁，不从实测值扣除编译增量。

### 独立导航对照

运行 python tools/migration/route_c_heap_controls.py test-results/refactor5/rc-retained-1837/controls.jsonl --port 4518，退出 0，仅表示数据采集完成和首尾资源相同。第一组在浏览器内拦截导航，只返回两个静态占位元素和就绪检查。第二组使用真实 Projects 和 ER 界面，两个独立浏览器进程都不执行保存，不等待每组 60 秒空闲期。两组在相同的路由切换次数后采集，先通过 CDP 强制 GC，后执行快照分类。快照正文不落盘。此前一次性探针保留在同一目录，以下使用正式对照脚本的 controls.jsonl。

|场景|完成次数|JS 堆 B|V8 code 自身 B|闭包数|PerformanceResourceTiming|
|---|---:|---:|---:|---:|---:|
|静态占位|5|1901352|332124|4720|11|
|静态占位|25|1902144|332324|4720|51|
|静态占位|45|1903400|333476|4720|91|
|静态占位|65|1908128|337780|4720|131|
|真实路由，无保存|5|7890924|3500048|13672|23|
|真实路由，无保存|25|7932776|4201544|13621|65|
|真实路由，无保存|45|8546812|4297044|13673|107|
|真实路由，无保存|65|8650656|4394380|13672|148|

25→65 次静态占位组 JS 堆增加 5984 B，V8 code 节点增加 5456 B。无保存的真实路由组对应增加 717880 B 和 192836 B。可见单纯导航和测试驱动也可能留下递增序列，不能把总增量全部归给保存。真实路由组仍可能采到异步预热，不可将增量视为保存的净贡献，也不能替代下述真实租约回收检查。没有通过清空浏览器历史、性能时间条目、修改 JIT 或减小预热预算来干预结果。

### 原门禁结果

在根目录运行 python tools/migration/route_c_optics_lifetime.py test-results/refactor5/rc-retained-1837/lifetime.jsonl --port 4518 --route er。Chrome 159.0.8154.113，1440×900，DPR 2，full，65 次全部完成，首尾资源摘要 start.json 与 end.json 一致。每次仅挂载一次，GPU 提交计数 83 至 173，无上下文丢失。租约纹理、几何体和程序峰值分别为 2、1、2。每次结束临时层、跟踪任务和原生动画为零。

5、25、45、65 次等待真实空闲释放后，文档、节点和监听数分别固定为 8、1245、2356。GPU 均为 DISPOSED，零活动池，无页面错误。JS 堆分别为 7614128、8425116、8582544、8688396 B。25→65 增加 263280 B，lifetime.jsonl 末尾为 {"stage":"trend","increasing":["heap"],"gpuMemory":null} 及 RuntimeError，退出 1。显存未测。短期租约释放修复未消除此项失败。

本轮没有足够证据定位新的应用对象持有链，未改动产品、原脚本及验收口径。后续可在独占浏览器上跟踪多批次分配和释放的对象链，对照运行时编译代码与常驻数据并另测显存。复跑时换新的结果目录，现有诊断不需回滚，不执行发布。

## Windows GPU 进程的独立复核

在项目根目录执行 python tools/migration/route_c_gpu_memory.py test-results/refactor5/rc-resume-1837/gpu.jsonl --dist test-results/refactor5/check-r9LsWr/dist。使用全新目录或日志名复现。脚本导入原 route_c_optics_lifetime.run，不改变 5 + 20 + 20 + 20、真实空闲释放、GC 或判定条件。通过 CDP 识别此隔离 Chrome 唯一的 GPU 子进程，再用 Windows GPU Process Memory 计数器按进程读取。每组第一轮效果结束及全组真实空闲后各取一次样。测试期间使用同一进程，资源摘要一致。额外计数器查询与性能测试分开。使用 C37 隔离版，最终标准版差异见 [资源比对](../../test-results/refactor5/rc-resume-1837/identity-choice.json)。

[8 次读数与逐轮日志](../../test-results/refactor5/rc-resume-1837/gpu.jsonl) 中 windows 行记录进程的值，单位 B。原脚本 sample.gpuMemory 仍为空，该字段并未取得单个 WebGL 上下文的独立读数。以下为闲置回收后读数，不能用作实时峰值。

|累计次数|专用 GPU 内存|共享 GPU 内存|总提交量|JS 堆|
|---:|---:|---:|---:|---:|
|5|153907200|4923392|160559104|7597640|
|25|142323712|5586944|149639168|8407796|
|45|142270464|5849088|149848064|8576628|
|65|142393344|6111232|150233088|8689456|

原门禁退出 1，JS 堆连续增长 281660 B。专用显存从 25 到 65 次净增 69632 B，中间下降过。进程共享内存每组增加 262144 B，合计 524288 B，总提交量增加 593920 B；两项均连续上升。不能证明它们来自保存效果，不能宣布资源稳定性通过。进程还包含整个浏览器的合成器和缓存。未清理任何系统缓存、关闭硬件加速或更换 JS 堆判定。

### 18:59 独立无保存对照

运行 python tools/migration/route_c_heap_controls.py test-results/refactor5/rc-resume-1837/gpu-control.jsonl --gpu-memory，退出 0 表示采集完整，首尾资源相同。[原始读数](../../test-results/refactor5/rc-resume-1837/gpu-control.jsonl) 中两组均使用独立且组内稳定的 GPU 进程。25、45、65 次静态占位导航共享内存 1417216、1417216、1548288 B。真实页面仅导航、不保存的共享内存依次为 4579328、4841472、5103616 B，同样每 20 次增加 262144 B。无保存对照在页面导航后取样，没有重现主测的空闲等待，可能有工作区预热。只能确认未保存也可观察到这个趋势，不能据此归因或从主测扣除。

## 19:55 候选 5 归档

[10 对 translatER](../../test-results/refactor5/rc-parallel-1901/cold5.log) 每组 10/10，资源稳定。首次挂载 P95 从 102.6 到 94.1 ms，最差间隔从 611.2 到 562.7 ms，慢间隔合计从 11247.4 到 10342.6 ms。复播挂载 P95 从 17.9 到 16.0 ms，最差间隔均 41.8 ms，慢间隔合计从 76.7 到 145.7 ms。回调 P95 四组约 7.1 ms，保留原始小数，未作为实显。首次不达标。后续 D2-lock 修正需要另计。
