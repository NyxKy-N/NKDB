# 保存和登录反馈

## 真实页面与光场的分工

next/save-controls.ts 等待持久化与冲突检查。next/device-sync/main.js 等待本地授权流程完成、目标路由和真实内容匹配。前者传入鼠标、触摸或视口中心，后者沿用登录源。两者都调用 device-sync/aurora.js。重复确认只保留一个画面。失败、取消、离开、静态协作不启动或中断画面。倍率 1× 时缓收 750 ms，回弹 375 ms，850 ms 起彩光和水波共享 1200 ms，结束在 2050 ms。

WebGL 无普通 DOM 后景纹理。当前不捕屏、不复制输入框、不发项目像素到 Worker。浏览器继续使用现有解析法线和 SVG feDisplacementMap，原生后景处理光带下真实文字及编辑器。支持 drawElementImage 且满足原有像素和内容条件的 Projects、Report 沿用原生局部采样。其他浏览器保留已有 SVG 兼容路径。法线纹理只含与尺寸和方向有关的曲面，强度、时间位置与原来一致。原生 SVG 和 GL 光场路径不逐帧截屏或同步回读。drawable 兼容路径仍在主线程用 getImageData 读取软件画布的局部带，只在该页面内使用，清理时释放。

## 新的 GPU 路径

工作区和账号包通过文档 Symbol 共用 device-sync/aurora-pool.js 中的单个 Worker。离线缓存包含独立的 assets/js/aurora-gpu.js，内嵌两个 GLSL 文件。只在支持的完整模式上创建 WebGL2 上下文。Three.js 不进入首页执行包。Worker 接收视口、曲线长度、颜色、方向、归一化时间、代际和编号，回送转移所有权的 ImageBitmap。在尚未占用呈现上下文且支持转移的浏览器中，首个 GL 帧交给 bitmaprenderer 直接接收。主线程不再为每个 GL 帧执行 drawImage。已选定 2D 上下文时继续使用 copy 合成，所有出口均释放位图。冷启动仍为 CPU Worker 准备软件上下文，GL 初始化期间不再把透明的全尺寸位图上传到前台。GPU 首次提交前终止备用 Worker，预热或立即复播直接复用已就绪的 GL。一个在途帧和一个可覆盖的最新时刻，反向、失焦、取消后拒收过期位图。未就绪、过期、手动定位或上下文丢失时沿用原 Canvas 与浏览器折射。正常帧只绘制一个光场。

原有像素预算仍为桌面完整路径 2,100,000，比例取 DPR、2、预算开方三者的最小值，尺寸独立取整。1440×900 DPR 2 对应 1833×1146。没有缩小以前的法线尺寸或减弱折射。不是全屏 2880×1800 的彩光渲染。浏览器原生后景与独立光场有各自分辨率。

## 着色器和资源

- aurora-gpu.js 的顶点程序使用同一全屏几何传递 UV。aurora-profile.glsl 在两个方向分别计算半周弧长、发射相位、会合、余波和窄高光。两个 16 位通道拆为 RGBA8，避免依赖浮点渲染扩展。RenderTarget 至少 4096×2。
- aurora-composite.glsl 在屏幕坐标计算超椭圆边界和弧长近似，引入八层不同权重和宽度的柔光、窄边、高亮及多色渐变。原曲面调色纹理以预乘透明度采样，沿动态法线偏移 UV。实际 DOM 光学位移仍由上文浏览器路径负责。解析覆盖和 Canvas 路径抗锯齿存在像素差异。
- 实际材质、纹理、全屏几何和两次绘制均在预编译中使用。compileAsync、initTexture、initRenderTarget 后提交首帧，通过非阻塞 fence 轮询确认提交完成。EXT_disjoint_timer_query_webgl2 可用时异步取样两次绘制，舍弃 disjoint 结果。时间查询不覆盖原生后景、屏幕呈现或 CPU。编译、上传提交、首次绘制提交和 fence 等待时间可能重叠。
- 冷保存可直接接管空闲任务。未预热时在缓收阶段异步启动，成功反馈不等待。空闲任务尊重首屏、输入、路由和可见性。资源在 SCHEDULED、COMPILING、PREPARING_SURFACES、READY、PLAYING、IDLE 间切换。闲置通常 60 秒，低内存设备 15 秒。切换路由、后台、静态和尺寸变化终止 Worker。丢失时转入 CONTEXT_LOST，恢复后 RECOVERING 重建同规格资源。FALLBACK 保留原画质。资源计数来自 renderer.info，不能据此推断系统显存长期零增长。

## 回退

回退时先从单独冻结目录启动 4523，使用隔离工作区验证。若需回退代码，在独立副本中从 pre-gpu/source.tar 还原前端源文件、stage.mjs、sw.js 和锁文件，再重新构建两个版本。历史项目先导出，避免在有未提交修改的当前目录覆盖或重置。版本与服务工作线程缓存随构建共同切换，不能仅替换 Worker 文件。

## 冷启动修订

当前实现与冻结的 4524 版比较。独立测试工具见 tools/migration 下的 normal_map.py、live_transfer.py、catalogue_guard.py。报告见 [按阶段对照](cold-process-delta.md)。

- 浏览器启动工作区时在草稿初始化旁打开现有历史连接。打开失败清空缓存，下次真实请求可以重试。没有提前写入、持有目录锁或跳过窗口冲突核对。计时字段仅记录数值，不含项目和账户内容。
- DOM 插入前读取滚动锚点。位移图使用与原来同一公式和 Uint8ClampedArray 舍入。直接编码 192 × 96 RGB8 PNG，零过滤、单个无损存储块、无额外颜色转换。仅原生 drawable 兼容分支在切片阶段创建临时 Canvas。该分支持有本次法线对象，避免另一个方向的预览改写它。手动定位或丢失上下文时，bitmaprenderer 用等尺寸临时 OffscreenCanvas 呈现原兼容算法。
- 试验版 glbench5 把 Worker 的启动交给动画 ready。第 9 次冷启动中首个正时钟已经超过 780 ms，Worker 到第一轮彩光只剩约 116 ms，折射窗口出现 131.9 ms。第 10 次也出现 41.7 ms。最终版在写入确认后的同一任务里发出两条 Worker 初始化消息，直接使用已存在的 GL 租约。按 Ctrl 或 Meta 不再误取消即将被快捷键复用的编译。
- 浏览器主线程、合成器、GPU 栅格任务和 GL 计时可能重叠。跟踪脚本对每个真实回调间隙内同线程的同类事件取区间并集。不相加各线程时间，不把重叠等同于单一因果关系。

Android 原生模块加载走本地白名单。aurora.js 静态导入的 aurora-pool.js 也需允许读取，网页的 IIFE 打包不会替 Android 补全白名单。companion_assets.py 从实际 APK 的 companion.html 开始遍历模块依赖，并与本地源码和 WebView 可访问清单核对。
