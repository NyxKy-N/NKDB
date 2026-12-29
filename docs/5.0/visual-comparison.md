# 保存动效画面对照

## 当前构建与冻结版

本次用 4524 上的改前冻结版与 4518 上的当前版，各自在相同的 Chrome 159、1440×900、DPR 2、系统偏好暗色且应用初始为浅色、英文、1×、空项目下定位到相同的动画时间。两版各两条 17 帧序列，画布均为 1833×1146。定位时用相同时间的 Worker 图层替换暂停画布中的兼容路径。实际连续播放和图层传输另测。差异图按 RGB 通道取绝对值，没有放大。图片仅存于本地测试目录。

|画面|改前|改后|绝对差异|彩光传播|完全复原|
|---|---|---|---|---|---|
|designER|[1125 ms](../../test-results/refactor5/gl5-visual/er-before-1125.png)|[1125 ms](../../test-results/refactor5/gl5-visual/er-after-1125.png)|[1125 ms](../../test-results/refactor5/gl5-visual/er-diff-1125.png)|[1450 ms](../../test-results/refactor5/gl5-visual/er-after-1450.png)|[2050 ms](../../test-results/refactor5/gl5-visual/er-after-2050.png)|
|designQT|[1125 ms](../../test-results/refactor5/gl5-visual/ra-before-1125.png)|[1125 ms](../../test-results/refactor5/gl5-visual/ra-after-1125.png)|[1125 ms](../../test-results/refactor5/gl5-visual/ra-diff-1125.png)|[1450 ms](../../test-results/refactor5/gl5-visual/ra-after-1450.png)|[2050 ms](../../test-results/refactor5/gl5-visual/ra-after-2050.png)|

两编辑器在 0、750、850、1125、1450 和 2050 ms 都是整页像素完全一致。原始法线在 1440×900、1024×768、390×844 三个尺寸和两种手势下逐通道相同。首轮全序列的严格断言失败。designER 的 187.5、375 ms 和 designQT 的 187.5 ms 有差异。折射段也保留实测差值，最大单通道差 8 出现在 designER 的 900 ms。冻结版自对照在 designER 的 375 ms 也失败。这表明测量存在非确定性，仍不能排除其余时间点的产品差异。

[完整序列](../../test-results/refactor5/gl5-visual/) · [前后对照日志](../../test-results/refactor5/gl5-visual_gpu.log) · [冻结版自对照](../../test-results/refactor5/gl6-repeat.log) · [法线解码](../../test-results/refactor5/gl5-normal_map.log)

### 显式主题和动画就绪复查

再用两组新目录等待 wave 与 press 的 ready 信号。深色组显式调用主题 API，并核对根元素为 dark。两组均保留零差异断言。gl6-settled 浅色组在 designER 的 375、843.75 ms 和 designQT 的 0 ms 失败。gl6-dark 深色组仅 designER 的 375 ms 断言失败，位于右栏单行高区域，绿色与蓝色通道最多相差 1。两个主题、两个编辑器的 1125 和 2050 ms 均无差异。复查光场有差异的帧见日志，其中浅色组 designER 在 1450 ms 有 1 级色差。

[深色改前](../../test-results/refactor5/gl6-dark/er-before-1125.png) · [深色改后](../../test-results/refactor5/gl6-dark/er-after-1125.png) · [差异图](../../test-results/refactor5/gl6-dark/er-diff-1125.png) · [375 ms 差异](../../test-results/refactor5/gl6-dark/er-diff-375.png) · [浅色日志](../../test-results/refactor5/gl6-settled.log) · [深色日志](../../test-results/refactor5/gl6-dark.log)

## 上轮基线

### 条件

Chrome 159，1440×900，DPR 2，1×，空白隔离工作区，关闭 Service Worker，等待字体和独立提示结束。改前服务为 4523，改后为 4518。取相同时刻的整页回弹和光场位置。测试夹具暂停浏览器时间线并把相同时刻的真实 Worker 帧呈现到原画布，规避暂停时自动走 Canvas 兼容路径。这个测试不测实时帧率。真实播放由 test_aurora_gpu.py 和 gpu_screen.py 另外核对。

[设计器改前](../../test-results/refactor5/three-visual/er-before-1125.png) · [改后](../../test-results/refactor5/three-visual/er-after-1125.png) · [绝对差异](../../test-results/refactor5/three-visual/er-diff-1125.png) · [彩光传播](../../test-results/refactor5/three-visual/er-after-1450.png) · [复原](../../test-results/refactor5/three-visual/er-after-2050.png)

[designQT 改前](../../test-results/refactor5/three-visual/ra-before-1125.png) · [改后](../../test-results/refactor5/three-visual/ra-after-1125.png) · [绝对差异](../../test-results/refactor5/three-visual/ra-diff-1125.png) · [彩光传播](../../test-results/refactor5/three-visual/ra-after-1450.png) · [复原](../../test-results/refactor5/three-visual/ra-after-2050.png)

### 结果

两个编辑器各 17 帧，在本地 [three-visual](../../test-results/refactor5/three-visual/) 目录。时间点为 0、187.5、375、750、843.75、850、875、900、925、975、1050、1125、1250、1450、1650、1850、2050 ms。两个画布都为 1833×1146。1125 ms 位于原生折射的满强度区间。折射网格的独立证据见 gpu2/test_wave_refraction.log。光场的双向传播、软边和轮廓由新程序生成，预计存在渲染差异。中间画面最大通道差异见 [逐帧日志](../../test-results/refactor5/gl3-visual.log)。

最终全序列检查未全部通过。designER 缓收段 375 及 843.75 ms 存在微小差异，最大通道差为 1。以 4523 重复对比冻结构建时，相同时间点的右栏也复现一条像素行色差。最终构建的 843.75 ms 差异范围更大，不能完全排除新增影响。两个编辑器 0、850 和 2050 ms 均无差异。保留零差异断言，不将整组写成通过。此对照未验证全部三语、主题与平台下的所有视觉状态。

## 首页及静态视图

tools/studio/test_home.py 在 360、390、768、1024、1366、1440、1920、2560、3840 宽度均为 0 changed pixels。独立的 test_landing41.py 在 527 px 对控件纵向 padding 一致性的断言在 4.5、改前和迭代版均失败。portal.py 在 527 与 1440 复核两版 12 控件、反向与返回通过。未调整基线。compare.py after 的旧版静态对照保留了原有的版本号差异及 designER 少量像素差异，详见 [30 张静态对照记录](../../test-results/refactor5/gl-compare.log)。
