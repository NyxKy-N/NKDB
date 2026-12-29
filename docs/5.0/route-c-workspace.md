# 路线 C 工作区组件与确认边界

2026-12-27。对应主交接 [NKDB 5.0](../handoffs/2026-12-27-nkdb-50-refactor.md)。本页是工作区分项的实施记录，验证结果以集中回归为准。

## 问题与约束

应用先装载工作区控制器，再由路由按需载入 next.js。首页、离线错误页和房间邀请有机会在 React 就绪前收到快捷键或显示表单。项目详情、命令结果及抽屉按钮的控制器存在手工重建节点和事件的旧实现。新发现的静态风险已向主任务反馈，后续替换按用户最新指令直接执行。

## 待办与当前进度

|入口|原行为与替换范围|现状和待核实项|
|---|---|---|
|project-page.ts 的 migrationPreview|手工建表单，用 DOM 回读报告内容|React 复用同一警告列表、SQL 和逆向预览。确认前不导出。Exam 继续排除，未执行用户 DDL|
|workspace.ts 的 ProjectActions|项目中心运行时挪动导入和安装按钮，追加三项导出|React 按 600px 匹配结果创建单份入口。移动焦点先于断点切换，保留原 data-do 分发，待核对 527 意语布局|
|projects.ts 的 CardEdit 与 project-page.ts 的 rename|替换 React 所有的标题内容，失焦可覆盖迟到的修改|受控的编辑会话保留原生输入光标，Enter、Escape、失焦和组字有单次结束边界。卡片与命令面板共用 rename-revision.ts|
|panel-controller.ts 的 buildQuickBar 与 PanelToggle|运行时创建侧栏按钮和快捷操作，改变文字及展开状态|React 管控按钮，更新前检查状态、语言和标签。保留画布、真实计数节点、分栏拖动和抽屉手势控制器|
|command-palette.ts 的 commands|字符串生成搜索框、每次搜索重建结果|共享 React 挂载搜索框与最多 60 行结果，匹配和排名算法保留。路由离开关闭，关闭时取消高亮并卸载。焦点、右键子命令、输入法、组合键待验收|
|workspace-controller.ts 的 ask、retryNative|表单及磁盘重试按键由脚本创建|共享 React 管理按键。路由切换取消普通输入。原生磁盘失败仍要求重试成功，并保留前后两份副本的导出|
|save-controls.ts 的 question、paintButton、saveControls|离开按键、反馈 SVG、保存观察器与窗口事件|采用共享 React 渲染按钮内容，保存宿主和按键拦截保持稳定。重新挂载或非往返缓存卸载释放上一个控制器、计时器和观察器，存储事务独立完成|
|workspace-runtime.ts|首屏与延迟工作区分包|仅使用类型导入和已经加载的 nkUI。没有引入第二个运行时。可在 React 缺失时操作的命令、保存和恢复入口保留原生兜底|

## 生产风险与处置

- 高风险。未连接的私人服务器表单曾将输入令牌随地址存入会话草稿。connection-draft.ts 限制字段，拒存含用户信息、查询、片段的端点。项目页打开时处理旧的未提交草稿，离开时终止请求并清空输入。既有 uid 或已连接记录继续由 recovery.ts 管理，用户明确授权的临时连接仍可能将凭据保存在当前标签页。未打开的旧草稿及不可写存储未做批量清理。未连接生产服务。
- 高风险。异步重命名和多窗口修改可能让本地待提交名称错误继承别人的新基线。现将调用者看到的名称和首次本地修改对应的已存名称分别比对。被删除、被改名或已移出的项目拒绝提交。原有锁、失败恢复、项目文件格式未变。
- 可用性风险。多次安装保存快捷键会造成同一按键触发多次。失效回调还可能把旧的结果反馈给下一次挂载。现在每次安装取得独立的 AbortSignal，同一工作区内只保留一个有效监听范围。真实页面退出与浏览器往返缓存分开处理。
- 兼容性风险。保留原生离线兜底、表单控件、输入捕获和尺寸手势。未把这部分计为已全部迁移。未实测主题、语种、输入设备以及不同平台表现。

## 工作现场与关键入口

.，分支 refactor/nkdb-5.0，主任务记录的基线 eef40a9。本批直接修改当前未提交工作树，未执行 Git 写操作。页面入口为 #/tools/projects、#/tools/ra 和其余工具的 Ctrl+S、Ctrl+K。保存观察器属于工作区壳，项目根和工具根仍由各自的宿主管理。

## 验证状态与原始结果

仅静态阅读和脚本编写。未执行类型检查、构建、单测、预览、截图及性能采样，暂无本批测试输出。新增 spec/connection-draft.test.ts、spec/rename-revision.test.ts、spec/workspace-runtime.test.ts 和 test_workspace_ownership.py。浏览器测试限定回环地址、空配置、禁用 Service Worker 和测试输入。未覆盖真实账户、在线私人服务器及磁盘写失败实机。

## 下一步计划与恢复、测试、发布

1. 在主任务所有实现就绪后，使用独立输出目录运行双版构建和整套集中验证。标准版与 Exam 均需检查导出能力、窄屏、Ctrl+K 返回焦点、离开确认、保存时序与失败状态。
2. 从仓库根执行以下命令。命令尚未运行，须先按主交接启动两套正确的本地服务。
3. 如需回滚，先核对主任务冻结副本和之后的用户改动。按依赖组比对，恢复项目卡片、菜单、命令和保存宿主的相应变更。不要覆盖原有未提交内容或清空已经授权的凭据记录。

~~~powershell
Set-Location .
git status --short
npm --prefix next run build
npm --prefix next run exam
npm --prefix next run test
$env:TEST_URL = 'http://localhost:4174/'
$env:EXAM_URL = 'http://localhost:4519/'
python next/test_workspace_ownership.py
python next/test_command_removal.py
python next/test_sidebar_toggle.py
python next/test_workspaces4.py
python next/test_save_conflict.py
python next/test_space_private.py
python tools/studio/test_home.py
git diff --check
~~~

发布命令不适用。未获提交、推送或发布授权。

## 16 组模型的交互采样

集中验收时从项目根目录执行以下命令，两个地址分别指向本轮标准与 Exam 的隔离构建。输出路径必须未使用。不要和构建、其他回归、冷启动跑分及录屏同时运行。

~~~powershell
python tools/migration/route_c_actions.py test-results/route-c-interactions.jsonl --standard http://localhost:4174/ --exam http://localhost:4519/
~~~

原始 route_c_cases.py 保留。新脚本在首轮对每个模型及版别先调用原始断言，随后按清单默认 10 轮，在无持久配置的独立上下文交替执行 320 个样本。标准与 Exam 均需核对实际版别。三种图形工具按清单位移和步数拖动可见对象，核对模型变化，点击缩放按钮和自动布局。translatER 执行表名输入和表格视图切换，图形操作单列不适用。标准版打开检查器或执行表检查，Exam 要求检查入口缺席。下载只处理隔离样例的 JSON 或表文本。保存监听真实确认，返回比较模型。失败阶段、异常类型和样本均保留，失败返回非零。

浏览器正式版 Chrome、1440×900、DPR 2、完整模式。保存逐帧 rAF 时间戳、回调到达、各阶段 P95、最坏间隔、超过 33.3 ms 的间隔、长任务、输入及确认时间。交互耗时含 Playwright 调度，跨阶段回调不能相加。本脚本使用按钮原生缩放步长，不等同于指定绝对倍率回放。它不提供物理呈现证据、30 分钟连续编辑、跨进程冷启动或 GPU 显存证明。

### 双版交互冒烟

集中测试时允许与其他回归并行，仅判断功能。标准版使用 localhost 4518，Exam 使用 localhost 4519。原始输出保留在 `test-results/refactor5/actions-20261227-140806/`。复跑可加 `--rounds 1`，仅重跑指定样例时可重复传入 `--case noer-small.json.gz` 等文件名。禁用无头环境无法确认的系统文件选择器，改走真实 Blob 下载，只覆盖浏览器下载路径。

前两次调试在 ER 小图导出阶段停止，后续已补上二级菜单展开及无头下载入口。第三次发现 translatER 保存时表名会转大写，脚本现逐表核对规范化名称。noER 小图独立拖动后，集合 d1 从 (420, 0) 移至 (700, 160)，已补上命中位置跨帧稳定判断。第四次重跑中 noER 的异步等待取值异常，改为在页面内部等待稳定，第五次双版小图通过。均未改动产品代码。

Chrome 159.0.8154.113 下，按样例及版别取每项最后一次记录，`three.jsonl`、`four.jsonl`、`five.jsonl` 共覆盖 32 项，31 通过。原始三份结果分别为 22/32、6/8、3/4，均以非零退出。标准版 translatER 密集样例的 128 张表和 768 条外键已完成打开、表名编辑与视图切换，执行校验后持续无响应。确认进程树属于此次隔离浏览器后，单独终止了无响应的渲染子进程。失败记录停在 `validate`，该项后续导出、保存及返回未执行。Exam 同一数据通过，未出现校验入口。

诊断发现 `next/reference-model.ts` 的 `detectFkCycles` 对每个起点穷举最长 32 个节点的简单路径，密集图的搜索量可能随分支数指数增长。由于渲染进程失去响应，旧脚本清理阶段的帧数据读取也会挂起，现增加阶段日志、限时读回并保留原始失败。并行冒烟数据不能用于对比性能，尚无十轮正式测量。

旧构建的 `six.jsonl` 再次记录 noER 小图双版通过，标准版 translatER 密集样例在 `validate` 超时，`failure` 和 `traceFailure` 均为 `TimeoutError`。收集失败证据后结束本次队列，避免跨构建混用结果。

### 修复后的串行复查

重建后核对 localhost 4518 和 4519 返回的首页，分别与 `next/dist/index.html`、`next/dist-exam/index.html` 字节一致，SHA-256 前 16 位分别为 `53b19554e5c7bc11`、`e323e99273daf1d2`。使用同一目录保存 `fixed-dense.jsonl` 和 `fixed-all.jsonl`，前者只传入 `--rounds 1 --case translater-dense.json.gz`，后者传入 `--rounds 1`。密集样例专项 2/2 通过，退出码 0，标准版已完成校验，双版实际完成下载、保存和返回后的模型一致性检查。

## 交互补测

同目录 fixed-all.jsonl 留存 31 个成功行。最后一项在保存阶段遇到会话中断，原始证据原样保留。用 `python tools/migration/route_c_actions.py test-results/refactor5/route-c-1359/dense6.jsonl --rounds 1 --case ra-dense.json.gz` 在下一迭代重跑两版，均返回 complete True。完整功能覆盖与统计边界见[验证记录](route-c-results.md)。

## 19:39 保存、关闭与协作

[第 5 组](../../test-results/refactor5/rc-parallel-1901/5/summary.md) 记录回滚、保存期间修改、更新令牌、跨窗口换绑和上传重试。移动请求绑定确认计划、项目归属、同步连接、工作区和目录。离开问答在丢弃前等待设备确认，取消保留编辑。已丢弃但原生销毁失败或隐藏时重新载入持久化视图。三浏览器工作区和关闭模拟单测通过，实际原生进程销毁仍需验证。
