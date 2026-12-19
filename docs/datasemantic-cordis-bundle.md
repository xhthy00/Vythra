# DataSemantic 独立部署与 Vythra Cordis Bundle 设计

依据 Vythra 072453a、本机 DSH 0.3.0-rc.2 和 DataSemantic 8f17a20。当前实现为原生 Bundle 1.4.0，支持整模型 V2 语义查询，以及通过输入框「使用技能 → 语义查询」或 `/semantic` 显式触发的语义技能与上下文检索注入，同时保留旧单来源兼容模板。使用方式见 [Bundle 说明](../desktop/dsh-bundles/vythra-datasemantic/README.md)，下文的可信单机试点、宿主接口和通用 V2 查询均已落地。

**实现状态（1.0.0，Bundle 1.4.0 增加技能菜单与显式 `/semantic` 入口）**　本文已按原设计实现并交付，使用方式见 [Bundle 说明](../desktop/dsh-bundles/vythra-datasemantic/README.md)和[网关说明](../desktop/semantic-gateway/README.md)。

| 设计项 | 状态 | 位置 |
|---|---|---|
| 原生工具、动态上下文、会话隔离 | 已实现 | `desktop/dsh-bundles/vythra-datasemantic/plugins/semantic.mjs` |
| 显式语义入口：内置「语义查询」技能、`/semantic` 手势、目录摘要、按问题检索、详情注入、缓存与回退 | 已实现（Bundle 1.4.0） | `desktop/SKILLs/semantic/SKILL.md`、`desktop/dsh-bundles/vythra-datasemantic/lib/context.mjs` |
| 两个宿主接口 | 已实现 | `dshTypertClient.ts` 的 `bindSemantic`、`dshHostManager.ts` 的 `/dsh-bridge/semantic` |
| 通用 V2 语义查询 | 已实现 | `dataSemantic.ts` 的 `queryV2` |
| 数据集、选择、锁定、账户隔离 | 已实现 | `semanticWorkspace.ts` |
| 定时任务单独授权 | 已实现 | `semanticWorkspace.ts`、桌面端面板 |
| 结果快照与带口径导出 | 已实现 | `semanticWorkspace.ts` 的 `workbook` |
| 桌面端入口 | 已实现 | `SemanticDataControl.tsx` |
| 面向最终用户的授权接口 | 参考实现 | `desktop/semantic-gateway/server.mjs` |
| 行级数据权限 | 未实现 | 由 DataSemantic 侧只读视图或业务后端负责 |
| 真实业务库与桌面大模型端到端验收 | 待部署环境完成 | — |

## 1. 部署与所有权

只新增一个可选 npm 包 `@vythra/dsh-datasemantic`。沿用 Vythra 的 DSH 进程运行，不启动本地服务，不要求用户安装 Python、Wren 或数据库。建模、发布、目录、规划和执行均留在独立部署的 DataSemantic 环境中。无需 MCP、全局数据中心、第二套 Agent 或常驻轮询。

```mermaid
flowchart LR
  U[会话选择业务数据] --> H[Vythra 主进程]
  H -->|会话绑定与撤销| B[Cordis Bundle]
  B -->|短上下文和工具| A[现有 DSH Agent]
  A -->|发现 / 消歧 / 查询| B
  B -->|固定操作与取消信号| H
  H -->|用户凭据| S[远端查询 API]
  S --> C[DataSemantic 目录与规划]
  S --> E[授权执行]
  E --> DB[(只读业务视图)]
  M[独立 MDL Studio] --> C
```

**首选部署**　在远端 DataSemantic 同一部署内提供一个面向用户的受限 API 模块，或复用已有业务后端提供相同接口。由它负责身份、业务授权、查询构造和结果裁剪。可以与现有服务同进程部署，不要求再独立运维一个网关。若内部接口与公共入口同进程，反向代理仅开放批准的用户路由，隔离 Studio 与 internal 路由。

本次交付提供该接口的参考实现 `desktop/semantic-gateway`：按用户令牌授权数据集，复用桌面端的查询编译逻辑，状态码和授权文件格式见其 README。已有业务后端可以提供相同接口替代它。

**保持 DataSemantic 原样的试点**　仅适用于由同一可信操作者管理的专用测试实例。主进程固定一个 bundle_id、manifest_hash 和 source_id，限定少量已审核查询模板，只接脱敏视图。服务令牌留在可信宿主，先验证工具和上下文。如果桌面终端不可信，直接使用远端受限 API。现有 /execute 接收物理 SQL 和 source_id，不会验证最终用户或检查发布绑定，不能把它直接分发给多用户客户端。

**完全不改 Vythra 的备选**　若用户已有独立的个人授权 API，可由外装 Bundle 直接调用，只配置一个固定数据集，先在专用 DSH Profile 验证。此时无法依赖 Vythra 的会话选择、账号切换和撤权通知。不要在共享 Profile 中推断“当前活动会话”。正式版建议保留下面两个很小的宿主接口。

## 2. 两个宿主接口

| 方向 | 建议契约 | 约束 |
|---|---|---|
| 主进程 → Bundle | 经现有 DSH 连接调用 `POST /api/vythra/semantic/session`，操作为 bind、unbind、reset | 只允许可信宿主控制。主进程从当前登录账号与授权配置生成绑定，不接收模型指定的权限 |
| Bundle → 主进程 | 复用已认证本机回调桥，新增 `/dsh-bridge/semantic`，仅允许 discover、resolve、query | 主进程查自己的绑定表，校验当前请求、账号和版本，注入用户凭据。禁止透传 URL、任意请求头、SQL、数据源或通用 HTTP 请求 |

将其做成专用路由可避免 Bundle 直接 import lobsterai-host 的私有 shared-state、修改通用上下文合并逻辑和重复注册 host-tools。若已有受限用户令牌签发能力，可改为 Bundle 直接调用远端，取消第二个接口。宿主回调本身不隔离同进程恶意插件；企业环境还需限制可加载的 Bundle。

绑定示例，以下数据只供运行时使用，禁止整段写入 prompt。

```json
{
  "action": "bind",
  "sessionId": "dsh-session-id",
  "dataset": "live",
  "grant": "<主进程生成的随机授权值>",
  "summary": { "model": "student_subject_score", "version": "389f227d79b0", "v2": true }
}
```

解绑为 `{"action":"unbind","sessionId":"dsh-session-id"}`。主进程保留真实的账号、数据集、发布版本及源映射，只把随机授权值和模型摘要交给 Bundle。授权值按绑定生成，最长 15 分钟，每轮和每次工具调用都复核；更换账号、数据域、发布版本或授权发生变化时重新绑定。主进程与 Bundle 均拒绝过期绑定。跨数据域默认新开会话，原会话中的历史内容不会因撤销工具而消失。

## 3. 一个包，一个插件，三个工具

```text
@vythra/dsh-datasemantic/
  package.json               dsh.bundle.patch 指向 ./cordis.patch.yml
  cordis.patch.yml           只 insert 自己的插件
  plugins/semantic.mjs       apply、监听、释放和绑定路由
  lib/mock.mjs               第一阶段的模拟数据
  tests/
```

```yaml
- insert:
    - id: vythra-datasemantic
      name: './plugins/semantic.mjs'
```

本次选择随应用预装：已加入 electron-builder 资源清单和托管 Bundle 列表。包仍可独立打包，用于其他 DSH Profile。peerDependencies 与实际运行时对齐。解绑、Agent 销毁和插件卸载都会即时清理授权。

| 模型工具 | 允许输入 | 只返回模型需要的内容 |
|---|---|---|
| semantic_discover | 无 | 已授权指标 ID、定义、维度、粒度、统计人群、必需维度和可用操作 |
| semantic_resolve | dimension、text、已确认的上级引用 | 范围内候选名称和会话专属引用；重名时交给现有询问能力 |
| semantic_query | measures、group_by、filters、order_by、direction、rank、limit | 已授权聚合表、口径、筛选条件、完整性、查询时间和结果引用 |

不提供原始表浏览、执行物理 SQL、任意 URL、建模发布或写库工具。每次绑定固定一个模型和发布版本。导出由主进程按结果引用生成带口径的 Excel，导出前重新校验授权和结果。

## 4. 上下文与工具生命周期

1. **默认关闭**。在左侧栏「我的文件」下方的「业务数据」中管理连接、临时切换当前会话的语义模型和查看查询结果。在新建或编辑 Agent 时设置「默认语义模型」，此 Agent 的新本地会话自动使用所选模型。会话内显式选择优先，已绑定的会话保留原模型。未启用业务数据的会话不注册业务工具、不注入内容、不发远端请求。
2. **首轮和恢复**。在 dshRuntimeAdapter 已确定 DSH sessionId、requestId 后，提交用户消息前等待绑定成功。绑定早于 agent/created 时暂存，创建时挂载。Agent 已存在时立即挂载。交互会话绑定失败时本轮照常进行并提示原因，无人值守的定时任务绑定失败时直接失败。冷启动重新绑定，不从历史消息重建授权。
3. **工具可见性**。优先在已绑定的 agent.ctx.tools.register 上注册，持有每个 disposer。执行使用 exec.agent?.session?.id 严格匹配本会话，缺失即拒绝。子 Agent、远程 IM、分叉会话和侧聊关闭；定时任务仅在单独授权后开放。子作用域可能继承工具，需额外 restrict 并在 guard 和 execute 复核。Native 和 PTC 两种调用路径均已验证。若该版本按 Agent 注册与持久化工具声明存在冲突，再选全局注册加按 Agent 限制。
4. **上下文与技能**。Bundle 1.4.0 由 Vythra 内置「语义查询」技能（`desktop/SKILLs/semantic/SKILL.md`，`semantic`）提供技能内容，在 frontmatter 中声明 `disable-model-invocation: true` 与 `user-invocable: true`，默认启用并在输入框「使用技能」菜单中可选。用户直接输入 `/semantic` 时由 DSH 手势注入技能说明；用户从菜单选择时 Vythra 仅在选中轮次把技能设为 `modelInvocable`，模型随后通过 `skill` 工具加载。Bundle 在 `agent/pre-step` 中按回合识别 `/semantic` 手势或技能列表里的显式选中状态，重置本轮开关。只有本轮显式启用且为整模型绑定时，才用问题文字作本地关键词检索，先读 `semantic_discover({})` 目录，再为排名前两名的来源读取详情。`ctx.systemPrompt.context`（名称 `vythra:datasemantic`，`interpolate: false`）在首次模型请求前经 DSH 刷新，输出清洗、裁剪后的目录摘要和相关指标、维度、粒度与能力。整段正文不超过 6000 个 UTF-16 码元，不复制用户问题、令牌、授权值、原始响应、行数据或未知字段。未显式启用时工具守卫拒绝语义工具调用；模拟连接保持原有演示行为。成功执行的 V2 查询会在 Bundle 内从缓存或按需读取的详情中补充 `model` 与 `grain`。现有宿主桥接未透出模型业务背景、来源关联和全局业务规则，Bundle 不绕过接口读取，因此本版不包含这些字段。
5. **异步查询与缓存**。显式启用后，目录和来源详情只在当前授权绑定内缓存；目录每 60 秒刷新并清空详情缓存，单个详情失败时保留目录摘要。目录失败、超时或取消时退回静态提示和已启用的工具流程。解绑、换绑、Agent 销毁和插件卸载会取消在途请求并清空上下文缓存；旧请求完成前复核绑定，不能写入新绑定。工具调用仍逐次经宿主验权，不读取上下文缓存。宿主回调遵循取消信号，服务器另设执行超时，授权不依赖提示词或工具隐藏。
6. **退出**。agent/disposed、unbind、reset 和插件卸载均释放注册、取消请求、清除引用和缓存。解绑后重新装配提示不代表删除历史。敏感业务数据不得自动进入长期记忆、外发消息或其他模型，首版使用脱敏数据并检查实际工具轨迹。

显式触发后的实际上下文由固定引导语和白名单 JSON 组成，包含授权目录摘要以及按本轮问题筛选的候选来源口径，具体字段和预算见 [Bundle 说明](../desktop/dsh-bundles/vythra-datasemantic/README.md)。未选择业务数据时为空。

**追问示例**　用户先发送“/semantic 各校数学平均分”，确认考试后查询。再发送“/semantic 按均分取前三”，复用本会话已确认的考试和学科引用，变更分组排序并重新查询。若只返回 20 行且发生截断，不能在客户端把这 20 行当成全区排名。服务端应先在全量授权范围内排序再限制条数。

## 5. 远端协议如何映射现有 DataSemantic

| 受限操作 | 现有内部能力 | 实现位置 |
|---|---|---|
| discover | GET /internal/v1/bundles/{id}/semantic-catalog 及 /context | 主进程 `catalog`，按连接配置裁剪；不提供关键词搜索 |
| resolve | V2 dimension 的 candidate_source、fields、labels、parents | 主进程 `queryV2`，复合身份键、歧义处理和会话专属引用 |
| query | Studio 绑定使用 POST /internal/v1/query，未绑定时仅调用 /plan | 主进程 `queryV2`，校验指标、粒度和过滤引用，生成语义 SQL 并复核结果。/plan 仍只接收语义 SQL |

Studio 查询固定 bundle_id + manifest_hash + binding_id，服务端选择只读执行源、规划并执行。目录返回的关联来源也需筛选。409 停止并提示重新审核，503 执行未配置时禁止生成业务数字。目录为空时提示管理员发布 V2 指标，不回退到自由 SQL。工具返回区分无数据、无权限、截断、超时和版本失效。缓存只保存裁剪后的目录，按账号、权限版本、数据集、发布哈希隔离，首版不缓存数值。

仓库自带的教育样例没有配置 V2 目录。联调脚本在临时目录发布一个 V2 测试版本，增加考试、学校、记录粒度，以及 valid_score 的 avg 和 count 两个指标。只统计有效成绩，真实 0 分计入，缺考不计入。该示例仅用于验证，不把教育字段写死在 Bundle。

## 6. 最小验证顺序与退出标准

| 顺序 | 工作 | 放行条件 |
|---|---|---|
| 1 | 用模拟响应安装独立包，验证原生注册、上下文和卸载 | 已通过：两个并发会话仅绑定一个时，另一个看不到工具、提示和数据。冷恢复、解绑、取消和子 Agent 测试通过 |
| 2 | 接独立测试服务，跑通 discover、resolve、query | 已通过：同批有效 0 和 80、缺考 100、其他批次 100，均分 40、有效数 2。V2 分组排名、组合筛选、仅规划和网关模式均通过 |
| 3 | 验证可部署版本 | 待部署环境验收：普通会话远端调用为零。错源、伪造引用、旧版本、迟到响应、账号切换、跨域和权限撤销全部拒绝。检查日志与历史无凭据、物理 SQL 或越权明细 |

按单工程师、一个已建模数据域估算，模拟验证 1–2 人日，受控试点累计 4–7 人日。多人上线成本取决于现有身份服务、业务授权和查询模板覆盖，单独评估。若第 1 步无法证明原生隔离，先定位运行时行为，不扩大功能范围。

## 7. 本机代码依据

- [Bundle 包清单](../desktop/dsh-bundles/lobsterai-host/package.json)与[独立插件 patch](../desktop/dsh-bundles/lobsterai-channels/cordis.patch.yml)、[用户 Bundle 保留逻辑](../desktop/src/main/libs/dsh/dshProfileManager.ts#L373)、[安装和开关](../desktop/src/main/ipcHandlers/dshHost/pluginOperations.ts#L182)。
- [渠道插件的连接路由和回调](../desktop/dsh-bundles/lobsterai-channels/plugins/channels-service.mjs#L45)、[原生工具](../desktop/dsh-bundles/lobsterai-host/plugins/host-tools.mjs#L207)、[上下文提供器](../desktop/dsh-bundles/lobsterai-host/plugins/persona-scope.mjs#L165)、[工具限制与守卫](../desktop/dsh-bundles/lobsterai-host/plugins/tool-disclosure.mjs#L327)。
- [主进程每轮上下文](../desktop/src/main/libs/agentEngine/dshRuntimeAdapter.ts#L4193)、[现有跨父子会话解析](../desktop/dsh-bundles/lobsterai-host/plugins/shared-state.mjs#L179)。语义授权须使用明确的本会话绑定。
- [主进程语义适配器](../desktop/src/main/libs/dsh/dataSemantic.ts)、[数据集与授权工作区](../desktop/src/main/libs/dsh/semanticWorkspace.ts)、[桌面端入口](../desktop/src/renderer/components/cowork/SemanticDataControl.tsx)和[网关参考实现](../desktop/semantic-gateway/server.mjs)。
- [本机运行时上下文契约](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-system-prompt/src/index.ts#L113)、[工具执行契约](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-tools/src/contracts.ts#L249)、[DataSemantic 当前 HTTP 路由](../../../owner/DataSemantic/src/wren_semantic/app.py#L241)和[执行权限说明](../../../owner/DataSemantic/docs/guide.md#L308)。运行时与跨仓库链接依赖本机布局。
