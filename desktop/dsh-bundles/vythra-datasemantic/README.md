# DataSemantic Cordis Bundle · 1.4.1

包名 `@vythra/dsh-datasemantic`，面向 Vythra 自带的 DSH 0.3.0-rc.2。DataSemantic 独立部署，客户端增加一个原生 Cordis Bundle、主进程适配器、左侧栏「我的文件」下方的「业务数据」入口，以及输入框「使用技能」菜单中的「语义查询」技能。1.4.0 起，语义查询由用户选择「语义查询」技能或输入 `/semantic` 显式触发；技能内容位于 Vythra 内置技能目录，上下文检索注入和缓存位于 Bundle，不需要 DataSemantic 接口改动。安装包不含 Python、数据库、MCP Server 或凭据。

## 交付内容

| 部分 | 位置 |
|---|---|
| 原生 Bundle：三个工具、显式触发与上下文、会话隔离 | `plugins/semantic.mjs`、`lib/semantic-skill.mjs`、`lib/context.mjs`、`lib/mock.mjs` |
| 输入框技能菜单中的「语义查询」内置技能 | `desktop/SKILLs/semantic/SKILL.md`、`desktop/SKILLs/skills.config.json` |
| 主进程：连接配置、通用语义查询、绑定与撤权 | `desktop/src/main/libs/dsh/dataSemantic.ts` |
| 主进程：数据集、选择、定时任务授权、结果与导出 | `desktop/src/main/libs/dsh/semanticWorkspace.ts` |
| 桌面端入口：选择、配置连接、口径、任务授权、结果面板 | `desktop/src/renderer/components/cowork/SemanticDataControl.tsx` |
| 可选网关：按用户令牌授权的数据集级网关 | `desktop/semantic-gateway/` |
| 测试 | `tests/`、`desktop/src/main/libs/dsh/*.test.ts`、`desktop/semantic-gateway/tests/` |

## 快速开始

1. 使用包含本次改动的 Vythra。Bundle 随应用预装，不需要单独安装。
2. 在左侧栏「我的文件」下方打开「业务数据」。已有数据集时点击「添加连接」。
3. 选择直连或网关，填写服务根地址与语义 Key。远程服务须使用 HTTPS，本机可用 http://127.0.0.1:8090。Key 为 32 至 512 个可见 ASCII 字符，无需填写 Bearer 前缀。
4. 点击「测试连接并获取语义模型」。每个发布包只显示一次，按发布 ID 和版本绑定。没有 V2 目录时，兼容模式从模型字段类型生成文本维度、数值字段的均值和非空计数。
5. Studio 管理员在「已发布版本 → 绑定执行源」中选定同方言只读连接。桌面端自动取得绑定版本，无需输入执行源 ID。未绑定时仅能规划。
6. 保存连接后，在 Agent 的新建或编辑配置中选择默认语义模型，供新会话使用。已有会话可在左侧「业务数据」中临时选择模型。保存连接只校验目录，执行权限以真实查询为准。

## 连接管理

- 桌面端由系统密钥存储加密新连接，按账户保存。系统加密不可用时拒绝保存。旧版已导入的连接继续按原路径读取。
- 直连使用服务令牌，适用于可信用户独占的实例。网关 1.1.0 及以上支持通过用户令牌发现已授权的数据集。
- 直连使用 GET /internal/v1/bundles 和各发布包的 semantic-catalog，空目录再读取 context。已绑定的查询通过 POST /internal/v1/query 提交语义 SQL、发布版本和绑定版本，物理 SQL 仅在服务端使用。发布版本或绑定变化后，请重新添加连接并重新授权定时任务。旧版直接使用 source_id 的连接不适用于开启 Studio 的新版服务。
- 未选择数据集的会话不注册业务工具、不注入业务上下文。移除连接会同时撤销关联的定时任务授权。

## 工具与协议（V2 模式）

| 工具 | 参数 | 返回 |
|---|---|---|
| `semantic_discover` | 首次省略 `source` 获取模型目录，再指定 `source` | 来源、粒度、维度、指标、统计人群、必需维度、排名能力和执行源状态 |
| `semantic_resolve` | `dimension`、`text`（关键词或 `*`）、`filters`（已确认的上级引用） | 候选名称和本会话专属 `ref` |
| `semantic_query` | `measures`（1 至 8 个）、`group_by`（至多 4 个）、`filters`、`order_by`、`direction`、`rank`、`limit`（1 至 500，默认 50） | 列名、行、口径、筛选条件、是否截断、规划与执行编号、`result_id` |

约束：

- 整个模型绑定时，解析和查询均须指定目录中的 `source`。每次查询只使用一个来源，多个来源分别查询，不能复用其他来源的候选引用。旧单来源连接不自动扩大范围，直连用户可以重新添加模型。网关模式须由管理员显式授权整个模型。
- 指标必须来自已发布目录；缺少必需维度、合并不同统计人群或混用原值与聚合时拒绝查询。
- 同一维度只能过滤一个值；非全局维度需要先确认上级维度。
- 排名需要已发布的排名能力、分组和排序指标。
- 没有执行源时返回 `planned_only`，不生成业务数字。
- Studio 绑定路径的过滤条件直接使用 `AND`，以保留数据库的谓词下推；未绑定执行源的旧执行器兼容路径使用嵌套 `CASE`，因为其白名单拒绝 `AND`。

兼容模板模式保留第一阶段的固定统计：一个文本维度的候选搜索，以及该数值字段的平均值和非空计数。模板模式下 `semantic_query` 只接受 `ref`。

## 技能入口与显式触发

Vythra 内置「语义查询」技能（`desktop/SKILLs/semantic/SKILL.md`）。当前 Agent 和运行模式允许该技能时，可通过以下任一入口启用本轮查询。

- 在输入框的「使用技能」菜单中搜索并选择「语义查询」，随本轮问题一起提交。
- 直接输入 `/semantic 分析本次考试各学校数学平均分和标准差`。

1.4.1 需要配套的 Vythra 主进程和 `lobsterai-host` Bundle。主进程在拼接历史、选段和浏览器标注前，按用户原文和菜单选择生成本轮 `selectedSkillIds`。用户在运行中追加消息时会重新判断。`lobsterai-host` 先检查 Agent 和本轮技能白名单，只有选中的内置 `semantic` 技能才允许 DSH 加载。语义 Bundle 仅根据当前会话中该技能的调用权限启用上下文与工具。权限缺失或读取失败时不发起查询。

直接输入时的示例：

```text
/semantic 分析本次考试各学校数学平均分和标准差
```

- **按回合生效**：每条新的用户消息重新判断。使用 `/semantic` 或从菜单选中「语义查询」的消息启用本轮；同一回合后续模型或工具步骤继续有效；下一条未选择该技能的普通消息会清空语义上下文并关闭开关。新绑定不继承上一轮的开关状态。
- **工具守卫**：未启用时调用 `semantic_discover`、`semantic_resolve` 或 `semantic_query` 会被拒绝，不会发出宿主请求，并提示使用 `/semantic` 或从技能菜单选择「语义查询」。内置模拟绑定（`north` / `south`）保持原有演示方式，不受这个开关限制。
- **识别边界**：`/semantic` 只识别直接用户消息中由空白或消息边界分隔的标记，用于检索前会从问题文字中移除。运行上下文、工具返回值或子 Agent 消息中的同名文字不会触发。菜单选择以 Vythra 传入 DSH 的本轮技能选择状态和技能调用策略为准。
- **无绑定或旧连接**：没有语义绑定时技能仍可加载，模型应按说明提示用户配置语义模型。旧式单来源或兼容连接同样需要显式入口才启用工具，但只有 `scope: 'bundle'` 的整模型连接会加载目录摘要。

## 显式查询时的语义上下文（V2 整模型绑定）

只有当前会话使用 `scope: 'bundle'` 的整模型绑定，并且本轮通过 `/semantic` 或技能菜单选择启用了「语义查询」时，Bundle 才在首次模型请求前按问题文字加载已授权的语义元数据。

```text
本轮用户问题
  → bundle 内关键词检索（若输入含 /semantic 则先去掉标记）
  → semantic_discover({}) 获取已授权来源目录（仅整模型绑定）
  → 对相关来源调用 semantic_discover({ source }) 获取详情
  → 清洗、裁剪后加入运行时上下文快照
  → 首次模型请求
```

- **注入时机**：Bundle 在 DSH 的 `agent/pre-step` 阶段异步准备内容，再通过 `ctx.systemPrompt.context` 的刷新结果参与首次模型请求前的运行时上下文快照。只有显式启用的新用户消息会触发；没有选择「语义查询」且没有 `/semantic` 标记时不会调用宿主读取目录或详情。问题只用于本地打分，不会复制进上下文正文。同一回合内没有新用户问题的后续工具步骤复用本轮快照；下一轮普通消息不再注入旧详情。
- **目录摘要**：`semantic_discover({})` 返回的已授权来源和指标标签按问题相关性排序，最多展示 64 个来源，每个来源附带最相关的两个指标标签。当前 `edu-v2` 的 44 个来源在常见问题下可展示约 35 个，并标明 `totalSources`；超出部分由工具按需发现。
- **相关口径**　最多读取两个相关来源的详情。先对完整候选指标排序，再为每个来源选取最多 8 个指标、12 个维度和 6 项能力。优先保留高相关指标的必需维度、父维度、来源粒度和关联能力。更换问题时重新排序，候选为空时只注入目录摘要。
- **结果说明**　整模型查询成功后，`model` 标识发布模型，`source_grain` 表示来源定义的粒度，`group_by` 表示本次结果分组，`filters` 返回宿主解析的筛选条件。例如限定一次考试、按学校和学科分组，考试批次属于来源粒度和筛选条件，结果分组只有学校和学科。未分组时 `group_by` 为 `[]`。补取来源详情最多等待 1.2 秒，失败时省略 `source_grain`，保留实际查询结果。
- **预算与清洗**：整段注入正文不超过 6000 个 UTF-16 码元，目录和详情按预算裁剪。只投影白名单字段，清除控制字符和尖括号，并在正文中声明这些内容只能作为数据。令牌、授权值、原始响应、行数据、用户问题和候选引用不会进入上下文；详情响应中的未知字段也不会被投影。
- **缓存与失效**：目录在当前授权绑定内缓存 60 秒，每次刷新目录会清空详情；同一绑定的后续问题复用已取到的详情。一次检索只请求一次目录。换绑、解绑、Agent 销毁或插件卸载会取消在途请求并删除缓存，旧请求完成后也会复核绑定。Vythra 每轮会续签授权，因此新绑定会重新读取目录，不复用旧授权下的内容；工具调用仍由宿主逐次验权，不读取上下文缓存。
- **失败回退**：单个详情请求失败时仍注入已经取得的目录和其他详情。目录请求失败、超时（3.5 秒）或取消时，本轮退回静态提示和已启用的语义工具流程，不阻断对话，也不转而使用模拟数据。

**接口边界**　现有宿主桥接只向 Bundle 透出 `semantic_discover` 的来源、维度、指标和执行状态。DataSemantic `/context` 中的模型业务背景、来源间关联关系和全局业务规则尚未通过宿主接口暴露，因此本版不会绕过授权接口读取，也不把它们写入提示词。后续若要把这些信息纳入显式触发的上下文，只需扩展宿主白名单接口；DataSemantic 无需改动。

## 会话、权限与定时任务

- 在 Agent 的新建和编辑配置中设置默认语义模型。左侧「业务数据」管理连接、当前会话选择和查询结果。
- 会话一旦绑定过数据集，切换到其他数据集需要新开会话，避免旧对话中的数据混入新分析。
- 数据集、选择和任务授权按登录账户隔离保存。切换账户后不继承。
- 定时任务需要单独授权，且仅支持当前智能体的本地独立任务。任务内容变更后授权失效，需要重新授权。
- 交互会话绑定失败时，本轮对话照常进行并提示原因；无人值守的定时任务绑定失败时直接失败，不生成缺少业务数据的报告。
- 远程、IM、侧聊和子 Agent 不绑定业务数据。工具执行和解绑都会复核绑定、账户和版本。

## 结果与导出

`semantic_query` 成功后，主进程保存本会话最近一次结果的快照。面板可查看列、行、口径和来源，并导出为 Excel。导出文件包含「查询结果」和「口径与来源」两张表，记录数据集、发布版本、结果 ID、查询时间、规划与执行编号、指标口径和筛选条件。结果在导出前会重新校验，失效时要求刷新。

## 开发与验证

`tests/bundle.test.mjs` 使用 Vythra 的技能选择逻辑、内置技能提供器和 DSH 内存会话，验证命令、菜单、引用内容、受限 Agent、会话隔离和查询结果。常规测试无需启动 DataSemantic。要在本机 8090 对已绑定执行源的 `edu-v2` 做只读联调，可仅为测试进程提供环境变量 `VYTHRA_SEMANTIC_TEST_8090_TOKEN`，运行首条测试命令。该用例依赖「2027届高三11月期中」考试批次，限制返回一行，不输出业务明细。

在 Vythra 仓库根目录运行以下命令。

```powershell
npm.cmd --prefix desktop/dsh-bundles/vythra-datasemantic test
npm.cmd --prefix desktop/semantic-gateway test
Set-Location desktop
node node_modules/vitest/vitest.mjs run src/main/libs/dsh src/main/libs/agentEngine/dshRuntimeAdapter.test.ts src/renderer/components/cowork/SemanticDataControl.test.ts
node node_modules/typescript/bin/tsc --noEmit
node node_modules/typescript/bin/tsc --project electron-tsconfig.json --noEmit
```

真实联调需要 DataSemantic 虚拟环境、本地 `postgres:17-alpine` 镜像和 Node 24。脚本创建临时只读账号和合成数据，调用真实 Wren 与 DataSemantic HTTP 服务，验证兼容模板、仅规划、V2 分组排名与组合筛选、网关模式和撤权，结束后关闭进程和容器。

```powershell
$repo = 'D:\develop\git-repo\owner\DataSemantic'
& "$repo\.venv\Scripts\python.exe" -B -X utf8 desktop/dsh-bundles/vythra-datasemantic/tests/live.py $repo
```

以下环境变量仅用于开发验证，不要带到生产环境。设置后需要完整退出并重启 Vythra。

使用 Studio 绑定的隔离联调可从仓库根目录运行以下命令。它需要 Docker、PostgreSQL 17 和 DataSemantic 本地镜像，使用临时数据库和只读账号，结束后清理容器。省略浏览器变量可改用 Studio API 绑定。省略镜像变量会将 DataSemantic 源码只读挂载到本地 datasemantic:0.1.0 镜像。

```powershell
npm.cmd --prefix desktop run compile:electron
$repo = 'D:\develop\git-repo\owner\DataSemantic'
$env:VYTHRA_STUDIO_TEST_IMAGE = 'datasemantic:studio-binding'
$env:VYTHRA_TEST_STUDIO_BROWSER = 'chrome'
& "$repo\.venv\Scripts\python.exe" -B desktop/dsh-bundles/vythra-datasemantic/tests/live.py $repo --studio
```

| 变量 | 作用 |
|---|---|
| `VYTHRA_SEMANTIC_SESSION`、`VYTHRA_SEMANTIC_CONFIG` | 让指定的 Cowork 会话直接使用给定连接配置 |
| `VYTHRA_SEMANTIC_MOCK_NORTH`、`VYTHRA_SEMANTIC_MOCK_SOUTH` | 让指定的 Cowork 会话使用内置模拟数据 |

## 打包

```powershell
Push-Location desktop/dsh-bundles/vythra-datasemantic
npm.cmd pack --ignore-scripts --pack-destination ../../../release
Pop-Location
node desktop/semantic-gateway/pack.mjs
```

## 边界

- 没有行级数据权限。直连模式依赖专用实例和只读视图，网关模式按数据集授权。
- 已获准的候选值、字段说明和聚合结果会进入会话历史和所选模型。
- 服务令牌和连接文件保存在用户本机，其他能读取本机文件的工具或插件也可能读取到。
- 结果截断时只代表已返回的部分，不能当作全量排名。
- 指标口径以 DataSemantic 已发布目录为准，客户端不自行推导业务规则。
