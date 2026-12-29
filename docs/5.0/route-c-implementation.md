# 路线 C 实施记录

## 冻结和授权

2026-12-27，eef40a9 加 224 行本地状态。当前改前副本位于用户目录 NKDB-baselines/route-c-20261227-122216，before.json 记录 1324 个文件及哈希，含未跟踪源码、双版构建、glbench6 和两组视觉证据。4.5、前一版 5.0、首页 77eeb3e 对照分开保留。批准范围见 [候选表](route-c-production-review.md) A1–A5，B1–B6 保留。C1–C7 已获逐批批准。用户随后取消再次审批，新增替换仍先说明。保留不提交、不推送、不发布及完成全部实现后集中验证的约束。

## 实现前的验收约定

| 场景 | 保持项 | 允许变化及待采证据 |
|---|---|---|
| 首页与手机 | 不动 preview-motion 资源、画面和首屏。保持非手机入口和九尺寸原断言 | 仅手机网页在挂载工作区前分流，入口到登录，登录成功留在登录状态页，可退出并返回首页。Exam 无账号时只允许首页。独立 Companion 仍承担批准和同步。登录前后不得显示私人项目或启动项目读取 |
| 保存与登录 | 1× 750、850、1125、2050 ms，原分辨率、位移峰值、双向传播、真实内容折射、完全复原，确认后播放 | 改变波前的次级亮带及回波相位，限制在原有传播区域，强度不减，光场归一化附加项不超过 0.12。旧序列和新设计结果分栏，17 个定位点加实时复播，非光场区及复原帧严查 |
| 菜单与浮层 | 同一来源、落点、键盘与焦点，反向接续，玻璃只模糊一层 | 以触发方向确定展开轴和收回路径，1× 打开 200–240 ms，关闭约 70%，核对 25%、50%、75%、打断和零残留 |
| 按钮、卡片、列表、导航 | 业务确认及命中即时，静态布局和图标不变 | 按压 0.97–1，入场位移不超 12 px，1× 120–300 ms，逐次观察反向、重复和键盘反馈 |
| 编辑器与共享转场 | 指针锚点、选择、几何和文本保持准确，静态房间无动画 | 相机输入接管无跳变，连续拖动每帧只提交最新几何，工具栏及共享移动仅使用可见主体。核对单次和高频输入、撤销、旧任务取消及路由释放 |

阶段 B 只做源码修改和测试准备。全部功能完成后再构建、跑测试、录制与性能采样。新出现的失败按用户要求报告后处理。

## 2026-12-27 本批源码与验收索引

以下为 B 阶段变动。旧矩阵中的 D 和历史通过项均不可推作本批通过。路径未写前缀时相对 next。

|审查项|本轮实现或保留的边界|待验收|
|---|---|---|
|1 保真与重设计|上表、device-sync/aurora.js 与 aurora-profile.glsl 在原波前范围加入两条次级亮带，保留原光场、分辨率、时钟、DOM 折射和复原|基线自对照、深浅色两组旧断言和新版分区取样各自出报告|
|2 冷启动时间窗|tools/migration/frames.py 在导航前安装观察，分开记录进程、启动、路由、输入和原始按键窗口|查无保存的首屏栅格等待与保存重叠，不能由时间相关直接推断根因|
|3 样本与分位|tools/migration/route_c_bench.py 对六页、三种启动条件逐进程配对，用最近秩，保留失败和缺失|相同设备与视口，串行运行，单独记录物理呈现证据|
|4 动效与无障碍|motion.ts、container-motion.ts、control-motion.ts、motion-geometry.ts。保留系统优先级、分类、倍率和房间静态开关|各主题、减少动态、强制颜色、静态、反向和资源释放|
|5 Android 分段|device-service/android_fixture.py、test-flow.py 和 tools/migration/companion_emulator.py 记录脱敏阶段、各跳期限、设备对应回执与进程切换。link.js 合并启动及恢复时的重扫，信任变化后不继续确认|原失败 (1, 0, 0) 尚未新测，模拟器、浏览器、真机分栏|
|6 成功归属|save-controls.ts、device-sync/main.js 绑定项目、路由或登录客户端，键盘走可视中心，登录取可见区域。aurora-pool.js 和 aurora-gpu.js 检查代次、上下文和帧号|跨项目、跨账号、取消、迟到、重入、失焦、上下文恢复|
|7 首页|surface-motion.css 局限 Projects 工具栏，phone-boot.ts 与 phone-shell.ts 在工作区启动前分流。保持独立首页资源|九个保护尺寸和窄屏预览分开。手机模拟走 test_phone_access.py，标准版再测真实本地登录流程|
|8 固定输入|tools/migration/route-c-inputs/manifest.json 和 16 份压缩输入，route_c_cases.py 校验摘要、打开、返回、数量、引用与键序|各版单独重放，另测实际交互、跨工具和大图性能|
|9 生命周期|editor-layout.ts、screens.ts、react-ui.ts 负责宿主、服务绑定、缓存及卸载。pagehide 区分往返缓存，GPU 池首尾分开统计|反复挂载、资源计数和显存曲线，核对遗留命令与控制器|
|10 六项技术|沿用 animation-library-usage.md 的依赖、源码适配与许可记录。本批更新实际入口、追踪与取消|重测各入口真实帧和离线回退，保留历史记录，不以打包成功替代|

## 手机边界

网站标准版只允许首页、登录及其登录结果和退出。手机端的非首页哈希统一收敛到登录，邀请不加载工作间，托管 Companion 网页返回主站登录。Exam 不增加认证，手机只进入首页。独立 Android Companion 的批准和同步仍可用。iPad、普通平板、能识别的折叠设备与窄桌面沿用原路线。判定使用 UA、设备姿态及可用的客户端提示，不按窗口宽度切换。型号只在页面内存中使用。浏览器隐藏设备形态、桌面 UA、未知折叠型号或提示超时会影响判断。网页分流不承担服务端身份认证。

## 运行替换和保留

- A1–A5 已移除。B1–B6 的草稿、恢复和子图接口保留。首批位置和用途见 [风险记录](route-c-production-review.md)。C1–C7 见 [替换范围](route-c-replacement-scope.md)。没有清理工作树中的无关删除。
- 四工具布局走原生 React 元素、宿主绑定和按版命令。窗口级旧元素工厂、布局、命令、检查器与表命令入口已替换。保留独立工具加载、数据层、画布精细事件、原有持久化格式及插件预格式化弹窗。
- noER 的字段约束、索引、分片、变体、导出预览、扩展引用和负载控件进入 React。designQT 的操作符、参数、血缘和改写进入 React。translatER 的约束与方言控件进入组件树。设计器面板关闭沿用同一根卸载。仍需核查其余原生监听、跨包服务声明、历史读写和动态入口。上述改动不代表整套控制器完成替换。
- packages/core 的 pending-edit、conversion-preview 与 collection-command 分别守护延迟确认、转换预览和集合应用。保留同名异源检查和有序键。工作区草稿保存和清除失败保留恢复提示。改动未对线上数据执行任何操作。

## 接入清单补充

|模块|运行入口|验收范围|
|---|---|---|
|四编辑器|controllers.mjs、screens.ts、editor-layout.ts、editor-transfer.ts、editor-zoom.ts、keymap.ts，er-surface.ts 和其余三份编辑器控制器|React 负责工具布局、控件与命令，原生 change、IME、指针、画布及跨包宿主保留。历史导入和缓存兼容接口保留。必测冷开、首次与缓存投递、取消、选区和权限|
|本地模型库和输入|model-library.ts、model-store.ts、saved-models.ts、packages/core/model-input.ts、table-revision.ts、editor-history.ts、edit-session.ts|保存先写入再改名，删除核对已有记录，旧数组同栈迁移，拒绝无效树及过时目标。localStorage 的多键操作不具备数据库事务保证|
|工作区|[工作区细项](route-c-workspace.md)，新命令面板、项目菜单、重命名、离开确认和保存组件|旧包加载前保留原生启动与恢复，旧格式继续读，原生弹窗宿主和画布手势保留|
|移动与账号|phone-policy.ts、phone-boot.ts、phone-shell.ts、shell-build.mjs、device-sync/main.js、[设备同步](route-c-android.md)|手机首页登录、平板与折叠例外、Android 原生后台与授权、回执重启分组|
|光场、调度与性能|[GPU 与采样](route-c-optics.md)、motion-policy.ts、motion-geometry.ts、save-controls.ts、device-sync/aurora.js|原时序与质量、身份、冷进程、独立热身、反转、资源、失败分母|
|平台、离线与插件|[平台细项](route-c-platform.md)、sw.js、device-web-worker.js、stage.mjs、packages/plugin-sdk，沿用前版命令、Worker、Rust 几何、Tauri、Fastify、SQLite 和 Kotlin 入口|分别构建两版。插件走产品导出和静态 DDL 预览。macOS 实机启动、可用物理设备和签名受环境限制|

以上为本轮功能接入记录。保留按需加载的宿主控制器、旧项目兼容和原生精细渲染。不能把 React 接入等同于所有遗留控制器均已消失，也不能由此推断性能、权限、并发或像素验收通过。

## 集中回归结果

上文记录的是实施时状态。后续构建及实测情况以[验证结果](route-c-results.md)、[逐项回归](route-c-final-regression.csv)和[风险](route-c-production-review.md)为准。十项有对应的实现或验收方法，性能、视觉、移动网络与完整生命周期没有全部签收。

## 并行修复的边界

[替换记录 C41–C48](route-c-replacement-scope.md) 对应 [并行验收](route-c-parallel-acceptance.md)。工作区控制器提供保存版本复核函数，站点更新在激活与重载前调用。项目移动在目录锁与每次异步返回后检查计划、目录、工作区、同步绑定和所有者。设备退出确认可以否决丢弃。上传控件只展示当前授权及项目的结果。

离线构建从最终版静态路径生成完整性清单，同时支持 Docker 的已知变体。旧窗口及其 Worker 继续读取对应的旧资源。设备同步重新验证已持有的块。编辑器外键按稳定对象标识匹配，旧格式仅对无歧义名称回退。动画资源由池和 Worker 分别承担释放责任。未改变首页基线、项目存储格式或双版发布权限。

### 目录锁等待与快照

D2-lock 已在候选 5 复现，候选 6 修复。工作区以发起请求时的暂存槽、待命名项及未确认修订为基础，锁内再校验归属和原值。锁等待期间再次编辑不会合入旧历史版本或被旧提交清除。手动修改在第二次保存后重开验证。双版数据见 [验收](route-c-parallel-acceptance.md)。
