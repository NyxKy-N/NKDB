# deepDB 版本历史维护

## 数据与生成

[GitHub Releases](https://github.com/NyxKy-N/deepDB/releases) 的 published_at 按 UTC 取日期。仅收录已公开的稳定版本。核对对应标签、相邻正式版本差异、提交记录、历史 README 与项目样本。只有标签或草稿时不收录。对于历史信息不完整的版本，只写有证据的用户可见改动。

1. 在 `assets/data/changelog.json` 的 releases 开头追加记录。保持严格 JSON，版本不加 v。按数字版本降序排列。
2. 英文 title 和 changes 是原文。每项含 category 和 text。translations.it 和 translations.zh 各提供标题及同序等长的正文数组。分类标题按英、意、中排列。避免拼接 HTML。
3. 核对 desktop/package.json 和包锁文件。执行 `python tools/changelog.py --write` 生成 CHANGELOG.md、assets/data/offline-history.js 和 assets/js/version.js。执行 `python tools/changelog.py` 验证排序、重复版本、日期、分类、三语非空、条数、桌面版本与生成文件。人工检查翻译含义和发布证据。
4. 保持 About、Projects 和缓存的版本来源一致。网页进入 #/changelog 时加载记录，#/changelog/1.5.13 可直达。Service Worker 安装时也会预缓存历史以支持离线查看。修改缓存策略时更新 sw.js 缓存后缀。首次离线使用前需完成在线安装。

## 回归方法

从仓库根目录运行。需要 Python、Playwright、Chrome 和相应浏览器引擎。用单独的测试数据，避免连接生产房间。

- 本地启动 `python -m http.server 8765 --bind 127.0.0.1`，另一个 PowerShell 窗口设置 `$env:TEST_URL='http://127.0.0.1:8765/'` 和 `$env:QA_BROWSERS='chrome,firefox,webkit'`。
- 运行 `python tools/studio/test_history.py` 和 `python tools/studio/test_storage.py`。前者在 desktop/dist 输出截图，可用 QA_OUTPUT 指定目录。后者测试过期标签页和并行快照。
- 运行 `python tools/studio/test_home.py`。它从 Git 读取 77eeb3e 的首页，在相同 Chrome 条件下按九种尺寸比较首屏。单通道差异超过 4 计为变化像素，上限万分之一。不要为绕过失败而更换基线。
- 运行 test_studio.py、test_compat.py、test_themes.py。进入 tools/collab 后运行 `node bench.mjs --full`。联网场景另做实测。
- Windows Standard 和 Clean 分别使用隔离测试目录。Docker 用根目录 Dockerfile 本地构建。检查未授权请求返回 401，两个房间写入带相同旧 ETag 时仅一个成功，另一个返回 412。

## 本地图标

图标仅标识产品，避免拉伸或者裁剪。原始资源为 [DeepSeek](https://cdn.deepseek.com/chat/icon.png)、[GPT](https://chatgpt.com/cdn/assets/startup-v2/optimized/assets/favicon.6a33781f61.svg) 和 [Gemini](https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png)。替换时核对官方来源，并检查亮色、暗色及高对比度背景。
