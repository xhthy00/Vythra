# Vythra 应用工作台与 DSH Bundle 垂类应用实现方案

> 状态：实现方案稿（第二版）。P1/P2 主体已按本方案落地，见 [§14 实现状态](#14-实现状态)。
>
> 代码基线：Vythra `bc714f3`，DSH `0.3.0-rc.4`（与本机 `deepseek-harness` 源码及 Vythra 内置运行时一致，见 [`desktop/package.json`](../desktop/package.json) 的 `dsh.version`）。
>
> 第二版按代码核对结果修订了第一版中的 4 个阻断性缺陷和 8 个设计问题，修订要点见 [§12 修订说明](#12-修订说明)。文中标注 **【已核】** 的结论来自本机源码，标注 **【待验】** 的需要在 P0 spike 中实测。

## 1. 目标与边界

做一个 **Vythra 原生应用工作台**，让垂类能力可以按 DSH bundle 安装、启用和升级，同时不改 Vythra 现有首页、会话、模型、侧栏和插件面板。

用户路径：

1. 在现有插件管理中安装一个声明了 `vythra.workbench` 的 bundle。
2. 左侧栏固定的“应用”入口出现一张应用卡片。
3. 点击“打开应用”，在一个只属于该应用的承载页中显示它的 DSH 主面板。
4. 如果应用同时提供了 `agentPreset`，用户也可以在应用卡片上新建一个使用该 preset 的普通 Vythra 会话。

本方案采用以下明确选择：

- **工作台壳在 Vythra 原生 Renderer 中；应用界面仍在 DSH Web 中。** 不把 bundle 的 React 组件 import 进 Vythra，也不把 Vythra 的页面注册成 DSH slot。
- **入口采用显式的 `package.json` 声明，不靠扫描构建后的 `client.js` 猜 panel。** 现有的静态扫描继续只服务旧插件入口。
- **一个 bundle 至多声明一个工作台应用。** 应用 id 就是 npm 包名，不另建 id 和版本。
- **应用工具、技能、提示词放在应用专用 DSH Agent preset 中。** 不注册为全局工具，不修改现有会话的 preset。
- **面板必须验证注册方身份后才显示**（§5.2），不能只凭 `selectPanel` 成功就认为显示的是这个应用。
- **首版应用面板不得创建用户可见的 DSH 会话**（§7），对话一律走工作台提供的会话入口。
- **不做新的应用商店、安装器、会话模型、存储引擎或通用权限系统。** 复用现有 DSH bundle 安装与启停、现有 Vythra 会话与文件、应用自己的 Host 服务和存储。

不在首版范围：

- 把四个内置首页入口（数据分析、深度调研、创建网站、图像创作）迁移成 bundle。它们现在是提示词模板，不是应用；本方案不碰它们。
- 把工作台页面本身做成 DSH Client 插件。
- 开放第三方未审核 bundle 的强隔离沙箱（见 §1.2）。

### 1.1 对现有 bundle 插件的硬约束

现有插件链路是冻结区。本功能不得改变它们的加载结果、可用性和交互行为：

- 不改 DSH 的 bundle 安装、启用/停用、依赖解析、patch 组合、profile 恢复和 HMR 流程。
- 不改现有 `DshPluginEntry` 的生成和消费。工作台不往现有 `listPlugins()` 返回对象里加字段，不改插件管理页、插件顺序、旧插件分类、旧 `getSidebarPluginPanels()`、`partitionSidebarPluginPanels()` 的输入输出。
- 不改现有 DSH Web 的 `lobster-embed=1` 模式、`embed-shell`、`DshEmbeddedPluginView` 和它的 theme/language/hash 行为。
- 不把现有 bundle 插件重新标成工作台应用。只有显式写了合法 `vythra.workbench` 的新包进入新目录。
- 新工作台应用不占用旧插件侧栏的两个直接可见位置。过滤在旧列表函数之外做（§4.3）。
- 工作台自己的 DSH Client 插件必须是**独立 bundle**，不能塞进现有 `lobsterai-host`（原因见 §1.2 与 §5.2）。

两点需要如实说明的行为变化：

1. **新应用不再以旧插件形式出现在侧栏**。这是有意的：新应用通过工作台进入。现有插件不受影响。
2. **工作台应用仍会出现在插件管理页和安装完成弹窗的“打开插件面板”**（【已核】[DshPluginEcosystemView.tsx:953](../desktop/src/renderer/components/dsh/DshPluginEcosystemView.tsx#L953)、[DshPluginInstallModal.tsx:1557](../desktop/src/renderer/components/dsh/DshPluginInstallModal.tsx#L1557)）。这两处对任何有 `panelId` 的插件都提供旧嵌入入口，本方案**不去改它们**——旧入口继续可用、行为不变，工作台卡片是推荐入口。

### 1.2 隔离能力的真实边界

本方案保证的是**不改动旧代码路径、不改变旧插件的选择和显示结果**。它不是执行级隔离，以下三条是真实的越界通道，方案必须正面处理而不是回避：

1. **同一个 DSH profile 内的 Host 插件共享 Cordis 上下文，Client 插件共享同一个 DSH Web 文档。** 应用代码在原理上可以改到其他 DSH 插件。要执行级隔离，必须让工作台使用独立的 DSH profile、Host 子进程、数据目录和 webview partition；该模式无法复用主 DSH 的会话和工具，首版不包含，只有要开放未审核第三方应用时才单独立项。
2. **应用面板在 DSH Web 里创建的会话会被 Vythra 导入。** Vythra 已有 `dshExternalSessionSync`，会把本机 DSH Host 上非 subagent、无 parent 的会话同步进 Cowork SQLite（【已核】[dshExternalSessionSync.ts:706](../desktop/src/main/libs/agentEngine/dshExternalSessionSync.ts#L706)、[dshExternalEventTranslator.ts:578](../desktop/src/main/libs/agentEngine/dshExternalEventTranslator.ts#L578)）。因此首版用契约 + 验收用例禁止应用面板创建用户可见会话（§7）。
3. **新增的 DSH Client 声明如果写错，会让整个 DSH Web 启动失败。** DSH 的 client 模块表在激活阶段把畸形声明、缺失 bundle 聚合成 composition error，fiber 失败、boot 报错（【已核】[client-modules.md:105](../../deepseek-harness/docs/subsystems/client-modules.md#L105)）。因此工作台插件必须独立成 bundle、可单独禁用，并进 CI 校验（§5.2、§9.2）。

## 2. 先例：DSH 自动化任务说明了什么

DSH 的自动化任务不是可安装、可聚合的应用，而是当前 Web 组合中的核心功能。它的职责拆分值得沿用：

- Host 服务 `@deepseek-ai/dsh-schedule` 拥有任务存储、规则、投递和生命周期。
- Client 包 `@deepseek-ai/dsh-client-ui-schedule` 用 DSH `main` slot 注册 `schedules` 面板，并贡献侧栏入口、会话页头、会话行标记、右侧栏任务页签。
- 模型工具 `@deepseek-ai/dsh-tool-schedule` 只在 `standard`、`cordis`、`ptc` 等 preset 中挂载；`minimal` 不挂载。
- UI 和工具调用同一个 Host 服务：UI 走 `ctx.remote.schedule`，工具走 `ctx.schedule`。
- 页面不绑定当前会话：“新建”只是打开普通新会话并预填提示词，由用户确认发送；“手动创建”直接调 Host 服务，不启动 Agent。
- 它在 v0.2.0-rc.2 从可选 bundle 改为 DSH Web 默认挂载。

参考：[schedule 服务](../../deepseek-harness/packages/schedule/schedule/README.md)、[ui-schedule](../../deepseek-harness/packages/client/ui-schedule/README.md)、[tool-schedule](../../deepseek-harness/packages/schedule/tool-schedule/README.md)、[升级说明](../../deepseek-harness/docs/upgrade-guide/v0.2.0-rc.2/schedule-bundle-retired/guide.md)。

可复用结论：应用业务状态归应用的 Host 服务；模型可见能力按 preset 装配；页面不隐式绑定“当前会话”；UI 隐藏不能代替授权。

不能推导的部分：DSH 自动化任务由 Web 组合静态装配，没有通用应用目录。Vythra 工作台必须自己提供入口声明、聚合与所有权校验。

## 3. 入口契约

### 3.1 声明位置和形状

```json
{
  "name": "@acme/contract-review",
  "version": "1.2.0",
  "type": "module",
  "exports": { "./client": "./client.js" },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web" }
  },
  "vythra": {
    "workbench": {
      "schemaVersion": 1,
      "panelKey": "vythra.app.contract-review",
      "agentPreset": "contract-review"
    }
  }
}
```

```ts
interface VythraWorkbenchDeclaration {
  schemaVersion: 1;
  panelKey?: string;    // 应用在 DSH main slot 注册的 key
  agentPreset?: string; // 应用 bundle patch 注册的 DSH agent preset id
}
```

规则：

- `panelKey` 和 `agentPreset` 至少存在一个，可以同时存在。同时存在时“打开应用”走面板，“新建应用对话”是第二个动作。
- 应用标题、描述、图标来自现有 DSH 插件元数据（locale 的 `meta.title` / `meta.description` 和 icon），不在这里重复。缺图标用现有插件默认图标，不读 manifest 中任意路径。
- 不声明 appId：应用身份使用 `package.json` 的 `name`。版本用 bundle version；最近使用按包名关联。
- `panelKey` 必须以 `vythra.app.` 开头，其后只允许小写 ASCII、数字、`.`、`_`、`-`，避免与 DSH 内建 `conversation`、`plugins` 冲突。空串或首尾空白直接判无效，不静默 trim。
- `agentPreset` 只校验非空、非纯空白、长度上限（200），并**拒绝保留 id**：Vythra 默认 preset `lobsterai` 与 DSH 内建 `standard`/`ptc`/`minimal`/`cordis`（【已核】[hostConstants.ts:233](../desktop/src/shared/dshEngine/hostConstants.ts#L233)）。应用不得冒用内建模式。是否存在由 preset roster 判断。
- `schemaVersion` 缺失、不是数字或不是受支持版本，不能作为可启动应用。未知字段忽略；未知主版本不猜含义。
- **面板应用必须把浏览器入口声明在包根**：`exports["./client"]` 存在且 `dsh.client.platform === "web"`，且 `dsh.client` 声明在 bundle 自身的 `package.json` 上。子路径 client（例如 Vythra 自己的 `plugins/embed-shell/package.json` 那种写法）首版不支持，因为无法用注册方包名做所有权校验（§5.2）。不满足时给 `client-entry-unsupported`。
- 没有 `vythra.workbench` 块就是普通 DSH 插件，不进工作台、不被重新分类。

### 3.2 为什么不用运行中注册表

工作台需要在不加载应用 Client 代码的情况下展示：已安装但禁用的应用、schema 不支持或声明冲突的应用、安装后尚未完成 recomposition 的应用、用户在管理页决定是否启用的能力。这些都要主进程读包元数据。

因此用**静态声明生成候选目录**，用**运行时的 DSH 注册结果做最终判定**（面板是否由声明方注册、preset 是否在 roster 中且未 broken）。两者职责不同，不能互相替代。

### 3.3 校验、冲突与动作可用性

共享校验函数放在无 Electron 依赖的模块中，输入原始 package.json 对象，输出 `absent` / `valid` / `invalid`（带固定错误码和字段名，不带堆栈或路径）。

建议错误码：

```text
unsupported-schema
entry-missing
invalid-panel-key
invalid-agent-preset
reserved-agent-preset
client-entry-unsupported
panel-key-conflict
agent-preset-conflict
plugin-disabled
plugin-error
preset-not-found
preset-broken
panel-missing        # 运行时：DSH 中没有该 key
panel-foreign        # 运行时：该 key 由别的模块注册
```

冲突检查只对“已安装且合法声明”的应用比较，`panelKey` 与 `agentPreset` 各自比较。冲突时所有冲突应用都标为不可用，按包名排序展示诊断，不让“先加载的”悄悄胜出。

**冲突语义必须与 DSH 实际行为一致**（【已核】[ui-slots index.ts:1286](../../deepseek-harness/packages/client/ui-slots/src/client/index.ts#L1286)）：

- 同 key、同 priority：后注册者 `register` 抛错，该插件行加载失败；
- 同 key、不同 priority：后者 shadow 前者，`entriesOfSlot` 只返回每个 cell 的胜出者。

所以 Vythra 侧的“禁用冲突应用”只是 UX 兜底，**真正防错靠 §5.2 的注册方校验**。

动作可用性分开计算，不能用整个应用的一个 `available`：

- `panel`：需要插件启用、无 load error、声明合法、`client-entry` 合法；运行时还需要 DSH 中存在该 key 且注册方是声明包名。
- `conversation`：需要插件启用、声明合法、preset 在 roster 中且 `broken` 为空。
- 两者可以不同：面板可用但 preset 未加载时，只禁用“新建应用对话”。

## 4. 目录数据如何生成

### 4.1 主进程：独立只读目录，不改现有插件列表

不修改 [`pluginClassification.ts`](../desktop/src/main/ipcHandlers/dshHost/pluginClassification.ts) 的 `DshEnrichedPluginEntry`、`buildEnrichedPluginEntries()`，也不往现有 `listPlugins()` 的 payload 加字段。

新增独立目录服务 `desktop/src/main/libs/workbench/workbenchCatalog.ts` 与只读 IPC `workbench:listApplications`（preload 暴露 `window.electron.workbench.listApplications()`），只返回工作台自己的数据：

```ts
interface WorkbenchApplicationRecord {
  packageName: string;
  version?: string;
  enabled: boolean;
  title?: LocalizedText;
  description?: LocalizedText;
  icon?: string;
  pluginErrorCode?: string;
  declaration?: VythraWorkbenchDeclaration;
  issue?: { code: WorkbenchIssueCode; field?: 'panelKey' | 'agentPreset' | 'client' };
}
```

候选集来源（两条路径都要实现，【已核】）：

- **Host ready**：调 DSH 的 `pluginManager/listBundles`，得到 `installed` / `enabled` / `version` / `meta` / `error`（[dshTypertClient.ts:476](../desktop/src/main/libs/dsh/dshTypertClient.ts#L476)）。
- **Host 未就绪**：读 profile manifest，`dsh.profile.bundles` 里的算启用，其它依赖算停用（[pluginOperations.ts:132](../desktop/src/main/ipcHandlers/dshHost/pluginOperations.ts#L132)）。

包目录定位只用 `profileDir/node_modules/<包名>`（必要时加 `runtimeDir`），绝不通过 manifest 中的路径或 URL 找包；`file:` / `link:` 本地安装依赖包管理器在 profile `node_modules` 下建链接，**【待验】** P0 必须用本地目录安装实测一次。

其他约束：

- 没有 `vythra.workbench` 的包立即丢弃，不进返回值，也不触发旧列表重算。
- 已安装但禁用的应用要返回 `enabled: false`，不能消失。
- 声明解析失败返回带错误码的 `issue`，不向上抛错；坏声明不能让目录服务整体失败。
- 不把包目录、绝对路径、错误堆栈放进返回值；展示只用固定错误码 + i18n 文案。
- 按 `(name, version, mtime)` 做轻量缓存，避免每次事件重读全部 manifest。
- 不改任何安装路径：仍由插件管理通过 DSH 的 `pluginManager/installBundle` 安装（【已核】[dshTypertClient.ts:1198](../desktop/src/main/libs/dsh/dshTypertClient.ts#L1198)）。

### 4.2 渲染端：生成应用目录

新增纯函数模块 `services/workbenchCatalog.ts`（不调服务、不写 store、不读 DOM），输入目录记录、当前语言、preset roster，输出应用列表、冲突分组、每个动作的可用性与原因。

展示规则：

- 启用且动作可用：正常卡片。
- 已安装但禁用：保留卡片，主按钮改为“去启用”。
- 声明无效/冲突：归到“需要处理”，显示原因和“管理插件”，不提供打开操作。
- preset 加载中显示“正在检查”，不能先报“缺失”。
- 插件 load error 直接用现有 `errorCode`/`errorMessage` 展示，不在工作台里二次解释 DSH 兼容性。

### 4.3 事件源与侧栏入口

**事件源必须同时订阅两个**（第一版漏了第二个）：

- 渲染端 `DSH_PLUGINS_CHANGED_EVENT`：本地安装/启停/更新后 dispatch；
- 主进程推送的 `dshHostService.onPluginsChanged`（【已核】[dshHostManager.ts:1319](../desktop/src/main/libs/dsh/dshHostManager.ts#L1319) → `DshHostIpc.PluginsChanged`）：HMR 重组合、外部安装等只走这条。

另外订阅 `onConnectionChanged` 刷新 Host 可用性。不新增轮询。

侧栏：

- 只增加一个固定入口“应用”，使用现有 sidebar item 样式；不要从 `visiblePluginPanels` 动态生成。
- **不改 `pluginViewModel.ts`**。在 `Sidebar` 拿到旧 `getSidebarPluginPanels()` 结果之后、调用旧 `partitionSidebarPluginPanels()` 之前，按工作台目录里的合法应用包名过滤。旧插件之间的相对顺序与“更多”行为不变。
- 不修改旧的 `activePluginPanel`、`MainView.PluginPanel` 和 `lobster-embed=1` 嵌入路径。
- 进入“应用”永远先显示目录，不自动恢复上次打开的应用。

## 5. 打开面板应用

### 5.1 新的显式嵌入模式

保留现有 `DshEmbeddedPluginView` 与旧 hash 格式不变。工作台面板另用：

```text
#vythra-workbench=1&panel=<encodeURIComponent(panelKey)>&theme=dark&lang=zh
```

参数由现有 `getWebUrl()` 的 DSH 地址 + `URLSearchParams` 构造；不拼字符串，不传应用 URL、token、sessionId 或任意脚本。

新增 `components/workbench/WorkbenchAppHost.tsx`，状态机：

- `resolving-host` → `loading-web` → `selecting-panel` → `ready`
- 错误态：`host-unavailable`、`load-failed`、`panel-missing`、`panel-foreign`、`ready-timeout`

顶栏由 Vythra 提供应用名与图标，含“返回应用”“重新加载”。复用现有 webview 沙箱策略与 `DSH_ECOSYSTEM_PARTITION`，不加 preload、不开 Node、不扩大 origin、不绕过主进程的 `isAllowedDshEmbedWebviewUrl`（【已核】[main.ts:16419](../desktop/src/main/main.ts#L16419)）。

**ready 握手必须写清读取方式**：webview 是 sandbox + contextIsolation + 无 preload，只能用 `<webview>.executeJavaScript` 轮询 `document.documentElement.dataset.vythraWorkbenchState`（`selecting` / `ready` / `missing` / `foreign`）。要处理：

- 导航中 `executeJavaScript` reject；
- `did-fail-load`：忽略 `ERR_ABORTED`（303 重定向）与非主 frame（沿用现有组件的判定）；
- `dom-ready` 之后才开始轮询；
- 递增 `requestId` 丢弃迟到结果；卸载时清 timer。

### 5.2 独立 bundle 的嵌入客户端：选中并**验证**面板

**打包方式（第一版这里是阻断性缺陷）**：新增独立 bundle `desktop/dsh-bundles/vythra-workbench-embed/`，包名建议 `@vythra/dsh-workbench-embed`，并显式加入 `MANAGED_BUNDLES`（【已核】[pluginOperations.ts:59](../desktop/src/main/ipcHandlers/dshHost/pluginOperations.ts#L59)），这样它不会出现在用户插件列表、也不会被旧分类扫描。**不要放进 `lobsterai-host`**：client 模块表在激活阶段聚合失败会拖垮整个 DSH Web（§1.2 第 3 条）。

接入需要改的都是 Vythra 自己的托管 bundle 管线（增量、不触碰用户插件逻辑）：

- `hostConstants` 新增 bundle 名称常量；
- `resolveBundledDshPaths` 增加 `workbenchBundleDir`（【已核】[dshHostManager.ts:504](../desktop/src/main/libs/dsh/dshHostManager.ts#L504)）；
- `dshProfileManager` 写入 dependency 并 `ensureScopedBundleLink`（【已核】[dshProfileManager.ts:405](../desktop/src/main/libs/dsh/dshProfileManager.ts#L405)）；
- `electron-builder.json` 增加 extraResources 条目（现有整目录拷贝见 [electron-builder.json:126](../desktop/electron-builder.json#L126)）；
- CI 校验该 bundle 的 manifest 与 `./client` 产物；发布清单加一条“缺该 bundle 时 DSH Web 仍能启动”的检查。

客户端职责（只在 hash 含 `vythra-workbench=1` 时激活，绝不接管 `lobster-embed=1`）：

1. 读取 `panel` 与声明包名（由 hash 传入 `pkg`，或由 Vythra 在 hash 里带 `pkg=<packageName>`）。
2. **所有权校验**（关键，第一版缺失）：用公开的 `ctx.slots.entriesOfSlot('main')` 找到 `options.key === panelKey` 的胜出 entry，并要求 `entry.module === 声明包名`。`module` 是注册方 Loader entry 名（去掉 `/client` 后缀）（【已核】[registry.ts:112](../../deepseek-harness/packages/client/ui-renderer/src/client/registry.ts#L112)、[StoredEntry](../../deepseek-harness/packages/client/ui-slots/src/client/index.ts#L900)）。
   - key 不存在 → 继续等待（有界重试），超时报 `missing`；
   - key 存在但 `module` 不匹配 → 立即报 `foreign`，**绝不 selectPanel**；
   - 匹配 → 调公开的 `ctx.layout.selectPanel(panelKey)`（未注册 key 会抛错，所以先校验再调用）。
3. **持续校正**：订阅 `ctx.layout.panelInfo`（`getSnapshot` + `subscribe`，【已核】[contract.ts:4](../../deepseek-harness/packages/client/store/src/client/contract.ts#L4)），发现 `activePanelId !== panelKey` 就重新选中——DSH 启动时会恢复会话、挂载 conversation，可能把面板抢回去。同时订阅 `ctx.slots.subscribe('main', fn)`（【已核】[index.ts:1562](../../deepseek-harness/packages/client/ui-slots/src/client/index.ts#L1562)），注册变化时重新校验所有权；应用被停用/更新后要能退回 `missing`/`foreign`。
4. 把结果写进 `document.documentElement.dataset.vythraWorkbenchState`，只表示导航结果，不承载内容。
5. 仅在该模式下隐藏 DSH 侧栏/标题栏等，样式沿用已验证选择器；这是依赖 DSH DOM 的兼容层，升级 DSH 必须回归。
6. 卸载时删除标记、样式与所有订阅/timer；不得留下在普通 DSH Web 页面生效的全局样式。
7. 不遍历 slot 做模糊匹配，不读 `ctx.slots._stores`，不用 `executeJavaScript` 调 DSH 内部模块变量。

**【待验】** P0 必须用 fixture 确认：包根 `dsh.client` 的应用，其 `main` entry 的 `module` 确实等于包名。

### 5.3 主题与语言（第一版承诺做不到，已改）

事实（【已核】）：

- `theme.setTheme(id)` 只在内建偏好 id 时写持久设置（[ui-theme client:270](../../deepseek-harness/packages/client/ui-theme/src/client/index.ts#L270)）；`theme.register(definition)` 是公开的；`overrideTokens` 也是公开的。
- 但 `adopt()` 会在 Host 设置快照变化时把内存中的 preference 改回持久值（[ui-theme client:342](../../deepseek-harness/packages/client/ui-theme/src/client/index.ts#L342)）。
- `locale.setLocale(id)` **总是**写持久偏好，没有不落盘的公开路径（[locale client:256](../../deepseek-harness/packages/client/locale/src/client/index.ts#L256)）。

因此方案改为：

- **主题**：不写用户 DSH 持久偏好。工作台客户端注册两个瞬态主题（`vythra-workbench-light` / `vythra-workbench-dark`，`colorScheme` 对应、`tokens` 为空）并 `setTheme` 到匹配 id；因为不是内建偏好 id，不会落盘。必须订阅 `theme/change` 重新校正（`adopt()` 会把 preference 改回持久值）；卸载时注销主题（会把 preference 复位）。若实测发现瞬态主题与 DSH 设置页显示冲突，则退回“接受持久写入”，并与现有 `embed-shell` 行为保持一致。
- **语言**：首版**不同步**。应用面板使用 DSH 自己的 locale，Vythra 外壳仍用自己的语言；文档写明这个不一致。若产品要求一致，必须接受一次持久写入（与现有嵌入相同），并在方案里显式记录这个副作用。

### 5.4 webview 生命周期与性能

第一版写死“每次进入新 webview、返回即卸载”，但每次冷启动一个完整 DSH Web（Host 连接 + 全部 client bundle + 会话恢复）可能是秒级。改为：

- **【待验】** P0 实测 DSH Web 在 webview 内的启动耗时与内存。
- 若耗时明显：工作台内最多保留 **1 个** webview，切换应用只换 hash（与现有 `DshEmbeddedPluginView` 一致），离开工作台整体卸载。不做多应用保活、不做应用标签页。
- 进入应用目录不挂载 webview。
- 后台任务必须在应用 Host 服务或 DSH 会话里运行，不能依赖 UI 存活。
- 连续点击应用 A、B 时用 `requestId`/effect cleanup 丢弃迟到的 `getWebUrl()`、握手结果与事件。

## 6. 启动对话应用

第一版这里有阻断性缺陷：现有解析函数在全局开关关闭时**直接丢弃草稿 preset**（【已核】[dshAgentPresetViewModel.ts](../desktop/src/renderer/components/cowork/dshAgentPresetViewModel.ts)）：

```ts
if (!settings.enabled) return DEFAULT_DSH_AGENT_PRESET_ID;  // draftPresetId 被丢弃
```

`DshAgentPresetSettings.enabled` 默认 `false`，且 preset 选择器在 `!enabled` 时不渲染（【已核】[CoworkPromptInput.tsx:3392](../desktop/src/renderer/components/cowork/CoworkPromptInput.tsx#L3392)）。所以“只给草稿赋值”会静默退化成默认 preset。

修正后的设计：

1. **独立的一次性请求通道**：App → `CoworkView` 传 `{ packageName, agentPreset, prompt?, requestId }`，只对**新建空白草稿**生效。
2. **新的解析函数，不复用 `resolveEffectiveNewSessionDshAgentPresetId`**：`resolveAppDraftPresetId({ request, presets })` —— 只有当 `agentPreset` 在 `getUsableDshAgentPresets(presets)` 中（存在且 `broken` 为空）才返回它，否则返回 `null`，调用方在目录页报错、**不创建草稿**。优先级：应用请求 > 用户手动选择 > 全局默认。
3. **发送链路必须真的用上它**：现有发送处按 `selectedDshAgentPreset !== DEFAULT_DSH_AGENT_PRESET_ID` 才写 `dshAgentPreset`（【已核】[CoworkView.tsx:566](../desktop/src/renderer/components/cowork/CoworkView.tsx#L566)），应用 preset 要走同一条写入路径，不能只在 UI 上显示。
4. **可见的应用上下文标识必须独立实现**（不能依赖被 `settings.enabled` 隐藏的选择器）：在输入区显示“来自应用 X”；用户手动改选 preset 后，标识必须清除或显示为已被覆盖，不能显示 A 实际用 B。
5. 不写 `dshAgentPresetSettings`，不改全局默认 preset、默认模型、其他会话或已有草稿。
6. 最多预填提示词，**不自动发送**；不要调用 `coworkService.startSession({ prompt, dshAgentPreset })`（那会立刻创建并发送）。首次发送前不创建真实 DSH 会话；离开草稿清掉一次性上下文。
7. 应用 preset 是否出现在普通预设选择器中，沿用 DSH 默认行为，不做第二份白名单。关键约束是：用户没选它时，它的工具和提示词不进任何会话。
8. 现有 `draftDshAgentPresetOverride` 是组件内部 state、发送后清空（【已核】[CoworkView.tsx:154](../desktop/src/renderer/components/cowork/CoworkView.tsx#L154)、[:632](../desktop/src/renderer/components/cowork/CoworkView.tsx#L632)），需要新增 prop/事件或提升为 draft state；两种做法都只能影响新建空白草稿。

## 7. 应用能力边界（第一版缺失）

**首版禁止应用面板创建用户可见的 DSH 会话。** 理由见 §1.2 第 2 条：Vythra 会把本机 DSH Host 上的外部会话导入自己的会话列表。

- 应用需要对话能力时，必须通过工作台的“新建应用对话”入口（§6），由 Vythra 创建会话。
- 应用可以在自己的 Host 服务里做后台工作、读写自己的存储、调用自己的后端；这些不经过 Vythra 会话列表。
- Vythra 不新增向 bundle 暴露的通用宿主接口；应用需要会话相关授权时，复用 DataSemantic 已有的**显式会话绑定、默认关闭、逐次复核**模式（[datasemantic-cordis-bundle.md](./datasemantic-cordis-bundle.md)），不得读取“当前活动会话”。
- **检测而非拦截**：不修改 `dshExternalSessionSync`（属于旧链路）；在验收用例里断言“使用应用面板前后 Vythra 会话列表无新增”。若未来确实要支持应用自建会话，需要先设计显式协议（例如应用声明会话归属、Vythra 侧按归属排除），`local_dsh_excluded_sessions` 现有原因是 Vythra 自身生命周期（【已核】[localDshSessionBindingStore.ts:17](../desktop/src/main/libs/dsh/localDshSessionBindingStore.ts#L17)），不能直接复用。

## 8. 状态、导航和生命周期

### 8.1 导航状态

`types/navigation.ts` 的 `MainView` 增加 `Workbench`；App 保存独立轻量状态：

```ts
type WorkbenchRoute =
  | { kind: 'catalog' }
  | { kind: 'panel'; packageName: string };
```

- 首次进入是 `catalog`；打开面板后 route 变 `panel`，返回只清 route，不回 Cowork。
- 点击侧栏“应用”再次进入时先回 `catalog`。
- 对话动作不回写 route，切到 `Cowork` 并带一次性 context。
- 只保存 `packageName`，不缓存标题/panelKey/图标；每次从当前目录查找。
- **不复用 `activePluginPanel`**：旧的 `handlePluginsChanged` 会把失效插件跳回 Cowork，与工作台语义冲突。

建议新增 `components/workbench/`：`WorkbenchView.tsx`、`WorkbenchAppCard.tsx`、`WorkbenchAppHost.tsx`、`workbenchViewModel.ts`（无 React）。复用现有管理页外壳、字体、配色和 `i18nService`；zh/en 两套字典同时补齐。

### 8.2 变更和失败

- 当前面板应用被禁用/卸载：卸载 webview，回 `catalog`，提示“应用已停用”。不要回 Cowork。
- 应用更新后 `panelKey` 变化：丢弃旧 host，回目录提示重新打开。
- 只是 `agentPreset` 消失：面板不受影响，对话动作变不可用并显示原因。
- Host 未就绪：可重试的上层状态；`getWebUrl()` 异常必须被捕获。
- 运行时 `panel-missing` / `panel-foreign`：保留卡片但标为不可用，显示“bundle 未注册声明的入口 / 该入口被其他模块注册”，提供“管理插件”；**不要**用旧组件的模糊匹配替它找别的 panel。
- 不自动安装、不自动启用、不为打开应用改用户 DSH profile。

### 8.3 最近使用

- 用现有 `localStore` 写带版本键（如 `vythra.workbench.recents.v1`），值是有限长度的 `{ name, openedAt }[]`。
- 写入前做类型与长度清理；渲染时按当前已安装应用过滤。
- 不存 panelKey、preset、标题、图标、查询文本、会话 id、输入草稿或业务数据。
- 只影响排序，不自动打开应用。

## 9. 代码改动清单

### 9.1 共享校验和类型

- 新增 `desktop/src/shared/workbench/manifest.ts`：版本常量、`VythraWorkbenchDeclaration`、错误码、`readWorkbenchDeclaration(raw)`、key/preset 规则、冲突比较。零 Electron/React 依赖。
- 新增工作台自己的 `WorkbenchApplicationRecord` 与渲染端 service；**不修改** `DshPluginEntry`、`DshPluginLocalizedText`、`DshPluginMutationResult`。
- 可选 JSON Schema，仅用于作者提示与测试；运行时判断以共享校验函数为准。

### 9.2 独立 DSH bundle

- 新增 `desktop/dsh-bundles/vythra-workbench-embed/{package.json,host.mjs,client.js}`。
- `hostConstants` 新增名称常量；`MANAGED_BUNDLES` 显式加入；`resolveBundledDshPaths` 增加目录；`dshProfileManager` 写 dependency + `ensureScopedBundleLink`；`electron-builder.json` 增加 extraResources。
- 客户端只在 `vythra-workbench=1` 激活；不改 `embed-shell`、不改旧 hash 语义。
- CI：校验 manifest 与 `./client` 产物；验证“移除该 bundle 时 DSH Web 仍可启动”。

### 9.3 主进程

- 新增 `desktop/src/main/libs/workbench/workbenchCatalog.ts` + IPC handler + preload 方法 + `types/electron.d.ts` 声明。
- 不改 `DshHostIpc.ListPlugins`、[`pluginClassification.ts`](../desktop/src/main/ipcHandlers/dshHost/pluginClassification.ts)、`dshHostService.listPlugins()`。
- 不改 DSH profile 重写、安装流程、用户 bundle 保留逻辑。

### 9.4 Renderer

- `types/navigation.ts` 加 `Workbench`。
- `App.tsx`：工作台路由与 `onShowWorkbench` / `onOpenWorkbenchApp` / `onBackToWorkbench`；订阅两个事件源；对话入口的一次性请求。
- `Sidebar.tsx`：固定“应用”按钮 + 新应用过滤（放在旧 `getSidebarPluginPanels()` 与旧 `partitionSidebarPluginPanels()` 之间）；**不改 `pluginViewModel.ts`**。
- 新增 `services/workbenchCatalog.ts` 与 `components/workbench/*`。
- `WorkbenchAppHost`：`getWebUrl()` + 新 hash + webview + 轮询握手 + 错误态。
- `CoworkView`：一次性应用 preset 请求、独立应用上下文标识、发送链路接入。
- zh/en i18n；图标用现有 heroicons 与 DSH 插件 icon。

## 10. 测试与验收

### 10.1 单元测试

- `manifest.test.ts`：合法/缺失/未知 schema、空白、保留 key 前缀、保留 preset id、超长值、未知字段、畸形 JSON、`client-entry` 缺失。
- `workbenchCatalog.test.ts`：无声明不进目录；禁用应用仍显示；preset 缺失/broken 只禁用对话；插件报错；重复 key/preset 两边冲突；最近项过滤。
- `workbenchViewModel.test.ts`：空目录、问题分组、标题/描述回退、动作优先级、reason 的 i18n key。
- `WorkbenchAppHost` 状态机：host 未就绪、加载失败、`panel-missing`、`panel-foreign`、ready 超时、旧请求晚到、重试、卸载清 timer。
- 嵌入客户端测试（仿 [dshEmbedShell.test.ts](../desktop/tests/dshEmbedShell.test.ts)）：只有新 hash 激活；**key 存在但 `module` 不匹配时报 `foreign` 且不调用 `selectPanel`**；key 缺失时重试后报 `missing`；`panelInfo` 变化会重新校正；卸载移除标记/样式/订阅。
- preset 解析测试：`settings.enabled === false` 时应用 preset 仍生效；preset broken/不存在时不创建草稿；用户手动改选后应用上下文被清除。

### 10.2 集成 / E2E

fixture：本地 bundle，包根 `dsh.client` + `./client`，在 `main` slot 注册 `vythra.app.fixture`；第二个 fixture 声明 `agentPreset`，工具只装在该 preset 的 composition 内。

验收顺序：

1. 无声明 bundle 时应用入口显示空态；旧页面行为不变。
2. 本地目录安装 fixture，不重启即可出现卡片；禁用/启用/卸载状态正确（同时覆盖 Host ready 与未就绪两条目录路径）。
3. 面板卡片：显示的是 fixture 内容，无 DSH 外层侧栏；刷新/返回/重新进入正常。
4. 破坏注册（改 key / 让别的模块注册同 key）：分别得到 `panel-missing` 与 `panel-foreign`，**没有替代面板、没有白屏**。
5. 应用打开时从插件管理禁用：回目录并提示停用，不跳 Cowork。
6. 对话入口：`settings.enabled=false` 下仍带应用 preset；未发送前不创建 DSH 会话、不自动发消息；发送后只有该会话使用该 preset；默认 preset、其他会话不变。
7. **使用应用面板前后，Vythra 会话列表无新增**（§7 的核心断言）。
8. 连续点两个应用、加载中关闭工作台：无残留 webview、无迟到响应改标题/内容。
9. 安全回归：webview 仍 `nodeIntegration=false`、`contextIsolation=true`、`sandbox=true`、无 preload；origin 限制有效；`panelKey` 不能造成任意 URL/HTML 注入/JS 执行；工作台不新增向 bundle 暴露的 Vythra 宿主 API。
10. 移除 workbench bundle 目录后，DSH Web 与旧插件面板仍可启动。

### 10.3 回归清单（P1 退出条件）

- 旧插件侧栏的数量、顺序与“更多”行为不变。
- 旧 `buildDshEmbeddedPluginHash()` 输出不变；旧插件面板可打开。
- session observability 嵌入视图正常。
- 插件管理页与安装弹窗的“打开插件面板”仍可用。
- 主题/语言：验证工作台瞬态主题不写 DSH 持久偏好；旧嵌入行为不变。

### 10.4 DSH 升级检查

升级 DSH 后至少跑：新握手（ready/missing/foreign）、`module` 所有权校验、Chromeless/主题视觉 smoke、旧 `lobster-embed=1` 回归。若 DSH 以后提供正式的“只渲染选定 main panel”嵌入模式，优先替换 CSS 隐藏层。

## 11. 实施顺序、风险与工作量

1. **P0 契约 spike（必须先做，1–2 人日）**
   - fixture 验证 `main` entry 的 `module` 是否等于包根包名（§5.2【待验】）。
   - 验证 `file:` / `link:` 本地安装在 `profileDir/node_modules` 下可解析（§4.1【待验】）。
   - 实测 DSH Web 在 webview 内的启动耗时与内存，决定 webview 生命周期（§5.4）。
   - 验证独立 bundle 缺失/损坏时 DSH Web 的失败形态，确认不会拖垮旧面板。
   - 退出条件：所有权校验可行；旧 panel hash 行为不变。失败则先改嵌入协议，不进入页面开发。
2. **P1 目录 + 面板入口（4–6 人日）**：manifest 校验 → 独立目录服务 → 目录纯函数 → 侧栏入口/卡片 → 面板承载与握手 → 停用/卸载/缺失/foreign 状态 → 单元与 E2E → 回归清单。
3. **P2 会话入口（3–4 人日）**：独立 preset 通道、应用上下文标识、缺 preset/broken 处理、发送链路接入。
4. **P3 交付与加固（1–2 人日）**：最近使用、空态、错误文案、作者文档与 JSON Schema、DSH 升级用例、性能/内存检查。

合计约 9–14 人日（不含垂类应用本身），比第一版估算高，主要来自独立 bundle 接入、所有权校验和 preset 通道。

### 已知风险与未决问题

- **所有权校验依赖 `module`**：若 DSH 改变 entry 的 `module` 语义或应用把 client 放在子路径，首版会判 `foreign`/`client-entry-unsupported`。这是有意的失败方向（宁可报错，不显示错的应用）。
- **应用自建会话**：只有契约 + 验收，没有技术拦截。
- **主题瞬态方案**：依赖“非内建 id 不落盘 + `adopt()` 回写 + 重新校正”，若实测与设置页冲突则退回持久写入。
- **语言不同步**：应用面板可能与 Vythra 外壳语言不一致。
- **旧入口重复**：插件管理页仍会给出旧嵌入入口。

## 12. 修订说明

第二版相对第一版的改动：

| 编号 | 第一版问题 | 第二版处理 |
|---|---|---|
| A1 | 对话入口会被 `settings.enabled` 门控静默丢弃 | §6 新增独立 preset 解析函数与请求通道，独立上下文标识 |
| A2 | `selectPanel` 成功不代表是声明方注册 | §5.2 用 `entriesOfSlot('main')` + `entry.module` 做所有权校验，区分 `missing` / `foreign` |
| A3 | 应用面板建的 DSH 会话会被 Vythra 导入 | §1.2、§7 明确禁止 + 验收断言 |
| A4 | 新 Client 插件放进 `lobsterai-host` 会拖垮 DSH Web | §5.2、§9.2 改为独立 bundle + CI + 缺失可用性检查 |
| B1 | 声称主题/语言同步不落盘 | §5.3 改为瞬态主题 + 语言不同步，并写明依据 |
| B2 | 面板可能被 DSH 启动导航抢回 | §5.2 订阅 `panelInfo` 与 `slots.subscribe('main')` 持续校正 |
| B3 | 每次进入冷启动 DSH Web | §5.4 改为 P0 实测后决定，最多保留 1 个 webview |
| B4 | 握手只写“读标记” | §5.1 写明 `executeJavaScript` 轮询与失败面 |
| B5 | 旧入口重复未说明 | §1.1 明确接受并说明 |
| B6 | 目录候选来源未定 | §4.1 两条路径 + 本地安装待验 |
| B7 | 漏了主进程推送的 pluginsChanged | §4.3 同时订阅两个事件源 |
| B8 | 冲突语义与 DSH 不一致 | §3.3 写明 shadow/抛错语义，冲突禁用仅作 UX |

## 13. 最终验收口径

- 加入一个垂类应用只需发布一个 DSH bundle 和声明，不需要改 Vythra 页面或宿主代码。
- 工作台读取明确的入口声明，只显示**由声明包名注册**的 DSH 主面板；不匹配就失败，不猜、不回退。
- 工作台只有一个固定入口；旧插件与 2 个 panel 的侧栏预算不被新应用占用；旧插件链路代码零改动。
- 应用面板不在 Vythra Renderer 中执行；应用工具/提示词只进入显式选用其 preset 的新会话；当前会话、默认 preset、模型选择不被隐式改变。
- 应用面板不产生用户可见的 DSH 会话。
- 没有声明、没有应用或应用被禁用时，Vythra 原有功能保持原行为；安装第三方 bundle 仍然是运行应用代码，不描述为安全沙箱。
- 应用业务数据只由应用自己的 Host 服务或 DSH 服务拥有；Vythra 的目录、路由和最近使用只存导航所需的最小信息。

## 14. 实现状态

### 已实现

| 方案章节 | 落地位置 |
|---|---|
| §3 入口契约与校验 | `desktop/src/shared/workbench/manifest.ts`、`types.ts`（含单测） |
| §4 独立只读目录 | `desktop/src/main/libs/workbench/workbenchCatalog.ts`、`desktop/src/main/ipcHandlers/workbench/handlers.ts`、`WorkbenchIpc`、preload、`electron.d.ts`（含单测） |
| §4.3 侧栏固定入口与过滤 | `Sidebar.tsx` 新增“应用”按钮；过滤插在旧 `getSidebarPluginPanels()` 与旧 `partitionSidebarPluginPanels()` 之间，`pluginViewModel.ts` 未改 |
| §5.1 嵌入模式与握手 | `components/workbench/workbenchEmbedUrl.ts`、`WorkbenchAppHost.tsx`（含单测） |
| §5.2 独立 bundle 与所有权校验 | `desktop/dsh-bundles/vythra-workbench-embed/`（`package.json`、`cordis.patch.yml`、`host.mjs`、`client.js`）与 `tests/vythraWorkbenchEmbed.test.ts` |
| §5.2 托管 bundle 接线 | `hostConstants` 新常量、`MANAGED_BUNDLES`、`resolveBundledDshPaths`、`dshProfileManager`、`dshBootstrap`、`electron-builder.json`（含新增单测） |
| §6 对话入口 | `dshAgentPresetViewModel.resolveAppDraftPresetId`、`CoworkView` 一次性请求 + 应用上下文标识、`App` 发起与消费 |
| §8 导航与生命周期 | `MainView.Workbench`、`App` 路由与两个事件源、面板失效回退 |

### 未改动（按 §1.1 冻结）

`pluginClassification.ts`、`renderer/services/dshHost.ts` 的插件条目类型、`pluginViewModel.ts`、`DshEmbeddedPluginView.tsx`、`embed-shell`、旧 `lobster-embed=1` hash、`dshExternalSessionSync`。

### 未实现

- §8.3 最近使用（P3，可选）。
- 作者文档与 `vythra.workbench` JSON Schema（P3）。
- §7 的运行时检测：目前只有契约与验收用例，没有技术拦截。

### 生命周期测试应用

`desktop/dsh-bundles/fixtures/vythra-workbench-fixture/` 是一个可本地安装的最小应用：一个 `main` 面板 `vythra.app.fixture` 加一个专用预设 `workbench-fixture`，并在 `package.json` 中声明 `vythra.workbench`。它不随包分发、不自动安装；安装与验证步骤见该目录的 README。`tests/vythraWorkbenchFixture.test.ts` 用共享校验器核对其声明，并检查声明的 key/preset 与客户端注册、patch 行一致。

### 仍需在真实应用上验证（P0 遗留）

1. 包根 `dsh.client` 应用在 `main` slot 注册的 entry，其 `module` 是否等于包名（所有权校验的前提）。
2. `file:` / `link:` 本地安装是否一定能在 `profileDir/node_modules` 下解析。
3. DSH Web 在 webview 内的启动耗时与内存（决定是否改为单 webview 常驻）。
4. 缺失或损坏 `vythra-workbench-embed` 时 DSH Web 的失败形态。
5. 工作台瞬态主题是否与 DSH 设置页冲突（冲突则退回持久写入）。

### 本次验证

- `tsc --noEmit`（renderer）与 `tsc -p electron-tsconfig.json --noEmit`（main）均通过。
- 新增与相关既有测试 15 个文件 173 项全部通过；全量套件 1212 个文件中仅 3 个 DSH 运行时 E2E 文件失败，且在未改动的基线上同样失败。
- ESLint：新增/修改文件无告警；`main.ts` 的 import 排序告警为基线既有。

### 复查发现并已修复的问题

1. **面板打开后不再感知状态变化**：应用在面板打开期间被停用或被其他模块接管时，Vythra 已停止轮询，界面会停留在旧内容。改为就绪后保留低频监视，只对 `missing` / `foreign` 作出反应。
2. **包名校验过严**：原正则只接受小写名，会静默丢弃含大写字母的历史包名。改为按段校验并保留路径包含检查。
3. **目录候选过滤过严**：只取 `installed` 会漏掉 profile 中启用但未被标记为已安装的包。改为 `installed || enabled`，真正不存在的包由目录解析丢弃。
4. **运行时失败会永久阻塞重试**：`panel-missing` / `panel-foreign` 只在进入工作台或重新打开时清除，修复插件后仍无法重试。改为每次目录刷新时清除。
5. **对话入口可能用默认 preset 发送**：preset roster 尚未加载时应用 preset 解析为空，会静默退回默认模式。增加“已加载”状态：未加载或解析失败时阻塞提交，并在上下文标识旁提供取消按钮。
6. **瞬态主题的重新校正订阅了不存在的接口**：`ctx.theme` 没有 `subscribe`。改为监听 `theme/change` 事件（与 `ui-layout` 相同的方式）。
7. **切换目标未重新解析 URL**：目标变化时只依赖就绪态的 hash 同步，非就绪态会停留在旧应用。改为目标变化即重新解析并重挂 webview。
8. **嵌入客户端对注册表异常没有防护**：`entriesOfSlot` / `subscribe` 抛错会中断插件。增加 try/catch，异常按“尚未注册”处理。
9. **缺少 bundle 产物校验**：新增 `tests/vythraWorkbenchEmbedBundle.test.ts`，校验包名、`./client` 导出、patch 行、Host 锚点无副作用、客户端只在新 hash 下激活。

### 仍然存在的已知限制

- `WorkbenchAppHost` 没有独立的状态机单测；握手与所有权逻辑由嵌入客户端测试覆盖，宿主组件保持薄层。
- 应用面板不得创建用户可见 DSH 会话：只有契约与验收用例，没有技术拦截。
- 应用面板语言不与 Vythra 外壳同步。
- 目录服务没有缓存，每次插件事件都会重读已安装 bundle 的 `package.json`（安装数量级很小时可接受）。
- 所有权校验依赖 slot entry 的 `module` 等于声明包名；把浏览器入口放在子路径包的应用会被判为 `panel-foreign` 并拒绝显示。
- 瞬态主题方案尚未在真实 DSH 页面上验证与设置页的兼容性。

### 真实应用验证（fixture）

用 `desktop/dsh-bundles/fixtures/vythra-workbench-fixture` 在运行中的 Vythra 上跑过一遍：

- 安装（本地目录路径）→ 热生效，目录出现卡片；
- 打开应用 → 面板渲染、无 DSH 外壳；**所有权校验通过**，说明 slot entry 的 `module` 确实等于声明包名；
- 本地 `link:` 安装可在 `profileDir/node_modules` 下解析；
- 新建应用对话 → 显示应用上下文与预设，未创建会话、未自动发送；
- 停用 → 已打开面板被丢弃并回到目录，两个动作均被禁用；重新启用 → 恢复；
- 旧插件侧栏未出现该应用。

本轮据此修复：

1. 面板承载页与错误态增加“管理插件”入口（此前打开应用后无法直接去插件管理）。
2. 应用在面板打开期间被停用或卸载时，返回目录的同时给出提示（此前是静默跳转）。

仍然观察到、但按方案不改：

- DSH 自己的首次对话框（如“预览版说明”）会覆盖应用面板；工作台不隐藏 DSH 的对话框。
- 每次打开应用都会冷启动一个完整 DSH Web（本机约 5 秒）；方案 §5.4 的“单 webview 复用”优化尚未实现。
- 插件管理页仍为工作台应用提供旧的“打开面板”入口，该路径不做所有权校验；按 §1.1 不改动旧组件。

补充验证（同一 fixture）：

- **主题切换**：面板打开期间把 Vythra 切到深色，应用面板随之变深且不重载；切回“跟随系统”后恢复浅色。
- **会话预设**：新建应用对话并发送一条消息，会话创建成功、模型正常回复，输入框出现锁定的 `Workbench fixt…` 预设标识，说明该会话确实运行在应用预设下。
- **`panel-foreign`**：临时安装一个以更低优先级注册同名 key 的模块，打开应用显示“该入口已被其他模块注册”，**没有**显示对方的面板；停用该模块后应用面板恢复正常。

### 运行时版本修正

上述补充验证最初跑在本机旧的 `0.3.0-rc.2` 运行时上，与仓库声明的 `0.3.0-rc.4` 不一致。原因是 `desktop/vendor/dsh-runtime/*` 被 `.gitignore` 忽略，升级提交不会更新已构建的运行时。已按 `scripts/build-dsh-runtime.cjs` 用 rc.4 重新构建 `mac-arm64` 并替换，重启后在插件管理页确认 DSH 版本为 0.3.0-rc.4，fixture 面板正常。

同时发现并修复一个时序问题：应用启动时工作台目录在 DSH 就绪前读取，拿到的是不含版本、没有 preset 列表的降级结果，切到 rc.4 后导致“运行模式不存在”的误报。修复：preset 列表读取失败时保持“检查中”而不是当成空列表；每次进入工作台都重新读取目录。
