# 路线 C 平台、插件与离线边界

## 问题

同源的多个标准版和 Exam 挂载点共享 CacheStorage。原激活逻辑按 nkdb- 或 companion- 大前缀清理，可能删除相邻应用的离线资源。网络优先写回会把部署切换时收到的文件直接写入已安装版本。原构建允许缺少几何 WASM，而离线清单始终包含它。内置命令的对象冻结无法保护 Map、Set 等内部状态，跨环境的异步对象也可能绕开原有 Promise 判定。以上来自静态阅读，尚未实测复现。

## 待办及当前进度

|范围|已接入的生产入口及本批改动|仍需集中验证|
|---|---|---|
|网页两版|next/stage.mjs 的 dist 和 dist-exam 分支使用独立编译常量，Exam 在打包时剔除账号、SQL 实验室、fd-worker 和专用 schema 入口，计算 Worker 替换受限模块。缺少 geometry/relax.wasm 时在暂存阶段明确中断，保留上次成功构建。运行时的原生、WASM 与 JS 回退未改|检查新包实际文件、Worker 拒绝、动态导入、快捷键、UI、离线恢复和 WASM 运行时回退|
|主站离线|sw.js 按注册作用域、版本和版别隔离。5.0 核心资源优先读取当前已安装的静态资源，网络响应不再覆盖已安装副本。显式带查询的版本检查继续走网络。参数导航回退只命中当前版本的干净 URL。3.x 仍保留网络优先策略|同源两标准版和一套 Exam 并存、更新失败和有效激活、参数导航、冷离线重开、剩余容量。旧的无作用域缓存无法可靠归属，保留不自动清空，可能继续占用配额|
|Companion|next/device-web-worker.js 以注册作用域和构建摘要分组，失败的首次安装仅移除本次未完成的缓存，OAuth 离线回退限定当前作用域。独立 Android 包与手机调度入口未改|同源多路径、设备间实际回执、真实网络下 OAuth 与账号失效|
|内部插件|packages/plugin-sdk/index.ts 的 V1 命令继续限制为内置代码。要求非空能力声明和标识符，先核对授权，再复制、冻结普通对象和数组，拒绝可变容器。复制后核对取消，异步交付前再核对，任务结算后释放。next/vector-export.ts 的 designQT.svg 调用实际导出器，next/compute-worker.ts 的 translatER.ddl-preview 只返回解析结果|新增 packages/plugin-sdk/examples/local-tools.ts 与 next/spec/plugin-platform.test.ts 直接调用以上产品入口。样例不打进应用，不新增插件市场或代码加载器。SDK 对可信内部命令提供契约约束，不能隔离未知第三方脚本|
|Windows 与 macOS|next/src-tauri/tauri.conf.json 和 tauri.exam.conf.json 使用不同标识、工作区与前端目录。build.rs 的 nk_standard 控制 lib.rs 中设备和多编辑窗命令。文件关联包括 nkdb 与 nkspace。desktop/build/mac4.sh 已检查双架构主程序、旧版迁移读取器和签名，并打包双应用、DMG 及三语手册。check-mac4.py 已按 Info.plist 读取实际程序名，在隔离的 macOS CI 运行环境启动两版并核对迁移|新包的安装、卸载、文件关联、菜单、离线、双版权限和更新、真实 macOS 启动。当前 Windows 本地环境未执行 macOS 命令。未改动发布流程、版本或签名|
|Docker 与本地包清单|Dockerfile 构建标准版静态包，运行时由 node 用户提供服务。新增 desktop/build/inspect-local.py 对专用四包目录只读检查，拒绝多余产物，核对两个不同的 NSIS 文件、Universal ZIP 双版元数据和可执行位、三语手册和 DMG、Docker 标签、目标平台和启动配置，输出大小与 SHA-256|安装器内容和运行能力仍须隔离安装验证。ZIP 清单不能证明应用能启动或通过签名校验。需要实际运行 Docker 检查持久化及 WebDAV，禁止把 Windows Portable 或 blockmap 混入目录|

## 工作现场与关键入口

.，refactor/nkdb-5.0，eef40a9 加本地工作树。沿用主交接和本批改前副本。保留现有 3.x 读取路径、离线更新提示、原有安装入口和插件输出格式。未修改发布工作流、真实凭据、用户项目或线上配置。

## 验证状态与原始结果

本批按集中验证约定未运行任何构建、检查、浏览器、平台工具及测试，无执行输出和通过结论。新建 tools/migration/test_route_c_scopes.py 使用临时回环服务和隔离浏览器，覆盖同源三个挂载点、两套 Companion、无法归属的历史缓存、部署中断后旧缓存不被覆盖、离线重开和四个编辑器。现有 next/test_web_offline.py 继续负责安装重试、更新失败和激活，next/test_production_worker.py 负责双版实际 Worker。应用版本摘要不等于验证远端服务原子切换，尚未覆盖初装下载过程中服务端主动混发多个成功响应的情况。安装包检查不接触线上下载。

## 下一步计划

1. 等主任务所有实现就绪，按主交接先冻结版再候选版运行双版与回归。锁定本机隔离目录、临时浏览器和测试数据库。
2. 在隔离机器检验四份本地产物，分别进行安装和启动。缺少平台、包或图形环境时列为受阻，保留首次失败，不以包体检查代替。
3. 检查缓存更新前后的活动版本、用户数据、账户回调和失败回退，保留候选版资源摘要。出现故障时比对原副本和本轮差异，按功能回退后重建整套静态包，不手工清空用户缓存或回退用户数据库。

## 恢复、测试与发布命令

恢复现场时在项目根目录执行只读盘点，未执行。

~~~powershell
git status --short --branch
git diff -- sw.js next/device-web-worker.js next/stage.mjs packages/plugin-sdk/index.ts
~~~

以下命令均未执行。缺少几何文件时先准备 Rust wasm32-unknown-unknown 目标，再按需运行 wasm 命令。最后一个命令需要事先提供仅含四个本地包的独立目录。mac4.sh 与 check-mac4.py 需要一次性 macOS 运行环境，不能在当前 Windows 工作区直接启动。

~~~powershell
npm --prefix next run wasm
npm --prefix next run build
npm --prefix next run exam
npm --prefix next run test -- plugin-platform architecture production-risks
python next/test_production_worker.py
python next/test_web_offline.py
python tools/migration/test_route_c_scopes.py
python desktop/build/inspect-local.py test-results/local-packages
~~~

发布命令不适用。用户明确禁止提交、推送和发布。

## 19:39 站点离线缓存

[独立采集](../../test-results/refactor5/rc-parallel-1901/6/volume.jsonl) Chrome 159，无压缩、独立临时源，每组仅一次。手机 390×844、桌面 1440×900。

|版本与模式|到 SW 接管 HTTP 字节|静态缓存字节|四编辑器包字节|载入与接管 ms|
|---|---:|---:|---:|---:|
|标准手机|10631016|10588844|940460|1305 / 2097.5|
|标准桌面|10631120|10588844|940460|179.8 / 1613.1|
|Exam 手机|8007393|7967881|434207|794.7 / 1250.4|
|Exam 桌面|8007289|7967881|434207|138.7 / 1116.6|

手机仍下载完整静态清单。保留相同作用域内识别结果纠正、平板及折叠屏离线工作能力，没有删缓存。同一浏览器访问工作间的业务执行受手机策略控制。单次数据仅用于估算分包收益。
