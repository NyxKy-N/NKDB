# 路线 C 的 Android 首次同步与回传

## 问题与状态

历史证据见 [validation.md](validation.md)。Android 36 临时模拟器上一次在首笔同步报告 `AssertionError: (1, 0, 0)`。发送端有一版，接收端与回执均为零。这组计数不能区分信令、候选路径、通道启动、校验、写入或确认失败。尚未证明原因。

本轮于 2026-12-27 进行静态审查、修改和测试代码编写。按先实现、后集中验证的约定，没有执行构建、检查、测试、模拟器启动或 Docker 操作。以下为待验证的风险和实现。

## 风险、保护与验证入口

|优先级|触发条件与用户影响|保护与测试|
|---|---|---|
|P0|A 经 B 向 C 转发时 A 已被撤销或项目被暂停，B 仍可信，旧流程在异步读块和解压后可能继续发送或写入|link.js 在分片发送、接收、写入和确认前分别检查设备、原作者、项目和权限。vault.js 解压校验后在开启写事务前再次检查。relay-policy.test.ts 覆盖拒绝、重试、过期回执、最终包长度及成功顺序|
|P0|停用、休眠或退出发生在授权轮询或局域网发现途中，迟到结果可能重新缓存授权或接管连接|engine.js 按轮次丢弃失效结果并释放新到的发现句柄。sync-cycle.test.ts 覆盖停用、退出、冻结和恢复|
|P1|本地项目读取、合并或配额失败，已由自托管服务出队的信令未交给传输层|服务轮询后先消费信令，收到信令时延后可选清理。验证本地读取失败仍向传输层交付一次。新版本写入和回读完成且回执发出后立即通知其他已打开的通道|
|P1|目标设备刚被撤销，发信令时服务返回 403，客户端误将本机身份清除|停止现有连接并清理缓存授权，再以观察者身份核对本机权限。可信时保留登录并按退避策略重试。本机 401、403 仍停止同步。sync-cycle.test.ts 分别验证两种 403|
|P1|短暂断网或服务 503 令 Android 通知停止，后台活动无法自行重新启动服务|main.js 与 engine.js 的 companionService 只为已运行、已获授权且仍开启后台同步的同一会话保留服务。首次临时网络错误起等待 120 秒，反复失败不延期。恢复后取消等待。停用、退出、撤销、切换会话和关闭页面时立即停止。session 与权限判断不依赖通知状态|
|P1|Android 连接在首次开通或暂时断网后漏发，或网络不支持所选候选路径|channel-lifecycle.test.ts 覆盖单次启动、连接与渠道状态、恢复重扫、跳过和写入失败。模拟器必须走真实 WebRTC，按直连与可选本地中继两组分别记录|

保留原始设备签名和版本验证、私有存储格式、分块及回执协议。不会删除已有离线副本。停止同步后未完成的块不算已确认版本，可能保留在本地供重传使用。已开始的本地写事务与之后收到的撤销不是一个分布式事务。撤销的可见时间仍取决于下一次有效轮询，原有显式启用的离线局域网信任时限仍适用。

## 工作现场与复查范围

项目根目录为 `.`，沿用 `refactor/nkdb-5.0` 工作树的未提交变更。Android 原生工程由 `android-companion/app/build.gradle.kts` 将 `next/device-sync` 打包为 WebView 资源。此次收发改动落在 `engine.js`、`link.js`、`vault.js`，前台服务调度入口在 `main.js`。保留 Kotlin 服务、原生密钥、通知和用户授权路径。移动网页限制与独立应用分别验收。

夹具入口为 `device-service/android_fixture.py`、`device-service/test-flow.py` 和 `tools/migration/companion_emulator.py`。仅使用独立包、合成账户、内存服务和临时浏览器配置。正常日志只写设备侧别、阶段、时间、能力布尔值、候选种类和数量。禁止保存原始信令描述、候选地址、身份标识、凭据、项目数据及完整回调。关闭 Playwright 详细协议日志。

1. 在 A 授权 B 后核对信任计数、主连接轮询、已保存的同步及接收偏好、后台设置、连接能力和前台服务。若设备未就绪，记录该阶段并保留失败。
2. 记录 offer、answer、信令送达数量、候选分类、ICE 与通道事件。只有主机候选或 mDNS 标识不等于已证明网络不可达。若已有连接，继续查发送和接收方向的控制消息、落盘块、版本数和回执数。
3. 每跳上限 78 秒，分别检查 A→B、完整重启 B、B→C、C→B、B→A。完整重启要求进程更换、身份一致、偏好和版本持久化。回执须来自本跳接收设备，分支与版本集合不可产生重复。对 C 和最终 A 再核对四工具引用、固定 SQLite 和置顶历史。
4. 可选中继组只作用于临时浏览器和测试 WebView 的连接构造参数，保留真实协商、数据通道和应用层认证。两台独立 coturn 使用一次性配置和隔离网络，TCP 入口只绑定宿主回环。每跳双方均须有本地中继候选实际获选的证据。此组不替代直连、真实局域网或跨网结果。

## 下一步及命令

待整体集中验证时，使用已准备好的依赖、Windows Android SDK 36 及隔离的标准网站构建。服务在 localhost 4174 提供被测构建。以下命令均未执行。

~~~powershell
npm --prefix next run test -- channel-lifecycle relay-policy sync-cycle
python -u device-service/test-flow.py
gradle -p android-companion --offline -PnkdbFixture=true testDebugUnitTest assembleDebug
$fixture = (Resolve-Path android-companion/app/build/outputs/apk/debug/app-debug.apk).Path
$env:NKDB_TEST_RELAY = '0'
python -u tools/migration/companion_emulator.py $fixture
~~~

另开独立终端，在本机已有 Docker 和 `coturn/coturn:alpine` 镜像时运行可选网络对照。禁止拉取镜像。后台驻留场景在单独的直连复测中设置 `NKDB_BACKGROUND_SECONDS`，不可将计时结果并入普通组。

~~~powershell
$fixture = (Resolve-Path android-companion/app/build/outputs/apk/debug/app-debug.apk).Path
$env:NKDB_TEST_RELAY = '1'
python -u tools/migration/companion_emulator.py $fixture
~~~

在独立终端设置 `$env:NKDB_TEST_RECONNECT = '1'` 后重跑直连命令，可单测 B 重启后的后台恢复。隔离代理只让一次主动轮询返回 503，检查 WebView 已进入后台、可信状态暂时丢失、Android 前台服务仍在、下一次有效轮询恢复和版本不变。正常直连组不注入错误。单测另覆盖短暂中断、连续失败不延期、切换会话、关闭后台同步及撤销。120 秒由页面计时器调度，系统冻结 WebView 时可能延后，原 45 秒收发门槛和 Android 原生超时规则不变。长时间离线时需用户再次打开应用，系统强制停止后不承诺后台自启。

待验证项包括 Android 真机、不同 WebView、网络切换、长时间后台、跨网、启动时 Docker 内部网络的端口映射和并发撤销。缺少工具或设备时按实际阻塞记录。若对照初始化失败，不能将其并入普通设备连接失败。测试中断后仅核对该次临时模拟器、网络与容器的归属，禁止清理无关资源。

## 恢复与发布

对照 [替换范围](route-c-replacement-scope.md) 和改前快照按模块回退，保留其他未提交改动。恢复后用相同两组隔离环境分别复查。未修改生产配置，未推送或发布。发布命令不适用。
## 2026-12-27 集中验证补记

本节更新上方的静态阶段状态。项目根目录为 .，分支 refactor/nkdb-5.0。未提交、推送或发布。

- [首轮全量单测日志](../../test-results/refactor5/route-c-1359/unit1.log) 保留了 105 项中 3 项失败的结果。两项出现 `WS is not defined`，一项期望 `[[true]]` 却得到 `[]`。三项都在工作区采集时提前中止，未到达期望的配额或可信状态。
- Vitest 的 Node 环境用独立 EventTarget 模拟了 window。浏览器中 window.WS 和全局 WS 会引用同一工作区，原测试只安装了前者。仅在 next/spec/sync-cycle.test.ts 的 setup 中增加同一对象的全局绑定，沿用原来的测试后清理逻辑。未调整任何断言或生产同步协议。
- 在根目录执行 `npm --prefix next exec -- vitest run spec/sync-cycle.test.ts spec/relay-policy.test.ts spec/channel-lifecycle.test.ts`，退出码 0。[复测日志](../../test-results/refactor5/route-c-1359/sync-fixture2.log) 记录 `Test Files 3 passed (3)`、`Tests 32 passed (32)`。本次仅为单测，不代表 Android 首次同步、后台恢复、浏览器回环或真实设备验证通过。设备与平台下一步沿用前节命令，主交接汇总全量测试。

### 临时 Android 36 直连验证

- [离线 Gradle 日志](../../test-results/refactor5/route-c-1359/gradle.log) 显示 `BUILD SUCCESSFUL in 8s`，SignatureFormatTest 2 项通过。取独立 fixture 调试 APK 副本，执行前比对 SHA-256。WebView 与 Chrome 使用本机合成账户、内存服务和临时配置。未使用真机、生产服务或中继。
- [默认直连日志](../../test-results/refactor5/route-c-1359/avd-direct1.log) 显示 `A-B deadline 78.0`，`AssertionError: (1, 0, 0)`。双方各发出和收到三轮信令，桌面端有三次 mDNS host，WebView 有三次 host。桌面端两次断开并失败，WebView 未记录 ICE 状态变化，双方都未记录通道打开。失败发生在传输开始前，无法由本组判断数据落盘或回执逻辑。
- 在 `device-service/test-flow.py` 新增独立对照组。仅在 Android 临时模拟器直连且显式指定 `NKDB_TEST_AVD_HOST=1` 时，给本机测试页虚拟麦克风权限以观察 Chrome 的 host 候选变化。使用虚拟媒体设备，不调用媒体采集。保留原始信令、真实 WebRTC、原始断言与超时上限。普通直连、浏览器和中继组不启用该对照。

- [桌面 host 直连对照日志](../../test-results/refactor5/route-c-1359/avd-host2.log) 记录 `PASS A-B-restart-C-B-A, four editors, SQLite, pinned history, receipts and no duplicate revisions (webview-direct-host-control)`，退出码 0。A→B、B→C、C→B、B→A 分别在 22.71、17.90、17.87、11.39 秒收到目标设备回执。每跳双方均记录 direct，未记录 mDNS 或 relay。Android 完整进程重启后身份、偏好、块和版本一致。登出与受保护路由检查通过。两台临时模拟器均已退出，虚拟盘自动清理，临时启动日志保留。

对照结果把问题缩小到模拟器与浏览器的候选地址和网络可达性。没有单独测量 mDNS 解析结果，也不能把对照通过记为默认直连或真机通过。产品已有会话级 STUN 和 TURN 设置，建议在仅有 host 候选且协商重复失败时说明数据通道未建立，链接到现有设置，保留用户主动选择。不要为此向真实用户请求媒体权限、禁用浏览器隐私机制或默认开启公共中继。此轮只增加测试参数，未改生产网络逻辑。

在项目根目录保持标准版 localhost 4174 服务运行，独立 PowerShell 窗口使用同一份 APK 副本。将下方 `NKDB_TEST_AVD_HOST` 改为 `0` 可复测默认组。

~~~powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA/Android/Sdk"
$fixture = (Resolve-Path test-results/refactor5/route-c-1359/fixture-pass1.apk).Path
$env:NKDB_TEST_RELAY = '0'
$env:NKDB_TEST_RECONNECT = '0'
$env:NKDB_BACKGROUND_SECONDS = '0'
$env:NKDB_TEST_AVD_HOST = '1'
python -u tools/migration/companion_emulator.py $fixture
~~~

### 本机 TURN 对照受阻

[第三轮日志](../../test-results/refactor5/route-c-1359/avd-localturn3.log) 记录 Android 36 安装成功、WebView 就绪，随后出现 `no public port '3478/tcp' published`，退出码 1。该组未进入应用层同步。复测时在上段执行 Python 前设置以下变量，仅使用本机 Docker 管道和已缓存镜像。

~~~powershell
$env:DOCKER_CONTEXT = $null
$env:DOCKER_HOST = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$env:NKDB_TEST_AVD_HOST = '0'
$env:NKDB_TEST_RELAY = '1'
~~~

在同一内部网络配置下，以缓存的 coturn 镜像只运行 sleep 复现。Docker 返回 `internal=true driver=bridge`，`running=true requested={"3478/tcp":[{"HostIp":"127.0.0.1","HostPort":""}]} allocated={"3478/tcp":[]}`。本机 Docker 未把请求的端口映射到回环。没有放宽网络隔离，也没有公开端口。该组和复现用容器及网络均已清理，复现清理退出码均为 0。三轮临时 AVD 目录中只留下 boot.log，不含临时凭据文件和模拟器用户磁盘。启动日志不附入项目。

下一步需在保持回环隔离的条件下验证本机转发方案。真实局域网、跨网、真机、后台驻留、503 中断与恢复未在这三轮执行。回退仅需取消 `NKDB_TEST_AVD_HOST` 或撤回 test-flow.py 中该参数、Chrome 虚拟媒体设置和对照标签，保留其他已有改动。未提交、推送或发布。

### 后续产品修复与专项验证

在上述三轮模拟器验证结束后，新增了重复直连失败的诊断和可选设置入口。上方的三轮日志均早于此项改动，不能作为新版提示的实测结果。

- `next/device-sync/link.js` 对每个仍有权限、在线的设备分别归类。已成功发出信令、双端描述存在、协商状态稳定、已收集完候选、两端都只有 host 类型、无自配 ICE 服务且当前连接从未成功时，连续两次满足条件的失败或超时才提示上次未建立通道。诊断只保存原因分类和是否满足条件的布尔值。原有信令所需的临时描述不复制到诊断、日志或存储中。
- 成功连接、打开通道、重设传输配置、撤销、离线或关闭时清除连续失败记录。已打开的通道后续遇到连接失败时显示传输中断，提示核对最近确认副本。仍保留授权、凭据、服务不可达和信令错误，暂停、重试中或授权不满足时隐藏新入口。
- `next/device-sync/main.js` 在账户诊断和设备卡片提供中、英、意三语提示。设备卡片的“网络设置”仅展开现有传输设置并聚焦 STUN 输入框。用户仍需手动填写、应用，未增加服务、媒体权限或修改原有收集时限、重试间隔和授权策略。
- `next/spec/direct-diagnostics.test.ts` 新增 15 项。根目录执行 `npm --prefix next exec -- vitest run spec/direct-diagnostics.test.ts spec/channel-lifecycle.test.ts spec/sync-cycle.test.ts spec/relay-policy.test.ts`，退出码 0。[专项日志](../../test-results/refactor5/route-c-1359/direct-diagnostics1.log) 显示 `Test Files 4 passed (4)`、`Tests 47 passed (47)`。

本次专项验证限于单测，未单独构建或启动模拟器。下一步由主任务核对标准版、Exam 和实际 UI。默认模拟器网络仍可能无法直连，提示不保证网络可达，也不推断 mDNS 是唯一原因。回退时仅撤回上述两个模块的诊断和入口，以及对应专项测试，保留授权、重试和原有传输设置。无发布操作。

### 本机 TURN 独立预检与对照

针对已复现的 Docker 内部网络不分配回环映射问题，另建 `tools/migration/route_c_turn.py`。只有同时启用下列两个测试开关时，`tools/migration/companion_emulator.py` 才会使用该路径。默认直连与原端口映射组保留。生产端的 ICE 服务、媒体权限、候选收集和身份校验未改。

夹具仅访问 Windows 的本机 Docker Desktop Linux 命名管道，要求已缓存 `coturn/coturn:alpine` 且镜像包含 BusyBox 的 nc。使用无发布端口的临时内部桥接网络，核对仅有两个本轮容器。两处随机监听仅绑定 127.0.0.1，分别通过容器标准输入输出接到该容器自己的 3478 端口。测试结束后回收两处监听、子进程、容器、网络与临时配置。单独预检只在空白 Chrome 页面里核对双方获选 relay 与真实数据通道回显。通过预检后仍须使用 AVD 核验四跳传输及进程重启。

根目录 .，新 PowerShell 会话执行。原 APK 只能验证旧应用，修改 WebView 代码后应使用新建的隔离 fixture APK。

~~~powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA/Android/Sdk"
$env:NKDB_TEST_RELAY = '1'
$env:NKDB_TEST_RELAY_STDIO = '1'
$env:NKDB_TEST_AVD_HOST = '0'
$env:NKDB_TEST_RECONNECT = '0'
$env:NKDB_BACKGROUND_SECONDS = '0'
python -u tools/migration/route_c_turn.py
if ($LASTEXITCODE -eq 0) {
    $fixture = (Resolve-Path android-companion/app/build/outputs/apk/debug/app-debug.apk).Path
    python -u tools/migration/companion_emulator.py $fixture
}
~~~

2026-12-27 15:46 完成验证。以上两步实测通过。AVD 使用本轮 build8 与 gradle8 生成的 fixture APK 的新副本，复制后校验 SHA-256 与原文件一致。实际执行路径为 `test-results/refactor5/route-c-1359/fixture-candidate8.apk`。回退仅需在独立会话关闭 `NKDB_TEST_RELAY_STDIO` 以复用原对照，关闭两个测试开关可恢复默认直连。无发布操作。

- [本机预检](../../test-results/refactor5/route-c-1359/turn-preflight1.log) 退出码 0，原始结果为 `PASS isolated TURN, two relay allocations, channel echo and cleanup`。
- [隔离 AVD 四跳](../../test-results/refactor5/route-c-1359/avd-localturn4.log) 退出码 0。Android 36 WebView 具备真实数据通道，首次收到版本后强停并验证新进程保留身份、偏好、块和同一版本。A→B、B→C、C→B、B→A 分别在 21.65、17.89、19.76、5.52 秒后收到目标版本回执。四次确认双方均记录 both-relay，没有 direct。四工具、SQLite、置顶历史、无重复版本、登出和受保护路由通过。
- 进程退出后，本轮的临时 Docker 网络与容器、模拟器进程及 TURN 临时配置目录均无残留。临时模拟器目录只留 boot.log。该组覆盖本机双中继控制路径，原默认直连首跳失败仍保留。没有改动默认网络设置，也未检验真机、异网、长期后台和运营商路由。

### 12 月 27 日 Android Wi-Fi 多播短测

- 既有 Discovery 只在可选局域网发现运行时申请多播锁。普通在线同步使用 Wi-Fi 时，来自已信任设备的 .local 主机候选也可能需要接收 mDNS 响应。新增 IceMulticast.kt 和 MainActivity.kt 两个桥接方法，在 link.js 已验签且会话匹配的远端描述中发现此类候选时才向 Android 申请。桥接只传原生临时编号。没有添加权限、地址解析、服务器或更改 SDP。运行时检查 Wi-Fi 和已有多播权限。未获锁时使用原 WebRTC 路径。每个申请在通道打开、ICE 连接、丢弃、异常或 Activity 销毁时释放，原生 12 秒超时兜底，最多 8 个并存。
- 根目录在缓存 Gradle 9.7.1 下执行 gradle -p android-companion --offline -PnkdbFixture=true testDebugUnitTest assembleDebug lintDebug，通过。日志目录为 [direct-rc-1810](../../test-results/refactor5/direct-rc-1810/)。vitest.log 初次新测试因模拟依赖漏配 vault.db 失败，补齐夹具后 vitest2.log 为 5 文件 52 项通过。新增篡改描述拒绝用例后 vitest3.log 单独执行 spec/ice-multicast.test.ts 六项通过，文件 ESLint 通过。
- 本轮复核两个前端构建入口均带有 beginIceMulticast。隔离 APK 副本在新建 Android 36 Wi-Fi 模拟器通过 python -u tools/migration/companion_emulator.py test-results/refactor5/direct-rc-1810/fixture.apk 安装。NKDB_TEST_RELAY、NKDB_TEST_AVD_HOST、NKDB_TEST_RECONNECT 和 NKDB_BACKGROUND_SECONDS 均设为 0。仅用本机虚构账号。采样 dumpsys wifi 只保留 nkdb-ice 出现次数，见 locks.log。持锁及随后释放已观测，首次 mMulticastEnabled 1、mMulticastDisabled 1。该日志仅在模拟器存活期间有效，退出后停止独立观测进程。
- [默认直连日志](../../test-results/refactor5/direct-rc-1810/avd.log) 退出 1。A-B deadline 78.0，双方各收两次信令，桌面发出两次 .local 主机候选，WebView 返回两次主机候选，未建立数据通道，AssertionError (1, 0, 0)。本次未执行第二跳及后续动作。锁可工作但无法证明 mDNS 通过模拟器 NAT 可达。上次虚拟媒体和 TURN 对照均不计作本次通过。临时模拟器已退出，无真实设备或跨网结果。
- 下一步需在同一 Wi-Fi 的真实 Android 及桌面复测默认候选。保留原始判定，不自动开放麦克风或写入第三方服务器。回退时仅撤回 link.js 新增的 setRemote 包装和释放调用、MainActivity.kt 的对应桥接与清理、IceMulticast.kt 及对应专项测试，再构建 Android 和标准包。

### 2026-12-27 18:51 同网 Android 真机默认直连

**实测环境与范围。** 一台已授权调试、未锁屏、与 Windows 同私网的 Android API 37 手机，独立 app.nkdb.companion.fixture 调试包。测试前确认包不存在，pm 帮助标明 -R 禁止覆盖，使用 adb install -R --user 0，不带 -g。前台服务照常启动，测试包保持系统原有的通知权限决定，不弹额外授权对话框。生产包仍按原行为申请通知。未向真机发送 HOME 键、解锁、重启设备或修改系统配置。仅强停测试包，完成后卸载并再次确认包不存在。A、C 为临时 Chrome 配置。登录与信令通过测试桥访问本机隔离服务，Android 与 Chrome 之间的项目传输用默认 WebRTC，无 TURN、虚拟媒体、真实 OAuth 或个人项目。

**失败过程。** 目录 [direct-rc-1838](../../test-results/refactor5/direct-rc-1838/) 保留每次记录。首次 Gradle 未设置 SDK，使用 Android Studio JBR 和本地 SDK 后离线构建正常。phone.log 首次安装失败，输出未保留系统错误码，无法追溯具体原因。相同安装条件后续可用。phone2.log 已得到新进程但 22 秒内无可见状态节点，phone3.log 桌面授权按钮等待 9 秒超时。设备界面遇到正在运行的轮询时，手动刷新曾提前返回旧列表。engine.js 现将同期显式刷新合并为一次紧接原轮询的刷新，停止时释放等待者，授权失败不重启连接。单测覆盖重入、停止、403、503，不据此断定此前每次授权失败都由该问题导致。

**确认并修复。** [phone4.log](../../test-results/refactor5/direct-rc-1838/phone4.log) 重新从 IDB 读取已登录会话并用 observer 核对信任成功。强停后新进程显示 origin=False、loginDb=True、dataDb=True、login=True、status=False。登录库和项目库存在，WebView 丢失了 localStorage 中刚选择的服务来源，导致进入登录而未到连接阶段。account.js、main.js、public-auth.js 将 Android 所选服务写入独立严格事务，只记规范来源和版本；不复制会话、票据或项目。存在新记录时不搜索其他服务，未迁移时保留旧选择。注销写入停用标记，旧服务晚到的退出不能抹掉另一服务的选择。夹具调用产品选择入口，启动诊断只记录布尔值，保留原检查及截止时间。

**真机修复结果。** [phone5.log](../../test-results/refactor5/direct-rc-1838/phone5.log) 退出 0，[四跳汇总](../../test-results/refactor5/direct-rc-1838/summary.json) 记录首次批准后和 A→B 首次同步后两次新进程。两次 origin、loginDb、dataDb、devices、status 均为 True。第二次恢复同一身份、配置、版本及块。A→B 21.13 秒、B→C 14.44 秒、C→B 10.68 秒、B→A 8.70 秒，均收到对应回执。每跳至少一端报告 direct，B→C 当时仅发送端已有此统计，未检测到中继计数。四工具、SQLite、置顶历史、版本去重、退出和受保护路由均通过。测试包 selection.apk 的 SHA256 为 9E9E189492C2F4C1CCC60316E88328434975C07B8AEBF3DFD17E006881769218。对应 gradle4.log 构建、单测、Lint 通过，sync4.log 四个测试文件 52 项通过。该实机结果早于后续对 localStorage 缓存配额失败路径的补充。此前 AVD NAT 默认直连失败仍保留，跨网、长时间后台、真实提供商、手机厂商省电策略未在此组验证。

**复现与回退。** 从仓库根目录设置 ANDROID_HOME 为本地 SDK、JAVA_HOME 为 Android Studio 的 jbr，缓存 Gradle 9.7.1 执行 gradle -p android-companion --offline -PnkdbFixture=true testDebugUnitTest assembleDebug lintDebug。仅在授权的可用同网测试机上、确认原测试包不存在和 4174 稳定后运行 python -u tools/migration/companion_lan.py --physical-lan <本次独立APK路径>。脚本无自动授权，前台测试会短暂打开独立测试包。回退需一并还原 device-service/android_fixture.py、MainActivity.kt 的 fixture 差异、账号来源读写与 engine.js 显式刷新处理，按需恢复旧测试依赖。不要清理真实设备数据。未提交、推送或发布。

### 服务地址缓存写入失败的补充修复

真机四跳通过后，补处理 Android IndexedDB 已提交、localStorage 镜像因配额不足而写入失败的情况。此时保留持久化选择，以当次内存中的同一地址显示表单，并供下次切换时记录旧服务。仍只按有效持久化记录或迁移前规则恢复登录。浏览器未使用该独立存储，写入失败保留异常。next/spec/companion-origin.test.ts 增加镜像失败、旧地址未被采用、退出及浏览器错误传递验证。最终 [176 项单测](../../test-results/refactor5/rc-resume-1837/testChoice.log)、[浏览器四跳](../../test-results/refactor5/rc-resume-1837/flowChoice.log)、[手机端浏览器隔离登录](../../test-results/refactor5/rc-resume-1837/phoneChoice.log) 通过。未再次安装真机测试包，不能把镜像失败单测记作真机覆盖。

## 19:35 并行核对

[第 3 组](../../test-results/refactor5/rc-parallel-1901/3/summary.md) 记录 15 项真实 IndexedDB 故障测试和修复后四跳。错误版本及排队后已撤销的写入不回执。重连只重取缺少或损坏的数据块。浏览器回环 A→B、完整重启 B、B→C、C→B、B→A 分别 14.14、10.76、1.14、1.00 秒。逐跳重新读取四个工具、SQLite、置顶历史和版本，不把此前 Android 实机结果沿用给此版。

## 默认模拟器复测

本轮 [AVD 输出](../../test-results/refactor5/rc-parallel-1901/3/avd1/avd.log) 首跳失败。隔离 APK 的 assembleDebug、testDebugUnitTest 通过。双方各收到两次信令，桌面两次 peer-failed，WebView 未建立数据通道。78 秒时 A 有 1 版，B 和回执均为 0。B 进程重启及后三跳未达。A 已在本轮第三次构建登录后共享目录才切换至候选 5，首跳未创建新页面。按失败保留，不能作为同一候选的完整四跳证据。未申请虚拟媒体权限、切换中继或操作真实手机。
