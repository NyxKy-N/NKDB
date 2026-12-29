# 路线 C 手动保存与历史写入

## 问题与范围

在同一浏览器的空项目冷启动下，designER 和 translatER 的按键捕获到观察到动画挂载 P95 均接近 100 ms。目标 16.7 ms 包含实际保存。不能提前播成功、跳过跨窗口锁或提早承认历史已写入。

## 变更前观测

2026-12-27，读取 `test-results/refactor5/rc1359paired/er-cold.json` 和 `translater-cold.json` 的 `phases.cold.after.runs[].keyMs`。此处的 after 指本次事务改动之前的 build7，每组 10 个独立启动，按同一轮的时刻相减后再取中位数，单位 ms。不同阶段的中位数不能相加当作总延迟。

|工具|请求锁到进入回调|进入回调到持久化|确认到插入节点|启动 Worker 到 MutationObserver|按键到观察到挂载 P95|
|---|---:|---:|---:|---:|---:|
|designER|53.60|3.40|3.80|17.40|99.40|
|translatER|59.20|3.40|3.85|17.80|99.60|

Web Locks 请求到进入回调包含浏览器调度，不能据此认定锁竞争。未预占锁、额外获取锁或更改锁粒度。此处优化的直接对象是进入回调之后的数据库与历史读写。会减少一次独立只读事务，无法由上述数字推断整体达标。

## 已实施与待办

- 已在 `next/workspace-controller.ts` 的 snapshot 和 `next/project-services.ts` 的 checkpoint、historyTx 中接入 `next/history-transaction.ts`。原路径先以只读事务读取项目数据库，再另开读写事务读取历史并写回。旧路径在两个事务之间存在其他写入改变数据库的可能，未实测发生数据损坏。
- 浏览器本地手动保存用同一个 files 读写事务依次读取当前项目数据库、历史。第二项请求成功时同步编码、复查草稿和执行原校验，保留原始历史字段、去重、保留规则和写回。只有事务完成后才返回，读写失败或取消保留重试路径。自动历史、原生桌面数据库、共享及关联云端的数据库读取与上传顺序不变。不同存储之间仍没有单一跨库事务。
- `next/save-controls.ts` 使用同一时钟，新增 `historyRequested`、`historyRead`、`historyProcessed` 和 `historyCommitted`，仅记录相对时刻。第三项是处理结束，第四项是收到完成事件，不能把前者计作成功。原 `requested`、`acquired`、`persisted` 与 `confirmed` 保留。
- 已新增 `next/spec/history-transaction.test.ts` 及 `tools/migration/test_route_c_checkpoint.py`。前者区分读取、写入请求与最终完成，覆盖校验失败、读取失败、异步撤销和被拦截的错误。后者用隔离浏览器与本机服务检查 Web Locks、实际 IndexedDB、失败撤销、保留重试、去重和重开。

## 验证与恢复

分项记录截至源码完成时。父任务仍在独立采集性能，本分项未并行运行构建、单测或浏览器，改后数字及最终结果以[集中验证记录](route-c-results.md)为准。后续在项目根目录执行以下命令，复用对应版本本机服务。

```powershell
npm --prefix next run build
npm --prefix next run exam
npm --prefix next test -- history-transaction
$env:TEST_URL='http://localhost:4174/'
python tools/migration/test_route_c_checkpoint.py
python next/test_workspaces4.py
python next/test_durable_revisions.py
python next/test_auto_retry.py
python tools/collab/test_shared_import.py
```

工作目录 .，分支 refactor/nkdb-5.0。恢复仅回退本分项引入的保存和事务调用片段，保留已有其他修改，在隔离副本中重建双版并重新核对失败与重试。没有转换历史格式或改动真实项目。没有提交、推送或发布，发布命令不适用。

## 合并后的实测

build8、exam8、unit8、collab8 和 lint8 均通过。checkpoint8 在 Chrome、Firefox、WebKit 逐项核对目录锁、同一事务、失败撤销、去重、重试和重开。rc1359refresh8 为 15/15，shared8 通过。分段见[诊断](route-c-diagnostics.md)，事务本身约 1.60–2.00 ms。请求锁到进入回调仍是冷开按键到挂载的重要间隔，尚未达到 16.7 ms。

## 冷启动输入调度对照

本机第九版服务，Chrome 159.0.8154.113，1440×900，DPR 2，translatER。每个条件独立启动一个无头 Chrome，使用隔离数据。执行 `python -u tools/migration/diagnose_save_queue.py --port 4518` 返回 0。原始输出保存在 `test-results/refactor5/route-c-1359/cold-input-queue.jsonl`。均为从捕获 Ctrl+S 的 S 键事件起算的毫秒数，各一轮，仅用于区分瓶颈，不计入验收或性能分位数。

|条件|user-blocking 任务|零延时计时器|请求目录锁|进入回调|历史提交|真实确认|DOM 插入|观察器|
|---|---:|---:|---:|---:|---:|---:|---:|---:|
|Playwright 键盘|56.4|56.6|1.6|57.9|62.3|62.7|67.9|94.2|
|提前调用锁查询|55.6|55.8|1.1|56.6|60.7|61.1|65.7|88.3|
|捕获按键并阻止所有保存代码|53.7|53.9|无|无|无|无|无|无|
|脚本派发 KeyboardEvent|2.3|2.4|1.7|3.8|8.8|9.7|16.2|42.7|

查询于按键前 713.6 ms 完成。完全阻止保存后两个通用任务仍然等了超过 53 ms 才执行。提前查询未消除等待，故没有在产品内增加查询，也没有预占目录锁或跳过持久化。这里能确认等待并不依赖保存操作，尚不能据此锁定浏览器内部成因。脚本派发与浏览器键盘输入差异很大，不可替代正式快捷键验收。真实确认至观察器还包含挂载和同一任务内的后续计算，应独立复核。此次只有诊断脚本与文档，无数据库迁移、用户数据变更或发布操作。恢复时可直接停用诊断脚本。

## 空白页、阻止保存和真实保存的跨队列复核

在项目根目录执行 `python -u tools/migration/diagnose_save_dispatch.py` 和同命令附加 `--headed`，退出均为 0。原始输出见 [无头](../../test-results/refactor5/input-1837/dispatch.log) 与 [可见窗口](../../test-results/refactor5/input-1837/dispatch-headed.log)。Chrome 159.0.8154.113，1440×900 DPR 2，服务 4518。每个条件一个全新隔离进程，浏览器 Playwright Control+s，检查 isTrusted。空白页由本地夹具返回，未加载产品。阻止保存组在 translatER 的捕获阶段阻止业务逻辑。保存组保留原业务按键和真实提交。每组都在同一按键触发独立探针库写入、独立命名锁、任务、消息和帧请求。探针增加工作量，仅用于诊断，不能并入正式采样。

|条件|S 释放|user-blocking|独立锁回调|独立 IDB 完成|业务锁回调|历史事务耗时|业务确认|DOM 插入|
|---|---:|---:|---:|---:|---:|---:|---:|---:|
|无头空白|2.1|53.4|54.2|54.3|无|无|无|无|
|无头阻止保存|1.8|53.8|54.2|54.4|无|无|无|无|
|无头保存|2.5|55.2|55.7|55.9|56.6|1.4|59.4|62.6|
|可见空白|2.3|48.8|49.6|49.4|无|无|无|无|
|可见阻止保存|1.8|53.3|54.0|54.2|无|无|无|无|
|可见保存|2.9|72.0|72.7|73.0|73.7|2.0|77.8|82.9|

单位 ms。除历史事务耗时外均从按键捕获起算。MessageChannel、Worker 消息和零延时计时器也在相近时间回调。即使空白页没有产品代码，独立锁和 IDB 回调也晚于 16.7 ms。回调时间包含排队，不代表磁盘耗时，也未证明浏览器内部成因。此处 DOM 插入早于正式观察器指标，已有两个保存诊断超过硬目标。保留目录锁、冲突检查、IDB 完成和真实确认顺序，不改产品或正式采样。后续可在另一台同版本 Chrome 和不同 GPU 上原样复核。回退此轮诊断仅需停用独立脚本，不涉及数据库迁移。

## 18:58 最终标准版 translatER 独立配对

用 [本地入口](../../test-results/refactor5/rc-resume-1837/cold_check.py) 调用 route_c_bench.batch，冻结 4524、最终版 4518。新建空目录后独立串行测 Chrome 159，1440×900 DPR 2，原按键捕获至 MutationObserver 的时间线。前后各 10 个进程，首次、重复各 10 对完成，资源摘要不变。[汇总](../../test-results/refactor5/rc-resume-1837/cold-final/translater-cold.json) 和 [逐轮数据](../../test-results/refactor5/rc-resume-1837/cold-final/translater-cold.jsonl) 保留失败判定，脚本退出 1。单位 ms。

|状态|挂载 P95|回调间隔 P50 / P95 / P99|最坏间隔|超过 33.3 / 50 / 100 次数|慢间隔合计|
|---|---:|---|---:|---|---:|
|冻结首次|103.1|6.9 / 7.1 / 125|541.8|50 / 43 / 38|10027.1|
|最终首次|85.0|6.9 / 7.1 / 132|687.5|40 / 34 / 30|10270.8|
|冻结复播|14.8|6.9 / 7.0 / 7.1|20.8|0 / 0 / 0|0|
|最终复播|13.8|6.9 / 7.0 / 7.1|34.6|1 / 0 / 0|34.6|

首次挂载 P95 减少 18.1 ms（17.6%），各对差值中位数 −12.75 ms，范围 −23.4 到 −1.1 ms，仍超出上限 68.3 ms。复播 P95 减少 1.0 ms（6.8%），各对差值中位数 +0.3 ms，范围 −6.0 到 +2.7 ms。首次最坏间隔增加 145.7 ms，复播最坏间隔增加 13.8 ms。四组长任务、布局偏移均为零。回调间隔不能作为物理显示时刻。本次是失败场景复核，未将它外推成六页全量复测。

## 19:43 保存响应排查

[先前 85 ms 样本分解](../../test-results/refactor5/rc-parallel-1901/1/pre-p1-stages.json) 最慢轮从请求锁到进入锁约 53.8 ms。未提前显示成功或绕过持久化。去掉重复控件属性写入，几何读前置。勾选延后到微任务曾使首次观察器缺少 animejs，恢复同步挂载后 [真实 GPU 断言](../../test-results/refactor5/rc-parallel-1901/2/final/test_aurora_gpu.log) 通过。性能单列。
