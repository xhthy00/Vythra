# DataSemantic 语义网关 · 1.3.0

面向多用户部署的轻量网关。它位于 Vythra 桌面端与独立部署的 DataSemantic 之间，按用户令牌找到该用户被授权的数据集，再由网关进程用服务令牌完成目录查询、语义规划与只读执行。桌面端只持有用户令牌，不持有服务令牌。

```text
Vythra 桌面端 ──HTTPS──▶ 入口代理（TLS、限流）──▶ 本网关 ──HTTP──▶ DataSemantic ──▶ 只读业务视图
```

## 运行

需要 Node 24。在仓库内直接运行：

```powershell
node desktop/semantic-gateway/server.mjs C:\private\semantic\grants.json 8091
```

或先打包再部署，解压后执行 `node server.mjs grants.json 8091`：

```powershell
node desktop/semantic-gateway/pack.mjs
```

网关只监听 `127.0.0.1`。请在同一主机或内网使用，由前置代理终止 TLS 并限制请求速率，不要直接暴露到公网。

## 接口

| 接口 | 用途 |
|---|---|
| `GET /api/v1/datasets` | 返回当前用户令牌授权的发布包、版本、模型和策略 |
| `POST /api/v1/discover` | 返回已授权的指标、维度、粒度与排名能力 |
| `POST /api/v1/resolve` | 按维度查询候选实体，返回会话专属引用 |
| `POST /api/v1/query` | 按已发布口径执行聚合查询 |

请求头为 `Authorization: Bearer <用户令牌>`。GET 无需请求体。三个 POST 接口的请求体示例：

```json
{
  "session": "0f1c2b3a-4d5e-6f70-8192-a3b4c5d6e7f8",
  "bundle_id": "education-demo-v1",
  "manifest_hash": "389f227d79b01ffe87fe8178e2825a562dca27f8a71292ca57c97975536ae56a",
  "model": "student_subject_score",
  "policy": "pilot",
  "args": { "measures": ["score.valid_avg"], "group_by": ["school"], "filters": ["<ref>"] }
}
```

`session` 是桌面端生成的会话标识，用于隔离候选引用；`args` 的结构与直连模式相同。

## 授权文件

`grants.json` 记录每个用户令牌可以访问的数据集。令牌只保存 SHA-256 摘要。

```json
{
  "grants": [
    {
      "sha256": "<用户令牌的 SHA-256 十六进制>",
      "user": "teacher-1",
      "policy": "pilot",
      "expires": "2026-12-31T00:00:00Z",
      "file": "datasets/edu.json"
    }
  ]
}
```

- `file` 相对授权文件所在目录，指向一份 DataSemantic 连接配置。该配置包含服务令牌、`model` 和 `policy`，其 `policy` 必须与授权一致，且不能是网关配置。
- 每次请求都会重新读取授权文件。令牌未知、过期、重复，或策略不一致时返回 `403`。
- 撤销授权后，已经返回的查询结果仍留在用户会话中。

生成摘要：`node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('hex'))" <令牌>`。

## 桌面端连接配置

1.3.0 支持 Studio 绑定。服务器管理员从 DataSemantic 的 GET /internal/v1/bundles 获取目标版本的 `binding_id` 并写入网关服务端连接配置，去掉旧的 `source_id`。执行源切换后须重新确认并更新该绑定。

1.2.0 支持按整个语义模型授权。管理员在服务端连接配置中将 `scope` 设为 `bundle`，将 `model` 设为与 `bundle_id` 相同的发布 ID，固定版本哈希。此授权覆盖该版本内所有可查询来源，不能同时指定单来源的维度、指标白名单或模板字段。原有单来源授权保持不变。

在「业务数据」中选择「网关」，输入网关 HTTPS 根地址和用户 Key，点击「测试连接并获取语义模型」。从列表选取授权的模型后保存。桌面端不需要服务令牌、执行源或本地连接文件。旧版网关需升级到 1.1.0 才能发现数据集。

## 状态码

| 状态 | 含义 |
|---|---|
| `200` | 成功 |
| `400` | 请求体不是合法 JSON，或会话标识格式错误 |
| `401` | 缺少令牌 |
| `403` | 令牌未知、过期，策略不一致，或连接配置不可用于网关 |
| `404` | 只提供三个接口 |
| `409` | 发布版本或模型与授权的数据集不一致 |
| `413` | 请求体超过 16 KB |
| `422` | 查询被拒绝，例如未知指标、失效引用、缺少必需维度 |
| `429` | 同一会话并发请求，或全局并发达到 32 |
| `503` | DataSemantic 不可达，或会话数达到 512 |

## 边界

- 授权粒度是数据集：一条授权指向一份连接配置。网关不提供行级或字段级权限，需要在 DataSemantic 侧使用只读视图和数据库账号限制。
- 用户令牌是 bearer 凭据，必须在 TLS 下传输，并按用户单独签发和轮换。
- 网关复用桌面端的查询编译逻辑（`dataSemantic.ts`），因此指标口径、过滤和排名规则与直连模式一致。
- 会话状态在内存中保存 15 分钟，网关重启后旧引用失效。

## 测试

```powershell
npm --prefix desktop/semantic-gateway test
```

测试使用本地替身服务，不依赖 DataSemantic、数据库或 Docker。
