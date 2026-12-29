# 2026-12-27 路线 C 平台回归记录

## 问题

补查服务端、历史兼容、Rust 与 WASM、Windows 桌面及 Docker。仅用本机合成数据与独立用户目录，不连接实际账户、外部服务，不构建发布包，不提交、推送或发布。

## 待办（要做什么）

- [x] 设备服务类型检查、Rust 与 WASM 字节对照、4.5 与 5.0 交替重启。
- [x] 检查 Docker 本地存储和 WebDAV 的服务端行为，修复脚本对拆包位置的旧假设。
- [x] 浏览器授权、冲突及断开。
- [x] 运行独立 Rust 工作区测试。
- [x] 两版桌面重启流程，含最新构建复测。

## 当前进度（到哪一步了）

只修改 Docker 的两份回归脚本和设备重连测试。旧测试把操作名固定在 next.js，并要求未绑定的令牌随草稿恢复。前者改为检查 studio.js 或 next.js，继续逐份检查合成密码未泄露。后者检查草稿不保存令牌、绑定后令牌框清空，实际授权仍可同步。双会话测试主动选择智能双向、全部历史和自动保存，断开走“停止同步”并确认保存到本地，用另一会话的实际 GET 替代固定等待。

## 下一步计划（准备做什么）

无。证据路径已交给主任务。

## 工作现场与关键入口

Windows 仓库 .，分支 refactor/nkdb-5.0，起点 eef40a9，工作树有多项未提交改动。此验证的独立证据目录为 `test-results/refactor5/route-c-platform-1798376930817`。Rust 源码、几何模块及两版前端产物复制到该目录下的 next。cargo 使用该目录中的 target，原构建目录只读。Docker 端直接运行本地 Node 服务、临时目录、随机回环端口和模拟 DAV 服务。

## 验证状态与原始结果

|项目|结果与证据|
|---|---|
|设备服务|service.log，tsc --noEmit --strict，退出码 0。|
|设备协议|protocol.log，三语登录页 390、768、1024、1440、1920 宽度及保留、重传、冲突、版本分支、恢复、幂等、完整性、中断续传测试通过。用内存路由直接读取本机构建和测试模块，未占用既有 4174 服务。|
|生命周期|lifecycle.log，PASS Chrome offline, reconnect, freeze, resume, stop [True, False, True, True]。独立临时站点只有模块，浏览器附带的 favicon.ico 请求返回 404，四个模块均返回 200。|
|重连测试|reconnect.log 首次失败 signal error。reconnect-probe.log 证实模拟通道缺少 addEventListener，改为使用 EventTarget。reconnect2.log 在 pending recovery 失败。reconnect-probe2.log 记录仅轮询一次，启动时电池通知触发了 600 ms 重调。显式等待初始通知后再计轮，保留 503 退避、并发上限、失败隔离、撤销及未授权审批断言。reconnect3.log 三引擎全部通过。|
|几何内核|parity.log，1、2、64、256、257、512、1024、4096 框全部 identical bytes。比较 Rust 与打包 WASM 的确定性输出，未据此推断性能。|
|Rust 单测|geometry.log，separates_halos，1 passed，0 failed。|
|Rust 工作区|rust.log，app 24 passed，geometry 1 passed，0 failed。几何单测与上行是同一项。覆盖单次升级、未来版本拒绝、并发全批次提交、写入中断、磁盘满回滚、备份损坏、跨版本导入、目录边界及更新包识别。smoke 示例引入的 IntegrityCounts、IntegrityReport、verify_integrity_at、verify_workspace_integrity 共 4 项未使用警告。完整性检查在正式工作区单测已通过，未删除相关代码。|
|前端版本|主任务 14:30–14:31 重新构建，较首轮快照的标准版有 8 个文件变化，Exam 有 4 个。latest-check.log 对新副本逐项 SHA-256 匹配，标准版 115/115、Exam 95/95、Rust src 9/9、geometry 2/2。历史及 Docker 浏览器结果对应首轮构建。桌面补测脚本仅切换到 dist-latest、dist-exam-latest 副本，使用独立应用标识与 WebView2 临时用户目录。|
|Windows 桌面首轮|desktop.log，标准版与 Exam 均输出 Desktop smoke stage restored。首进程新建实体、写入快照、刷新并退出，第二进程核对会话标志已清空、实体和撤销记录仍在，执行撤销、重做。使用隐藏 WebView2 开发测试程序，未安装发布包。|
|Windows 最新构建复测|desktop-latest.log，标准进程 47132 → 48508，Exam 23592 → 21800，均输出 Desktop smoke stage restored，退出码 0。|
|差异检查|docker/test-webdav.cjs、docker/test-browser.py、device-service/test-reconnect.py 的 git diff --check 无输出。|
|历史兼容|restart.log，PASS 1 至 PASS 4，四次全新 Chrome 进程按 4.5 → 5.0 → 4.5 → 5.0 重用一个临时用户目录。核对名称、四工具数据、格式、数据库附件、历史快照与 5.0 编辑结果。脚本副本仅更改仓库定位并限制请求到回环站点。|
|Docker 服务|webdav.log 初次在 test-webdav.cjs:213 失败。修正检查范围后 docker-dav.log 首行 PASS Docker WebDAV and local storage。后续浏览器部分在 test-browser.py:59 失败。未构建或启动容器。|
|浏览器初查|临时副本 docker-check.log 在桌面尺寸复现令牌回填旧断言，正式 390 × 844 非手机浏览器同样复现。docker-ui1.log 通过上传、下载、无效凭据、断开和设置后，因隐藏的 #cloud-state 已 synced 却不可见而超时。docker-ui2.log 和 docker-local1.log 通过共享历史，但以空的密码框内容检查包含关系会永远命中空串。改用原始随机令牌比对实际 private-base 和 localStorage，令牌值不写入日志。|
|Docker 浏览器复测|docker-ui3.log、docker-local2.log 分别为 WebDAV 与本地存储，均退出码 0。390 × 844 非手机页面上传、下载、设置、无效令牌、保留本地副本均通过。双会话验证历史索引按需读取、恢复副本和删除共享版本、授权会话刷新、离线合并、冲突选择、确认保存后断开及本地修改不再上传。此项不覆盖真机手机或公网。|

## 恢复、测试与发布命令

在仓库根目录的 PowerShell 执行。恢复工作现场只检查状态，保留主任务并行修改。

```powershell
git status --short -- docker device-service/test-reconnect.py docs/5.0/route-c-platform-checks.md
$d = 'test-results/refactor5/route-c-platform-1798376930817'
$env:NKDB_TEST_WEB_ROOT = (Resolve-Path next/dist).Path
$env:CARGO_NET_OFFLINE = 'true'
$env:CARGO_TARGET_DIR = (Resolve-Path $d).Path + '/target'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--disable-background-networking --no-proxy-server --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost"'
```

测试使用现有本机依赖、冻结旧版和只读标准版前端，结果见上表。docker-local-only.py 通过 runpy 调用正式 docker/test-browser.py，Chrome 将 nkdb.test 映射至回环站点，后端使用临时数据和合成凭据。附加拦截器挂在 Browser.new_context，原脚本使用 Browser.new_page，未核验浏览器全部后台请求。工作区测试还需要在证据目录下保留 next/electron-reader.cjs 和 desktop/node_modules/electron/dist 的副本，供隔离导入夹具使用。

```powershell
npm --prefix device-service run check
python "$d/device-local-only.py" protocol
python "$d/device-local-only.py" reconnect
python device-service/test-lifecycle.py
python tools/migration/parity.py
python "$d/restart.py" "$HOME/NKDB-baselines/5.0-eef40a9-20261227/reference/next/dist"
node docker/test-webdav.cjs
python "$d/docker-local-only.py"
python "$d/docker-local-only.py" --local
cargo test --locked --offline --manifest-path "$d/next/src-tauri/Cargo.toml" --target-dir "$d/geometry-target" -p nkdb-geometry -j 1
cargo test --locked --offline --manifest-path "$d/next/src-tauri/Cargo.toml" --workspace -j 2
& "$d/next/smoke.ps1" -Restart
& "$d/next/smoke.ps1" -Restart -Exam
python "$d/latest-check.py"
& "$d/next/smoke-latest.ps1" -Restart
& "$d/next/smoke-latest.ps1" -Restart -Exam
```

发布命令不适用，未执行。

## 19:35 并行平台复查

[第 8 组](../../test-results/refactor5/rc-parallel-1901/8/notes.md) 的 Chrome、Edge、Firefox、WebKit 双版模拟各 26 例通过。Firefox、WebKit 先前同一用例误放行，修正 Linux 桌面站点提示查询的触发方式后复测。平板、折叠屏继续例外，无法仅从尺寸判断实际设备。工具栏 390×844 英文、527×1224 意大利语、1440×900 英文通过。保留真实折叠姿态、不同系统键盘和实机体验的验证缺口。
