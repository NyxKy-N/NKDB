# 路线 C 并行验收表

2026-12-27 19:05 起，Windows、PowerShell、Chrome 159，refactor/nkdb-5.0，eef40a9 加未提交工作树。前置快照 ~/NKDB-baselines/route-c-20261227-190523。以 [前置清单](../../test-results/refactor5/rc-parallel-1901/before.json) 和同目录后续清单为逐文件版本依据。冻结样本沿用 route-c-interactions.csv 对应的 16 个合成文件。仅在独立测试数据上执行，不更改首页基线、容差和真实数据。以下为修复前登记，末尾追加修后证据和剩余边界。

|编号|优先级及组|触发和预期|登记时状态与原始证据|恢复边界|
|---|---|---|---|---|
|D1|P0 候选 5、8|历史失败后再次写失败，其余键仍应恢复，保留新值及恢复记录|未测，逆序循环中单次异常可退出|控制器、历史及恢复|
|D2|P0 候选 5、1|在提交中修改名字和模型，原请求不可确认新输入|未测，待确认名字与已写目录可能分叉|控制器和按钮|
|D3|P0 候选 5、6|保存前后编辑或失败必须禁止更新|未测，原逻辑仅局部复核|更新入口与保存契约同时恢复|
|D4|P0 候选 5、1|失败后重开应看见对应项目待上传状态|未测，原按钮依赖临时 phase|同步元数据与展示端|
|D5|P0 候选 5、8、主线程|跨窗口在确认、落盘中修改，保留对方值与本地恢复入口|未测，另查工作区移动时等待锁和 flush|工作区、项目管理及历史|
|U1|P0 候选 6|A 更新，B 保留旧资源，禁止混用模块|未测，旧 SW 无条件激活并清除旧缓存|SW、stage、更新入口一起回退|
|N1|P0 3|错误版本不回执，排队中撤销不落盘|失败，3/before.log 两项 false|接收和存储两端|
|P1|P1 1|真实确认及挂载 ≤16.7 ms|失败，前版 translatER 首次 P95 85 ms|保存控件|
|V1|P1 2|倒退不显示迟到帧，恢复后不闪黑，视觉严格一致|部分完成，前版 29 组严格失败|光场、呈现路径|
|M1|P1 4|无代际位图、异常回调和池释放，长期内存不增长|失败，4/before.log 误交 1，旧进程共享内存每组增加 256 KiB|Worker 和池|
|E1|P1 7|同名列不重绑、关系标识不碰撞|未测，旧控制器按名回退、拼接 ID|两个编辑器及新模块|
|H1|P1 8|移动端拒绝、平板折叠例外、延迟提示|部分完成，需核对机型及提示|手机入口、策略与壳|

## 19:23 中断后核对

证据根目录 [rc-parallel-1901](../../test-results/refactor5/rc-parallel-1901/)。首轮标准和 Exam 构建、lint、196 项单测退出 0。后续源码变动以新轮为准。P0 仍在复测，未签收。

- 5/before.log 到 5/post-save_integrity.log 与 5/post-exam_save_integrity.log 覆盖 D1 回滚二次异常、D2 提交中改名、D3 保存后新编辑。双版通过。D4 首轮 smart 412 应有三次 PUT 却仅观察到两次，见 5/post-save_conflict.log。修复前不得据同步文字判成功。
- D5 首轮 8/recovery8.log 标准重启超时，8/recovery8b.log 双版 4/4。H1 首轮 8/phone8.log iPad 超时，8/phone8b.log 双版 20/20。原 12 秒限时未变，失败原因未确定。owner、ownerExam 和 move 三项通过。后续 moveBefore2.log 在重复项目 ID、等待目标写入时恢复同步两个用例中均未拒绝，202 过、2 失败。
- U1 第一轮 coherence、offline 和 scopes 退出 0。6/nested-before.log 更深层级的旧 Worker 子请求收到新版，两次读取为 1 和 2。另有中断部署时连接中止 WinError 10053，保留原始输出。
- N1 的错版和撤销写入见 3/before.log 与 3/receipts.log，后者 11 项通过。M1 见 4/summary.md。V1 新反例见 2/pause-before-projects.log。2/cross-check.json 的同版重现不能消除之前的严格失败。

## 19:35 第三轮及 Worker 修正

所有文件相对本轮证据根。按 candidate3.json 和 candidate5.json 区分双版产物。后者新增 Worker 解码处理，不能把前者图形测试当成终版视觉。原始日志保留独立失败。

|条目|具体结果|原始证据与局限|
|---|---|---|
|D1–D3|两版故障注入通过，恢复原件和副本、重试、旧令牌和追加编辑均检查|5/second-integrity.log、5/exam-integrity.log、5/second-room.log，8/recovere.log 四个完整重启通过|
|D4–D5|双版各六个上传及授权情形通过，移动保护单测和三浏览器取消通过|5/before-disconnect2.log 原绑定及标志均消失，5/second-conflict.log、5/exam-conflict.log 修复。closeBefore2.log、vetoBefore3.log 取消退出原失败。首个 vetoBefore 测试误等待弹窗已停止。workspaces3.log 修后通过，真实窗口隐藏和销毁仍需原生验证|
|U1|双版旧页面、嵌套及并发 Worker、已删除路径、配额和部署中断通过|6/retired-before.log 原 404、retired-after.log、suite3.log、legacy3.log。已测试私服脚本变换，不代表实际容器启动|
|N1|15 项真实事务与浏览器四跳及三引擎网络恢复通过|3/summary.md，B 新进程，浏览器 ACK 14.14、10.76、1.14、1.00 秒|
|E1|旧名外键和双向索引修复，重复扫描移除，编辑器 6/6 通过|7/rename-before.log 四条均保留旧名，7/check3.log 双视图修后仅失效 ID 保留旧名。edgeModel.log 四编辑器及 6 种 DDL 通过|
|H1|四引擎双版 104/104 通过，手机登录和离线回归通过|8/firefoxc.log 和 webkitc.log 的 Linux 模式误放行，8/touch.log 显示触点 0 但粗指针有效，修后 8/*d.log。仅触发提示查询，不直接判为手机|
|V1、M1|原勾选注册晚于观察器已修，真实 Chrome 的 messageerror 属性注册失效，改为事件订阅。连线、计算和 JSON 增加回退及清理测试|2/repeat、2/messageerror.log。unit4.log 三个旧替身无事件能力，补接口保留断言，unit5.log 共 223/223。edge5.log 连线通过。长期性单列|

三轮短测 functional3.log、focus3.log 12/12，包含动效、中途打断、共享菜单、原生回退、玻璃布局、路由、保存、冲突及恢复。shared3.log、toolbar3.log 通过。type5.log 为 npm 参数传递错误 TS6054，改用正式双版构建内的 tsc --noEmit，build5、exam5、lint5、diff5 均退出 0。构建保留依赖包 use client 指令提示。

### 19:43 独占结果

home5 九尺寸全零差异。volume5 手机和桌面同版缓存体积相同，见 [平台复查](route-c-platform.md)。flash5 与 flashDpr5 共 3270 个采集帧，16 组通过。[严格视觉](route-c-visual-review.md) 272 组有 14 组失败，V1 未过。第 3 组 AVD 编译与单测通过，默认 NAT 首跳失败，N1 未取得本轮真机和模拟器的完整链路证据。

## 19:55 最新构建与补充反例

- 候选 5 的 gpu.jsonl 保留 65 轮，25/45/65 次空闲堆 8435756、8606972、8701528 B，GPU 共享 5308416、5701632、5980160 B，连续增长。节点 1245 和监听器 2359 不变。冷启见 cold5.log，10 对 translatER 的首次与复播挂载 P95 为 94.1、16.0 ms。首测失败。serial5 仅为串行调度器，汇总退出 0 不能覆盖 visual5、gpu5、cold5 三项各自的退出 1。
- D2-lock。lockBefore.log 中 original、dirty、firstVersion 均 false。此前进入目录锁回调才取本次编辑。现于调用保存时绑定工作区、授权、暂存内容、名称和修改代次，获取锁后再次验证。其他窗口已更改的基准仍拒绝覆盖。标准版 rc1901commit/test_save_integrity.log 与 lockExam6.log 验证第一次版本只含最初名称和草稿，后续输入保持未保存，第二次保存后重开为新数据。
- candidate6.json 是本轮当前冻结清单。较 5 版，两版 shell、workspace、version、sw 产物变化。build6、exam6、unit6 223/223、lint6、diff6、focus6 7/7、checks6 双版更新与预览通过。privacy6 源码扫描 1022，排除 10，双版各 115、95 项，均无匹配。新测量按 serial6.log 及各子进程独立输出登记。

### 20:08 候选 6 独占测量

- V1。16 组播放 3279 帧闪黑检查均通过。严格 272 组中 22 组失败，详见 [像素记录](route-c-visual-review.md)。
- M1。[gpu6.jsonl](../../test-results/refactor5/rc-parallel-1901/gpu6.jsonl) 共 65 轮，首尾资源相同，25/45/65 空闲堆 8443444、8589356、8727180 B，GPU 共享 5701632、6373376、6504448 B。节点 1245、事件监听器 2359 均不变，堆和共享内存仍严格递增，退出 1。无权以已销毁 Worker 或显存专用部分波动豁免。
- P1。20:07:47 开始完整 bench6，待逐项核对样本，不把进程完成当成指标通过。

### 20:54 六页原始结果

[候选 6 性能表](route-c-parallel-performance.csv)，[解释与分母](route-c-final-measurements.md)。候选 360/360，冻结 328/360，预热三组缺失，bench6 退出 1。36 个阶段的候选挂载 P95 均未达到 16.7 ms。新发现保存阶段出现 588 条布局偏移事件，需用具体节点和锁等待条件复核。原始数据完整保留。模型交互于 20:53:23 在同一冻结产物上启动。

## 22:16 中断后核对

[模型交互记录](../../test-results/refactor5/rc-parallel-1901/actions6.jsonl) 共 59 条完整结果，59 通过，261 项未完成。未找到运行中的 route_c_actions.py，也没有完成退出码。不得计作全套通过。当前双版目录与候选 6 清单已有差异，不能直接续接或合并统计。保留原始记录。仅当核对 candidate6.json、样本顺序和输入完全一致后，在项目根执行 python tools/migration/route_c_actions.py test-results/refactor5/rc-parallel-1901/actions6-rest.jsonl --resume-from test-results/refactor5/rc-parallel-1901/actions6.jsonl。未执行续跑。

已改数据回滚、排队保存、跨窗口授权、更新与离线资源、同步块修复、Worker、编辑器引用及手机识别。候选 6 双版构建、223 单测、7 项保存回归及预览通过。3279 播放帧未见闪黑。严格像素 22/272 失败，65 轮堆和 GPU 共享内存持续增长，六页 36 个阶段挂载 P95 全部超标，冻结组缺 32 个样本。Android 模拟器默认首跳超时。详情见 [验收表](../5.0/route-c-parallel-acceptance.md)。

另有 588 条布局偏移，未确定全部来源。next/save-controls.ts、next/project-feedback.css 和 tools/migration/test_save_status_layout.py 有候选 6 之后的改动，当前产物是否包含这些改动尚未核实。先在原产物上验证偏移节点，再隔离构建并检查三语、等待锁、全动效和首页。已记录的预览通过结果只代表当时的候选 6。未新增待批准删除项，A1–A5 与 B1–B6 边界不变。未提交、推送、发布。
