# deepDB 协作部署与恢复

## 升级与共享

本次源码使用房间协议 v6。旧项目的导入、导出格式保留。先在 2.3.4 中导出尚未保存的工作，所有成员升级后新建邀请。不同协议的在线房间与服务器快照分开。旧版房间仍需使用原版本恢复。

1. 在任意编辑器点击 P2P 创建房间。编辑链接允许读取和修改全部四个工具，只分享给可信成员。链接含解密密钥，请勿贴进工单、访问日志或公开聊天。
2. 每个人可独立切换工具。designER 更新 translatER 的来源和核对提示，不会自动替换手工表。SQL Lab、个人视图、报告和本地历史不在同步范围。
3. 单击成员可切换到其工具并跟随。选项中可隐藏其他人的光标。临时拖动占用在停止续期后约 2.4 秒失效，离线时无法排它。
4. 只读链接提供独立解密密钥。可选择仅发布 ER 图或额外发布表、集合和查询树的结构摘要。需要保持发布页和中继在线。撤销只会停止后续推送。
5. 断开成员针对当前会话。要阻止旧链接访问后续工作，房主需轮换邀请，私下发给保留成员。旧副本仍可访问。编辑者共享能力密钥，房主权限依赖客户端配合，没有独立的用户身份认证。

## 冲突与恢复

- 名称等文本使用 Y.Text。不同节点和字段独立更新，同一非文本标量或查询树插槽被并发替换时只保留一个结果。两个编辑者同时替换整个名称可能得到拼接文本。删除覆盖该对象上未完成的编辑。撤销栈独立且仅在本次会话内有效。撤销创建会移除其子对象，结构性操作前请留副本。
- 状态依据在线成员的 Yjs 版本和删除集合摘要。网络分区时可能短暂出现多个房主。连接恢复后自动交换缺失状态。状态提示不能证明磁盘或远端已持久化。
- 编辑端在 IndexedDB 保存加密检查点，最近写入距今超过 30 天后不再读取，在后续写入中清理。浏览器清理、隐私模式、空间不足、崩溃前最后一批操作或丢失链接都可能导致无法恢复。新设备需要在线成员或服务器备份。保留独立导出文件。
- 默认使用 PeerJS 信令及 WebRTC、公共 WSS 消息中继。直连路径可以是 STUN 辅助的连接，也可以是配置后的 TURN。WSS 中继和 TURN 是不同路径。加密不隐藏连接元数据。每条同步消息上限 8,000,000 字节，超限需拆分项目。大项目加入按约 12 KB 分块，丢失分块后会由状态向量重新请求数据。

## 自托管

在受信环境设置 DEEPDB_TOKEN 并运行下列命令。令牌至少 24 个随机字符。使用 HTTPS 反代到本机 8080，保留 /api/ 路由、Authorization、ETag、If-Match 和 If-None-Match 头。数据目录使用 compose 命名卷。此服务用于单一信任域，运行一个写入实例。手工项目备份是明文 JSON，房间快照在客户端加密。请自行备份卷。

```sh
docker compose up --build -d
```

在 P2P 的私人服务器设置中输入令牌，后续创建或加入的房间生效。快照最多保留 20 个版本。新房主需要自己的有效令牌才会继续上传。服务使用条件写入拦截过期版本，遇到冲突后客户端先恢复合并再重试。

在构建前修改 assets/js/network.js 的可选设置。信令指向兼容 PeerJS 的 HTTPS 服务，路径须与反向代理匹配。MQTT 服务要支持 WSS、QoS 0、订阅自身消息、单层通配符和足够大的只读预览包。将代理置于受控网络中。

```js
window.deepDBNetwork = {
  signal: { host: 'signal.example.org', port: 443, path: '/peerjs' },
  relay: 'wss://relay.example.org/mqtt',
  credentials: '/api/turn'
};
```

自建 TURN 时另行部署支持共享密钥临时凭据的 coturn。配置 use-auth-secret、realm、static-auth-secret、域名匹配的 TLS 证书及中继端口范围。开放 UDP/TCP 3478、TLS TCP 443 与实际中继端口。443 与网站冲突时需要独立 IP。正确设置公网映射、限制内网目标和带宽。将同一密钥仅通过服务端环境变量 TURN_SECRET 提供，至少 32 个随机字符。TURN_HOST 为主机名。/api/turn 需要上述服务令牌，返回有效期为一小时的凭据。普通外部协作者不应获得私人备份令牌，可改用自有的同源鉴权接口返回 urls、username、credential。前端每 45 分钟尝试刷新。compose 不会自动部署 TURN、信令、MQTT 或证书。

## 测试

在 tools/collab 内运行 npm ci 和 npm run build。以下命令使用 Node 24。基线读取本地 v2.3.4 标签。

```sh
node --expose-gc bench.mjs --before
node --expose-gc bench.mjs
node --expose-gc bench.mjs --full
SOAK=180 node --expose-gc bench.mjs
```

从仓库根目录运行 Python Playwright 脚本。TEST_URL 设为测试站点根路径并以 / 结尾，CHROMIUM_PATH 可指定浏览器。test_ten.py 自动启动仅监听回环的临时 MQTT 测试服务。test_sync.py 验证直连与中继混合，test_workspace.py 验证跨工具和重新加入，test_concurrent.py 验证同名输入、拖动占用和本地缓存。test_handoff.py 使用 SLOW_RETURN=1 可延迟原房主联网。CHANNEL=relay 配合 DDB_TEST_PORT 可使用 loopback.mjs 输出的本机端口。test_five.py 需配置临时私人服务和 DEEPDB_TEST_TOKEN。browser_bench.py 默认经过外部信令及公共中继，使用合成测试项目。tools/studio 下的 test_themes.py 与 test_studio.py 验证界面和工作区。测试报告见交接文档。
