# Vythra Classic

Electron 桌面端使用独立 DSH 子进程处理对话，SQLite 保存会话与原生会话映射。当前已接通 Windows x64 的工作区文件读写和逐次审批，支持 OpenAI Chat Completions 兼容的流式接口。

## 启动

本机已准备运行时，直接使用 `npm run classic:dev`。新检出需用 Node.js 24.15 至 24.x 和 npm 11.17 至 11.x。本机验证版本为 Node.js 24.24.0 和 npm 11.21.3，node.exe 同目录应有 LICENSE。在根目录执行以下命令。

```powershell
npm ci
npm run electron:prepare
npm run classic:dsh:prepare
npm run classic:dsh:check
npm run classic:dev
```

根目录的 npm Workspaces 管理 `packages/client/*` 下的 9 个 UI 包。首次检出用 `npm ci` 按锁文件安装，修改依赖时用 `npm install` 并同步提交根目录的 `package-lock.json`。DSH 使用 `scripts/dsh-runtime/package-lock.json` 独立锁定版本。

开发服务只监听 127.0.0.1:5175。修改主进程或 preload 后重启开发命令。`npm run classic:dev:web` 仅提供模拟界面，真实模型配置和会话持久化在 Electron 桌面端启用。

## 配置模型

1. 点击左下角“设置”，在“模型配置”填写名称、模型 ID、服务基地址与 API Key。基地址例如 `https://api.deepseek.com/v1`，不含 `/chat/completions`。模型 ID 按服务商提供的名称填写。远程服务要求 HTTPS，本机环回地址支持 HTTP 和空密钥。
2. “测试连接”发送一次短的非流式请求，可能计费。测试通过后点击“保存并启用”。正式对话还要求服务能处理流式 SSE。首轮对话会启动 DSH，冷启动可能需要数十秒。
3. 使用“新增配置”接入其他模型。切换默认配置只影响新会话。已保存的配置允许更名或更新密钥，留空保留原密钥。为防止旧密钥被转发，更换地址或模型需要新建配置。
4. 在左栏选择原会话可继续对话。删除配置后原会话仍可查看，无法再续聊。删除配置不会清除会话历史。

模型服务会接收提示词、对话上下文及 DSH 生成的系统信息（可能包含工作目录路径）。仅使用信任的服务。文件工具需要模型兼容 OpenAI 流式 tool_calls。DSH 的内置文件和命令工具保持关闭，Vythra 通过受控的桌面工具执行读写。

## 桌面工作台

- 侧栏放大镜在当前智能体的标题、消息正文、项目路径与工具记录中搜索。会话行的“…”可重命名、置顶、导出 Markdown 和移入回收站。导出包含提示和回复，不含单独的工具参数与文件快照。回收站保留 SQLite 和 DSH 历史，恢复后可续聊。运行中的任务需先停止才能整理。
- “我的文件”列出当前智能体未回收会话的成功写入记录。每次写入独立保留，可查看历史版本。定位磁盘文件前会校验内容。
- 新会话优先使用输入区选定的模型，其次是智能体默认模型，最后是全局默认模型。已建立的会话沿用原模型。模型设置提供 DeepSeek、Ollama、LM Studio 和自定义地址预设，预设不安装本地模型。
- “技能与连接器”支持关键词和启用状态筛选。已启用技能可指定“本轮只用此技能”，提交后恢复默认范围。MCP 批量启停仅影响当前服务内的匹配项，仍需逐次审批。

完整对照与限制见 [LobsterAI 功能与界面对照](docs/lobster-parity.md)。

## P3 智能体与扩展

启动桌面端，在左上角智能体名称右侧点击调节图标。已准备过 P2 的开发目录需要先执行一次 `npm run classic:dsh:prepare` 同步新版工具插件。升级前请关闭旧版并备份整个 userData，P2 和旧 P3 构建无法直接打开升级后的 SQLite v4 数据库。

1. **新建智能体**。创建后自动切换并清空项目选择。智能体共享模型配置，分别管理会话、技能、记忆和 MCP 授权。旧会话归入默认助手。只有没有会话的非默认智能体可以移除，本地记忆文件会保留。
2. **指令与记忆**。选择工作区后编辑项目记忆，保存后从下轮对话生效。长期记忆覆盖该智能体的所有项目。指令与记忆以明文存放在 `userData/workspaces/<agentId>/profile.json`，项目按真实路径哈希分组。移动目录后需要重新配置。记忆由用户手动维护，清空并保存可停止后续注入。
3. **技能**。展开“查看指令”后按需启用内置项目审阅，也可导入外部 UTF-8 的 `SKILL.md`（最多 8000 字符）。仅保存文本快照和来源，不运行附带脚本。更新外部技能需重新导入，内容变更后重新启用。
4. **MCP 服务**。添加可信的 Streamable HTTP 地址，支持 HTTPS 或本机 HTTP，可选 Bearer 令牌通过 Electron safeStorage 加密。暂不支持 stdio 和 OAuth。发现后逐项启用，刷新会清空旧授权。启用的技能和工具清单合计上限 16000 字符。服务发现限时 8 秒，调用限时 15 秒。普通对话不主动连接 MCP。
5. **审批**。MCP 权限独立于文件只读开关。审核服务地址、工具名和参数后才允许一次，参数保存在本地会话中。撤销可以阻止尚未发出的调用，已发送的请求可能在服务端继续执行。超时后请先核对结果。启用的技能、记忆和工具定义会发送到模型，历史上下文仍可能包含之前的信息。需要隔离旧上下文时请新建会话。

## P2 本地文件任务

1. 新建会话，点击“选择工作区”，选择包含 README.md 的项目目录。默认只读，读取内容可能发送给当前模型服务。请只选择适合交给该服务处理的目录。
2. 如需写文件，在输入框下方选择“工作区写入 · 逐次审批”，发送“读取 README.md，总结安装步骤并保存到 docs/setup.md”。
3. 点击工具卡片查看读取内容或变更。右栏支持放大、复制、差异、Markdown、静态 HTML 结构和 CSV/TSV 表格预览。表格最多展示 200 行、40 列。静态 HTML 仅保留允许的文本结构，不执行脚本，不加载样式和远程图片。
4. 每次写入都需选择“允许一次”。拒绝、停止、等待超过 4 分钟或目标文件变化时，本次写入失效。已成功写入的文件可通过右栏“在文件夹中显示”定位。

当前仅支持显式选择的工作区内不超过 128 KiB 的 UTF-8 文本文件，每轮文件和 MCP 工具合计最多调用 40 次。拒绝绝对路径、父目录跳转、链接和部分常见敏感路径。新文件通过临时文件和硬链接发布，建议使用本地 NTFS。工具不提供删除或任意命令。声明的写入权限仅对该会话生效，页面刷新后新请求恢复只读。

## 数据与运行时

- Electron userData 下的 `vythra.sqlite` 使用内置 node:sqlite、WAL 和事务，保存配置、会话、轮次、文本和 DSH 会话绑定。API Key 经 Electron safeStorage 加密，配置查询只返回是否设置密钥。会话文本及项目路径未加密。
- 每个配置按需启动一个 DSH 进程，使用 `userData/dsh-profile/<配置 ID>` 存储独立原生历史。启动时只给该子进程传入对应模型凭据。保留此目录和数据库才能续聊，备份时先关闭应用。
- 未选择项目时 DSH 工作目录为 `userData/workspaces/<agentId>`，此时不开放文件工具。也可用系统目录选择器指定。应用异常退出后，未完成轮次标为失败，保留已落盘文本，不自动重发。DSH 仍在运行时，WebSocket 短暂断开会重新鉴权并订阅，按 seq 合并返回快照中的新事件。超出快照范围的长时间断线和引擎崩溃不保证完整恢复。SQLite 第 2 版将工具记录、文件内容快照、审批结果写入 turns，并在 activity 表中按轮次记录状态变化。文件快照与会话正文均以明文形式保留。
- [运行时准备脚本](scripts/prepare-dsh.mjs) 使用独立 npm 锁文件安装 DSH 0.2.2-rc.5，并复制本机 Node 24 和许可文本。Electron 43.5.0 内置 Node 无法加载该 DSH 原生依赖，因此采用独立 Node。修复缺失依赖可用 `npm run classic:dsh:prepare -- --force`。此版本直接使用上游包及独立配置覆盖层，未移植 LobsterAI 的品牌插件或全套补丁。

## 验证

| 命令 | 范围 |
|---|---|
| `npm run classic:test` | 协议校验、事件归并、审批演示、SQLite 恢复、配置隔离、运行时布局 |
| `npm run classic:build` | 类型检查并生成 dist 和 dist-electron |
| `npm run classic:start` | 启动本地构建的真实桌面版 |
| `npm run classic:test:dsh` | 构建后启动临时 Electron + 真实 DSH + 环回模型测试服务器，验证设置、流式回复、应用重启、上下文续接与停止，无需真实 API Key |
| `npm run classic:test:desktop` | 构建后检查原有演示模式的窗口交互，使用临时用户目录 |
| `npm run classic:test:p3` | 构建后使用真实 DSH 与环回测试服务验证智能体切换、记忆隔离、技能注入、MCP 审批、撤权、离线与重启 |
| `npm run classic:test:p2` | 使用临时项目、真实 DSH 与本地测试模型，验证读文件、拒绝、断线与刷新、允许、实际落盘和重启 |
| `npm run classic:dist:win` | Windows x64 下构建未签名 NSIS 安装包，打包钩子验证独立 DSH 的入口和版本 |
| `npm run classic:dist:dir` | 收集运行时并生成未签名应用目录，分发前还需干净机器验证 |

## 代码入口

[扩展面板](src/renderer/components/ExtensionPanel.tsx) · [扩展管理](src/main/extensions.ts) · [MCP 客户端](src/main/mcp/client.ts) · [工具插件](dsh-bundles/vythra-host/tools.mjs) · [审批](src/main/permissions/toolGate.ts) · [路径与写入](src/main/permissions/files.ts) · [主进程](src/main/main.ts) · [IPC](src/main/ipcHandlers/cowork.ts) · [DSH 进程与协议](src/main/libs/dsh/host.ts) · [执行适配器](src/main/libs/agentEngine/dshRuntimeAdapter.ts) · [模型配置](src/main/providers.ts) · [数据库](src/main/sqliteStore.ts) · [设置界面](packages/client/ui-settings/src/index.tsx) · [架构方案](Vythra-落地方案.md)
