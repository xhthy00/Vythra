> 2026-12-15 更新。默认入口已切换至 desktop/ 下的 Vythra Desktop，详见[当前实现与验证范围](docs/desktop-parity.md)。下文保留为 Classic 阶段记录。

# Vythra 桌面应用落地方案 · LobsterAI 工程结构与 DSH 前端体系

桌面进程和会话管理沿用 [LobsterAI 的架构](LobsterAI-源码架构研究.md)，前端参照本地 [DeepSeek Harness 桌面端](../deepseek-harness/apps/desktop/package.json) 和共享客户端，采用 React 19、CSS Modules、独立主题包与自研组件库。暂按 Windows x64 优先、本地单用户、自带模型密钥规划。

**实施进度 · P3 对标修订**　P4 暂停。智能体、技能、记忆、MCP 和会话管理已接入，详见 [功能与界面对照](docs/lobster-parity.md)。　目前已接入真实 DSH、模型配置和 SQLite。主进程通过独立子进程 IPC 接收 Cordis 文件工具请求，按会话和轮次校验，在用户选定的工作区内执行 UTF-8 文本读写。默认只读，写入逐次确认。当前实现使用独立 Node 24 启动上游运行时，使用 node:sqlite 存储，具体差异与运行限制见 [README](README.md)。以下章节保留原设计目标，验收脚本见 [P2 桌面端到端测试](tests/p2.mjs) 和 [文件边界测试](tests/files.test.ts)。

**版本边界**　前端参考 deepseek-harness 0.3.0-rc.1（提交 bb6cdc3826）。运行时先按 LobsterAI 锁定的 0.2.2-rc.5 复现。两者通过 Vythra 自己的 IPC 契约分开演进。前端不直接加载新版 DSH 客户端包或连接旧版 DSH 服务。若将来接入上游完整客户端，先对齐运行时版本并重做协议测试。

## 1. 建议路线

**一个桌面应用，三个执行层。** 前端位于 `src/renderer`，后端业务与 Electron 宿主同在 `src/main`，DSH 由主进程作为独立子进程启动。前后端分别编译，随同一个安装包交付，用户无需部署后端服务器。`preload.ts` 源文件与主进程入口放在一起，运行时位于渲染进程的隔离上下文。

```mermaid
flowchart LR
  R[React 19 渲染层] <-->|受限 API| P[Preload]
  P <-->|Electron IPC| M[主进程业务服务]
  M <--> DB[(SQLite)]
  M <--> A[引擎适配器]
  A <-->|HTTP RPC 与 WebSocket| D[DSH 子进程]
  D -->|本机鉴权回调| H[主进程工具桥]
  H --> G[权限检查与桌面操作]
```

先用原项目验证 DSH 基线，再有选择地移植运行时构建、协议客户端与恢复逻辑。桌面产品层自行实现。这样能把最依赖上游协议的部分放在一起维护，同时避免把登录、配额、云端服务与品牌配置引入首版。

| 选择 | 收益 | 代价与适用条件 |
|---|---|---|
| 整仓派生 | 最快保留 Office、IM、远程协作等现有功能 | 需要逐项梳理外部服务、更新渠道、授权和迁移逻辑。若首发硬性要求大范围功能对齐，可改走此路 |
| **同架构独立产品层，按模块复用 DSH 集成** | 用户数据、界面与发行体系可独立演进，运行时有参考基线 | 需要完整验证协议、插件和审批，首版集中做本地任务。推荐采用 |
| 全部重新实现，包括推理与工具循环 | 可独立定义执行语义 | 要自行承担工具编排、上下文压缩、重连与多模型兼容，偏离本次参照目标 |

**首版验收任务**　用户选择一个项目目录，配置模型，要求“读取 README，总结安装步骤，保存到 docs/setup.md”。界面显示读文件、拟写入路径与审批。拒绝后文件保持原状，批准后能打开产物。退出重开后继续提问，首次任务不会重复执行。这个任务同时验证真实模型、工具、授权、持久化与恢复。

## 2. 工程和依赖边界

### 2.1 技术选型

| 职责 | Vythra 选型 | 实现边界 |
|---|---|---|
| 桌面宿主 | Node 24、Electron 43.5.0、better-sqlite3、electron-builder | 以 LobsterAI 为初始兼容基线，主进程掌管账户、凭据、存储、权限和 DSH 生命周期 |
| 前端工程 | npm Workspaces、TypeScript、Vite 6、React 19、React DOM 19 | 独立编译主进程、preload 和渲染端。UI 包将 React 声明为 peer dependency，由应用提供单一实例 |
| 视觉系统 | CSS Modules、CSS 自定义属性、clsx、自研图标与组件 | 样式跟随组件发布。全局样式只由 ui-theme 管理 |
| 状态 | Zustand vanilla + Immer、React 选择器 | 参照 [DSH store](../deepseek-harness/packages/client/store/src/client/index.ts)。IPC 驱动会话状态，组件只订阅自身需要的数据 |
| 富文本 | Markdown 解析器、Shiki、KaTeX | 首版支持代码与安全链接，公式与复杂预览按需加载 |
| 扩展 | 类型化 UI 插槽、DSH Cordis 宿主插件 | 分离界面注册与执行权限。首版只装配随应用构建的 UI 模块 |
| 验证 | Vitest、React Testing Library、Playwright Electron | 分别覆盖纯逻辑、交互、真实窗口与启动链路 |

### 2.2 工程结构

以 [LobsterAI 的 src](../LobsterAI/src) 为主目录模板。仓库根目录就是 Electron 应用，npm Workspaces 额外管理 `packages/client/*` 下的独立 UI 包。下图列出 Vythra 计划保留的目录和入口，后续功能按阶段创建。

```text
vythra/
  src/
    main/                         Electron 主进程与后端业务
      main.ts                     应用生命周期、窗口、服务装配和退出
      preload.ts                  contextBridge 白名单 API
      ipcHandlers/                IPC 注册、来源与参数校验、事件投递
      conversation/               创建、续聊、停止和轮次恢复
      coworkStore.ts              产品会话、轮次、消息和审批读写
      sqliteStore.ts              建库、连接、事务与迁移入口
      migration/                  数据版本升级
      agentManager.ts             智能体配置与工作目录
      libs/
        agentEngine/              会话路由与事件转换
          coworkEngineRouter.ts
          dshRuntimeAdapter.ts
        dsh/                      DSH 生命周期、协议与配置同步
          dshBootstrap.ts
          dshHostManager.ts
          dshProfileManager.ts
          dshTypertClient.ts
          dshHostBridgeWiring.ts
          dshTurnRecovery.ts
          localDshSessionBindingStore.ts
      permissions/                工具授权、审批和审计
      memory/                     智能体与项目记忆
      skills/                     技能发现、安装和策略
      mcp/                        MCP 配置、凭据与工具过滤
      scheduledTask/              后续调度器、运行记录与投递
      im/                         后续渠道接入与会话映射
    renderer/                     React 19 前端
      main.tsx                    启动主题、创建 React 根与服务实例
      App.tsx                     装配 AppFrame、页面与内置插槽
      index.css                   引入 ui-theme 全局样式
      components/                 会话、审批、侧栏、产物和设置的业务容器
      services/                   封装 preload，订阅事件与分发命令
        connection.ts             真实 IPC 与测试替身的统一接口
        cowork.ts                 会话命令、快照与事件归并入口
      store/                      Zustand vanilla + Immer、选择器
      theme/                      外观偏好与系统主题同步
      types/                      前端视图类型和 Window API 声明
      assets/                     Vythra 应用资源
      utils/                      仅供界面使用的辅助函数
    shared/                       跨进程共享的协议与校验
      cowork/                     IPC 通道、会话命令、消息和事件
      dshEngine/                  可公开的引擎状态和权限预设
      agent/                      智能体配置与标识类型
    common/                       两端共用的无平台依赖纯函数
    scheduledTask/                后续跨端任务模型与调度规则
  packages/client/                Vythra 额外保留的独立 React 包
    ui-theme/                     主题变量和全局基础样式
    ui-primitives/                Button、Menu、Dialog、Tooltip、Icon
    ui-slots/                     插槽契约、注册、卸载与错误隔离
    ui-layout/                    AppFrame、分栏、拖动和收起
    ui-sidebar/                   会话列表与工作区展示
    ui-chat/                      时间线、输入框、工具卡片
    ui-approval/                  审批详情、操作与过期状态
    ui-artifacts/                 差异和文件预览视图
    ui-settings/                  模型、外观、权限与扩展表单
  dsh-bundles/
    vythra-host/                  Cordis 宿主插件与配置
    vythra-channels/              后续渠道插件
  SKILLs/                         内置技能，沿用参考仓库大小写
  scripts/                        DSH 构建、补丁、验证和打包
  vendor/dsh-runtime/             按平台生成的运行时，排除出版本控制
  build/                          安装包图标等构建资源
  resources/                      随应用分发的静态资源
  public/                         渲染端静态文件
  tests/                          跨模块、协议与安装包测试
  package.json                    桌面应用入口、依赖、脚本与 packages/client/* 工作区
  package-lock.json               npm 依赖锁文件
  index.html                      渲染端 HTML 入口
  vite.config.ts                  前端开发与构建
  tsconfig.json                   前端类型检查
  electron-tsconfig.json          主进程和 preload 编译配置
  electron-builder.json           安装包和运行时资源映射
```

### 2.3 依赖方向与桌面模块

| 位置 | 职责边界 |
|---|---|
| `src/main` | 后端业务直接运行在 Electron 主进程。IPC 处理器完成来源和参数校验后调用业务服务。数据库和引擎客户端只在主进程实例化 |
| `src/main/preload.ts` | 通过 contextBridge 暴露具体操作和可注销的事件监听。禁止向页面暴露通用 ipcRenderer、文件系统句柄或本机鉴权信息 |
| `src/renderer` | 负责连接、应用状态和业务装配。例如审批容器读取当前决策，将详情和回调传给 ui-approval，点击后由 services 发出命令 |
| `packages/client/*` | 只通过公开导出组合组件。UI 包接收视图数据与回调，不导入 src、Electron 或 DSH 客户端。独立展示页可以用本地样本渲染 |
| `src/shared` 与 `src/common` | shared 定义双方约定的数据和校验规则，common 存放纯函数。两者均不得导入主进程、浏览器或 React 模块 |

**构建与交付**　参照 [Electron 编译配置](../LobsterAI/electron-tsconfig.json) 和 [打包配置](../LobsterAI/electron-builder.json)。Vite 从根目录 index.html 加载 src/renderer/main.tsx，将前端和 UI 包构建到 dist。Electron 构建将 main.ts 与 preload.ts 输出到 dist-electron，隔离预加载脚本连同所需共享代码打成单文件。开发时窗口连接 Vite，发布时加载本地构建产物。electron-builder 同时收集两个产物目录、原生依赖、DSH 运行时、插件与内置技能。安装包验收检查入口路径和资源清单。

**参照源码与移植范围**

| 参照模块 | Vythra 处理方式 | 完成标准 |
|---|---|---|
| [主进程入口](../LobsterAI/src/main/main.ts) | 按业务拆分，启动只装配依赖 | 能用测试替身启动会话服务，无需 BrowserWindow |
| [HostManager](../LobsterAI/src/main/libs/dsh/dshHostManager.ts)、[TypertClient](../LobsterAI/src/main/libs/dsh/dshTypertClient.ts) | 优先验证可移植子集，保留真实握手、会话和取消协议 | 无需安装全局 DSH，能创建、订阅、提交、停止、退出 |
| [恢复逻辑](../LobsterAI/src/main/libs/dsh/dshTurnRecovery.ts) 与 [流式限频](../LobsterAI/src/main/libs/dsh/dshStreamUpdateThrottler.ts) | 先做故障样本测试，再移植 | 丢失确认、断流和最后一段输出均有测试 |
| [运行时适配器](../LobsterAI/src/main/libs/agentEngine/dshRuntimeAdapter.ts) | 以普通文本 runTurn 为起点，分离提交、事件归并、交互与取消 | UI 层无 DSH 原始帧、cookie 或进程引用 |
| [宿主插件](../LobsterAI/dsh-bundles/lobsterai-host/cordis.patch.yml) | 列出注入依赖，保留模型、工具、权限和必要的运维 RPC，逐项验证后裁剪 | 禁用商业服务后独立运行，未授权工具无法调用 |
| [原项目许可证](../LobsterAI/LICENSE) | 对实际复制的代码保留版权与许可文本，建立来源、提交号、修改清单 | 分发前另核对 DSH、插件、二进制、字体、图标与技能的许可及归属 |

### 2.4 桌面布局与交互

参照 [DSH AppFrame](../deepseek-harness/packages/client/ui-layout/src/client/AppFrame.tsx) 的三栏与插槽设计。以下尺寸为 Vythra 首版建议值，以 CSS 像素计，后续按实机验证调整。

```text
┌──────────────────────────────────────────────────────────────────┐
│ Vythra        当前工作区  /  会话标题            引擎状态   窗口控制 │
├───────────────┬──────────────────────────────┬───────────────────┤
│ ＋ 新建会话    │ 用户请求                      │ 产物 / 变更        │
│ 搜索会话       │ 读取 README.md  ✓             │ docs/setup.md     │
│               │ 写入 docs/setup.md  等待确认   │                   │
│ 今天          │ ┌──────────────────────────┐ │ 文件差异预览       │
│   安装说明     │ │ 查看变更    拒绝  允许一次 │ │                   │
│   代码梳理     │ └──────────────────────────┘ │                   │
│               │                              │                   │
│               │ 输入任务或添加文件             │                   │
│ 设置          │ 模型  ·  工作区写入       停止  │ 在文件夹中显示     │
└───────────────┴──────────────────────────────┴───────────────────┘
```

- **左栏** 默认 248，显示项目、搜索、新建和会话列表。正在运行、等待批准和失败会话都有文字或图标提示。切换会话保留各自草稿及滚动位置。
- **中栏** 最小目标宽度 480，正文最大宽度 800，输入区固定在底部。尚无会话时显示工作目录、模型和任务输入框。运行中发送键变为停止，断线时显示核实进度。用户上滚阅读时暂停自动跟随，并提供“回到最新”。
- **右栏** 默认关闭，打开后初始宽度 380，最小 320。点击工具卡片或产物打开对应文件或差异。待审批时展示拟变更内容，成功落盘后才启用“在文件夹中显示”。无可用差异时展示路径、操作和原因。
- **窄窗口** 先收起左栏，再把右栏改为覆盖式抽屉。按可用宽度与各栏最小宽度计算，避免固定断点挤压输入区。拖动分隔线只保存用户主动设置的宽度，自动收起不覆盖偏好。
- **键盘** Ctrl+N 新建，Ctrl+K 搜索，Enter 发送，Shift+Enter 换行，中文输入法组词时禁止发送。Esc 关闭最上层浮层并恢复焦点。审批默认聚焦详情或拒绝，避免 Enter 意外授权。

### 2.5 主题与组件

参考 [启动主题](../deepseek-harness/packages/client/ui-theme/src/boot-theme.ts)、[Button 实现](../deepseek-harness/packages/client/ui-primitives/src/client/Button.tsx) 和 [配套样式](../deepseek-harness/packages/client/ui-primitives/src/client/Button.module.css)。Vythra 采用自己的变量前缀、图标和品牌资源。

| 层级 | 示例 | 约束 |
|---|---|---|
| 基础值 | `--vy-space-2`、`--vy-radius-md`、`--vy-font-body` | 集中配置间距、圆角、字号与字重 |
| 语义变量 | `--vy-surface-panel`、`--vy-text-primary`、`--vy-focus-ring`、`--vy-danger` | 浅色与深色分别赋值，状态同时使用文字或图标 |
| 组件变量 | `--vy-button-primary-bg`、`--vy-input-border` | 复用语义变量，覆盖悬停、焦点、按下、禁用与加载 |

应用启动时在 React 挂载前读出外观偏好，设置根节点 data-theme 和 color-scheme，系统模式随系统变化。只缓存非敏感外观设置。组件目录使用 Button.tsx、Button.module.css、Button.test.tsx 配对组织。以 Button 为例，提供 primary、outline、ghost、danger 变体，支持原生属性、焦点、忙碌状态和图标按钮的可访问名称。

首批组件按实际任务交付。P1 提供 Button、IconButton、TextField、Select、Menu、Tooltip、Dialog、Toast、状态指示和分隔线。P2 增加 Markdown、CodeBlock、DiffView 等展示组件。ToolCallCard、ApprovalPanel 等依赖会话语义的视图归各业务包。用组件展示页集中检查明暗主题、键盘状态、长文本和错误状态。

### 2.6 UI 插槽与状态流

参考 [DSH 聊天模块的依赖声明](../deepseek-harness/packages/client/ui-chat/package.json)，首版由应用显式注册内置模块。布局提供 sidebar、main、rightbar 三个单占用区域，另提供 composer.actions、message.tools、settings.sections 多项扩展区。每项声明稳定 ID、目标位置、顺序与渲染函数，注册返回注销函数。重复 ID 在开发期报错，单项渲染异常只替换该区域并记录错误。预览插件或 UI 按钮不能自行授予文件访问权。

```mermaid
flowchart LR
  UI[聊天与审批组件] -->|用户操作| C[connection]
  C -->|preload 命令| M[主进程会话服务]
  M -->|快照与事件| C
  C -->|校验和归并| S[Zustand vanilla + Immer]
  S -->|按 ID 订阅| UI
  R[renderer 装配入口] --> L[AppFrame 与插槽]
  L --> UI
```

| 数据 | 归属与更新方式 |
|---|---|
| 会话、轮次、消息、待决审批 | 主进程负责权威数据。store 按 ID 建索引，每个会话只维护有序消息 ID。单行订阅自己的内容和 revision |
| 工具状态与运行状态 | 根据主进程事件更新。点击“允许一次”先进入提交中，收到执行结果才能展示成功 |
| 草稿、滚动位置、当前产物 | 按工作区和会话分开保存在窗口内存。切换工作区清除失效引用 |
| 主题、字号、分栏宽度 | 主进程保存偏好，窗口只缓存首屏所需值。弹窗开关和鼠标悬停保留在组件内 |

## 3. 最小协议

以下操作名是 Vythra 建议的产品协议。以 `session.start` 为例，界面与运行时之间的调用路径如下。

1. `src/renderer/components` 的会话容器调用 `services/cowork.ts`，由 `services/connection.ts` 访问 preload 白名单方法。
2. `src/main/preload.ts` 按 `src/shared/cowork` 的通道定义调用 IPC。`src/main/ipcHandlers` 校验请求并交给 `conversation` 创建轮次，`coworkStore.ts` 保存用户消息。
3. `libs/agentEngine` 将产品会话映射到 DSH 会话，通过 `libs/dsh` 先订阅再提交。运行时事件经适配器转换，由主进程持久化并投递到授权窗口。
4. `src/renderer/services/cowork.ts` 将事件交给 `src/renderer/store`，容器订阅变化并更新 `packages/client/ui-chat` 中对应的消息行。

| Renderer 调用 | 主进程处理 | 返回或推送 |
|---|---|---|
| runtime.status | 检查子进程、鉴权和必要配置 | starting、syncing、ready、failed，附可重试原因 |
| workspace.pick | 主进程打开目录选择器，登记规范化路径 | workspaceId 和显示路径 |
| settings.get / update | 读取或更新外观、布局、模型及权限偏好，校验可写字段 | 返回脱敏设置与版本，向其他窗口广播变更 |
| provider.save / test | 主进程保存密钥并验证模型连接，日志中隐藏敏感字段 | 只返回 providerId、可用状态与脱敏错误 |
| artifact.preview / reveal | 用会话与产物 ID 检查授权、真实路径和文件状态 | 返回受限预览或系统文件定位结果 |
| session.start | 校验 workspaceId、agentId、prompt、submissionId，写入用户消息 | sessionId、turnId。创建成功后由事件告知执行状态 |
| session.continue | 检查会话归属与活动轮，恢复原生映射 | 新 turnId。首版同会话执行中返回 BUSY，不静默排队 |
| session.stop | 核对 sessionId 与 turnId，取消订阅、待决交互和原生任务，核实状态 | stopping 后进入 cancelled 或待核实状态 |
| decision.respond | 校验 decisionId、turnId、调用参数摘要、有效期和来源 | 返回确认状态。审批重复点击不能导致二次执行 |
| session.get / list | 返回分页消息、会话状态与当前未结交互 | 页面重新加载时先获取快照，再合并缓存事件 |
| session.event | 仅向获准访问该会话的窗口推送 | 消息、工具、审批、错误和终态。订阅返回注销函数 |

**事件设计**　统一字段为 sessionId、turnId、eventId、kind、payload。消息事件另带 messageId 和 revision。原生 seq 留给适配器处理历史补齐。流式 UI 用带版本的当前完整文本替换同一消息，避免把完整快照重复拼接。每个窗口只注册一次服务监听，切换页面不取消正在执行的任务。

**快照与实时事件交接**　connection 先注册监听并缓存事件，再请求 session.get。主进程在快照和事件中提供会话级递增版本 sessionVersion。安装快照后按版本应用更新的缓存事件，跳过重复事件，发现版本断档则重新取快照。按帧合并同一消息的文本渲染通知，审批、错误和终态立即处理并刷新待显示文本。React 开发模式重复挂载时必须可安全注销和重订阅。

**状态转换**　常规路径为 queued → running → completed。审批时 running → awaitingApproval → running，拒绝作为工具结果返回，交给引擎决定是否继续。异常可进入 failed，用户停止经 stopping 进入 cancelled。提交结果未知或连接中断时进入 reconciling，查证原生状态后恢复或标记 interrupted。每轮只允许一个终态，旧 turnId 的晚到事件不得修改当前轮。

## 4. 数据布局与可靠性

建议使用独立 appId、应用名、协议名和 userData。产品数据库放在 `userData/vythra.sqlite`，DSH_HOME 指向 `userData/dsh-profile/`，使用独立 profile 名 vythra。智能体指令和长期记忆放到 `userData/workspaces/<agentId>/`，用户选择的 cwd 只表示当前项目。安装资源目录只读，缓存、日志和可写配置单独分开。

| 建议表 | 关键列与约束 |
|---|---|
| workspaces、agents | id、规范化项目路径或智能体配置、模型引用。密钥仅存引用 |
| sessions | id、agent_id、workspace_id、title、permission_preset、updated_at |
| turns | id、session_id、submission_id、request_id、status、error_code、起止时间。submission_id 与 request_id 各自唯一 |
| messages | id、session_id、turn_id、ordinal、role、content、metadata、revision。对 session_id 和 ordinal 建联合唯一索引 |
| runtime_bindings | session_id、profile_id、dsh_session_id、synced_seq。只保存在当前设备，按 profile 和原生会话 ID 唯一约束 |
| decisions | id、turn_id、call_id、参数摘要、状态、过期时间、决策时间。条件更新保证单次消费 |
| schema_migrations | version、applied_at。每次升级前备份，迁移失败保留可恢复副本 |

关键事务和故障处理应先写测试。

1. 一个事务创建会话、首轮和用户消息。相同 submissionId 返回原记录。提交 DSH 前持久化 requestId，进程崩溃后仍能核对。
2. 建立原生会话映射，先消费 follow，再发 prompt。HTTP 响应丢失时按 requestId 查历史。查不清时保留待核实状态，禁止自动以新 ID 再提交。
3. 持久事件按原生序列去重。消息变更与同步水位在同一事务提交，避免水位领先数据。实时 token 允许限频刷新，终态前强制落盘。
4. 启动后扫描未结束轮次，查询 DSH 状态和历史。不存在原生历史时保留本地记录，提示重新建立上下文。不要伪造已恢复的会话。
5. 同一个 tool call 的写入在宿主侧按调用 ID 去重。遇到文件已写但回执丢失时先核对结果，无法判定则交由用户确认。数据库事务本身不能保证文件副作用只发生一次。

## 5. 权限与工具

首版建议默认只读，用户可选择工作区写入。这里有意调整了原项目默认 workspace-write 的选择。首版不开放全盘访问或任意 shell，后续按实际能力增加。若 DSH 原生工具无法落实限制，应禁用对应工具，直到验证通过。

- 渲染端只调用 preload 白名单方法。主进程核对来源窗口、参数结构、会话归属和目录授权。模型密钥由主进程经系统保护机制保存，设置页只显示脱敏信息。
- DSH 子进程使用独立环境和临时凭据。回调只绑定环回地址，凭据随进程轮换。日志清除启动 URL 中的 token、cookie、Authorization 和 API key。
- 工具执行前匹配智能体、会话、工作区与权限。检查规范化路径、符号链接、Windows junction 和新文件的现有父目录。批准后重新核对路径及参数，变更时重新审批。
- 只读模式下需要写入时，先让用户明确切换到工作区写入。验收任务使用工作区写入并开启逐次确认。拒绝、超时、退出或会话失效均不得放行待决写入。
- 模型生成的 HTML 与附件预览使用独立隔离环境，不能获得主窗口 preload。MCP 服务按工具授权，随包技能和外部安装技能记录来源。

## 6. 实施顺序与交付门槛

| 阶段 | 交付范围 | 通过条件 |
|---|---|---|
| P0 运行时复现 | 固定参考提交，构建 Windows x64 DSH，核实补丁和插件依赖，用 `src/main/libs/dsh` 实现无界面探针 | 真实引擎完成 create → follow → prompt → 收流 → cancel，能重连、退出且不污染原项目 profile |
| P1a 前端基础 | 根目录工程、`src/renderer`、`packages/client`、React 19 窗口、主题、三栏布局、插槽与模拟连接 | 不启动引擎也能用脱敏事件回放聊天、审批、断线与错误，明暗主题和键盘操作可用 |
| P1b 桌面主链路 | 接通 `src/main`、preload 与 `src/renderer/services`，实现模型设置、工作区选择、会话列表、SQLite、流式输出和停止 | 真实模型首问和续聊可用，两个会话互不串流，重启可看历史并继续 |
| P2 本地智能体 | 文件读取、受控写入、审批、工具卡片、产物打开、断线恢复与日志 | 通过第 1 节任务和下方异常测试，生成可安装的 Windows 首版 |
| P3 扩展 | Skills 发现与启停、MCP 工具过滤、多个智能体、项目记忆 | 切换项目无记忆串用，禁用工具不可调用，单一服务故障不阻塞普通聊天 |
| P4 后续能力 | 子智能体、调度、IM、浏览器与 Office，按需求逐项引入 | 每个入口复用会话、权限和审计，独立验证取消、身份隔离、投递去重 |

### P0 的具体执行清单

以下是参考项目已有 npm 命令，适用于后续在隔离的 LobsterAI 测试副本中执行。Vythra 当前只交付文档，尚无这些脚本。

```powershell
npm ci
npm run dsh:runtime:host
npm run dsh:runtime:verify
npm run dsh:upgrade-check
npm run dsh:e2e
```

先核对 [脚本说明](../LobsterAI/scripts/AGENTS.md) 中的 Windows 前置条件，涉及 Git 插件安装时准备 MinGit。安装依赖前检查生命周期脚本和下载源。保留每一步的日志、平台、实际 DSH 版本、插件版本、补丁清单和 SHA-256。预构建链接与锁定版本存在命名差异，优先从锁定 npm 包复现。参考项目通过后，再用 Vythra 独立 profile 和选定模型执行探针。

**决策点**　如果必须依赖原品牌服务才能完成模型调用，先定位 ProviderSync、model-bridge 与账号模块之间的依赖，替换为用户配置的模型提供方，再重跑探针。若上游版本与补丁不匹配，先固定可复现组合。模拟事件可用于 UI 开发，不能用作 P0 通过证据。

### 首版验收矩阵

| 测试 | 预期结果 |
|---|---|
| 组件展示页切换明暗主题、系统主题和字号 | 首屏无明显主题闪烁，键盘焦点清晰，弹窗关闭后返回触发控件 |
| 1280×800 与 900×640 窗口，100% 和 150% 缩放 | 三栏可退化为抽屉，输入区、停止按钮和审批操作可达，无横向溢出 |
| 中文输入法选词、Shift+Enter、连续按 Enter | 选词不发送，换行生效，同一提交不产生重复轮次 |
| 快照返回前收到事件、窗口重新挂载、长回答持续输出 | 消息不丢失、不重复，已完成消息行不随每个片段重绘，用户上滚时不被拉回底部 |
| 插槽模块卸载或渲染抛错 | 其他区域仍可用，重复注册不产生重复按钮或订阅 |
| Windows 中文、空格路径，干净机器未装全局 Node 或 DSH | 安装后能启动、建库、调用模型和打开产物，退出无残留子进程 |
| 首个事件早于 prompt 响应，最后一帧紧邻结束 | 首尾内容均保留，重启读出的消息与界面一致 |
| 双击发送、断开 HTTP 确认、WebSocket 重连 | 原请求可核对，不重复创建轮次、消息或写入文件 |
| 审批中停止、重复批准、批准后目标路径变化 | 已过期决策失效，变更后的调用无法沿用原批准 |
| 工作区外路径、junction、只读模式写入 | 工具拒绝或要求切换权限，工作区外无文件变化 |
| 切会话、刷新页面、关闭再打开 | 后台任务归属正确，监听器无重复，历史与未结审批可恢复 |
| 引擎异常退出、密钥错误、数据库迁移失败 | 明确区分失败原因，允许安全重试或恢复，日志无凭据 |
| 安装包升级、离线启动 | 既有数据保留，断网可查看本地历史，网络能力提示不可用 |

## P3 实施记录

桌面端通过 `extensions:manage` 进入主进程，智能体、技能快照和服务清单由 SQLite v4 管理。会话绑定智能体、项目和模型配置。智能体目录里的 profile.json 保存手动编辑的指令、长期记忆与分项目记忆。DSH 适配器每轮组装当前上下文，SQLite 保留原始用户输入，DSH 原生会话仍包含历史上下文。

内置技能从 SKILLs 发现，外部技能通过文件选择器导入。MCP 第一版采用 Streamable HTTP 和本地缓存的工具白名单。DSH 只开放 vythra_read、vythra_write 和 vythra_mcp 三个桌面入口。主进程按智能体校验工具 ID，每次调用需要用户审批，发出 tools/call 前再次检查授权。刷新工具清单时重新生成 ID，旧授权失效。

执行 `npm run dsh:prepare`、`npm run build` 和 `npm run test:p3` 可复测桌面流程。运行边界与操作说明见 [README](README.md)。

## 7. 第一项开发工作

P0 与 P1a 可并行。第一批提交先在 `src/shared/cowork` 定义 IPC 契约，在 `tests` 保存脱敏事件样本，分别建立无界面 DSH 探针与 React 19 桌面壳。将同一组普通回复、工具审批、主动取消和断线恢复样本用于适配器测试与界面回放。P1b 接入主进程业务服务，前端替换 `src/renderer/services/connection.ts` 的模拟实现，业务组件和状态归并逻辑保持一致。P2 再用真实文件任务完成端到端验收。
