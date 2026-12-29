# 路线 C 光场与冷启动，C18

## 问题与约束

原测量从按键前的可见入口开始，覆盖不到完整启动。保存与登录共用一条 GPU 光场路径。按键前存在栅格队列阻塞的历史线索，尚不能归因。此批只做本地源码实现，未开始集中测试，未向外发送任何项目、画布、账户或 Trace 载荷。历史对照与首页基线保持原样。

## 待办及当前进度

- 已接入 next/device-sync/aurora.js。GPU 只读轮廓源头，把 CPU 独占的逐点副本、相位和索引分配移到首次 CPU 绘制。只在有 GL 租约且存在至少 240 ms 按压段时，把备用线程启动安排到首次空闲机会，超时为按压延时的 10%，上限 64 ms。GL 首先就绪时跳过备用线程。无 GL、短延时等路径保留原始启动。命令、落盘和前景光效不等待空闲调度。
- 在 next/device-sync/aurora-pool.js 中，丢失上下文或释放租约时令预热配置失效。两条入口按窗口尺寸、DPR、路由、主题、强调色和性能策略核对预热状态。保留已有代次、画面过期保护、时间线、分辨率、采样、折射强度和透明度。
- 资源上限为每个文档 1 个 GPU 池，单次播放 1 个正在处理的 GL 帧和 1 个可替换的时间点，最多 1 个备用 CPU 工作线程。每个 GPU 资源集 2 个着色器程序、2 张纹理和 1 个几何体。空闲池在低内存设备 15 秒、其他设备 60 秒后释放，路由切换、尺寸或 DPR 改变等走立即释放路径。轮廓、法线和色带各保留最近一个值，不存储用户页面图像。临时光效节点和任务应在结束时清零。位移来自真实页面的浏览器合成与 SVG 位移，在支持的工作区也可使用本地窄带绘制。GPU 工作线程只接收光效参数。
- 已扩充 tools/migration/frames.py 与 route_c_bench.py。记录启动前置帧与到达时间、按键窗口逐帧时钟、可见性、失败轮、启动与挂载时间上下界。保留历史起点及原始间隔。单独以相邻 rAF 时间戳和相邻回调到达时间重算完整间隔，覆盖从启动窗口到按键窗口的跨界一帧，不虚构导航前帧。按结束时刻分阶段，时钟缺失分入 unresolved。保存前后两次读取本机关键资源摘要，摘要变化使批次无效。
- 诊断脚本 trace_save.py 使用进程和线程联合键，保留探针前后慢区间、每个 Viz 提交间隔、已观察到的事件类别和时间并集。按最近秩计算 P95。保留 898 ms 阈值作为历史折射窗口起点。像素真实折射和屏幕呈现仍需网格截图或平台呈现证据。GPU 查询只覆盖部分定期采样帧，不能当作持续 GPU 计时。
- 独立编写 next/spec/aurora-reuse.test.ts、tools/migration/test_route_c_optics.py 和 route_c_optics_lifetime.py。累计 5 次预热，再执行 3 组各 20 次打开、保存、等待真实结束和路由返回。检查重复、临时层、程序和纹理上限，待回收后比较监听、DOM、文档和 JS 堆的三组变化。三组连续升高时标记需追查，不由此断言泄漏。显存列为未测，不使用 JS 堆替代。

## 工作现场与关键入口

.，refactor/nkdb-5.0，eef40a9 加未提交工作树，见主交接。本节只涉及 C18 光场、独立诊断脚本与测试源码。回退需核对同文件既有更改，避免覆盖前序的成功归属、DPR、代次与计时修复。

## 验证状态与原始结果

全部未执行，暂无本批测试原始输出。按用户要求等待所有模块实现完毕后再集中验证。本节未证明性能改善、物理呈现、触发实际位移的第一帧、设备显存占用或实机兼容。输入来自 Playwright。选取单页或单台设备时不外推至完整组合。

## 下一步计划

1. 按主交接用隔离冻结包和候选包，分别在 4524 和 4518 启动静态服务。先用原测试和新增严重场景测试核对视觉、时钟、提前退出和程序复用。
2. 独占机器串行运行基准，再单独运行 Trace 与生命周期脚本，禁止和构建、录屏及其他性能任务重叠。执行结果与证据回填主交接，逐个记录失败、未测及复测轮次。
3. 单因素诊断只用于定位。canvas、text-icons、materials、refraction、field 只改变该诊断页面的绘制可见性或材质，保留处理器、几何和运算，不能据此推断执行成本已消失。shared 只关共享动效，preparation 只抑制投机准备，storage 在本地真实目录锁前增加 75 ms 竞争并记录实际持锁区间。每项与相同页面同条件的 save 对照，检查是否实际改变目标环节。无任何诊断开关进入正式构建。

## 恢复、测试与发布命令

恢复时在项目根目录执行以下只读命令，按主交接的改前副本逐项对照，不整体还原共享文件。

~~~powershell
git status --short --branch
git diff -- next/device-sync/aurora.js next/device-sync/aurora-pool.js tools/migration/frames.py tools/migration/trace_save.py
~~~

以下为集中验证阶段候选命令，未执行。每次使用未占用的新证据路径。先完成双版构建、原有光场和首页保护测试，再依次独立运行。基准覆盖 6 页，3 个启动条件，每版 10 个独立样本，每轮 2 次触发，计划 720 次，保留配置的重启组另有引导轮。未覆盖的登录及设备、PWA 缓存、新标签、真机、刷新率和各模型组合另列，不能并入这 720 次。

~~~powershell
python tools/migration/test_route_c_optics.py
npm --prefix next run test -- aurora-reuse aurora-ownership
python tools/migration/route_c_bench.py test-results/route-c-paired
python tools/migration/trace_save.py --port 4518 --editor er --action save
python tools/migration/trace_save.py --port 4518 --editor er --action save --factor storage
python tools/migration/route_c_optics_lifetime.py test-results/route-c-er-lifetime.jsonl --port 4518 --route er
~~~

发布命令不适用，用户明确要求暂不提交、推送或发布。
