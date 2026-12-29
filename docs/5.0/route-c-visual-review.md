# 保存动效严格截图复查

## 问题与待办

2026-12-27，.，refactor/nkdb-5.0，eef40a9 的未提交工作树。核对第八次构建出现的四处早期帧差异。已完成现有 PNG 与绝对差图的只读复核。新增显式主题双拍工具，长测期间暂未运行，未更改产品源码、首页或像素门槛。

## 当前进度和证据

表中目录均位于 [test-results/refactor5](../../test-results/refactor5/)，本轮子目录为 [route-c-1359](../../test-results/refactor5/route-c-1359/)。原始 [默认主题日志](../../test-results/refactor5/route-c-1359/light8.log) 和 [深色日志](../../test-results/refactor5/route-c-1359/dark8.log) 都返回 1。两版各时点 PNG 均按 RGB 原尺寸比较。两工具两主题 2050 ms 的最终复原帧均相同。

|工具、主题与时间|变化像素数 / 最高通道差|额外比对|
|---|---:|---|
|designQT 深色 [750 ms](../../test-results/refactor5/route-c-1359/dark8/ra-diff-750.png)|1044 / 5|[本轮新版](../../test-results/refactor5/route-c-1359/dark8/ra-after-750.png)、[上轮冻结版](../../test-results/refactor5/route-c-1359/dark/ra-before-750.png) 和 [上轮新版](../../test-results/refactor5/route-c-1359/dark/ra-after-750.png) 的 PNG 字节完全相同。仅[本轮冻结版](../../test-results/refactor5/route-c-1359/dark8/ra-before-750.png)不同。两次冻结版的绝对差图与本轮差图逐像素完全一致。冻结版自身的变动可复现这一整幅差图。|
|designER 默认主题 [187.5 ms](../../test-results/refactor5/route-c-1359/light8/er-diff-187.5.png)|38 / 1|[新版](../../test-results/refactor5/route-c-1359/light8/er-after-187.5.png)与冻结版自对照的[第一张](../../test-results/refactor5/route-c-1359/self/er-before-187.5.png)、[第二张](../../test-results/refactor5/route-c-1359/self/er-after-187.5.png)均字节一致。原对照的 [before](../../test-results/refactor5/route-c-1359/light8/er-before-187.5.png) 与这三张不同。|
|designER 深色 [375 ms](../../test-results/refactor5/route-c-1359/dark8/er-diff-375.png)|2 / 1|右栏物理像素 (2208,715) 和 (2786,715) 有变化。[此前 gl6-dark](../../test-results/refactor5/gl6-dark/er-diff-375.png) 与本轮差图完全一致。该现象早于本轮，尚不能确定原因。|
|designER 深色 [750 ms](../../test-results/refactor5/route-c-1359/dark8/er-diff-750.png)|9 / 1|差异框为 (543,292) 到 (590,339)，右下边界不含。[本轮冻结版](../../test-results/refactor5/route-c-1359/dark8/er-before-750.png) 与[上轮冻结版](../../test-results/refactor5/route-c-1359/dark/er-before-750.png)一致。[新版](../../test-results/refactor5/route-c-1359/dark8/er-after-750.png) 这次出现差异，现有自对照不足以确认原因。|

以上解释不撤销原始失败。跨轮比对只能确定像素关系，不能单独判断硬件、浏览器或代码责任。[原定位脚本](../../tools/migration/visual_gpu.py) 仅在 850 ms 之后且 2050 ms 之前替换精确时点的 Worker 位图。[产品计时](../../next/device-sync/aurora.js)在 750 ms 到达缩放最小值，850 ms 开始彩光。750 ms 的页面画面仍可能受缩放栅格和预备合成影响，不能由差异框推定 GPU 光场造成回归。

## 工作现场与验证口径

[独立复核脚本](../../tools/migration/route_c_visual_repeat.py) 复用原始浏览器场景和 17 个定位点。默认旧入口仍按原规则检查 0 至 850 ms 和 2050 ms。新入口保留系统偏好暗色，按组显式设置应用为 light 或 dark，关闭自动主题和高对比。确认主题切换结束后，核对根节点 data-theme、计算后的 color-scheme、ws-dark、ws-contrast 及系统偏好。每张截图前重复核对。实际主题实现见 [boot.js](../../assets/js/boot.js)。不能从原默认组目录名推断已经核实浅色。

同版双拍的 before 与 after 是同一端口两次独立页面加载，全部 17 个定位点均严格检查零差异。指定候选版后，两个版本分别双拍，额外比较两组第一张与两组第二张。跨版本仍按原时点断言，其他时间逐张记录原始差图。不会从多次采集中挑选最接近的图。未生成的图、尺寸不符、资源首尾变化、子进程错误或门槛内任意差异均判失败。截图为暂停定位，实播交接另见 [运行记录](route-c-results.md)。

## 下一步计划与恢复、测试和发布命令

在根目录用 PowerShell 确认 4524 为同一冻结目录，4518 为待比对构建。保持构建资源不变。长测结束后选择以下命令之一，输出目录不能已存在。双版命令覆盖单版复核。结果见新目录内的 start.json、results.json、各组日志与 PNG。先看 runs 和 assetsUnchanged，再查 failures 里的 pair、route、ms、changed、peak、bounds 和缺失条目。

~~~powershell
git status --short --branch
python tools/migration/route_c_visual_repeat.py test-results/refactor5/route-c-frozen-repeat --frozen 4524
python tools/migration/route_c_visual_repeat.py test-results/refactor5/route-c-two-build-repeat --frozen 4524 --candidate 4518
~~~

这两条采样命令在本次只读分析期间未执行。恢复原测试入口时不设置 GPU_VISUAL_THEME，并直接使用原 visual_gpu.py，保留上述记录。不需要回滚产品。发布不适用，未提交、推送或发布。

## 双版本重复截图复查

运行 python tools/migration/route_c_visual_repeat.py test-results/refactor5/route-c-two-build-repeat --frozen 4524 --candidate 4518，退出 1。[原始 results.json](../../test-results/refactor5/route-c-two-build-repeat/results.json) 和截图保存在输出目录，资源首尾稳定。明暗两套主题、er 与 ra、17 个时间点、每点四种配对，共 272 组。重新统计全部 rows，216 组逐像素一致。此前用总数减去失败数得到的 264 包含了 48 组重设计区的差异。

|比较范围|总计|逐像素一致|有差异|
|---|---:|---:|---:|
|同版双拍全时段|136|129|7|
|跨版 0 至 850 ms 及 2050 ms|56|55|1|
|跨版 875 至 1850 ms|80|32|48|

前两项合计 184/192 达到严格零差异。8 组差异最大通道差均为 1，旧版自比 3 组，新版自比 4 组，跨版本仅浅色 er 187.5 ms 有 1 像素不同。750 和 2050 ms 全部一致。6 组自比差异位于 er 的 375 和 843.75 ms，在浅色和深色 375 ms 仅出现在物理行 715，浅色 843.75 ms 仅出现在物理行 716。冻结版和新版在这几个时点的两次同序号截图分别一致。现有数据无法确定差异来自代码还是渲染波动。

第三项跨版重设计区在 875、900、925、975 ms 一致，1050、1125、1250、1450、1650、1850 ms 各 8 组有差异，各时点最高通道差依次为 1、5、39、52、43、14。1125 ms 最多 83399 个像素变化。该区间保留差图，峰值强度与传播验收需另核，不能由原脚本退出状态推断通过。

## 复测方法补正

旧脚本的同版双拍共用 Chrome 进程，可能受第一拍后 GPU 缓存和合成状态影响。显式主题复测改为每次拍摄使用独立 Chrome 进程和新页面，冻结版与候选版执行同一采样顺序、分辨率、主题和时钟。旧入口没有设置 GPU_VISUAL_THEME 时仍复用浏览器。截屏前确认两个暂停时钟、画布连接状态及 Worker 请求 ID、进度和位图，未在 10 秒内收到对应回复则报错。日志增记根缩放和画布透明度。此举控制采样条件，不能证明旧差异的根因。原始断言、基线、画面范围和阈值保留。

复测时沿用双版命令并指定新的输出目录。新增 stats 分列完全一致、未能测量、严格范围变化、重设计区变化。保留每组原始图片及跨版差图，无筛选、重拍替换或容差放宽。

## 保存修复后的独立进程复查

证据位于 test-results/refactor5/rc-flash-1823。visual/light-frozen 首次调用在 875 ms 将旧版 send 的 void 错判为拒绝，修正为仅明确 false 失败，两版都核对实际返回的 id、进度及 bitmap。使用 light-frozen-void 重新采集该组。中断后补 dark-candidate-resume，另两组沿用 visual/light-candidate 及 visual/dark-frozen。join.py 沿用原 compare 合并，[结果](../../test-results/refactor5/rc-flash-1823/joined/results.json) 首尾资源一致，272 组完整，185 完全一致，55 组为重设计区的跨版差异。32 组严格失败，20 组自比和 12 组受保护的跨版差异。浅色 er 850 ms 最大通道差 47 对应 1873 个像素，深色 er 375 ms 最大差 5 对应 1918 个像素，冻结版本自比亦有相同规模差异。新版深色自比最大差 2。不能据此将所有差异归因于新版或全部判为噪声。未替换已有失败截图，未调整阈值。

## 2026-12-27 18:46 独立诊断，暂停截图中的再栅格

本轮试验只回答同一版本在同一时钟是否仍会产生差异。诊断目录 [pixelstudy1837](../../test-results/refactor5/pixelstudy1837/) 保留脚本、日志、图像及分段事件计数。使用 4524 冻结版、Chrome 159.0.8154.113、1440 × 900、DPR 2、浅色 designER 的前 6 个定位点。每个页面在每个时点连续拍摄两次，再用另一独立进程重复。全部为隔离诊断，不替代 272 组验收，不将两张图片中任一张选为正式样本。录制开销使这些时间不能承担帧率验收。

- [原始双拍](../../test-results/refactor5/pixelstudy1837/run.log) 中，两轮在 375 ms 的差异框均为 (110, 528, 392, 529)，750 ms 均为 (44, 1604, 482, 1605)。前后根 scale、两条 paused 动画的 currentTime、顶栏命中对象均相同。独立诊断尝试禁用 partial raster 并等待合成阶段，仍复现同两行。
- [插入点对照](../../test-results/refactor5/pixelstudy1837/caret.log) 表明默认截图每两次有 4 次 style 写入，保留原始插入点时为 0 次，两者均有差异。没有把该选项带入正式采样。
- 首次跟踪未等到数据完成，trace.log 为 0 事件，作废。等待 tracingComplete 后的 [两轮跟踪](../../test-results/refactor5/pixelstudy1837/trace2.log) 首尾均为 RTX 4060 Laptop GPU、ANGLE D3D11，驱动 32.0.16.2101。两轮 [第一份](../../test-results/refactor5/pixelstudy1837/before-trace2.json) 和 [第二份](../../test-results/refactor5/pixelstudy1837/after-trace2.json) 分段计数分别有 913 和 912 个 RasterTask，GpuRasterBuffer::Playback 次数与各自相同。未见切换到软件渲染的证据。两轮各计 96 次 SetViewportRectAndScale 相关事件，截图期间可见多次重新栅格和合成。
- [原生尺寸读取](../../test-results/refactor5/pixelstudy1837/cdp.log) 中，默认启动后页面报告 DPR 2，独立 CDP 会话直接读出的表面却是 1440 × 900，Playwright 截图为 2880 × 1800。独立诊断强制进程比例 2 后，截图间的差异未再复现，栅格任务降为 179 和 209，SetViewportRectAndScale 相关事件各 48 次。但与原始图像最高通道差达 226，禁止以该配置替换原口径。仅设置可见表面大小而保持原 Playwright 截图时，第一轮 6 张首拍均与原始组首拍逐像素相同，连续两拍仍存在差异。独立 CDP 整面读取同样改变原图，均不用于正式验收。
- 目前可确认截图期间发生大量再栅格，尚不能据此锁定 GPU 驱动内部的具体原因。[正式入口](../../tools/migration/visual_gpu.py) 仅增加截图前后焦点、可见性、光场画布、时钟、主题和尺寸校验，保留原浏览器启动参数和截图方式。未改产品视觉、冻结版、采样时点或像素阈值。正式复查结果另列。要撤回新校验，仅回退该脚本 screenshot 调用前后的新增核验。未执行回滚、提交、推送或发布。

### 18:49 原协议测量

使用 [本次合并数据](../../test-results/refactor5/rc-resume-1837/visual/results.json)。四次独立采集均完成，严格断言退出 1。冻结端口 4524，候选为独立 check-r9LsWr/dist 本地服务，首尾资源相同。路线 C 的 er、ra、两种主题、17 个时点、每点四种对照共有 272 组，缺失 0。188 完全一致，55 为跨版重设计范围变化。其余 29 组违反原断言，冻结版自比 10，新版自比 8，受保护的跨版 11。暗色 er 850 ms 跨版有 351 像素变化，最大通道差 53。冻结版同一时点自比峰值也为 53，新版自比最大差 1。不能把不同版本的差异直接视为回归或一致。截图前后焦点、时钟、主题和尺寸校验未发现变化。保留所有差图及原阈值。

本次检视的编辑器、动效、工作区和样式产物与最终标准版一致。[最终文件差异](../../test-results/refactor5/rc-resume-1837/identity-choice.json) 限于设备账号脚本、伴侣应用和两份服务工作线程。该组未验证登录界面。

## 19:39 真实播放与局部空白

候选 5，Chrome 159，标准版端口 4174。[DPR 1](../../test-results/refactor5/rc-parallel-1901/flash5.log) 六页浅深色 12 组共 2442 帧，[DPR 2](../../test-results/refactor5/rc-parallel-1901/flashDpr5.log) Projects 和 Report 浅深色 4 组共 828 帧，全部通过。无局部空白，没有原视图移除或临时旧特效残留。采集流不代表物理屏幕的每一显示帧。暂停定位的像素差单独判断。

### 19:43 严格定位结果

[272 组原始结果和差图](../../test-results/refactor5/rc-parallel-1901/visual/results.json)，4524 对 4518，首尾资源相同。205 组完全相同，53 组为原协议列明的改版段差异，14 组严格失败，缺失 0。冻结版自比 6 组、候选自比 5 组、跨版 3 组。浅色 er 2050 ms 跨版 2 像素、峰值 1。深色 ra 850 ms 跨版 447 像素、峰值 53，843.75 ms 跨版 9 像素、峰值 1。三者在对应的同版自比中均有相同计数及峰值。不能以自比差异免除门槛，也未确定驱动内部原因。visual5.exit 为 1。

### 20:01 候选 6

[flash6](../../test-results/refactor5/rc-parallel-1901/flash6.log) 2455 帧、[flashDpr6](../../test-results/refactor5/rc-parallel-1901/flashDpr6.log) 824 帧均通过。[272 组](../../test-results/refactor5/rc-parallel-1901/visual6/results.json) 198 相同、52 原协议改版段差异、22 严格失败、无缺失。严格失败含冻结版 9、候选 8、跨版 5。浅色 ra 2050 两次各 16 像素峰值 1。深色 ra 850 为 447 像素峰值 53，深色 er 843.75 为 580 像素峰值 8，深色 ra 2050 为 1 像素峰值 1。前两项深色差异在冻结版自比亦有相同计数及峰值。资源首尾一致。四轮原测试退出均为 1，未更改原断言。
