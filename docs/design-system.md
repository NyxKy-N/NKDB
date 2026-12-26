# NKDB 4.x 界面设计系统

本页说明 4.0.3 工作树中的实现。配套 [运行界面对照](handoffs/2026-12-26-nkdb-global-ui/compare.html) 和 [测试与交接](handoffs/2026-12-26-nkdb-global-ui.md)。

## 设计取舍

参考 Apple 的[排版](https://developer.apple.com/design/human-interface-guidelines/typography)、[材质](https://developer.apple.com/design/human-interface-guidelines/materials)、[动态](https://developer.apple.com/design/human-interface-guidelines/motion)和[无障碍](https://developer.apple.com/design/human-interface-guidelines/accessibility)原则。把同一任务的信息放在一起，用字号、留白和位置表达层级，把透明材质留给覆盖正文的临时表面。官网保留原本的双侧标题、漂浮海报、滚动工具展示、折射效果和工作区接续。品牌沿用紫色、中性面板、Space Grotesk 和 Instrument Serif。没有引入 Apple 字体、图形或框架。

## 维护入口

| 层 | 来源与使用方式 |
| --- | --- |
| 基础变量 | preview-motion/tokens.css 定义屏幕间距、语种字距、焦点、曲线和两档阴影。独立首页直接载入，next/stage.mjs 合入 Studio 和网页 Companion，Android 通过 Gradle 同步并由 WebView 白名单放行。 |
| 颜色 | assets/css/theme.css 与既有主题控制 --accent、--accent-ink、--surface、--panel、--ink、--line、--danger。状态保留文字，删除与撤销保留危险语义。供应商按钮不参与通用主色填充。 |
| 轮廓 | next/corners.css 管理内层、普通、菜单、卡片、弹窗。共享预览裁切继承父边界。原生焦点、头像、胶囊和模型语义图形独立。 |
| 排版和密度 | preview-motion/polish.css 管理展示页。next/controls.css、tool-surface.css、workspace-polish.css、surface-motion.css 管理项目、菜单、编辑器和引导。 |
| 异步页面 | next/device.css 和 device-sync/main.js 管理登录、绑定、设备与会话。link.js 在请求下批缺失块时报告本地接收进度。没有新增传输字段。 |
| 反馈 | next/motion.ts、motion-policy.ts、container-motion.ts、dialog-motion.ts 维持调度与取消。workspace-tour.ts 控制教学，device-sync/aurora.js 与 aurora.css 控制边缘光带。 |

## 排版、间距与轮廓

下表来自 Chrome 159，Windows 11，中文，1440 × 900，DPR 1。单位为 CSS px。完整字体栈、边界矩形、阴影与材质见 [原始值](handoffs/2026-12-26-nkdb-global-ui/before/computed.json) 和 [当前值](handoffs/2026-12-26-nkdb-global-ui/after/computed.json)。

| 对象 | 字号 | 字重 | 行高 | 字距 |
| --- | --- | --- | --- | --- |
| 官网中文主标题 | 92.88 | 600 | 104.95 | −3.16 → −1.39 |
| 官网首个段落 | 16 | 450 | 23.36 → 24.8 | 0.16 |
| 项目标题 | 16 → 17 | 650 | 22.4 → 23.8 | −0.24 → normal |
| Google 登录 | 14 | 400 → 550 | 21.7 | normal |
| designER 工具按钮 | 13.5 → 14 | 550 | 17.55 → 18.2 | normal |
| 新建弹窗正文 | 14 | 400 | 21.7 | normal |

- 展示标题拉丁字距从 −0.062/−0.066 em 调至 −0.052 em，中文从 −0.034 em 调至 −0.015 em。界面标题拉丁 −0.025 em，中文 0。数值用等宽数字，用户字段、代码和导出模型保留原有字体处理。
- 4 px 为基础单位。工作区普通按钮及下拉默认 38 px，窄屏或粗指针主操作至少 44 px。密集控件和画布微控件沿用独立尺寸。字段间距 6 → 8，普通控件间距 10 → 12，分组 16，面板 16–24。项目卡片内边距上限 18 → 16，预览下方 14 → 16。编辑器工具栏间距 7 → 8，上下内边距 9 → 8。登录按钮 44 → 48。紧凑工具和画布热区保留独立例外。
- 内层 12、普通 15、触屏 16、紧凑 12、菜单 20、卡片 24、弹窗 30。圆角占用的长度与曲线形状分开控制。以 [连续圆角](https://developer.apple.com/documentation/swiftui/roundedcornerstyle/continuous) 为参考，实测 1.5、1.7、1.9、2、2.2 五组 [样张](handoffs/2026-12-26-nkdb-global-ui/details/)。小控件选 superellipse(1.7)，大面板保留 1.9。理想超椭圆指数大于 2 时，接入直边处曲率趋零。实际栅格由浏览器实现，不保证与原生平台逐像素一致。
- 通过 @supports 选择原生 corner-shape。背景、阴影、边框和 overflow 裁切共用盒子轮廓，子图和按钮伪元素继承。Firefox 159 保留 border-radius 圆弧，无法提供同样的连续曲率。未给画布节点添加 SVG 蒙版。避免用 overflow:hidden 吞掉外部焦点环。
- 导航、浮动、菜单、弹层、提示共用 preview-motion/glass.css。导航底色占比 72% → 80%，浮动 80% → 84%，菜单 86% → 90%，弹层 88% → 90%，提示 83%。滤镜不支持、节能、高对比或减少透明度走实底。登录按钮移除内部背景模糊。浅色与深色表面使用不同阴影，高对比和强制色彩关闭新增阴影。

## 交互和状态

- 账号把身份、指标、登录方式、当前设备操作分开。在线只统计可信在线设备，连接数读 WebRTC 状态。服务不可用的设备数显示破折号。仅剩一个登录方式时禁用解绑并说明原因。Google 与 GitHub 保留品牌路径，固定 21 px，文字与图形间隔 12 px。登录卡片重新渲染时不重复播放入场。
- 设备与项目副本共用列表结构，只有设备显示硬件图标。指纹、授权时间、上次在线和接收确认放在详情。在线、已连接、接收中分别展示，接收计数按块更新，确认回执仍以持久化后的真实事件为准。离线和无法协调时保留原有恢复路径。
- 登录页使用独立全屏 Hero，宽屏按 58% / 42% 分配标题区与登录区，窄屏上下排列。海报为静态 SVG 示例，指针停止后视差休眠。授权成功并挂载目标内容后，使用空外壳过渡，避免复制表单。
- 保存与登录成功共用边缘流光。1 倍速下整页用 750 ms 渐进收缩、375 ms 快速释放并缓停，第 850 ms 同时启动边缘流光与水波，持续 1200 ms，与回弹重叠 275 ms。点击、触摸或滚动能打断缩放，关闭页面动效后不缩放。Chrome 可在空闲时预热一次小型合成层。项目保存后只更新卡片和展开的相关历史，保留筛选与定位。底部集中起光，波峰加速上移，顶部汇合后消退。Chrome 使用背景位移贴图，Firefox 和 WebKit 对主视图使用 SVG 位移滤镜，波峰外保持中性。经济模式保留彩色弧形波纹。Canvas 2D 沿连续圆角轮廓按弧长绘制双向波峰、回波和余辉，跟随统一动效时钟。重复成功合并，失败、离开、偏好变化和后台清理。降级时保留业务状态。详见[登录与流光验收](handoffs/2026-12-26-login-hero.md)。
- 教学复用高亮与外壳，旧文字前 20% 平滑移出，新文字在 35% 至 85% 进入，偏移从 6 降至 4 px。沿用反向和中断的几何采样、点外保护和听众清理。状态提交不等待动画。保留静态协作、分类、倍率和系统减少动态开关。
- 页面标题、图标、颜色和层级变化应与实际选择、错误、可用性和焦点一致。普通按钮沿用键盘激活，浮层沿用 Escape、方向键和焦点归还。避免在输入法组字中替换表单。新增文案维持中英意三语。
- 标签图标由 HTML 声明。boot.js 仅在缺少图标时补上 assets/img/nkdb-64.png。不可在切换强调色时重新生成旧字标。修改共享资源时同步检查 Service Worker 缓存版本、两个版本的构建和 APK 内的资产。

## 验收方法

新增页面先复用以上组件，再检查最终计算样式。运行 next/test_design_system.py、相关交互回归和旧首页九尺寸测试。对比不同设备、字重、字距、焦点、图标、长文案及不可用状态。多语言与跨平台结果按实测范围记录，不能由单张示意图推断全平台一致。实测数据和未验证边界见交接。
