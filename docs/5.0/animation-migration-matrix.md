# 动画迁移与验收矩阵

路径相对 next。证据若无另注，均为 next 下的 test_*.py。测试覆盖对应路径的部分交互，未验证的粒度保留为待验收。更细的既有入口索引见 [入口表](entrypoints.csv) 和 [历史矩阵](motion.md)。

|页面|动画名称|原实现|新实现|库|触发|起点|终点|1× 时长 ms|曲线|中断|所有者|清理|证据|状态|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|Projects|按钮按压|projects.ts 原生按钮|control-motion.ts ActionButton|Animate UI 适配、Motion React|指针或键盘按下|1|.97 后归 1|120/155|.2,.8,.25,1|抬起取计算矩阵|nkMotion.own|取消控制器和输入监听|tools/migration/test_aurora_gpu.py|实测|
|Projects|预览局部光照|workspace-polish.css 悬停|control-motion.ts ProjectLight|React Bits 适配|指针、焦点|当前光心|随动后淡出|125/145|三次减速|重定目标|nkMotion.tween|撤销属性与监听|同上|实测|
|Projects、报告、更新日志|页面与行错峰|motion.ts 独立播放|motion.ts 采样时间线|GSAP、Motion|真实路由就绪|低透明度、偏移|原位|275/170，错峰 22/10|power2.out|撤销时钟|entrance|revert|test_interaction_motion|路径实测|
|四编辑器|工具栏|screens.ts|保留 React 控件时间线|Motion React|入口就绪|.55|原透明度|290/185，错峰 17/9|300/26 弹簧|路由切换|screens.ts|releaseTools|test_four_editor_ui|路径实测|
|工具区|保存勾线|action-feedback.css|motion.ts check|Anime.js|真实成功|虚线偏移 1|偏移 0|200|.22,1,.36,1|新写入|nkMotion.tween|cancel、移除临时样式|tools/migration/test_aurora_gpu.py|实测|
|工具区|复制、导出、打印勾线|action-feedback.css|action-feedback.ts 共享 check|Anime.js|收到成功事件|偏移 1|偏移 0|200|同上|重复点击|copyFeedback|clear|test_interaction_motion|待逐入口验收|
|designER|路径脉冲|er-connection-feedback.ts 二次函数|共享 outQuad 与真实曲线长度|Anime.js、Canvas|新增或删除|路径一端|另一端|226，角色有特例|outQuad|几何变化释放|已有绘制循环|回收 probe|test_isa_scene|待逐曲线验收|
|Projects、报告、四编辑器|保存光场|aurora-worker.ts|aurora-gpu.js 双通道|Three.js|确认写入|触点或中心|全屏后归零|850 起 1200|非线性波前|丢帧只取最新位置|aurora.js|关闭位图、释放租约|test_save_origin、gpu_screen.py|路径实测，性能未达标|
|Account、Devices|授权光场|main.js 原调用|共享 GPU 管线|Three.js|真实授权与目标挂载|原登录起点|完整复原|2050|同上|路由变化|device-sync/main.js|同上|device-service/test-flow.py NKDB_GPU_LOGIN|本地替身实测|
|以上页面|缓收与回弹|aurora.js|保留原生时间线|WAAPI|成功|原比例|最小比例再复原|750+375|.45,0,.68,1 与 .18,.72,.24,1|输入接管|saveAurora|cancel|test_save_rebound|路径实测|
|以上页面|真实折射|aurora.js|原生位移与着色器协同|WAAPI、SVG、Canvas|同一时钟|0|峰值后归 0|850 起，原局部包络|smoothstep|定位、反向、失焦|refraction|remove|test_wave_refraction、test_save_compositor|路径实测|
|工作区|菜单、选择器、弹窗|file-menus、select-popover、container-motion|保留原生锚点方案与统一 stop|WAAPI|开合|触发器|目标框|普通弹窗 220，按类型|springOpen/Close|反向读取当前状态|各自 track|路由释放|test_dropdown_shared、test_select_fallback|保留，未逐项重做|
|编辑器|相机与布局|er-motion、card-view、node-canvas|保留共享时钟|Motion|定位、撤销、布局|当前视口|目标|相机默认 320|各自插值|指针打断|tween|取消回调|test_zoom_feedback、test_zoom_settle|保留，未逐项重做|
|账号与设备|共享进退、长按|shared-view、device-sync|保留现有语义|WAAPI|导航、确认|来源矩形|目标|按几何与长按策略|原曲线|返回和失焦|既有模块|AbortSignal|test_login_hero、设备流程|未逐项重做|
|协作|成员和位置|peer-motion、live|静态模式增加外部资源释放|原生、CSS|成员变化|当前位置|真实位置|静态为 0|静态无|进入房间|motion-policy|停止专用 Worker|test_aurora_gpu、test_shared_import|本机路径实测|
|首页|叙事和透镜|preview-motion|保护原实现|独立|滚动|原起点|原终点|随进度|原曲线|原策略|首页独立|路由清理|tools/studio/test_home.py|九尺寸零差异|

尚未逐动作重写或逐帧验收的范围包括全部菜单层级、设计分支与映射、批量与历史、报告打印与演示、协作评论、各编辑器全部实体与图层操作、教学和账号设备的全部异步状态。以上路径不能算作完整六库迁移验收。

## 冷进程复查增量

|入口|改动|对应验证|
|---|---|---|
|Projects 卡片|projects.ts 中 ProjectCard 使用 React.memo。比较实际展示信息、排序边界、语言、冲突状态和删除期限。历史容器和选中状态仍归原控制器。|project_feedback.py、test_save_rebound.py、test_workspaces4.py|
|卡片预览|control-motion.ts 的指针移动按帧合并。离开、偏好变化、卸载时释放监听和待处理帧。|project_feedback.py、test_aurora_gpu.py|
|操作按钮|Motion for React 按下与释放匹配同一指针或按键。回弹中再次按下读取当前变换，旧回调仅可释放自己的动画。|project_feedback.py、motion_lifecycle.py|
|键盘及点击保存|工作区锁和写入计时独立。PNG 法线、GL 位图转移、Worker 接管与同步定位见 [管线](gpu-rendering-pipeline.md)。|catalogue_guard.py、normal_map.py、live_transfer.py、test_aurora_gpu.py|
|Android 登录|WebView 可加载本地 GL 池定义。移动端继续使用本地兼容渲染，不为登录加载工作区。|companion_assets.py、companion_emulator.py|

表中列出验证入口，实际执行结果按本轮交接记录。

本次路线 C 以 [预登记的允许变化范围](route-c-implementation.md) 和 [光场时序](route-c-optics.md) 补充原矩阵。改前视觉与新验收分别保留，不扩容差。

## C41、C42、C44 补充

保存确认保留同步勾选及完整光场。暂停与运行的同一时间戳仍需重绘，GPU 和 CPU 回拨拒收过期位图。消息错误在下一帧前终止并走现有回退。六项功能见 [2 组](../../test-results/refactor5/rc-parallel-1901/2/summary.md)。功能通过不改变严格视觉或资源验收。
