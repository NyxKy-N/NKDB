
# 路线 C 集中验证记录

本轮开始于 2026-12-27。基准是 eef40a9 加本地 224 项状态，含既有 10 项缺文件。改前现场保存在 `~/NKDB-baselines/route-c-20261227-122216`，旧版对照为相邻的 `5.0-eef40a9-20261227/reference`。日志根目录为 `test-results/refactor5`，下文短文件名指其中的 `route-c-1359`。原始日志保留在本地。文中浏览器测试都使用隔离数据。没有发布、远程验证或访问生产账户。

## 验证与修复顺序

|分组|实际结果与证据|
|---|---|
|构建、单测|首轮 TypeScript 报 ra-controller 重复 mountRoot，消除重复引入。标准 build2、Exam exam1 通过。Node 缺全局 WS 造成同步 3 项夹具失败，补齐绑定后 unit2 为 105/105，新增手机判定后 unit3 为 21 文件 109/109。28 份独立 Node 检查见 nodecases.log，六种引擎另计。依赖的 use client 提示保留。|
|凭据与账户|privacy2.log 从 964 个源文件及 115、95 个双版产物匹配，两条本机敏感值未发现副本。10 项既有缺文件仅记录，未擅自恢复。源码严格扫描退出 1，唯一命中文件为 next/test_track5_storage.mjs 第 526、533 行相同公开签名示例标识，双版零命中。未输出值或关闭告警。历史及排除项见[风险清单](route-c-production-review.md)。设备服务本地授权夹具验证一次性码、取消、身份、关联、撤销、删除、登出等，不代表第三方真实登录。|
|手机|phoneauth.log 模拟器 UA 同时报 Mobile 与 Desktop，错误进入 designQT。调整 phone-policy.ts 判定顺序，保留明确的平板、折叠形态和型号例外。build3、exam2、phone2、phoneauth2 通过，覆盖未改写浏览器提示的登录、刷新、四区禁入和退出。设备自报无法保证识别隐去型号的折叠屏或伪装 UA，服务端权限独立校验。|
|共享导入|shared1.log 协作冲突提示被提前拦截，er-surface.ts 将已连接且目标仍有效的共享提交交还房间版本检查。shared2.log 原测试通过，含取消、过期确认、磁盘失败、访客、同链接、撤销重做、实时修改、隐私和占位释放。|
|初轮入口和交互|rc1359first 8/8，rc1359focus 10/10，包括 527 宽意大利语、四编辑器、路由、动效打断、下拉、玻璃、草稿、并发保存。cases1、cases2 两版共 64 个打开及返回检查。scopes1 不同作用域更新中断和离线编辑器通过，clean1 Exam 通过。首页 360–3840 九种尺寸首屏差异均为 0。|
|设备同步|浏览器回环 browserflow.log 四跳及重启通过。Android 默认 AVD 直连首跳 78 秒仍失败，信令正常，ICE 未连通。仅测试浏览器开启模拟媒体并给予本机临时权限，host 对照四跳分别 22.71、17.90、17.87、11.39 秒。验证进程重启及版本、回执、四工具、SQLite、置顶历史和去重，未向生产加入媒体权限。详见[设备记录](route-c-android.md)。|
|追加发现|rc1359others/test_cardinality_viewport.log 选择关系触发 React #62，inspect-er.ts 将旧字符串改为等价宽度和 flex 对象。Docker 静态检查仍从旧分包查找 davList，需核对新分包及密码隔离。|

## 证据边界

测试中发现的问题按首次结果、改动和同条件重测分别记载。主套件并行耗时仅反映当前回归负载，不作性能结论。指标应单独采集。无数据不作零处理。具体审查事项、替换和回滚见[实施表](route-c-implementation.md)、[替换表](route-c-replacement-scope.md)和[生产风险](route-c-production-review.md)。

## 14:53 迭代结果

- 第一批 rc1359others 为 127/132，原始失败保留。rc1359risk5 五项复核全部通过，其中 600 实体关系面板和三语测试均通过。rc1359retry6 中玻璃、报告导出与反馈、首页工作区衔接、缩放结束、冷保存及玻璃性能通过。5000 节点首个缩放反馈两次超出 100 ms，实测 100.3、106.4 ms。项目页预热失败见下文。
- 新增外键环校验发现密集图枚举卡死。既保留小图完整诊断，也限制分支组合的工作量。超预算后按强连通分量给出真实的示例路径，单独检测必填子图，保留自引用。见[风险记录](route-c-production-review.md)。unit4 为 127/127，含 15 条网络诊断和 3 条外键图测试，trcheck 六方言通过。build4 和 exam4 因样式对象类型报 TS2322，修正下拉框 props 后 build5、exam5、lint5 通过。
- 实际交互在 actions-20261227-140806/fixed-all.jsonl 留下 31 项通过。第 32 项 RA 密集 Exam 在 save 阶段会话中断，单独补跑 dense6.jsonl 两版均完成。按样本和版别去重后覆盖 32/32 种组合。跨 build5 和 build6 的功能覆盖不作为一次完整性能采集，也未达到每种十轮。旧挂起与超时原始日志保留。
- controls.csv 和 controls.log 记录两版命令。标准版与 4.5 分别同为 20、16、24、61 项，Exam 同为 19、12、16、40 项，动态 export-svg 仍由 noER 控制器提供。工作区按钮打断和动效生命周期通过。平台详情见[平台复查](route-c-platform-checks.md)。Windows 标准及 Exam 在 build5、exam5 上完成独立进程恢复、撤销与重做。后续预热调度变化没有按桌面重新打包。
- statics.log 与 shots/ 对照冻结版以及当前版。30 组中 27 组完全相同，projects 320 和 390 宽分别变化 767、768 个像素，translatER 1920 宽变化 1 个像素。portal.log 与 portal45.log 两份严格对照均在 527 宽失败，旧 File 为 12px 内边距而同排按钮为 8px，旧 erReport 行高 18.9px。修复后统一为同行 8px、18.2px。保留旧失败并独立验证 toolbar6.log 和 toolbar/metrics.json。390×844 EN、527×1224 IT、1440×900 EN 的可见按钮、排版、热区、溢出、复用和返回均通过。home5.log 为九种受保护首页首屏零差异。未改首页基准或容差。
- light.log 和 dark.log 分别在 ER 187.5 ms、375 ms 有单通道差 1 的像素，旧版与自身的 self5.log 在 375、843.75 ms 也有类似现象。两版各时点原图和差图分别见 light、dark、self 目录。不能由冻结版波动推断新版无问题。两组 2050 ms 复原均完全一致。transfer6 实际 1833×1146 画布 1996100 个有内容的像素，传输差异 0，接管与恢复见 interrupt6.log。
- 初次 GPU 预热 transfer 与 gpuinterrupt 因无 READY 或 COMPILING 超时。实测主线程连续收到三次零余额回调，改为一个可取消的无截止空闲任务。build6、exam6 均通过。另在 projects 观察到 save-slot-ready 后宿主派发未改变尺寸的 resize，先于 route-ready 取消预热。保留真实尺寸变化和其他退出条件，只略过同一表面不变的通知。

## 第七次构建与首轮完整采样

- build7 和 exam7 通过。idle7 的等待恢复、取消与立即保存通过，retry7 在原断言下通过 save_idle 和 zoom_feedback。2500 节点首个画布变化最慢 66.3 ms，5000 节点 80.1 ms。上轮 106.4 ms 超限保留。缩放未针对这一次波动修改算法，不保证任意负载下都低于 100 ms。
- 六页采样用 `python tools/migration/route_c_bench.py test-results/refactor5/rc1359paired`。改前 4524，build7 4518，首尾资源相同。首轮[测量表](route-c-measurements.md)按最近秩列各组成功数、间隔和挂载。计划 720 次，改后 360，改前 328。冻结版 ER、noER、RA 的预热分别有 7、4、5 次启动未准备好，连同其复播共 32 次缺样。严格汇总退出 1。27 个改后组挂载 P95 超过 16.7 ms。冷开按键到锁请求的中位数约 1 ms，ER 和 translatER 收到锁回调的等待分别约 53.6 和 59.2 ms，不能直接归因为其他标签持锁。
- [原子历史事务](route-c-save-latency.md)和[光场交接](route-c-coldframes.md)针对实际观察到的保存间隙及 CPU 到 GPU 的额外复制，改动期间未替换采样目录。改前编译结果额外保留于 route-c-1359/build7-frozen，全部资源和计时数据与改动后分开。

## 第八次构建专项验证

|验证|结果|
|---|---|
|源码与构建|build8、exam8、lint8、collab8 和 diff8 退出 0。unit8 为 24 文件 134/134。仍有第三方模块 use client 和 Gradle 弃用提示。gradle8 离线调试夹具构建成功，没有签名发布。|
|保存事务|checkpoint8 的 Chrome、Firefox、WebKit 三组全部通过。在持有目录锁时验证延后写入，释放后检验同一事务读库及历史、注入中止、重试、去重与重开。跨键 localStorage 仍不能保证断电原子性。|
|渲染|normal8 在 1440×900、1024×768、390×844 两种来源坐标逐 RGBA 一致。transfer8 真实 1833×1146 画布 1996223 个有内容像素，差异 0。gpu8 验证丢失恢复、静态房间、CPU 与 GL 共用 bitmaprenderer、同一波次接管、不支持或加载失败回退。idle8 的恢复、取消、立即保存通过。|
|网页|rc1359refresh8 原断言 15/15，shared8 通过。home8 的 360、390、768、1024、1366、1440、1920、2560、3840 各 0 changed pixels。preview8 在 Chrome 159.0.8154.113，390、1440 项目页与四工具、报告、设置访问无错误，核对 18 项资源和 17 项离线缓存，GPU 回到 IDLE。matrix8 显示 `scripts 154 final 15 missing [] failed []`。见[逐项表](route-c-final-regression.csv)，其余 139 项最近一次通过在较早迭代，原日志保留。|
|安全|pr8 严格退出 1。源码 979 项、10 项既有缺文件，只有同一测试示例标识命中模式；两项本机值未命中。标准 115 项、Exam 95 项均无命中。未修改测试签名数据或放宽筛查。|
|Android|原默认直连失败、临时 host 对照成功和 Docker 端口受阻均保留。新增独立内部网络测试夹具，仅限本机，用真实 relay-only 两端预检，随后在 Android 36 临时模拟器四跳及进程重启通过。avd-localturn4.log 回执 21.65、17.89、19.76、5.52 秒。临时资源已清理。详见[设备记录](route-c-android.md)。不改变生产网络、媒体权限和默认连接方式。|

## 第八次构建性能和寿命

- [最终测量表](route-c-final-measurements.md)以同一冻结目录 4524 和新构建 4518 重跑。录入 `rc1359final`，初始和结束资产摘要一致。硬件为 Intel Core i9-13900H、NVIDIA GeForce RTX 4060 Laptop GPU，Windows Chrome 159.0.8154.113，1440×900 DPR 2，Playwright。各组 10 个独立启动，重启组额外引导轮不计入。改后 360/360，改前 330/360。冻结版 ER 8 次和 RA 7 次未完成预热，连同复播缺 30 次。严格检查退出 1。20/36 个改后组的挂载 P95 超过 16.7 ms。六页冷开均未达标。
- 冷开按键至观察到挂载的 P95 分别为 ER 104.4、translatER 97.0、noER 92.5、designQT 129.9、项目 103.5、报告 107.4 ms。预热首次的 translatER 和 noER 达到 16.6 和 16.0 ms。designER 冷开 P95 从 132.3 到 104.4 ms，但最坏帧间隔仍达 1409.8 ms。translatER 冷开 P95 从 95.5 到 97.0 ms，设计工具不能笼统判为全部加速。
- 首轮改前构建相同但机器状态和运行次序存在差异，禁止混用两轮最佳时刻。按新版与同轮冻结版对照。6 页 10 对冷开、预热与重启分别记录，单页的逐轮原始数据见 `rc1359final/<页面>-<场景>.jsonl` 和对应的 JSON。按目录文件字节求和，标准构建为 12,087,220，Exam 为 8,798,497。没有安装包或发布结果。
- [四个编辑器 40 组独立诊断](route-c-diagnostics.md)命令都完成，日志 diag8-*.log。冷开请求到进入跨窗锁中位约 53–67 ms，历史事务 1.60–2.00 ms，挂载到观察约 16–18 ms。无保存对照也出现 525.7–1231.1 ms 回调间隙。这些数据不能证明显卡、内核或浏览器中的单一根因。
- 空闲资源脚本 `python tools/migration/route_c_optics_lifetime.py test-results/refactor5/route-c-1359/lifetime8.jsonl --port 4518 --route er` 实际 5+20+20+20 次。每次只挂载一次。四次空闲临时元素、活动租约、跟踪任务均为 0，文档/节点/事件为 8/1245/2356。末三组 GC 后 JS 堆为 8,437,192 → 8,588,776 → 8,695,264，严格递增，退出 1。独立诊断 `rc-cold-heap-1646/counts.jsonl` 复现。V8 code 自身字节增量 241,940，约为 JS 堆增量 261,324 的 92.6%。对象数 7477，闭包 13631，AbortSignal 54，Promise 16 均未增长。不能以不同口径直接相减；未发现逐次滞留的前台动画句柄，原生内存与显存未测。未删缓存、清空时间线或修改趋势门槛。
- 冻结版与第八次构建同条件视觉序列见 light8/、dark8/。ER 和 RA 两组各 17 个时间点，2050 ms 完全复原。严格零差异检查仍失败。默认主题 ER 187.5 ms 有 38 个像素差 1；深色 ER 的 375、750 ms 分别 2、9 个像素差 1。深色 RA 的 750 ms 有 1044 个像素变化，最高通道差 5。复查两轮原图，深色 RA 的本轮改后与前一轮冻结版、改后版逐字节相同，1044 个像素差异可由两轮冻结版自身差图完全复现。深色 ER 的 750 ms 差异仍未查明。见[视觉复查](route-c-visual-review.md)。保留图像和失败，未更改基线。
- 同一构建双版本 16 份输入一次重放，各 16/16 通过，见 actions8.jsonl。交互指标取自测试回调。操作模拟和合成输入不等于用户物理输入。额外在 484 份本轮本地日志和 JSONL 中按相同规则检查，40.0 MiB，未命中两项本机敏感值或私钥头、服务令牌和带密码连接串规则。排除日志未生成的后续样本和外部系统。

## 第九次独立构建并发复查

新增的表身份、无效外键、按分量预算、主键横线和设备例外改动先构建到 check-QFBWCd/dist 与 check-bC5uwe/dist-exam，隔离端口 4568 和 4569。未替换长测使用的 4174、4519 资源。只将并发结果作为功能测试，长测记录需标记中断和并发负载。
- rc-fk-20261227-172941 下 24 文件 156 项单测、vitest-exact、four_editor_edges、quality、tr_import、track1_interop、track2_modeling 退出 0。rc-serverchecks-20261227-173001 的 auth、device、collab 均为 0。独立 lint9、typed9b、diff9b 通过，首次 PowerShell 因切换目录未能记录退出状态，已从根目录重新验证。
- rc-phone-parallel-1732 的两项手机测试通过，标准和 Exam 实际 SW 接管、离线深链、刷新及 hash 跳转均未挂载四区。共享服务工作线程仍可缓存编辑器静态资源，页面不启动编辑器或项目业务，不能宣称完全不下载静态资源。
- rc-layout-pair-20261227-173234 双版验证主键读取次数、位置、清理、停靠标签和聚焦。标准版 docking、dropdown_shared 通过。均为本机隔离合成数据，不能代替真实平板或折叠设备确认。

## 12 月 27 日 18 时集中验证结论

### 改了什么

在上述迁移基础上，第九版按对象身份核对表和外键，跳过无效引用，按连通分量限制高密度检查成本，减少 translatER 主键线布局读取和停靠栏重复更新。手机入口在加载四区前判断设备，补齐离线和重新加载验证。标准版保留首页与登录，Exam 沿用无登录的首页。平板和能识别的折叠屏放行。

### 没改什么及原因

保留原首页、八份布局、四控制器、B1–B6 和现有数据格式。保留静态资源离线缓存，入口限制不承担服务端鉴权。设备信号不完整时无法保证正确识别。未引入外部中继或替换真实账号配置。未提交、推送或发布。

### 待批准删除项

无。用户已经授权直接执行。未处理工作开始前已缺失的十个文件。

### 已获批准并删除的内容与恢复方式

A1–A5 为 compute-worker.ts 的 ParseDdlPayload、HistoryDiffPayload、ErSchemaPayload，tables.ts 的 SqlDialect 类型及 dialog-motion.ts 的 chooseDialog。C1–C33 的用途与替换范围见 [替换记录](route-c-replacement-scope.md)。从 ~/NKDB-baselines/route-c-20261227-122216 及分组副本按文件比较，先另存当前未提交内容，再按依赖组恢复旧调用和实现，重建双版。避免整体覆盖用户改动。

### 安全及生产风险处置

详见 [风险记录](route-c-production-review.md)。pr9.log 严格扫描退出 1。989 个源码文件中 next/test_track5_storage.mjs 第 526、533 行为 AWS 公开示例测试值，保留测试。十项原有缺失未扫描。未在源码或双版产物发现本地两项私密值，双版产物均零命中。未对第三方账号进行在线校验。默认 Android 直连仍失败，隔离环境中继成功仅证明该路径可用。

### 测试和残余风险

证据根为 test-results/refactor5，集中日志位于 route-c-1359。

- 第八版 allactions8.jsonl 前 52 次与 resume8.jsonl 后 268 次按顺序核对，actionsummary8.log 记录 320/320 passed, 2 process segments。16 个合成文件 × 两版 × 10 次，涵盖编辑、下载、保存及重开。按工具能力执行，Exam 无验证入口，表格无节点拖动和缩放，未执行用户 DDL。部分并发，耗时不作性能验收。见 [分项 CSV](route-c-interactions.csv)。
- 第九版构建 build9、exam9 通过，identity9.json 递归 SHA256 比对隔离版和正式本地产物，标准 115 文件 12088218 字节，Exam 95 文件 8798987 字节，两组 changed 均为空。translater-parallel-20261227-173256 两版四种规模 8/8 通过，下载分别为 947、7486、62785、71449 字节，重开正常。未证明每份导出 SQL 语义正确。
- phoneauth9 本地登录、刷新、四区拒绝、注销通过。target9 12/12，shared9 通过。home9 九档 360 至 3840 零差异。preview9 在 390 和 1440 复查控制台、18 项本地资源及 17 项离线资源，未见错误，GPU 回到 IDLE。154 个 Python 脚本通过记录跨多个版本，最终版只重跑受影响项。
- [严格画面对照](route-c-visual-review.md) 264/272。第八版 720 次性能采样和第九版 [独立冷启动复核](route-c-diagnostics.md) 分开保留。新版 translatER 首次挂载 P95 75 ms，重复 11.8 ms。两次回收后堆增长 258072 和 261324 字节，第二次主要增量为 V8 代码节点，尚不能排除原生内存问题。未达到全部验收要求。

## 12 月 27 日保存闪黑复查

本轮 [C34–C36](route-c-replacement-scope.md) 由五组并行排查。证据目录 test-results/refactor5/rc-flash-1823。

- 改了什么。消除实时保存时 Projects、Report 的页面移位空帧，分离 Worker 与租约闭包，为 Android Wi-Fi 协商补齐短期多播锁。工具对照保留响应验证，兼容冻结版 send 返回 void。
- 没改什么及原因。保留首页、四个编辑器、暂停定位、历史事务和跨窗口锁。未加入无效的提前查询。没有申请媒体权限、添加公共服务器或修改验收标准。
- 待批准删除项。无。
- 已获批准并删除的内容与恢复方式。本轮未删除文件，已替换逻辑按 C34–C36 分别回退。之前的 A1–A5 与 B1–B6 范围不变。
- 安全及生产风险处置。隔离合成项目和浏览器上下文。Android 新增锁在已验签远端会话的 Wi-Fi 协商时启用，有超时及主动释放。默认 AVD 首跳仍超时，见 [连接记录](route-c-android.md)。
- 测试和残余风险。buildC、examC、coldC、previewC、home、lint、testFinal 退出 0。25 个文件 162 项，九宽度首页无变化。flashC 和 flashDpr2 共 16 组，DPR 1 六页双主题 2377 帧，DPR 2 项目和报告双主题 802 帧。早期 flash.log 的深色项目及报告页曾降至均值 23，最终对应最低为 33.36 和 36.86。Chrome 159 CDP 缩略图未出现纯色空帧、黑帧或页面移入画布，无法覆盖每个物理呈现帧。未复跑全量长测。冷池三项引用在强制 GC 后均已释放，详见 [回收](route-c-coldframes.md)。[输入延迟](route-c-save-latency.md) 与严格视觉仍未通过。没有提交、推送或发布。

## 12 月 27 日同网真机及 C37–C40

证据根为 test-results/refactor5/rc-resume-1837，真机另见 direct-rc-1838。以下状态优先于本页较早的同项记录。

**改了什么**

修复后台轮询期间主动刷新返回旧设备列表的问题，Android 服务选择使用严格持久化事务，重启可恢复自建服务地址。另处理缓存配额不足时的地址提示。保存镜片复用启动时的尺寸与设备判断，增加暂停恢复后的实时折射、焦点和选区测试。签名样例改用虚构测试值与完整签名断言。

**没改什么及原因**

保持锁、冲突检测、持久化完成后确认。空白页无业务逻辑的锁、IDB 和消息回调也超过 16.7 ms。保留硬指标和默认 Chrome 参数。截图改用其他缩放路径会改变画面，未采用。没有更改默认网络服务或用户账号。保留首页、四工具及 B1–B6。

**待批准删除项**

无。

**已获批准并删除的内容与恢复方式**

原 A1–A5 已清理，本轮未移除文件。按 [C37–C40](route-c-replacement-scope.md) 分组回退，保留各站点账户、项目和用户工作树。

**安全及生产风险处置**

隔离测试应用只使用合成数据，默认同网 WebRTC 两次强停及四跳全部通过，未使用媒体授权或 TURN。已核实测试应用不再存在。登录材料仍按服务地址隔离。最终 [密钥扫描](../../test-results/refactor5/rc-resume-1837/privacyChoice.log) 1000 个可用源文件与 115、95 个双版产物零命中，十个原有缺失项位于 tools/local-monitor。未验证任何真实提供商账号。

**测试和残余风险**

- buildChoice、examChoice、lintChoice、jsLintChoice、testChoice 通过。26 文件 176 项，另有认证、存储、协作导入和光场位移像素检查。homeChoice 九档零差异。previewChoice 390 和 1440 复查、18 项本地资源及离线缓存一致。phoneChoice 和 offlineChoice 覆盖隔离手机登录、刷新、四区拦截、双版离线深链及登出。
- [同网真机](route-c-android.md) A→B、B→C、C→B、B→A 的 ACK 用时 21.13、14.44、10.68、8.70 秒，真机后补的缓存写失败处理验证到单测与浏览器。最终浏览器独立四跳为 9.05、7.40、1.05、1.06 秒。模拟器 NAT 默认直连未通过。
- 实时保存六页双主题及两页双倍像素密度共 16 组，2469 + 825 帧，未观察到黑帧或纯色空帧。暂停恢复后原输入框和选区保留，回收后上一轮三项弱引用失效。以上使用 C37 构建，最终差异仅设备账号及伴侣和缓存脚本。65 次原主测在 C37 前开始，完整结束后才更新 4518。不得将全部迭代结果当作最终同一版重跑。
- [视觉](route-c-visual-review.md) 29 组严格失败，18 自比、11 跨版。[回收](route-c-coldframes.md)主测 JS 堆增加 263280 B。冷启动挂载、真实显示输出、跨网、长后台、macOS 双版等仍有失败或未验证边界。无提交、推送或发布。

### 19:00 最后两项独立测量

- [冷启动配对](route-c-save-latency.md) 最终版 translatER 的 10 对首次及重复样本完整。首次挂载 P95 103.1 → 85.0 ms，复播 14.8 → 13.8 ms。最坏间隔分别从 541.8 增至 687.5 ms、从 20.8 增至 34.6 ms。首次仍未通过。
- [Windows GPU 进程](route-c-coldframes.md)额外完整运行 65 次。专用显存没有连续增长，共享内存和总提交量持续增长。只切换页面也可观察到同样的共享内存步长。该对照不改变判定。

## 22:16 中断后核对

[模型交互记录](../../test-results/refactor5/rc-parallel-1901/actions6.jsonl) 共 59 条完整结果，59 通过，261 项未完成。未找到运行中的 route_c_actions.py，也没有完成退出码。不得计作全套通过。当前双版目录与候选 6 清单已有差异，不能直接续接或合并统计。保留原始记录。仅当核对 candidate6.json、样本顺序和输入完全一致后，在项目根执行 python tools/migration/route_c_actions.py test-results/refactor5/rc-parallel-1901/actions6-rest.jsonl --resume-from test-results/refactor5/rc-parallel-1901/actions6.jsonl。未执行续跑。

已改数据回滚、排队保存、跨窗口授权、更新与离线资源、同步块修复、Worker、编辑器引用及手机识别。候选 6 双版构建、223 单测、7 项保存回归及预览通过。3279 播放帧未见闪黑。严格像素 22/272 失败，65 轮堆和 GPU 共享内存持续增长，六页 36 个阶段挂载 P95 全部超标，冻结组缺 32 个样本。Android 模拟器默认首跳超时。详情见 [验收表](../5.0/route-c-parallel-acceptance.md)。

另有 588 条布局偏移，未确定全部来源。next/save-controls.ts、next/project-feedback.css 和 tools/migration/test_save_status_layout.py 有候选 6 之后的改动，当前产物是否包含这些改动尚未核实。先在原产物上验证偏移节点，再隔离构建并检查三语、等待锁、全动效和首页。已记录的预览通过结果只代表当时的候选 6。未新增待批准删除项，A1–A5 与 B1–B6 边界不变。未提交、推送、发布。
