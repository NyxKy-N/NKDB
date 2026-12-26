# NKDB 账号与设备协调部署

适用于专用 Supabase Free 项目和标准版。Exam 不打包账号入口。前端使用随包公开配置。若替换项目，构建时同时设置 VITE_SUPABASE_URL 和 VITE_SUPABASE_PUBLISHABLE_KEY，并同步原生应用的回调来源白名单。服务端凭据只留在 Supabase。

## Dashboard

1. 在 Auth 开启 Google、GitHub 和手动绑定。两家开发者控制台均使用 Supabase 项目下的 /auth/v1/callback。正式站点和安装的网页应用需逐条加入实际部署根路径与 companion/ 路径，注意末尾斜杠。已有的本地和原生回调如下。

   - http://localhost:4174/
   - http://localhost:4174/companion/
   - http://127.0.0.1:47831/auth/callback
   - app.nkdb.companion://auth/callback

2. 在 SQL Editor 执行 [版本化迁移](migrations/202612260001_control.sql)。脚本只建立控制表、索引、RLS 和 RPC。直接调用 RPC 的权限仅给 service_role。注册第一台设备前先确认使用长期保留的浏览器资料。切勿以隐身窗口作为唯一可信设备。
3. 在 Edge Functions 创建名为 nkdb-device 的函数，使用[完整函数源码](functions/nkdb-device/index.ts)。关闭旧版 Verify JWT。函数自行向 Auth 校验实际用户，再验设备签名、时间、会话和一次性请求。由运行环境提供 SUPABASE_URL、SUPABASE_ANON_KEY 和 SUPABASE_SERVICE_ROLE_KEY。不要复制服务端密钥到客户端。命令行等价部署命令仅供已获授权的项目管理员使用。

   `supabase functions deploy nkdb-device --project-ref vuzfmahubiktqyuswhvu --no-verify-jwt`

4. 验收时 OPTIONS 应为 200，缺少身份的 POST 应为 401。必须再用真实账号验证。第一台设备应显示可信，第二台只能看到自己的待授权记录。第一台刷新设备列表，核对指纹后批准。两端开启自动同步，发送方选择项目，接收方开启接收并中转。用测试项目检查收据和打开新副本，最后撤销测试设备，确认后续轮询被拒绝。
5. 回滚时停用函数并执行[回滚 SQL](rollback/202612260001_control.sql)。回滚收回执行权并保留记录。要恢复时重新执行迁移并部署函数。迁移与回滚不删除旧服务数据库。用户在产品内双重确认注销后，受信任设备可以删除该专用项目内的 Auth 身份及其控制记录，回滚不能恢复主动注销的账号。

## 安全和成本

- [Supabase 自动绑定](https://supabase.com/docs/guides/auth/auth-identity-linking)可能匹配同一已验证邮箱。NKDB 不据此关联旧 SQLite 身份。可信旧会话可切换服务并保留返回入口。新服务单独登录、授权和选择项目，旧版本链不会自动导入或重新签名。
- [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow)凭据只在本机消费。网页首个回调脚本清理地址，已接管的 Service Worker 在请求静态站点前移除查询参数。未接管时主机仍可能收到查询，正式托管需关闭回调查询日志和分析跟踪。会话保存到 IndexedDB 并用不可导出的密钥加密。这不能防御已能在同源执行脚本的攻击者。不要记录令牌、授权 URL、配对码或私人项目。
- 服务端处理 Auth、设备公钥和名称、上次活跃时间、配对摘要、局域网发现密钥和 WebRTC 信令。SDP 可能包含候选网络地址。信令只在 60 秒内可用，配对码 120 秒有效，请求防重放记录保留 180 秒。过期信令和请求记录由后续请求清理，无流量期间可能仍存储。配对摘要在批准、撤销或更新后清除。没有项目表、Storage 或 Realtime 通道。
- [Free 限额](https://supabase.com/pricing)包括每月 5 万活跃用户、每项目数据库 500 MB、5 GB 出站、每月 50 万次函数调用。另列 5 GB 缓存出站，不能视为通用 API 流量。Realtime 每月 200 万条消息、峰值 200 连接，目前未使用。空闲一周可能暂停，免费版无自动备份。还需留意 [Auth 限流](https://supabase.com/docs/guides/auth/rate-limits)。未购买服务。
- 活跃主标签约 20 秒一次，30 天全天开启约 129600 次轮询。4 台持续活跃就可能超过函数额度。待授权约 15 秒一次。暂停同步后不做常规周期轮询，页面打开、网络恢复、焦点和本地提交等仍可触发。每次有效请求还调用 Auth 和数据库。按每次返回 2 KiB 粗估，单台全天轮询每月约 253 MiB 响应正文，未计额外流量和写入。非主标签仍有状态检查。连续失败三次后等待唤醒或手动重连。
- 直连依赖两端在线、浏览器支持和网络可达性。跨网可在传输设置填写可信 STUN 或临时 TURN 凭据，仅本次会话。没有默认外部中继。已收取副本的在线设备可以继续转发。源关机且没有其他最新副本时必须等待。网页后台可能被冻结。云上撤销立即阻止后续授权和信令，其他在线节点在轮询或连接过期后停止，离线原生局域网授权缓存最长一小时。已收取副本不能远程抹除。

## 可重复的隔离验证

在仓库根目录运行，要求 Node 24、Docker 和本机 postgres:16-alpine 镜像。只用于新建的同名一次性容器。测试模拟 Auth 与 REST 桥，实际执行函数逻辑及 PostgreSQL 权限检查。先检查容器名未被占用。

```powershell
docker run --rm -d --name nk-iso-pg --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine
docker exec nk-iso-pg pg_isready -U postgres
node supabase/test-control.mjs
docker stop nk-iso-pg
```
