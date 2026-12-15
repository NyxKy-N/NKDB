# deepDB v1.5.26 多人编辑与 Docker 发布 · 2026-12-15

## 问题
原分享只支持 SVG 观看。用户要求多人实时编辑同一个项目，加速加载和跨网络连接，测试后发布。用户选择先在 GitHub Release 提供 Docker 镜像包。

## 要做什么
支持多方并发更改和短时断线恢复，保护访客个人草稿。交付网站、桌面包与可导入的 Linux amd64 镜像。

## 准备做什么
Yjs 按持久 ID 和字段合并，WebRTC 与 HiveMQ 公共中继并行建立，消息用 AES-GCM 加密。协作依赖按需加载，邀请链接预加载。编辑者通过房主同步，链接持有者可编辑，房主需保持页面开启。Docker 内运行非 root Nginx。

## 到哪一步了
- b86f2ba 为 v1.5.26 标签。aa4583c 补交邀请页面预加载，已包含在桌面包。网站与 Docker 还包含 f2e521f 的同标签页加入修复。标签源码快照不包含这两次补交，完整网页请用 f2e521f。关键文件包括 assets/js/live.js、er.js、app.js、tools/collab/session.js、test_sync.py、Dockerfile 和 docker/nginx.conf。
- JS 语法与提交空白检查通过。Chromium 三个独立上下文实测，禁用一位访客的中继及另一位的直连，验证并发新增、改名、独立撤销、强制断线、离线两边新增、重连合并及停止分享。线上一次测得直连约 1.37 秒、中继约 1.66 秒。线上同标签页加入、子属性基数和退出后重载非空个人草稿另测通过。未实测不同运营商的物理设备，网络若同时阻断直连和中继则无法同步。同一字段并发写入只保留一个值。
- WSL2 独立临时 Docker 引擎完成镜像构建、导出、移除测试标签、重新加载、启动、健康检查与三人测试，测试容器和临时服务已停止。Docker 包 SHA-256 为 668105954FD85DB93FFB3FBD6E367502C50135A21145CD5E0E32CD9D85CBAFF1。远程分享须使用可访问的 HTTPS 地址，localhost 仅适合本机。未发布 Docker Hub。
- Windows ASAR 和 macOS 两个架构 ZIP 的关键网页文件比对通过。macOS 结构检查通过。桌面包未签名，未逐平台安装。GitHub Release https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.26 已确认为 latest，7 个附件全部核对 SHA-256，Docker 下载返回 HTTP 200。

## 下一步
无
