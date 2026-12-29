# 六项技术的接入证据

组件由实际产品渲染，不提供演示站或独立组件分发。下表文件相对 next。日志位于 test-results/refactor5。两个发行目标均由 stage.mjs 生成。锁文件以 next/package-lock.json 与根 pnpm-lock.yaml 为准。

|技术、来源与许可证|实际路径|运行证据与回退|
|---|---|---|
|[Animate UI Button](https://animate-ui.com/docs/primitives/animate-ui/button)，@animate-ui/react 2.5.2，MIT + Commons Clause，见 notices/animate-ui.txt|react-ui.ts 的 data-do 按钮经 control-motion.ts 的 ActionButton 渲染原生 button。取官方 ButtonContent 的 tapScale、原生插槽和减弱动态方案，改用 useAnimate 与 nkMotion 生命周期，保留原生处理器与 ref。没有导入默认主题或整包。|gl-test_aurora_gpu.log 实际按下、释放，gl-lifecycle.log 检查动态策略。禁用后保留原按钮。|
|[React Bits SpotlightCard](https://github.com/DavidHDev/react-bits/blob/7b3b7c299dcb84a213443be19245cbdf9df617a4/src/content/Components/SpotlightCard/SpotlightCard.jsx)，[MIT + Commons Clause](https://github.com/DavidHDev/react-bits/blob/7b3b7c299dcb84a213443be19245cbdf9df617a4/LICENSE.md)|projects.ts → react-ui.ts → control-motion.ts ProjectLight。按原光心、径向衰减、presence 和键盘焦点模型适配，不添加持续环境动画。|gl-test_aurora_gpu.log 检查实际光层透明度及离开后释放。无障碍或触摸不启动跟随。|
|[Anime.js](https://animejs.com/) 4.5.0，MIT|motion.ts 的 check 使用暂停动画和 seek。save-controls.ts、action-feedback.ts 仅确认成功时启动。er-connection-feedback.ts 从共享入口读取 outQuad，曲线采用 getTotalLength、getPointAtLength，折线使用长度表。|gl-lifecycle.log 捕获复制勾线，gl-test_aurora_gpu.log 捕获保存勾线。禁用时直接显示完整勾线。没有按节点实例化库。|
|[Three.js](https://threejs.org/docs/pages/WebGLRenderer.html) 0.188.0，MIT|device-sync/aurora.js → aurora-pool.js → aurora-gpu.js → aurora-profile.glsl 与 aurora-composite.glsl。保存和确认登录共享管线。|gpu-login.log、gl-test_aurora_gpu.log、gpu-screen.log、gpu2/test_motion_offline.log。测试真实 GL 丢失、编译、复播、离线和禁用 Worker。回退保留 Canvas 和浏览器位移。|
|[Motion for React](https://motion.dev/docs/react-use-animate) 12.43.0，MIT|screens.ts 的 useAnimate 管理工具栏，control-motion.ts 管理按压。motion.ts 共用 frame、cancelFrame 和弹簧样本。|gl-lifecycle.log 实际观察 motionReact 为 true，卸载恢复原有内联样式。|
|[GSAP](https://gsap.com/docs/v3/GSAP/Timeline/) 3.15.1，[标准许可](https://gsap.com/standard-license/)|motion.ts 为混合页面、卡片和设置预览编排错峰，混合页面在共享时钟下按时间定位。|gl-lifecycle.log 实际观察 gsap 为 true。stop 和中断调用 revert，静态时业务直接就位。|

Animate UI 和 React Bits 采用应用内适配，保留许可文本，不能将组件自身作为独立产品或组件合集分发。GSAP 沿用原有许可和用途。代码版权入口为 THIRD_PARTY_NOTICES.txt 与两版 assets/js 下的 LEGAL 文件。

## 包体积

改前与改后按同一路径独立计算，gzip 级别 9。Three Worker 新增 535424 字节，gzip 134216 字节，着色器已内联。motion.js 从 224502 到 257048，gzip 从 68109 到 80620。next.js 从 714026 到 716788，gzip 从 245358 到 246220。shell.js 从 803710 到 807965，gzip 从 252729 到 254105。已有打包边界中共用源码会出现在多个 IIFE。上述是文件增量，无法等同于单库运行成本。详见 [基准报告](cold-start-benchmark.md)。首屏没有执行 Three，离线预缓存会产生相应下载量。尚未给出各库独立的 CPU 占用或首屏耗时归因。
