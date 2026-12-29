# 5.0 工作区动效与生命周期

> 更新：后续 GPU 版本的保存和登录以 [实际管线](gpu-rendering-pipeline.md)、[六库适配](animation-library-usage.md)、[迁移矩阵](animation-migration-matrix.md) 及 [本轮测量](cold-process-delta.md) 和 [冷进程诊断](performance-analysis.md) 为准。以下内容保留作改前记录。

本轮保留视觉时序与已批准的首页。下表是路径级交接，不代表每条 CSS 动画均已移植和逐帧验收。时间为 1× 设计值。最终倍率、减弱动态、静态协作和降档取自 next/motion-policy.ts。

|触发与外观|主入口和所有者|时间与轨迹|打断和收尾|
|---|---|---|---|
|四编辑器工具栏入场|screens.ts 的 useAnimate，motion.ts 启动|首访 290 ms、错峰 17 ms，再访 185 ms、错峰 9 ms，保持原弹簧采样和按钮位置|按下或离开撤销控制器，恢复各项原透明度|
|工作区、项目卡片、章节与设置预览|motion.ts 的 GSAP timeline|内容错峰，卡片首访 275 ms 再访 170 ms，预览 430 ms|revert 还原，不在时间线回调内重新入场|
|普通菜单、确认、选择器与弹窗|core.ts、surface-effect.ts、container-motion.ts、dialog-motion.ts，原生 WAAPI|按锚点展开或反向收回，旧菜单默认 200/145 ms，普通弹窗 220 ms|中断先取当前值，旧回调核对持有者，按路由清理|
|相机、布局、对比、引导|er-motion.ts、card-view.ts、node-canvas.ts、workspace-tour.ts 等通过 nkMotion.tween 使用 Motion 帧调度|相机默认 320 ms，同一比例插值 x、y 和缩放。布局与教学保留各自时长和曲线|指针接管不吸回旧目标，策略切换收敛到终态，结束从调度器移除|
|文字、数字与辅助线|er-feedback.ts、menus.ts、er-guides.ts|170 ms 下划线、175 ms 数字、95 ms 辅助线淡出|通过 track 登记，取消后检查新实例，释放旧图层|
|协作成员、光标|peer-motion.ts、live.ts 与房间策略|坐标实时写入，允许时 CSS 位置补间，空闲后 220 ms 淡出|离开清理计时器和动画。静态协作不启动常规动效|
|保存与登录成功|device-sync/aurora.js，主时钟由 WAAPI 驱动，aurora-worker.ts 绘图|750 ms 缓收、375 ms 回弹，第 850 ms 起彩光和折射共用 1200 ms 时间轴。快捷键从中心扩散，点按按实际位置投射|失焦、写入失败、路由、策略变化、页面隐藏清理。暂停或反向定位直接绘制，丢弃迟到的位图|
|首页|preview-motion 自有 Lenis 与原渲染逻辑|原有滚动行程及设备切换|首页保护，不引入编辑器运行时|

## 性能复现

在独立端口上分别提供冻结的上轮产物和最新标准版。设 BASE_PORT=4520 选择上轮开发版，默认 4517 对应 4.5。当前版 4518。执行 python tools/migration/frames.py before after，将标准输出和标准错误分别保存在 test-results/refactor5 下，以同一前缀加 -frames.log 与 -metrics.log 命名。EDITOR 可指定 ra、er、noer、translater、report、projects，DPR 默认 2，ROUNDS 默认 3，WARM=1 单测预热后首次播放。python tools/migration/save_report.py 后接所有前缀生成统计表。python tools/migration/trace_save.py 独立检查不保存和保存两种启动的 GPU 队列。另用 python tools/migration/trace_save.py --control 只在隔离上下文阻止空闲预热且不保存，核对编辑器启动。追踪本身有开销，不与常规帧样本合并。

不排除第一个回调或动画挂载前的停顿。时钟为 0 表示该次回调时 WAAPI 尚未推进，不能据此推断用户已看到首帧。最慢间隔、主线程任务、GPU 跟踪和真实屏幕显示是不同指标。参见[复查报告](validation.md)。

## 实时折射同步

桌面 SVG 路径通过 nk-save-refraction 让折射位置和透明度跟随彩光的 Animation.startTime。1× 时实际折射从 898 ms 启动，1432 ms 结束，保留原始最大 19 CSS px 的位移参数。180 段插值采样原来的位置和强度函数。首次压缩时同一个滤镜在下方准备约 30 ms，透明度为 0.004，复播不重复执行。主线程定位、暂停、反向或改变速率后撤销合成动画并按当前时间重新采样。Worker 不接收页面内容，返回图像时不再把水波位置退回旧时间。

- next/test_save_compositor.py 核对四工具绑定的时间戳、折射生效、暂停定位、反向和中断清理。next/test_save_ready.py 在初次 route-ready 上触发键盘保存，核对刷新次数、标签节点和画布像素预算。
- tools/migration/save_visual.py 默认在 4521 和 4518 对照两版，检查按压、中段和尾段的 RGBA 与实际截图。定位测试和运行时速度样本分开采集，避免读回影响性能。脚本汇报页面变化的包围框，不将全屏相同假定为已通过。

### 手动确认与采样

Ctrl+S、Cmd+S 和保存按钮通过 saveControls 提交，成功时由同一个按钮和 role=status 播报结果，复用整屏动画。之前非项目页还创建了持续 2600 ms 的玻璃 Toast，在同一帧叠加两次成功反馈。普通命令、没有工具栏的调用、共享保存及错误分支继续由各自的反馈处理。test_save_ready.py 在六个路由检查成功 Toast 的创建次数为零，同时仍需挂载原尺寸彩光。

save_visual.py --settled 会先暂停按压与彩光时钟，等待独立的按钮和 Toast 复原，再比较五个时间点。这个测试不包含实际播放速度。frames.py 保持连续的真实时钟采集，save_report.py 归类每次超过 33.3 ms 的间隔。终点早于快捷键、挂载、时钟启动以及进入时钟后的计数分别保存。不能用只看时钟启动后的数字代替完整区间。

### 首次提交

- 确认完成后在同一个任务中登记根节点按压、彩光与支持实时背景采样的折射层。文档时间轴启动后核对非空 startTime。原生动画暂停、手动定位或改变播放速率后由同步路径重新采样。像素比、路径采样和强度均沿用原预算。同一次保存过程中不依赖定时器补发成功。
- ready 回调中才创建滤镜会错过首批提交。最终实现把初始准备放进折射关键帧中。CSS 与 WAAPI 不在同一时间分别更新折射位置，Worker 只更新彩光。切换页面、窗口失焦、写入失败或策略更改时撤销在途任务。
- [最后一次全新配置对照](pair-samples.json)和[测试报告](validation.md)分列冷启和复播。trace_save.py --headed 还记录 VizCompositorThread 的 Display::DrawAndSwap 事件。合成提交、rAF、长任务和物理显示的时间概念不同，不能相互换算。
