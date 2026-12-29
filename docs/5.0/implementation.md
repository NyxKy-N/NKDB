# 5.0 本地开发、兼容性与恢复

开发版 5.0.0-alpha.1。4.5.0 是冻结对照。原网站和 shell 的历史静态文件用于旧版回归，不从开发构建发布。全套 [迁移矩阵](matrix.md) 和 [入口索引](entrypoints.csv) 同步维护。

## 架构与工具链

~~~text
preview-motion (independent)     next/router → main + React → studio / four editor controllers
                                             ↓
              UI stores → domain commands / snapshots → IndexedDB or Tauri SQLite
                       ↘ geometry worker → Rust WASM / native command / TypeScript
                       ↘ Canvas2D → optional WebGL2 presentation / vector SDK
local authentication → Fastify transport → SQLite metadata
hosted authentication → Supabase Auth + PostgreSQL metadata
project data → local storage / explicitly enabled WebDAV or P2P
~~~

原目录映射到逻辑应用。website 对应 preview-motion 与 assets。studio 和 exam 共用 next，构建时选择布局和单独资源。desktop 对应 next/src-tauri，android 对应 android-companion，server 对应 device-service 与 docker。四个编辑器保留 next 中独立 controller。设计变量、动效、存储、历史、翻译继续由原文件所有，避免重复实现。packages 仅放真实跨模块逻辑。react-ui 使用 createRoot 挂载 React 元素，并向原生控制器提供事件与宿主引用。设置与快捷键使用 Hooks，面板通过 useSyncExternalStore 订阅各自的 Zustand 状态。工作区加载后由 React Router 处理规范路径，首屏和离开检查沿用外壳逻辑，避免首页加载 React。远端依赖带 nonce 的签名 POST，不加入自动查询重试或缓存。

Node 24、pnpm 10.32.1、Rust 1.100.1。独立检出使用 pnpm install --frozen-lockfile --ignore-scripts，pnpm run build 与 pnpm run exam。另一个隔离目录可继续 npm ci --ignore-scripts 分别安装 tools/collab、desktop、next、device-service，再 npm --prefix next run build 与 npm --prefix next run exam。安装桌面迁移读取器须另外准备 Electron，禁止用线上配置运行测试。保留各 npm 锁以支持 Docker、Tauri 和 Vercel 隔离安装。Turbo 关闭产物复用防止跨版污染。开发机与 CI 不要混用 node_modules。

rustup target add wasm32-unknown-unknown 后运行 npm --prefix next run wasm，再构建网页。cargo test --locked --manifest-path next/src-tauri/Cargo.toml -p nkdb-geometry。大图智能排布沿用原 WASM 门槛，新增原生几何批处理仅隔离测试时将 sessionStorage 的 nkdb:5:geometry 设为 native。新 WebGL2 合成仅 nkdb:5:renderer=webgl2 开启，不改变像素密度。移除这两项后重新打开恢复原路径。npm --prefix device-service start 需 Node 22.18+，用既有变量，禁止指向生产库。GitHub 构建仅手动触发，本次不触发。

## 动效与权限

|入口|起点、落点和时序|所有者与取消|
|---|---|---|
|工具栏/卡片|透明度 .55/.45 至 1，卡片 y 9/4 至 0，首入 290/275ms，复入 185/170ms，间隔 17/22 或 9/10ms|screens.ts 以 Motion useAnimate 驱动工具栏，motion.ts 保留 GSAP 编排和回退。按下、策略变化、路由退出时撤销|
|偏好预览|位移 7 至 0，缩放 .85 至 1，透明度 .5 至 1，430ms、错开 48ms|同一时间线与取消路径|
|其余反馈|保留现有时间变量、反向与打断轨迹。保存只在真实确认后触发，首页依旧独立|原 nkMotion、WAAPI、CSS、容器和对话框模块。无新 React 动效叠加已存在的属性|

SDK v1 只运行编译进产品的受信任命令。示例见 next/vector-export.ts 的 designQT.svg 和 next/compute-worker.ts 的 translatER.ddl-preview。声明权限，传入克隆并冻结的读快照，调用前后核对取消，退出清理。只生成结果，写入仍由原控制器预览确认。无第三方脚本上传、跨域加载、文件句柄或动态代码执行入口。不能将其当成执行不可信代码的沙箱。

## 数据兼容和回退

### 从 4.x 升级和退回

1. 在旧版保存编辑，先把每个项目连同历史导出到应用之外。请确认文件能在隔离环境打开，再关闭所有旧标签页和桌面窗口。升级期间避免两个版本同时写同一份数据。旧版离线服务可能要等全部旧页面关闭才会让新版接管。
2. 浏览器请沿用原浏览器配置、协议、主机和端口。5.0 首次发现已有项目时会在该站点的独立 IndexedDB 中留存一次快照。空白首访不消耗此次机会。4.x 未保存可用于识别来源的完整版本信息，因此首次检测到的也可能是此前已使用过的 5.0 数据。它不会随每次保存更新。备份失败时先检查空间并重试，切勿清理站点数据。
3. 打开设置里的「5.0 升级备份」。选择原项目后可恢复为新项目或下载备份。恢复副本在本地创建，不自动重连同步服务。下载包含已保存的历史及数据库附件，待恢复草稿仅在本地副本保留。下载密码可选，设置后请自行保管。浏览器清理站点数据会同时清除本机备份。
4. 桌面标准版与 Exam 版使用各自的数据目录。支持该功能的桌面构建在首次检测到旧数据时保留 workspace.pre-v5.sqlite3 和适用的 projects-v4.pre-v5。设置中的「另存数据库副本」将可用数据恢复到界面显示的独立目录。先退出应用并另存整个当前目录，再在隔离配置验证副本。不要将旧库、WAL 和当前库混用。
5. 回退前另外导出最新的完整项目，保留升级前原件。4.5 可优先使用完整包。若必须退回 4.0.0 至 4.0.3，请用项目中心的 4.0.x 副本导出功能。看到兼容警告时先检查完整包已实际落盘，再确认生成单独副本。旧版副本只保留最近 30 条历史并去除检查规则，旧编辑器可能忽略置顶、派生属性、候选键等新语义。4.0.x 无法读取部分 IndexedDB 大草稿，4.0.0 和 4.0.1 也不支持后续的工作区分组信息。不要直接用旧版编辑唯一的数据目录。
6. 用独立配置导入副本并核对实体、属性、关系、泛化、复合键顺序、历史和附件。设置页和项目中心的备份文件入口上限为 128 MiB，按整个文件计算，包含加密封装。项目中心遇到加密文件时，请在设置中输入密码。超限或设备内存不足时保留完整本地快照和原始数据目录。
7. 再次打开 5.x 时先检查旧版保存的项目。打开「设置 → 5.0 升级备份 → 外部修改前的 5.x 历史」，按项目和时间选择，点「将历史恢复到独立项目」。原项目保留旧版的新修改，副本保留被替换前的正文、附件和历史。两边分别检查后再决定沿用哪个版本。若使用不同配置或不同设备，请将两份完整文件分别导入，避免用相同名称判断是否为同一个项目。
8. 浏览器中被旧版替换的大草稿可在「恢复未保存内容」中比较、另存或导出。旧版本身不能读取新版 IndexedDB 指针。浏览器未成功写入的内容、清除站点数据、明确永久删除项目或卸载时勾选删除数据，均不能靠回退保护找回。

### 多次往返的保护范围

- 浏览器在写入历史、导入、替换版本和改附件时，在同一 IndexedDB 事务保存对应内容。当前正文和附件可能不同于最新一条历史。首次升级快照独立保留。设置页会核对各项目已有副本，单个项目读取失败时显示提示。
- 桌面端在 SQLite 事务中保存草稿、附件和历史的镜像。发现旧版写入后按项目保留上一组数据，包含增量基底和完整性校验。保留旧版表结构及数据库版本号。保护占用额外磁盘空间，先确认有足够空间并另存独立备份。
- 本地副本不替代外部备份。它无法重建安装保护版本之前已经丢失的内容，也不自动合并两个版本里相互冲突的修改。先完成保存并关闭全部窗口，再切换版本。Windows 提示文件被占用时，保存并关闭应用，等待文件释放后重试。

|来源|读写与恢复|
|---|---|
|deepDB/2、deepDB/batch、.deepdb、.nkdb、旧版 JSON|继续由原导入器解析、检查、生成恢复副本。禁止直接覆盖现用项目。|
|designerdb.io .er、四工具专用 JSON、DDL|原工具入口与导入导出规则。DDL 仅预览，不执行。|
|IndexedDB、localStorage、历史、附件、草稿、分支|未更改来源、键和格式，不做就地转换。不同端口是不同来源。|
|SQLite、桌面目录、协作记录|保留读取器、窗口与项目边界、冲突检测、信令与持久化确认。原生应用使用隔离测试配置。|

先导出项目、另存配置与数据库，再用副本操作。失败时停止写入，保留原件和开发版新增编辑的独立导出，回旧版原来源重开原件并核对历史附件。禁止直接用旧库覆盖新编辑。旧版无法表达的新增内容保留原包等待可兼容读取器。参见 ../migration.md 和 ../history-maintenance.md。

## 依赖和许可

React、React DOM、React Router、Zustand、Motion、parse5、Fastify 使用 MIT 许可。GSAP 沿用现有单独许可，Lenis 保留首页独立包。Vite、TypeScript、pnpm、Turbo、Vitest、ESLint 为开发工具。Tauri、rusqlite、SQLite、Supabase 和 Kotlin 继续按既有许可。以安装锁和各包 LICENSE 为准。新构建追加运行时声明，历史 THIRD_PARTY_NOTICES 保留，不代表所有历史依赖都进了新包。

## 集中验收

仅在冻结目录与开发目录独立构建后运行 tools/migration/compare.py before 和 after，端口 4517、4518。frames.py before after 记录三轮冷启与复播的浏览器版本、轮次、构建、阶段、帧数、中位数、P95、最大值、慢帧数、长任务和残留。rAF 不等于实显帧率。[测试与性能报告](validation.md) 和 [回归清单](regression.csv) 随代码维护。工作现场参考 docs/handoffs/2026-12-27-nkdb-50-refactor.md。未完成验收前不要导入唯一副本或启用生产数据。


## 续轮开发入口

- [动效时序、打断与基准复现](motion.md)覆盖 Motion for React、GSAP、帧调度与原生合成边界。
- 设置、动效、快捷键、收藏视角和图层使用 React Hooks。其他视图经 react-ui 的宿主工厂处理原生事件与 DOM 指针。React Router 接管离开检查通过后的规范路径。真实地址栏历史和回调参数由浏览器外壳保留，避免把邀请参数记入路由状态。
- packages/core/edit-session.ts 提供四编辑器共用的纯命令和增量快照。next/editor-history.ts 连接会话和桌面检查点。新模块不改存储键和旧格式。
- device-service/server.mjs 是兼容启动入口。service.ts 处理设备业务，http.ts 在 Fastify 中注册设备、预检和回调。开发测试仅使用 test-only.mjs 提供的独立数据库和身份替身。
- 在 4174、4519 分别提供本地预览与 Exam 后运行 python tools/migration/regression.py 新目录名。指定脚本省略 test_ 和 .py，例如 python tools/migration/regression.py rerun1 motion save_cold --jobs 1。普通脚本在独立回环端口读取 next/dist，房间检查点使用固定的 4174。失败日志与每个脚本的证据保存在 test-results/refactor5 对应目录。

## 包与持久化边界

pnpm-workspace.yaml 注册 packages 下的五个私有包。构建缓存按既有策略关闭。开发命令仍可用 npm --prefix next run build 与 npm --prefix next run exam。变更共享代码后同步核对 Turbo 的 globalDependencies 和 Docker 构建上下文。Web 编辑器用同一份 React 与 React DOM，构建时将子包的 react-ui 解析到主应用导出的运行时。

1. 历史快照按原始键读取。packages/history/checkpoint.ts 负责 splice1 编码与越界检查。packages/storage/read-slots.ts 允许从混合列表读取支持的条目。检测到过大的容器、无法解码的 JSON 或未支持的格式时不整体覆盖，原有浏览器标签页能继续在内存撤销。该保护只覆盖撤销检查点，不能替代项目备份。
2. 内置插件仅接收冻结的独立快照。同步命令完成即清理，Promise 返回后再次检查 AbortSignal，丢弃已取消的结果并在 finally 释放。受信任的同步代码仍需主动遵守取消边界。无外部插件加载器。
3. React 原生 DOM 事件仍保持原有 currentTarget 和输入法语义。组件不应向 ReactElement 附加字段，读取子树使用 props.children，DOM 查询使用 hostFor。createPanelStore 在每个独立面板中创建，避免把编辑器模型放入 UI 状态。

## 完整进程重启和回退

在独立目录构建 4.5，保留其 dist，先构建本地 5.0，再从仓库根执行 `python tools/migration/restart.py <4.5-dist目录>`。脚本新建临时 Chrome 配置和回环端口，依次启动 4.5、5.0、4.5、5.0。第二次启动修改实体。每步都关闭整个持久化浏览器上下文，下一个进程按同一来源重新打开。逐字段核验四个模型、复合键列序、嵌套属性、多语言名称、附加字段、附件字节以及先前的历史记录。测试不读写个人浏览器配置。它隔离了缓存更新，不替代单独的离线测试，也不保证所有历史格式都可逆。

冷启动与重启分开采集。默认 frames.py 每次建立全新进程与用户目录。设置环境变量 RESTART_PROFILE=1 后每版使用独立的临时目录，第二次起保留浏览器缓存，在加载之前用 CDP 清除本地站点数据。输出中的 restarted 不能归入完全冷启动。不要同时启用 WARM。运行完移除相应环境变量。
