# 在本机配置 Google 和 GitHub 登录

这台电脑运行账号服务。手机和电脑用同一个服务地址。项目预览的 4174 端口只提供前端页面。

## 先核对地址

1. 在电脑和手机上连接同一个 Tailscale 私有网络。电脑打开 PowerShell，运行 `tailscale serve 8790`。首次使用按提示启用 HTTPS，保持窗口打开。账号服务启动前页面可能暂时无法访问。[Tailscale Serve 说明](https://tailscale.com/docs/features/tailscale-serve)
2. 另开 PowerShell，运行以下命令。本机已生成 .env.local，新工作区才需要从 .env.example 复制。

   ```powershell
   Set-Location D:\MyPRGT\deepDB\device-service
   notepad .env.local
   ```

3. 核对 Serve 输出的 HTTPS 根地址和 PUBLIC_ORIGIN 是否一致。根地址末尾不加斜杠。若不同，修改 PUBLIC_ORIGIN 和文件前两行注释里的域名，再注册回调。只用电脑测试时也可改为 http://127.0.0.1:8790 并同时修改两条回调。手机上的 127.0.0.1 指向手机自身。

## 领取凭据

- [Google Cloud](https://console.cloud.google.com/auth/clients) 选择或创建测试项目，配置 Google Auth Platform 品牌信息和受众。外部应用处于测试状态时把自己的 Google 账号添加为测试用户。创建 Web 应用类型的 OAuth 客户端，已获授权的重定向 URI 填第一行等号右侧完整地址，路径为 `/callback/google`。把客户端 ID 和密钥写入 GOOGLE_CLIENT_ID 和 GOOGLE_CLIENT_SECRET。[Google Web OAuth 文档](https://developers.google.com/identity/protocols/oauth2/web-server)
- [GitHub Developer settings](https://github.com/settings/developers) 选择 OAuth Apps → New OAuth App。填写应用名，Homepage URL 可用本机预览地址 http://localhost:4174/ ，Authorization callback URL 填第二行等号右侧完整地址，路径为 `/callback/github`。注册后复制 Client ID，选择 Generate a new client secret，写入 GITHUB_CLIENT_ID 和 GITHUB_CLIENT_SECRET。[GitHub 注册说明](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)

只复制地址，不含注释和字段名。密钥只放在账号服务的 .env.local，别发到聊天、截图、前端或 Git。若平台拒绝该域名，先用电脑回环地址验证，手机联调另需平台接受且手机可达的 HTTPS 地址。

## 启动和检查

本机已注册 [Windows 开机任务](handoffs/2026-12-26-account-startup.md)，运行时无需再启动第二份 Node 或 Serve。用 `Get-ScheduledTask -TaskName NKDB-Account-Service` 检查状态。其他未配置计划任务的电脑可在第二个 PowerShell 保持 device-service 目录，运行 `node --env-file=.env.local server.mjs`。本机使用 Node 24。修改配置后要重启服务。

打开 [NKDB 登录页](http://localhost:4174/#/login)，账号服务地址只填 PUBLIC_ORIGIN 的值。本机可从 device-service/.env.service-address.txt 复制，域名变化时以最新配置为准。手机 Companion 使用同一 HTTPS 地址。授权后将回调页的临时码在 120 秒内粘回发起登录的页面。不要向他人发送临时码。

如果希望 Google 和 GitHub 共用一个 NKDB 账号，先用一家登录，进入「账号安全」绑定另一家。分别首次登录会创建两个独立账号。首台设备直接获得信任，请用日常浏览器操作并保留站点数据。

测试跨网时电脑保持在线，手机关闭 Wi-Fi 并保留 Tailscale 连接。测试结束后各窗口按 Ctrl+C 停止前台服务。若已运行 `tailscale serve --bg 8790`，则不需要再启动前台 Serve，关掉 PowerShell 也不会停止后台转发。确认 443 只有本任务的映射时，可用 `tailscale serve --https=443 off` 关闭。
