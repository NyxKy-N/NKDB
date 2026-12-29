# NKDB 5.0 实施清单与迁移矩阵

当前进度见[路线 C 实现与验收](#route-c)。下方首轮、续轮记录按当时的实现和构建保留。

## 历史阶段索引

基于 eef40a9 和未跟踪的 Android 工程。第一列是可回溯的入口，细项见 [静态清单](entrypoints.csv)。清单记录的是检索命中，不能当作穷举证明。状态 A 表示仅盘点，B 表示实现中，C 表示集中验证，D 表示复查。未列证据均未验收。

|入口和功能|4.5 源码 → 5.0 目标|平台及权限|输入输出、格式与交互|候选测试|状态|
|---|---|---|---|---|---|
|构建、缓存及更新|stage.mjs、Cargo.toml → pnpm/Turbo、Cargo workspace|Web、桌面、Docker 双版|静态包、独立缓存、离线重试|web_offline、309_upgrade|D|
|首页及语言|preview-motion、assets → 保护原实现|Web 双版|导航、滚动、镜头|test_home|D|
|#/tools/projects、report|main、router、studio、workspace → React 根与路由|双版|项目包、报告、导航、对话框|routes_rc、report_presets|D|
|#/tools/er|layouts/er{,.exam}.html、er-surface → React、几何协议|双版|ER JSON、拖动布局、锁与撤销|canvas_upgrade、layout|D|
|#/tools/translater|layouts/translater{,.exam}.html、translater-controller → React|双版，Exam 禁止 DDL 导入|表和约束、预览、排序|ddl_merge_ui、tr_dialogs|D|
|#/tools/noer|layouts/noer{,.exam}.html、noer-controller → React|双版，样本等限标准|集合 JSON、嵌套与引用|noer_export|D|
|#/tools/ra|layouts/ra{,.exam}.html、ra-controller → React、导出 SDK|双版，Exam 不输出推导模式|表达式、树、SVG|four_editor_ui|D|
|历史与恢复|history、disk、workspace、idb-drafts → 保留格式|双版|deepDB/2、batch、SQLite、IDB、分支及冲突|save_conflict、draft_recovery|D|
|账号、设备、回调|device-sync、device-service、Android → Fastify、Kotlin|标准|OAuth、LAN、信令、离线与撤销|test-auth、test-flow|D|
|协作和共享保存|tools/collab、live、docker → 保留协议|按房间权限|WebRTC、快照、静态模式|test_shared_import|D|
|动效及画布|motion、node-canvas、save-aurora → 策略与渲染适配|双版|DPR、打断、反向、静态|motion_interrupt、save_cold|D|

已知边界包括高 DPI 首存阻塞、真机公网未覆盖，历史结果见上轮交接。阶段 B 必须收齐真实入口、权限、平台、测试代码和文档后才可进入 C。

## 实现落点

|功能|实际变动与保留方式|验证路径|
|---|---|---|
|网站、工具、双版|next/main.ts、screens.ts、controllers.mjs、shell-build.mjs、react-ui.ts、router.ts、八套 layouts 和上层原有控制器。parse5 在构建期生成元素。保留 HTML 静态外壳与 hash 离开检查。|双版构建、compare.py、routes_rc|
|弹窗和交互|next/react-ui.ts 接管 DOM 宿主、事件与 UI 快照。已有模型、快捷键、菜单、反馈函数经原入口使用。|interaction_motion、dropdown_shared、views|
|数据与命令|reference-model.ts、annotation-model.ts、packages/core/layout-command.ts、next/er-layout-preview.ts。旧快照和导入器原格式读写，复用历史边界。|历史测试、spec/architecture.test.ts|
|渲染、计算|packages/renderer/card-presentation.ts、next/card-canvas.ts、geometry-protocol.ts、layout-worker.ts、next/src-tauri/geometry 与 src/geometry.rs，原布局 WASM 和 JS 可回退。|render_profiles、layout、Rust、Vitest|
|扩展|packages/plugin-sdk/index.ts、next/vector-export.ts、compute-worker.ts，Exam 禁止 DDL、禁模式推导。|vectors、track6_quality、Vitest|
|账号与平台|device-service/http.ts 和 service.ts 接 SQLite。Supabase、Docker/WebDAV、Android Kotlin、Tauri 存储与协作沿用协议。开发版更新隔离见 site-update.ts、src/update.rs。|服务测试、shared_import、desktop smoke|
|工程|pnpm-workspace.yaml、turbo.json、check5.yml、next/package.json、next/src-tauri/Cargo.toml、.dockerignore。原本地和 CI 打包入口均读同一源码。|锁定安装、双版构建、CI 等价命令|

静态入口清单仅为索引。每个入口的独立动态证据仍需逐项补录。D 表示已经进入复查，不能用作全量通过标志。详见 [验证记录](validation.md) 和 [逐脚本结果](regression.csv)。


## 对照索引与覆盖范围

运行 python tools/migration/inventory.py 冻结源码目录 重新生成入口表。依据冻结源码和当前源码的逐行比对，2163 处命中中 2087 处找到同文行，76 处通过旧命令、事件属性及新处理器的唯一匹配定位到改写后的入口。旧版构建临时生成的 next/public 等副本不作为第二套源码入口。表格中的权限初筛及候选测试仅用于安排复核，未将行级匹配推断成权限等价或动态覆盖。涉及 hooks、DOM 生命周期与 iframe 的位置仍需人工核对。

- 已验证的路径包括项目创建与保存、四编辑器、跨工具映射、历史导入和恢复、设置、主题、输入、路由、协作回环、设备授权替身、离线重开、波纹及部分转场。按日志核对具体范围。
- 尚未证明全部菜单、系统集成、历史版本组合和插件调用都动态等价。React 中仍有兼容式元素工厂和原生 DOM 控制器。首轮 React Router 只负责匹配，续轮已接入获准后的导航。领域命令分离覆盖布局和四工具历史路径，没有把所有模型编辑切换到同一套事务。首轮通过原始请求桥调用旧服务，续轮已迁到 TypeScript 和 Fastify 路由。原生动效及原有首页滚动逻辑仍保留。


## 续轮实施记录

- 四套标准与 Exam 编辑器通过 editor-history.ts 连接 packages/core/edit-session.ts。命令包含 commit、undo、redo、reset，快照共享和撤销转移在纯模块中，存储及房间仍各自持有权限和隔离边界。
- next/app.ts、router.ts、main.ts 在 hash 离开检查后用 React Router 导航。仅传入注册路径，令牌与项目参数留在原处理器。next/screens.ts 在工具栏使用 Motion for React，motion.ts 保留 GSAP 组合时间线和原生动画，统一跟踪清理。surface-effect.ts 在反向前捕获可见状态。
- device-service/service.ts 承担账户、设备、会话和 SQLite 事务，http.ts 直接注册 Fastify 路由。server.mjs 保留原命令行与导入路径。
- 保存与登录共用 device-sync/aurora.js。首次交互在 nk:route-ready 时即可收到 Ctrl+S。首播沿用完整轮廓、8 层柔光和预热后的画布预算，不按 14ms 跳帧。Worker 合并重复请求，保留定位与中断路径。tools/migration/frames.py 分开记录触发、挂载、慢帧时钟和拆卸。禁止把 rAF 作为屏幕实显。
- 阻塞与范围沿用验证报告。生产登录、真实多设备公网、Android 实机、macOS 签名与双应用启动不在当前隔离 Windows 环境中验证。受保护首页维护原有实现。旧控制器与命令式 DOM 接口仍需逐个审查。

## designER 冷启动续轮

- React 使用原始 ReactElement，hostFor 从 WeakMap 查询挂载的 Element。属性层、节点、输入索引、外键表、检查器与辅助提示不再复制 React 元素。十五个面板源文件在各自打开期间持有 Zustand store，使用 useSyncExternalStore 订阅，释放时不依赖全局渲染追踪。仍有原生编辑器控制器，不能以运行包中没有 Vue 推断所有 DOM 已经声明式化。
- pnpm 新增五个私有源码包。core 管理编辑会话和模型移动，history 编码和还原增量，storage 从会话及桌面存储读取并检查版本，renderer 负责可选 WebGL2 合成，plugin-sdk 限制内置命令权限和异步操作生命周期。入口保留相对路径以兼容原有 npm 命令。next/editor-history.ts 继续负责窗口所有权、大小预算、关闭与恢复顺序。
- Ctrl+S、本地手动保存与房间检查点仍以实际写入确认为准。本地路径只触发一次 nkdb:flush，房间单独刷写。标签列表未变时保留原 option。草稿恢复计数刷新复用开关并丢弃迟到的读取。
- Chrome 桌面实时折射使用单独的 nk-save-refraction 动画跟随彩光的文档时钟。Worker 只传递颜色位图，折射不等待 Worker 消息。手动定位和不支持的浏览器走同步采样，项目及报告仍可用实际 drawable。

### 证据边界

- tools/migration/restart.py 用原版与新版浏览器进程交替打开同一个隔离来源，核验模型内容、附件、复合键序、嵌套属性、附加字段、先前的历史记录和新编辑。共享存储路径、缓存升级和格式迁移是不同的测试维度。
- tools/migration/controls.py 在 Chromium 读取四个标准版、四个 Exam 布局与运行时命令，检查冻结版与开发版标准界面的命令集合和数量，筛查 Exam 中可能出现的标准版专有命令。命令挂载不能证明执行、授权、导出语义或所有条件入口。
- tools/migration/test_summary.py 按显式传入的套件次序写入最新的逐脚本结果和先前失败日志。任何未运行或最终失败的项目都会让脚本返回非零。

### 运行时命令复查

[八份布局和命令记录](command-surface.csv)包含 161 个初始模板命令和 noER Exam 的 1 个动态导出命令。命令定位使用 data-act、data-tr、data-op、data-kind、data-cmd、data-history。对照 4517 与 4518 上的标准版，以及 4522 与 4519 上的 Exam。额外运行 tools/studio/test_clean.py 检查 Exam 限制和四个工具的编辑入口。初始集合比对未覆盖每个动态菜单状态或全部命令执行结果。

<a id="route-c"></a>

## 2026-12-27 路线 C 实现与验收

本表覆盖到 C36 及保存闪黑复查。阶段表示工作进展，验收单列。编号 C1–C36 对应[逐组替换、授权及回退范围](route-c-replacement-scope.md)，与阶段 C 分开记录。

|阶段|实现进度|验证进度|
|---|---|---|
|A 盘点|已冻结 eef40a9 及原工作树，保存 1324 项摘要、两版构建及原始证据。见[冻结记录](route-c-implementation.md)。|4.5、改前 5.0、首页 77eeb3e 三套基准独立。此前清单不能证明现有全部动态路径已覆盖。|
|B 迁移|已替换布局适配、旧元素工厂、全局布局绑定、重叠订阅和跨编辑器投递路径。原生控制器、历史兼容和部分输入处理仍在使用。|按下表区分已接入功能和保留的旧入口。尚缺所有控制器、动态菜单、插件和事务的一一等价证据。|
|C 集中测试|双版构建、独立夹具、按版本冻结的测试样本已使用。|[154 份脚本](route-c-final-regression.csv)在第八次汇总时均有通过记录，其中 15 份在该次复跑。第九版[定向回归](../../test-results/refactor5/route-c-1359/target9.log) 12/12。后续保存修复版[单测](../../test-results/refactor5/rc-flash-1823/testFinal.log) 25 个文件 162 项通过。三批覆盖分别计算。|
|D 复查|已修复闪黑和首租约滞留，已补 Android 多播锁释放。|**未全面通过**。默认直连、快捷键挂载和严格像素对照失败。长期稳定性、真实呈现与平台覆盖仍有缺口。|

### 按入口复核

下表中“通过”只适用于所列测试。功能覆盖见[执行结果](route-c-results.md)，风险编号和前置条件见[生产风险记录](route-c-production-review.md)。源码文件未注明目录时位于 next/。

|入口及接替组|实现与仍保留的路径|验证证据与状态|待验边界及回退位置|
|---|---|---|---|
|构建、离线与更新 C24、C33|stage.mjs 按版别生成资源，sw.js 按范围清理，保留 npm 和独立缓存。|标准与 Exam 构建通过。[浏览器预览](../../test-results/refactor5/rc-flash-1823/previewC.log)核对 18 项资源、离线控制和控制台。|实际安装升级及所有缓存组合未覆盖。按[平台记录](route-c-platform.md)回退构建入口与 SW，再重建对应版别。|
|首页、语言和工作区衔接|保留首页资源与交互，调整工作区同行控件的内边距和行高。|[首页九宽度](../../test-results/refactor5/rc-flash-1823/home.log)零像素变化。[三组衔接](../../test-results/refactor5/route-c-1359/toolbar6.log)含 527×1224 意大利语通过。|工作区衔接复测与首页回归分开。只回退工具栏改动，不动首页基准。|
|手机入口与登录 C33|phone-boot.ts、phone-policy.ts、phone-shell.ts 在工具挂载前分流。标准版允许首页和登录，Exam 仅首页。平板及可识别的折叠屏放行。|[本地登录](../../test-results/refactor5/route-c-1359/phoneauth9.log)登录、刷新、四区禁入和退出通过。双版离线深链和哈希切换见[分版记录](route-c-results.md)。|未验证所有真实机型。设备识别不承担服务端授权。按组回退入口策略与壳，复核深链。|
|Projects、Report、命令与路由 C10、C21–C23|app.ts、screens.ts、workspace-controller.ts 和 React 宿主管理菜单、确认、保存及路由。保留原生恢复和离开检查。|workspace_ownership、routes_rc、workspaces4、draft_recovery 在[逐项表](route-c-final-regression.csv)通过。|未穷举所有动态菜单和 Strict Mode 重挂载。按[工作区细项](route-c-workspace.md)恢复宿主、命令和路由绑定。|
|四个编辑器共用 C1–C3、C5、C9–C15、C22|controllers.mjs、editor-layout.ts 接手八份布局和事件，editor-transfer.ts 负责定向投递。保留画布、指针、输入法与部分原生 change 事件。|[命令计数](../../test-results/refactor5/route-c-1359/controls.log)双版一致。[320 次交互](route-c-interactions.csv)第八版四工具、四规模、两版各 10 轮通过。|命令计数只反映入口。320 次分两段完成，未作为性能证据。回退时同步恢复布局生成、宿主、事件与四个接收端。|
|designER C12、C26|er-surface.ts 和 inspect-er.ts 处理关系、跨工具及共享导入，保留原生画布命中。|cardinality_viewport、editor_transfer 和[协作导入](../../test-results/refactor5/route-c-1359/shared9.log)通过。|真实跨网未测。回退关系样式和投递时复查取消、冲突及撤销。|
|translatER C17、C19、C25、C31、C32|translater-controller.ts、editor-history.ts、reference-model.ts、nodes.ts 处理历史、外键图与主键端点。保留旧表数组读取。|第九版 tr_reference、tr_dialogs 通过，密集图双版专项共 8 项见[测试记录](route-c-results.md)。|大图按分量预算返回示例路径，未穷尽所有环。下载和重开不证明所有 SQL 语义。回退时同步核对历史入口与外键诊断。|
|noER、designQT C9、C15、C20、C22|noer-controller.ts 和 ra-controller.ts 接入 React 动态控件，保留几何、表达式及原生画布入口。|双版交互覆盖拖动、缩放、布局、导出、保存与返回。four_editor_ui、editor_locales 在第九版通过。|未证明每个条件菜单、插件及全部输入组合。按工具恢复控件、宿主和模型处理器。|
|历史、草稿、恢复 C17、C23、C29|editor-history.ts、model-library.ts、history-transaction.ts 处理快照、并发与本地提交，保留历史格式和锁。|[检查点](../../test-results/refactor5/route-c-1359/checkpoint8.log)三引擎验证中止、重试、去重与重开。跨版本及 Windows 两版重启见[平台测试](route-c-platform-checks.md)。|localStorage 跨键写入无断电原子性保证。回退事务及调用者，保留用户数据和原恢复副本。|
|账号、设备、协作 C4、C11、C21、C26、C30、C36|device-sync/link.js 和 Android 桥接处理候选协商及释放。保留已有权限、服务与网络配置。|[Android 记录](route-c-android.md)中隔离中继四跳通过，默认模拟器直连首跳 78 秒仍失败。浏览器回环、服务端夹具、Docker/WebDAV 本地服务分别验证。|缺真实 OAuth、同网实机及跨网。回退桥接和锁时同步复测回执、超时与资源释放。|
|计算、插件、Exam 限制 C20、C24|compute-worker.ts、packages/plugin-sdk、Rust 几何及 WASM 按能力分流。|production_worker、vectors 及 Exam 界面限制有测试。Rust 25 项及 8 组 WASM 字节匹配见[平台测试](route-c-platform-checks.md)。|字节一致不证明性能或全部权限等价。回退插件与计算协议后分别重建双版。macOS 两版实机启动未验证。|
|动效、保存与资源 C6–C8、C14、C16、C18、C28、C34–C35|aurora.js 实时保留原页面并作窄带折射，暂停定位可使用原生绘制。aurora-pool.js 分离租约作用域。|[保存短测](route-c-results.md)16 组 3179 个合成器抽样帧未见黑帧或纯色空帧。[冷池回收](route-c-coldframes.md)三项引用可释放。[独立视觉复查](route-c-visual-review.md)严格失败 32 组。|[六页性能](route-c-final-measurements.md)第八版冷开挂载 P95 均超限。真实呈现和显存未测。按 C34–C35 分别恢复呈现与租约，复核交互、释放及原画质。|

### 回退与签收

已批准并清理 A1–A5，B1–B6 保留。C1–C7 已获逐批授权，后续替换沿用用户直接执行的授权。回退先核对冻结目录和各批次副本，再按上表比较具体函数及其依赖，保留原工作树内已有修改。必要时在隔离副本重建两版并复跑对应行测试。未执行整仓回退、提交、推送或发布。当前矩阵按功能分组，静态清单尚未逐行取得独立操作证据。

### 追加 C37–C40

|范围|实现|验证与边界|
|---|---|---|
|C37 保存呈现|同一镜片复用适用性判断，每帧复用时钟，保留真实折射和原生暂停。|[暂停与恢复](../../test-results/refactor5/rc-resume-1837/cold.log)通过。视觉仍有 29 组严格失败，见[原协议复查](route-c-visual-review.md)。|
|C38 签名样例|仅测试变更，使用虚构值和完整预期签名。|[四组存储测试](../../test-results/refactor5/rc-resume-1837/storage.log)与[严格扫描](../../test-results/refactor5/rc-resume-1837/privacyChoice.log)通过。有十个既有缺失文件。|
|C39 设备刷新、C40 Android 服务选择|已处理轮询合并和重启持久化。|[同网真机](route-c-android.md)四跳通过。真机后补充缓存写入失败专项，未重跑真机。AVD NAT 默认直连、真实跨网和长期后台未通过或未测。|

回滚参见 [C37–C40 范围](route-c-replacement-scope.md)。

## 2026-12-27 增量索引

[并行矩阵](route-c-parallel-acceptance.md) 追踪 D1–D5、U1、N1、P1、V1、M1、E1、H1。前后归属见 [C41–C48](route-c-replacement-scope.md)。本批新增退出取消、同步重绑、旧模块退役、消息解码失败、触屏识别和改名断链场景。模拟器默认直连未通，实显、真机、长期占用和正式性能不采用短测代替。
