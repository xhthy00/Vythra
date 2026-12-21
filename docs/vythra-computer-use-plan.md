# Vythra 自动电脑操作（Computer Use）实现方案

> 实现方案与首版落地记录 · 2026-12-20  
> 代码基线：Vythra `d44a18d`，内置 DSH `0.3.0-rc.2`；同时核对了本机安装的 DSH `0.3.0-rc.4` 源码。  
> 范围：Windows x64 与 macOS 14+（arm64/x64）；本文记录源码调研、实现设计和落地结果。

DSH 和 Vythra 中这项能力叫 **computer use**，中文界面名是「自动电脑操作」，代码中的缩写是 `cua`。下文统一使用「CUA」和「自动电脑操作」。

## 首版落地（2026-12-20）

首版已按本文的 Windows x64 P1 闭环落地，DSH 侧业务仍在 `lobsterai-host` Bundle 内，不新增第二个 provider，也不改 DSH 运行时：

- **控制面**：`cua-settings.mjs` 通过 DSH `ConfigEditor` 持久化 `ui-cua.enabled`，并桥接 `cuaAccess` 的系统状态、系统键鼠策略、应用图标与 `revoke/retryApproval`。`dshHost` IPC/preload 和 Vythra「设置 → 自动电脑操作」页面已接通。
- **权限交互**：`shared/computerUse/native.ts` 对 DSH `approval` intent 做严格验形，主进程保留规范标签，渲染器只返回 `allow/deny` 语义动作。新增本地 `CuaApprovalDock`，展示 DSH 的本地化说明、应用名、记忆选项，不提供自由文本或跳过；主会话和侧聊都走同一张授权卡，远程/移动端不投影这类权限。
- **授权到达渲染器**：`coworkService.onStreamPermission` 入 Redux 时显式保留 `cuaApproval`。漏传会让 DSH 结构化授权退回通用问答卡；此时用户点击后主进程收到的是 `BAD_ANSWER`，授权不落盘，模型重试时会反复弹窗。`coworkApproval.test.ts` 对此有回归测试。
- **模型工具**：`computer-use` 渐进披露组改为识别 `cua_run_code`/`cua`；DSH provider 显式 `offerSkill: true`，旧 Vythra MCP skill 和旧工具不再进入模型目录。
- **会话活动**：通过 DSH `cuaAccess.sessionApps` 的首帧快照轻量轮询，在会话输入区显示正在/最近操作的 DSH 会话应用；不保存内容输入或截图。
- **旧路径互斥**：旧 `computer-use` MCP 不再转发给 DSH，旧 kit 不再出现在新安装目录中；旧启用用户不会被自动打开新版，需要在新入口重新确认。
- **验证**：`DSH_CUA_SMOKE=1 npm --prefix desktop run dsh:upgrade-check` 已在真实临时 profile 上验证「默认关闭 → 开启 → `cuaAccess` 就绪 → 系统键鼠策略开关 → 关闭」；相关单元、类型检查和前端构建已通过。

旧 `desktop/src/main/computerUse/` 的历史代码仍保留供升级清理使用，但已从运行链路隔离。

### macOS 补齐（2026-12-20）

- `cua-macos` 已与 Windows 同样接入 `agentPreset: ptc`、`offerSkill: true` 和默认关闭的 `ui-cua.enabled`。
- 设置页在 macOS 上展示 **辅助功能 / 屏幕录制** 权限状态与独立操作按钮，分别调用 `cuaAccess.requestPermission` / `openSettings`；授权/拒权后通过窗口聚焦和短轮询刷新。系统是否就绪同时要求两项权限都为 true，不再把未知状态显示为正常。
- 授权面板、应用权限、系统键鼠策略、会话活动和侧聊授权使用与 Windows 相同的共享代码。
- `electron-builder` 将 `dsh-cua-macos/native/bin/**`（含 `.app` helper 与 dylib 等）放入 `app.asar.unpacked`，匹配 DSH 的 `app.asar` → `app.asar.unpacked` helper 路径解析；`dsh-upgrade-check` 在 macOS 构建时校验对应架构的 provider 与 helper 回执。
- 本机只有 Windows x64 运行环境；macOS 的代码路径、发布包接线与 DSH 包清单已核对，但仍需在 macOS 14+ 真机上做签名/授权/真实操作的最终验收（见第 6 节既有验收项）。

### DSH 原生指针与窗口动画（2026-12-21）

- `build-dsh-runtime.cjs` 在安装锁定版 DSH 依赖后，从同一版本的 `dsh-cua-animations/native` 源码构建原生 animator：Windows 使用 .NET 10 SDK，macOS 使用 Xcode/Swift。它校验构建回执哈希，并将产物存在性纳入 runtime 的完整性和重复构建门槛，`BUILDER_VERSION` 升为 5。
- Windows animator 位于 `native/bin/win32-x64/dsh-cua-animator.exe`，并连同依赖 DLL 一起生成；macOS 对应 `darwin-<arch>` 并随包签名/公证。`electron-builder` 已明确把 `dsh-cua-animations/native/bin/**` 放入 `app.asar.unpacked`。
- 打包后的 `afterPack` 还会校验 `app.asar.unpacked` 中的 animator、构建回执哈希和 macOS shader；验证阶段补做了一次针对真实测试窗口的独立进程协议探测：`configure`、`point`（点击手势）、`settle`、`clear` 全部有应答且无 stderr 诊断，覆盖层的可视性需直接看桌面。
- 注意 DSH 的指针/边框覆盖层会调用 `SetWindowDisplayAffinity(..., 0x11)`（`WDA_EXCLUDEFROMCAPTURE`）。这是上游行为，因此普通屏幕截图不会包含虚拟指针和边框，必须直接看桌面；不能因为截图里看不到就判断动画没有显示。
- Vythra 的 DSH 配置页新增「显示操作动画」开关，对应 `ui-cua.blockAnimations`：开=完整指针/边框/波纹动画，关=DSH 的静态提示模式。availability 来自真正的 `cuaAnimationPreference.available()`，而不是前端猜测。
- `DSH_CUA_SMOKE=1 npm --prefix desktop run dsh:upgrade-check` 现在还会验证 animator 文件/哈希、插件是否已注册、动画偏好能否切换。原生指针与边框由 DSH 原生 animator 绘制，不依赖 DSH Web 投屏（`app-cast` 的窗口预览仍不在 Vythra 内显示）。

## 结论

**不要再为 Vythra 重写一套桌面控制 provider。** Vythra 已经随内置 DSH 运行时带齐 DSH 的原生 CUA 栈。建议直接启用它，Vythra 只实现自己不可替代的部分：产品开关、应用授权/系统键鼠授权界面、权限管理、会话活动与旧版清理。

原因有三点：

1. DSH 已经把应用授权、系统键鼠审批、每 Agent 隔离、程序运行时、取消清理、截图缩放与坐标换算、UIA 原生 helper 都做完了；其中多数细节比 Vythra 现有 MCP 方案更严格。
2. Vythra 当前锁定的 DSH `0.3.0-rc.2` 运行时已经包含 `dsh-cua`、`dsh-cua-windows`、`dsh-computer-use` 和 Windows 原生 helper，不需要新增下载或重写 UIA。
3. Vythra 自己的 `dsh-web-app` 组合已经带 `ui-cua` 配置行，当前只是默认未启用。真正的工作量不在「打开一个开关」，而在授权交互和工具披露的适配。

**不能只把 `ui-cua.enabled` 打开。** 三个必须一起做的前置是：

1. **结构化授权卡**：DSH CUA 的应用授权和系统键鼠授权使用带 `intent.kind = "approval"` 的 User Question。Vythra 当前的通用问题适配器会拒绝这种 intent，通用问题卡片又会丢掉说明、允许自由文本/跳过，并缺少「记住选择」的语义。需要一套本地专用的授权卡和精确的答案映射。
2. **按原生工具名控制披露**：Vythra 现在的渐进披露只认识 `mcp__computer-use__*`。原生 CUA 在 Vythra 默认预设下提供的是 `cua_run_code`，不能漏掉，也不能让新旧两套工具同时出现。
3. **同一时间只有一个后端**：旧版「下载运行时 + 内置 MCP 服务器 + `mcp__computer-use__*`」与新 DSH 原生 CUA 必须互斥；旧授权也不能冒充新授权迁移。

建议按「隔离环境验证 → 授权与开关 MVP → 权限管理和活动展示 → 旧版退出」四步走，先交付 Windows x64，不把一次全量 DSH 升级绑在这个功能上。

---

## 1. DSH 是怎么实现的

### 1.1 分层和职责

DSH 没有把桌面操作塞进一个巨型工具里，而是分成了注册表、共享执行器、平台 provider 和可选 UI 四层：

| 层 | 包 | 实际职责 |
| --- | --- | --- |
| 独占注册表 | `@deepseek-ai/dsh-computer-use` | `ctx.computerUse.register(name)` 只接受一个 provider；它不理解应用、窗口或输入，只是一个互斥槽位。第二个 provider 注册会失败，即使名字相同。 |
| 共享执行器 | `@deepseek-ai/dsh-cua` | 应用/窗口对象 API、授权、系统键鼠审批、原生协议、坐标换算、截图入库、每 Agent 连接和程序环境、`cua/*` 事件。 |
| Windows provider | `@deepseek-ai/dsh-cua-windows` | .NET helper，封装 Windows UI Automation、窗口消息/系统输入、截图、前台和窗口活动监视。 |
| 组合入口 | `@deepseek-ai/dsh-web-app` 的 `cua.patch.yml` | 定义 `ui-cua` 开关、`cua-runtime` 分组、provider、投屏和动画等行。 |
| 可选 UI | `dsh-cua-animations`、`dsh-app-cast`、`dsh-frame-forwarding` 等 | `cua-animations` 在桌面上原生绘制边框/指针动画；`app-cast`/`frame-forwarding` 负责 DSH Web 内的窗口预览，不是执行 CUA 的必要条件。 |
| 外部 MCP | `@deepseek-ai/dsh-cua-mcp` | 给 Claude Code、Cursor 等外部 harness 的独立 MCP profile。它不运行 Vythra 的模型回合，**不应该拿它给 Vythra 自己的智能体当桥**。 |

Windows provider 固定声明：平台 `windows`、窗口级辅助功能（`appLevelAccessibility: false`）、窗口级键盘输入、支持 `useSystemInput`、坐标空间为 `screenshot-pixels`、浏览器接口为空。支持的方法包括应用/窗口发现、辅助功能读取和动作、截图、点击/拖拽/滚轮/键盘、剪贴板粘贴、前后台切换等。[源码 S6]

### 1.2 配置与加载链

`dsh-web-app` 的 bundle manifest 把 `cua.patch.yml` 列入 patch 列表；Vythra 的 profile 管理又把 `@deepseek-ai/dsh-web-app` 作为必需的核心 bundle 合并进 `lobsterai` profile。[S2][S19]

这带来一个很实用的结论：**Vythra 的 profile 已经有 `ui-cua` 和 `cua-runtime` 这些行。** `cua.patch.yml` 大致的结构是：

```yaml
- insert:
    - id: ui-cua
      name: '@deepseek-ai/dsh-cua'
    - id: cua-runtime
      name: '@deepseek-ai/dsh-cua/runtime-group'
      config:
        - id: cua-provider-registry
          name: '@deepseek-ai/dsh-computer-use'
        - id: cua-windows
          name: '@deepseek-ai/dsh-cua-windows'
          config:
            agentPreset: ptc
        - id: app-cast
        - id: cua-animations
        # 另有 frame-forwarding 和其他平台行
```

`ui-cua` 的 `enabled` 是 volatile 开关。它通过 `cuaEnabled` 这个反射服务控制 `cua-runtime` 分组的挂载/卸载：关闭时没有 provider、没有 CUA 工具，但已经保存的应用授权仍保留。[S3][S4][S17]

在 Vythra 锁定的 rc.2 中，默认值是：

- `ui-cua.enabled = false`
- `ui-cua.blockSystemInput = true`
- `cua-windows.offerSkill = false`
- 没有 rc.4 才新增的 `approvalTimeoutMs` 和首次使用提示

DSH rc.4 已把 `ui-cua.enabled` 和 `offerSkill` 默认改为 `true`，并加入 30 秒授权超时等变化。**所以升级 DSH 时不能让新版本默认值悄悄把 Vythra 的开关打开。** 本方案以 Vythra 已打包的 rc.2 为实现目标；rc.4 升级另行验证。

### 1.3 模型看到的工具形态

`installCuaTools` 根据当前 Agent 使用的 preset 决定工具形态：[S5]

```text
provider 配置的 agentPreset = "ptc"
  ├─ 当前 Agent 正好是 ptc 预设 → 注册原始 `cua` 工具
  └─ 其他 Agent（Vythra 默认是 lobsterai）→ 注册 `cua_run_code`
```

Vythra 默认预设叫 `lobsterai`，因此**不匹配 `agentPreset: ptc`，默认拿到的恰好是更适合模型的 `cua_run_code`**。这点不需要为了给 Vythra 用而改成 `agentPreset: lobsterai`：若改匹配，反而会把大型原始 `cua` union 参数表暴露给模型。

`cua_run_code` 是 DSH 私有的 PTC 工具注册表项：

- 每个 Agent 有一个独立的持久 Node 求值环境；运行固定为 `persistent-in-memory`，脚本不落盘。
- 环境初始化时注入全局 `cua` 对象，通过 bridge 调用当前执行的 `tools.cua` 绑定。模型不需要自己拼原始协议 JSON；它在 TypeScript 里拿 App、Window 对象，保留变量和句柄。
- `cua_run_code` 的专用运行时独立于 Vythra 的普通 `run_code` 和共享 PTC 运行时，不需要先在 Vythra 里开启「持久 PTC」。
- 它通过 `inspect(...)` 才把选中的文字/截图送回模型。应用句柄和窗口对象在后续调用中可继续使用，程序结束时会清理显式按住的键鼠输入。

`cua` 对象的主路径是 `cua.getCapabilities()` → `cua.listApps()` / `findApps()` → `cua.getApp(selector)` → `app.getWindows()` → `app.getWindow(windowId)` → `window.getScreenshot()` / `getAccessibilityTree()` → 元素动作或窗口输入。元素 ID 属于当前辅助功能快照；截图只对显式窗口公开；默认坐标是最近一次返回截图的像素坐标，并会按当前模型实际收到的缩图尺寸反算回窗口坐标。[S12]

### 1.4 权限：两种不同的「同意」

这是 DSH 实现里最值得照搬的部分。它不是普通的「工具执行审批」，而是两套独立的权限。

| 权限 | 何时触发 | 谁可批准 | 作用范围 | 默认 |
| --- | --- | --- | --- | --- |
| **应用访问** | 第一次 `cua.getApp()`；在读取窗口、截图或输入之前 | 普通根 Agent 的用户；被委派子 Agent 不能批准新应用 | 当前会话可选，或「始终允许/始终拒绝」持久化 | 必须先同意 |
| **系统键鼠输入** | 某次动作显式传 `useSystemInput: true` | 仅非子 Agent，且每次会话最多问一次 | 当前活会话；不授权应用，不等于应用访问 | `blockSystemInput: true`，连申请都不开放 |

具体行为：

- **应用访问**通过 `userQuestions.ask` 发出单个问题。问题带 `intent: { kind: 'approval', approve, reject, remember?, subject?, display? }`，选项标签是协议的一部分，不是任意 UI 文案。授权卡应展示问题、`detail`、`subject.name`，并按 DSH 给出的规范选项标签回传。用户取消、超时（rc.4 才有）或返回别的文本都不是「允许」。[S7][S11]
- **授权存储**由 `CuaPermissionStore` 放在 profile 的 `storageDomain` 里；会话许可和「始终允许/始终拒绝」有不同生命周期，且对同一 profile 用文件锁串行化。没有 profile 的独立组合才退回进程内状态。持久授权在应用身份属性匹配时复用，不是看名字/图标判断权限。[S8][S12]
- **系统键鼠审批**单独由 `SystemInputControl` 管，且子 Agent 请求会被拒绝。它把「窗口消息投递」和「真正使用系统鼠标键盘」分开。`blockSystemInput` 关闭时，模型看到的说明和参数里根本不会出现 `useSystemInput` 选项。[S9][S10]
- **四级打扰顺序**：系统键鼠（Level 1） > 前台激活（Level 2） > 后台恢复最小化窗口（Level 3） > 完全不打扰（Level 4）。DSH 的指引要求模型先用后台、先用元素默认动作 `invoke`，只在必要时才激活或使用系统输入。[S10]
- **各 Agent 独立**：每个 Agent 有独立原生连接和程序环境；被撤销授权会令旧句柄失效；子 Agent 沿用根会话的应用许可，但不能新申请应用或系统输入。DSH 不做跨 Session 的「整台电脑独占锁」，桌面上的交错操作仍需产品层提示和协调。[S12]

Windows provider 还在原生层做输入让路：默认 `activate` 要等 1000ms 键盘空闲、`useSystemInput` 要等 500ms 全输入空闲；用户刚操作过时会返回 `USER_ACTIVE`、`INPUT_GAP_TIMEOUT` 等错误，**在第一个副作用前拒绝**。窗口活动监视默认 30 秒，用户或另一个 Agent 动过目标窗口后，会在下一次模型步骤前提醒重新观察。这些默认值应该保留，不要为了「跑得顺」先调小。[S6]

### 1.5 原生执行和可观察性

Windows provider 不是每次调用都起一个进程。它有一个按 helper 文件哈希隔离的共享 .NET helper，经命名管道连接；每个 Agent 再有自己的逻辑连接。helper 用 kill-on-close Job 约束生命周期，Host 或连接器退出会回收，避免遗留桌面控制进程。Windows 端：

- 不支持应用级辅助功能，必须先拿 Window 再读树；
- 后台键盘不支持 UWP，后台鼠标不支持启用 mouse-in-pointer 的 UI 框架（Chromium 系已知可用）；
- 滚动始终走系统指针，没有 `useSystemInput` 选项；
- 不能操作更高完整性级别（管理员）进程，锁屏时不能操作；
- 当前 npm/安装包只自带 win-x64 helper；Windows ARM64 需另行构建；
- `dispatched: true` 只表示分派，**不表示动作达到预期效果**。每次动作后要读新状态确认。

DSH 还提供两个非常有用的宿主事件：[S12][S13]

- `cua/operation-submit`：每次原生操作提交时发一次，带会话、方法、授权应用、窗口、是否系统输入以及完成 Promise。**不带输入文本**，适合做 Vythra 的活动条和审计元数据。
- `cua/operation-prepare`：在 helper 即将执行前发，带指针/键盘/文本输入。`typeText`/`paste` 可能包含密码。Vythra 的第一阶段不要订阅它，更不要把它的内容写日志。

`ctx.cuaAccess` 是给 UI 用的只读/管理接口，不是授权旁路。它提供保存的应用列表、图标、系统状态、撤销、重新询问、系统键鼠开关、`sessionApps` 活动流等；实际写入和权限判断仍在 Host 内。[S13]

---

## 2. Vythra 当前状态和缺口

### 2.1 已经具备的

- Vythra 的 `lobsterai` profile 已合并 `dsh-base`、`dsh-web-app` 和自己的 host bundle，所以 `ui-cua` 行已经存在，只是未开。[S19]
- 内置 DSH 运行时已有完整的 `dsh-cua-windows` 及其原生 payload（约 4.8 MiB），没有额外下载问题。
- Vythra 已有 DSH Typert Client、Host waterfall 转发、权限卡片、恢复挂起问题的存储，以及按会话绑定上下文的管线。可以复用这些「管道」，不需要另起一套 IPC 传输。

### 2.2 现在这条「旧版电脑操作」是什么

Vythra 当前维护的是另一条路：

```text
DSH 会话
  → 名为 computer-use 的内置 MCP 服务器
  → Vythra 自己维护的 @lobsterai/computer-use client/helper
  → mcp__computer-use__list_windows 等十几/几十个工具
```

入口和实现见 `desktop/src/main/computerUse/`；下载运行时、安装 kit、skill 开关、MCP 注册都由它负责。[S20] 它对模型暴露的是带 `mcp__computer-use__` 前缀的 MCP 工具，[S16] 需要单独的运行时下载和一层 MCP 适配。

这条旧路和 DSH 原生 CUA 不是同一个 provider，不能同时当两套真。DSH 的 `ctx.computerUse` 又只允许一个 provider；同时开还会出现重复的 `computer-use` skill、两套应用权限和两个电脑操作流程。

### 2.3 五个具体缺口

**缺口 A：DSH 的结构化授权会在 Vythra 被降级成普通问题。**
Vythra 的 DSH 问题归一化明确拒绝任何带 `intent` 的问题：[S14]

```ts
if (q.intent || q.isSecret || ... ) return null;
```

这只让它不进入 Vythra 的远程审批协议，并不阻止本地 `permissionRequest` 事件继续发到渲染进程。因此今天看到的会是：原始 DSH CUA 授权被通用 `QuestionDock` 当作普通问题渲染，丢掉 `detail`、`subject` 和 `display`，允许自由文本与跳过；而 DSH CUA 只认 `intent` 中那几个精确选项，还会把带 `custom` 的答案当成无效/拒绝。它既不能正确表达「记住对此应用的选择」，也无法保证用户看到的是 DSH 要求的风险说明。[S15][S9]

**缺口 B：渐进披露只认识旧 MCP 前缀。**
Vythra 的 `computer-use` capability 组现在是 `prefix: 'mcp__computer-use__'`。[S16] 原生工具是 `cua_run_code`（或匹配 ptc Agent 时的 `cua`），既不在前缀下，也没有 exact tool name 映射，因此不会被正确限制，也不能靠现有 `lobster_enable_tools({ capabilities: ['computer-use'] })` 解锁。

**缺口 C：没有产品态的控制面。**
目前没有加载 `cuaAccess`/DSH 原生权限页的 Vythra 页面，也没有保存的应用列表、系统状态、系统键鼠开关或活动展示。DSH Web 自带的权限页也不会自动出现在 Vythra 自己的 React 渲染器里。

**缺口 D：同名 skill 和旧授权会混淆。**
旧 kit 会把旧版 `computer-use` skill 放到用户技能目录；DSH 原生 provider 可注册同名 runtime skill（rc.2 默认 `offerSkill: false`）。只打开开关不清掉旧 skill，会出现两份规则或模型仍然去调旧 MCP 工具。

**缺口 E：升级护栏不够。**
DSH rc.4 的默认开关和审批超时变化会改变行为。Vythra 要有显式的偏好存储/配置写入和契约测试，不能让「运行时升级」同时改变用户是否开启了电脑控制。

---

## 3. 目标架构

### 3.1 边界

```text
┌───────────────────────── Vythra Renderer ─────────────────────────┐
│ 设置页：总开关 / 系统键鼠 / 已存应用权限 / 系统状态                │
│ 专用授权卡：应用访问、系统键鼠（本地）                             │
│ 会话活动：正在操作哪些应用                                         │
└───────────────────────────────┬───────────────────────────────────┘
                                │ Vythra 自己的 IPC（窄接口）
┌───────────────────────────── Vythra Main ──────────────────────────┐
│ 配置控制、审批模型归一化、权限投影、活动流转发、旧版开关隔离         │
│ 现有 DshTypertClient / DshRemoteInteractions / 会话取消链路           │
└───────────────────────────────┬───────────────────────────────────┘
                                │ DSH Host API / waterfall
┌────────────────────────────── DSH Host ─────────────────────────────┐
│ ui-cua（enabled, blockSystemInput, preview/animation 偏好）            │
│   └─ cua-runtime group                                               │
│        ├─ ctx.computerUse（独占注册）                                 │
│        └─ cua-windows → dsh-cua 共享执行器                            │
│             ├─ CuaPermissionStore（profile 授权）                     │
│             ├─ SystemInputControl（会话级系统键鼠审批）                │
│             ├─ cua_run_code 的每 Agent Node PTC 环境                  │
│             └─ NativeClient → dsh-cua-windows.exe → Windows UIA       │
└─────────────────────────────────────────────────────────────────────┘
```

**模型执行路径不由 Vythra 代理。** 模型发出的 `cua_run_code` 由 DSH 原生执行，仍进入正常的 DSH Session 历史和工具事件。Vythra 只替换控制面与呈现层，不再建一个 MCP 沙箱去包裹它。

### 3.2 关键设计决定

| 决定 | 理由 |
| --- | --- |
| 使用 DSH 原生 provider，不新增第二个 provider | 独占注册表已保证只能有一个；Vythra 应复用其授权、输入清理和原生实现。 |
| 默认保留 `agentPreset: ptc`，让 Vythra 的 `lobsterai` Agent 走 `cua_run_code` | 小参数面、对象 API、每 Agent 持久运行环境，适合会写代码的模型；原始 `cua` 留给匹配 ptc 的 Agent。 |
| 配置和授权都以 DSH Host 为唯一事实来源 | 不在 Vythra SQLite 再存一份权限/应用列表，避免两套状态分叉。 |
| DSH 的结构化 `approval` intent 用独立审批模型和卡片 | 它不同于「工具执行审批」，不能字段丢失、不能自由文本、不能按选项顺序猜含义。 |
| 第一阶段授权只在 Vythra 本地桌面处理 | 复用现有远程审批会要求扩大远程协议，且现有远程问题合同有意排除了 `intent`。这属于高风险权限，先缩小入口。 |
| DSH 的权限规则不交给 Vythra 的自动批准/权限预设 | `autoApprove` 只适用于 `approval/request` 的工具审批，不能顺便覆盖 DSH CUA 的 `user-questions/request`。 |
| 旧 MCP 和原生 CUA 互斥，默认不自动开启新版 | 避免两套工具、两套权限和两个同名 skill；用户必须重新确认一次。 |

---

## 4. 具体实现

### 4.1 开关、配置和默认值

在 Vythra 的 Host 侧增加一个 CUA 控制模块。可以放在现有 `lobsterai-host` 的独立 plugin 模块里，经已有的 owner-only ops 路由调用；如果接口稳定后再拆到 `desktop/dsh-bundles/vythra-computer-use/` 也可以。无论放哪，**不要让 renderer 直接读写 `cordis.patch.yml`**。

DSH 已提供 `configEditor.edit(entry, change)`：它会按 profile 锁串行化、校验新配置、走正常 Loader 热重载，并在被高优先级层覆盖或插件启动失败时回滚。Vythra 保存 `ui-cua` 开关应该走这个服务（或调用其正式 Remote），不能做字符串替换。[S17]

建议暴露的最小控制面：

| 操作 | 写入点 | 说明 |
| --- | --- | --- |
| 总开关 `setEnabled` | `configEditor.edit` 写 `ui-cua.config.enabled` | 启用后要等 DSH 的实际状态（`cuaEnabled`/`cuaAccess` 可用）再向 UI 报成功。 |
| 系统键鼠开关 `setSystemInputBlocked` | 优先现有 `cuaAccess.setSystemInputBlocked`；先检查 `writable` | 不要同时再写一次配置。DSH 会重载 provider、清会话审批并使旧句柄失效；UI 要提示。 |
| 读状态 | DSH 配置 + `cuaAccess` 的实际服务状态 | 不只读回 `enabled`；helper 起不来、桌面锁定、截图不可用时都要显示为不可用。 |
| 动画 | `ui-cua.blockAnimations`；默认 false | 由 DSH 原生 animator 在真实应用窗口上直接显示边框、虚拟指针和动作反馈；不依赖 DSH Web 窗口预览。paused/reduced-motion 时仍显示静态提示。 |

默认值的落点：

- **全新安装**：默认关闭（rc.2 原值如此）。一旦用户做过选择，就明确写入 `ui-cua.config.enabled`。
- **升级 DSH**：在升级迁移里显式保留旧的开关值。DSH rc.4 默认 true，不能没有配置就让它自动打开。
- **`offerSkill`**：在 Vythra 的 provider 配置上显式设 `true`，让模型在第一次 CUA 调用前能读到 DSH 自带规则。rc.2 默认 false；rc.4 默认 true。若该 skill 能出现在 DSH 的 skill 目录但被 Vythra 的 `allowedSkillIds` 挡住，应在这层放行它，**不要复制一份同名 skill**。
- **应用授权和系统键鼠授权**不设 Vythra 自己的默认值；一律以 DSH 的持久化和会话决定为准。

`ConfigEditor` 的调用处应在现有主机侧控制模块里做「读 entry → `.edit()` → 等待实际 provider 就绪 → 返回可观测结果」。写失败、被覆盖或 provider 启动失败不应乐观显示已开启。

### 4.2 工具披露与模型可见性

修改 `tool-disclosure-helpers.mjs` 的 `computer-use` 组，使它能识别原生工具。建议在旧版彻底移除后，把旧的 `mcp__computer-use__` 前缀替换为：

```js
{
  id: 'computer-use',
  toolNames: ['cua_run_code', 'cua'],
  skills: ['computer-use'],
  // label 与说明保留；避免继续暗示一定是 MCP
}
```

`cua_run_code` 是 Vythra 默认 Agent 的主工具；`cua` 给一旦使用匹配 `agentPreset` 的 Agent。`resolveCapabilityForToolName` 有 exact-name 分支，`listMountedToolsForCapability` 也会一起处理。这样：

- 还没解锁 `computer-use` 时，模型开头看不到 CUA 工具；
- 用户选中或模型加载 `computer-use` skill 时，现有的 skill-auto-unlock 逻辑能解锁；
- `lobster_enable_tools({ capabilities: ['computer-use'] })` 也能正确提示已挂载的原生工具；
- 别名、前缀和显示文案统一后再跑一次工具披露 E2E，确保新的执行路径没有通过 `cua_run_code` 绕过 Vythra 的会话工具策略。

注意：DSH 通过 `systemPrompt.section()` 注册 CUA 操作指引。Vythra 的 `tools.restrict({ deny })` 只隐藏工具定义，不保证自动删除对应的提示词段。接入后要检查请求头实际长度和内容：必要时调整 Vythra 的披露策略，不要在未验证时宣称「未解锁就完全不进上下文」。

### 4.3 结构化授权卡：本次改造的核心

#### 数据模型

不要直接把 DSH 的 `intent` JSON 原样扔给 renderer 再让 renderer 解释。主进程先验形，再构造 Vythra 自己的、带判别字段的模型。例如：

```ts
type CuaApprovalAction =
  | 'allow-session'
  | 'deny'
  | 'allow-always'
  | 'deny-always'
  | 'cancel'

interface CuaApprovalRequest {
  requestId: string
  sessionId: string
  questionId: string
  question: string
  detail: string
  subjectName?: string
  subjectIcon?: string
  allowRemember: boolean
}
```

这里发到 renderer 的是**语义动作**；DSH 所需的规范选项标签只保存在主进程的请求记录里，不随用户显示文案改变。renderer 返回 `CuaApprovalAction`，主进程再映射成 DSH 要求的 `selected: [规范标签]`，**绝不让 renderer 回传任意字符串作为选项**。

#### 必须在主进程做的校验

识别依据只能是 DSH 的结构化字段，不能猜选项文案或问题 id：

1. `user-questions/request` 里只有一个问题；
2. `question.intent?.kind === 'approval'`，非 multiSelect，不是带 `wait` 的定时问题；
3. `options` 恰等于「允许、拒绝，以及存在时的记住允许/记住拒绝」这几个规范标签，`detail` 存在；
4. 未知/畸形的 intent、带密码标记的问题、超过一个的问题都不进入新卡片，不能因此变成通用允许按钮。

这些条件与 DSH `user-questions.ask()` 对 approval 的校验一致。[S11] 校验通过后，应用名、`subject.name` 和展示图只作为**展示信息**；DSH 的授权身份不是它，不能据此赋权。

#### 交互

- 卡片固定只有授权动作，没有自由文本、没有 Other、没有「跳过」。`detail` 必须展示，不能沿用目前只保留问题正文的通用问答卡。
- 仅当 DSH 给 `remember` 时展示「记住对此应用的选择」。勾选 + 允许映射 `remember.approve`，勾选 + 拒绝映射 `remember.reject`；不勾选分别映射 `approve` / `reject`。系统键鼠审批一般没有 `remember`。
- `subject.name` 显示应用名；图标用 DSH 明确给出的 admitted icon 或 `cuaAccess.applicationIcons`，不自行从任意路径/网址加载。
- 对系统键鼠审批复用同一张卡的高风险样式，清楚说明会抢占用户的真实鼠标键盘；**不要**在产品文案里把「允许应用访问」说成「以后都能使用系统键鼠」。
- 每个请求只能提交一次；提交后禁用按钮，避免双重回复。关闭卡片/点击取消按 DSH 的取消语义回传，不是默认允许。
- 卡片的时间显示以实际 Host 生命周期为准。rc.2 没有 `approvalTimeoutMs`，可能一直等到用户回答或停止任务；rc.4 有 30 秒超时。不要在前端凭空造一个与 Host 不一致的倒计时。

#### 不能复用的旁路

- 不要改 `normalizeDshQuestionItems` 把带 intent 的请求塞进现有远程 `RemoteQuestionItem` 合同。那个合同没有 `detail`、`subject`、`remember`，而且会被投影到手机。
- 在 `handleHostWaterfall` 的 `kind === 'user-questions'` 分支里先识别 approval intent，作为本地新类型发给 renderer。**不要放进 `kind === 'approval'` 的 DSH 工具审批分支**，否则 Vythra 的 `autoApprove` 可能把电脑权限一起放行。
- 在远程/移动端的注册路径明确跳过这类请求，保持 `localOnly`。将来如要支持，应另设所有者专属的权限协议，不能搭普通问答的回答通道。

#### 一条完整时序

```text
cua.getApp("notepad.exe")
  → DSH application-access: userQuestions.ask(带 approval intent)
  → Typert waterfall user-questions/request
  → Vythra 主进程验形、建立本地 CuaApprovalRequest
  → renderer 专用卡显示应用名、说明、允许/拒绝、可选记住
  → 用户选择 → 主进程按语义动作映射规范标签
  → DSH waterfall 返回 AskUserQuestionAnswer
  → DSH 写入会话或持久授权，随后继续原生 getApp
```

应用授权、系统键鼠授权都不需要 Vythra 自己写 `CuaPermissionStore`；DSH 在收到规范答案之后完成提交和失效检查。

### 4.4 权限管理和系统状态

第一阶段做一个 Vythra 自己的「自动电脑操作」设置区域即可，不要复制 DSH Web 的整页 UI。数据完全来自 `cuaAccess` 的正式接口：

| UI 区块 | 数据/动作 | 注意 |
| --- | --- | --- |
| 总开关 | 上一节的配置操作 | 关闭后工具消失、授权保留；不要顺手清应用授权。 |
| 系统检查 | `systemStatus()` 的 Windows 分支：`sessionLocked`、`captureAvailable`、`elevated`、helper 信息 | 锁屏/截屏不可用/提权异常要直接显示并阻止误判；未知状态不能显示绿勾。 |
| 允许使用系统键鼠 | `systemInputConfiguration()` → `blocked`、`writable`；`setSystemInputBlocked()` | 默认关。若 `writable: false`，只显示由 provider 配置决定的只读状态。 |
| 已保存的应用权限 | `applications()` 的 allowed/blocked，`applicationIcons()` | 只有 `persistentAvailable` 才显示可持久化的「记住」。 |
| 许可操作 | `revoke(id)`、`retryApproval(id)` | 前者让「始终允许」以后重新询问但不中断已获会话授权；后者清拒绝后重新询问，不是直接授予。 |
| 活动应用（可第二批） | 现有 `sessionApps(sessionId)` Remote stream + `sessionAppIcon` | 仅窗口操作/启动类动作会出现；选择应用不一定会出现。状态是 `running/done/inactive`，不要把「已选中」当「正在操作」。 |

DSH 的 UI Remote 名称（例如 `cuaAccess/applications`）可以从它的 Typert 协议和 client 代码得到，Vythra 主进程现有的 `DshTypertClient.call()` 已能调用 Typert unary RPC；流式 `sessionApps` 用 `openStream`。将这些调用封装成 Vythra 自己的窄接口，renderer 只依赖 Vythra 类型，不直接接触 DSH 的内部类型。[S18]

如果 CUA 没开启，`cuaAccess` 不存在，页面应回到「功能未启用」状态，不把一次 `not found` 当系统故障。

### 4.5 活动展示、取消和会话边界

- **最小要求**：打开/运行 CUA 时，让用户能看出是哪个 Vythra 会话、正在操作哪个应用。可用 `cuaAccess.sessionApps` 做活动条，或只消费 `cua/operation-submit` 的应用名/方法元数据。不要订阅 `cua/operation-prepare` 来取文本内容。
- **停止**：Vythra 的停止按钮应继续走已有的 DSH 回合取消；不要只卸载 React 卡片。DSH 会取消正在执行的调用、按连接清理显式按住的键鼠并报告失败；清理尚未确认时，下一次 CUA 操作可能被挡住或返回明确的清理错误，UI 要显示这个状态，而不是自动重试。
- **同一 Agent** 的操作在它的原生连接上串行；**不同 Agent/Session** 没有全局独占。第一阶段 UI 应显示「有其他会话也在使用电脑」的醒目状态；不要在未经验证时给它加跨会话自动解锁。是否要在 Vythra 产品层增加单写租约可以单独评估。
- **换工具/关闭开关**：DSH 会卸载 provider 并撤回工具；旧 App/Window 对象和 coordinate 快照都不能继续用。新回合要重新 `getCapabilities` / `getApp`。应用授权若为持久或本会话有效，可继续用，但句柄需重建。
- **任务失败/超时**：`dispatched` 不是完成证明。向用户展示 DSH 的明确错误码（如 `USER_ACTIVE`、`STALE_SNAPSHOT`、`WINDOW_CHANGED`、`SCREENSHOT_REQUIRED`、`APP_ACCESS_DENIED`）并允许读新状态；不要自动重放可能有副作用的输入。这些语义已在 DSH 的模型指引和 Windows provider 文档里定义。

### 4.6 旧实现的退出和迁移

建议只保留一个用户看得懂的开关：「自动电脑操作」。内部有一个互斥后端选择，不是两个独立开关。

1. **允许共存开发，不允许共存发布**：代码里可以有 legacy 路径供回滚测试，但任何时刻只有一个 MCP/provider 被挂载，工具表里不能同时出现 `mcp__computer-use__*` 与 `cua_run_code`/`cua`。
2. **升级时不自动开启新版**：若检测到旧版 kit 曾安装/启用，停用旧 MCP 和旧 skill，展示一次「电脑操作引擎已更新，请重新开启」。不要静默迁移旧授权：旧 kit 的 allowlist 与 DSH 的会话/持久应用身份模型不同。
3. **不要迁移旧授权文件**：DSH 的授权由它自己的 `CuaPermissionStore` 管理；保留旧数据当历史即可，不能让旧 allowlist 成为新 provider 的 `allowedApps`。
4. **验收到位后再删旧文件**：先移除注册（`dshProviderSync` 的 MCP spec、旧 skill 同步、`computerUseKit` 安装入口、启动时的 runtime 自动安装），再删除 `desktop/src/main/computerUse/`、旧 resources/extraResources 和相关测试。旧运行时下载 URL、版本校验和 MCP 脚本也一起删除，减少供应链和体积。

`tool-disclosure` 的 `computer-use` 组在清理时切换到原生名字；如果旧 skill 的 userData 文件还在，至少要从 skill 可见目录中排除它，避免模型读到旧规则后调不存在的 MCP 工具。

---

## 5. 分阶段落地

### P0：隔离验证，不面向用户

在临时 profile/虚拟机中验证 Vythra 打包的 DSH rc.2 能否被安全地打开：

- 用 DSH `ConfigEditor` 写 `ui-cua.config.enabled`，确认 `cua-runtime` 真正挂载，`cua-windows` 的 helper 能从打包路径启动；
- 验证 Vythra 默认 `lobsterai` Agent 收到的是 `cua_run_code` 而不是原始 `cua`；
- 用 Notepad 做无破坏性动作验证；确认 `getApp` 的 approval intent 确实到达 Vythra 主进程；
- 记录现有通用 QuestionDock 的错误表现，作为后续回归用例；
- 不迁移任何用户配置，不注册旧后端。

**退出门槛**：可以从代码启动一次真实的 `cua.getCapabilities()` 和只读观察；没有引入第二个 provider；打包路径可用。

### P1：可用的最小闭环

- 增加结构化 approval 主进程模型、专用卡、精确标签映射；仅本地。
- 配置控制面：默认关闭、总开关、系统键鼠开关（尊重 writable）、实际状态读回。
- 接入 `cuaAccess` 的保存应用、系统状态、图标、撤销/再次询问的最小页面。
- 更新披露组为 `cua_run_code`/`cua`，设 `offerSkill: true`，确认 skill 没有同名冲突。
- 完成旧 MCP 与原生 CUA 的互斥开关；旧启用用户只提示重新确认。

**退出门槛**：新 profile 上手：开总开关 → 请求操作记事本 → 管理应用授权 → 模型读取窗口并等用户确认系统键鼠；全程没有旧工具、没有自由文本授权、没有自动批准。

### P2：产品体验与安全加固

- 会话活动条/应用图标、授权等待与停止状态、错误码文案、可访问性、键盘操作。
- 修复用户交互时的 `USER_ACTIVE` 提示、撤销后的句柄失效、多会话并发提示。
- 如需 DSH rc.4：先核对新的默认值、首次使用提示和 `approvalTimeoutMs`，再修改 Vythra 的卡片倒计时与升级迁移；不要和 P1 混在一个 PR。
- 记录不含文本输入的 CUA 元数据审计（只限 `operation-submit`），不记录截图/正文/剪贴板。

**退出门槛**：在未签名的本地开发包和正式安装包、冷启动、锁屏、桌面被占用、两个会话并行时均符合验收表。

### P3：清理旧后端

- 移除旧二进制下载、安装/卸载入口、MCP 注册、旧 skill、旧 `computer-use` MCP 工具和相应测试。
- 删掉 `electron-builder` 中不再用的旧 `computer-use` resources；确认 dsh 原生 helper 仍随 DSH runtime 正常打包。
- 更新用户文档：能力是否开启、授权如何撤回、锁屏/管理员应用限制、如何停止。

**退出门槛**：干净安装和从旧版升级都没有遗留的旧工具、下载任务或同名 skill；代码检索不再出现运行期旧 MCP 入口。

建议拆成四个能分别回滚的 PR：① 结构化 approval 的模型、验形和专用卡（还没有对用户开启 CUA）；② Host 配置控制和 `computer-use` 披露组，先在开发开关后验证；③ 设置页、系统状态、应用权限和活动展示；④ 删除旧 MCP 后端和资源。不要把「升级 DSH」和这四步混在同一个改动里。

---

## 6. 验收与测试

建议用「假模型 + 真实 DSH Host + 临时 profile」做集成测试，另在隔离 Windows 虚拟机上做打包验收；不要把用户正在使用的桌面当测试夹具。

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| T01 | 全新 profile，总开关默认关闭 | 请求头没有 `cua`/`cua_run_code`，没有新 provider 活动；没有旧工具 sneak in。 |
| T02 | 总开关开启后看新的模型请求 | Vythra `lobsterai` 预设得到 `cua_run_code`，不得到原始 `cua`；旧 MCP 工具不存在。 |
| T03 | `cua.getApp("notepad.exe")` | 先出现带 `detail` 和 `subject.name` 的专用授权卡；未点允许前没有任何窗口观察/截图。 |
| T04 | 在授权卡上取消 / 点击拒绝 / 选择记住拒绝 | 分别按 DSH 的取消与拒绝语义回报；不授予句柄；若保存了拒绝，可按 `retryApproval` 清除后再询问。 |
| T05 | 勾选记住允许，重启 Vythra / 新建会话 | 持久允许生效；只选「本会话」时新会话重新询问。撤销后新会话重新询问，旧会话不被莫名中断。 |
| T06 | 畸形 intent：多问题、多选、选项数不对、带密码标志或空 detail | 不出现可用的「允许」按钮，不通过通用 question 路径变成宽松授权。 |
| T07 | 系统键鼠关闭时模型传 `useSystemInput: true` | 在提问和派发前被拒；开启并获一次审批后仅对该活会话生效；子 Agent 无法请求。 |
| T08 | 子 Agent 试图首次选择未授权应用 | 不给子 Agent 弹可批准的新应用卡；按 DSH 语义返回需要交根 Agent 处理。 |
| T09 | 用户在电脑上刚操作过，模型发起 Windows 输入 | 得到 `USER_ACTIVE` 等可恢复错误，不产生第一个副作用；提示用户重试/观察后重新派发。 |
| T10 | 非图像模型调用截图 vs 图像模型 | 非图像路由得到 `MODEL_DOES_NOT_SUPPORT_IMAGES`；图像路由传入的是附件，坐标按缩放后图像正确反算。 |
| T11 | `cua_run_code` 跨多次调用保留对象 | 变量、App、Window 保留；`release` 后旧对象不可用、下次重建 `cua`，但授权和连接按 DSH 设计保留。 |
| T12 | 正在操作时停止 / 关闭总开关 / 退出 Host | 当前调用中止、原生连接和按键释放；再次操作前状态可读，不重放不确定输入。 |
| T13 | 两个会话并发 | 会话授权不串用；UI 能显示并发活动，不宣称独占桌面。 |
| T14 | 打包安装包 | `dsh-cua-windows.exe` 及其依赖从 `resources/dsh-runtime` 正常加载；不出现 app.asar 取不到 exe 的路径错误。 |
| T15 | 从旧版升级 | 旧 MCP 不再挂载、旧 skill 不出现；新版保持默认关闭直到用户确认；旧 allowlist 不自动成为新授权。 |

另外保留源码里的单元测试方向：approval 验形/规范标签映射、`computer-use` capability 的 native tool names、互斥开关、配置回滚与 `cuaAccess` 状态投影。不要只写「UI 能点」的快照测试，权限拒绝路径和重启后的生命周期才是重点。

---

## 7. 主要风险

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| 把结构化 approval 当普通问题渲染 | 用户误以为点了允许，实际 DSH 拒绝；或自由文本变成拒绝，缺少 remember 语义 | 专用模型+卡片；主进程只收语义动作并回填规范标签；T03/T04/T06 必须过。 |
| 新旧工具同时出现 / 同名 skill | 模型走错旧工具，权限来自不一致的旧体系 | 发布态互斥；升级时停旧留新但默认关；检查请求头工具名与 skill catalog。 |
| 工具披露漏掉 `cua_run_code` | 未解锁可调用，或 `lobster_enable_tools` 说没挂载 | 组内 exact names；E2E 实际模型请求头验证；保留旧 MCP 前缀仅用于临时回滚测试。 |
| 自动审批/全权预设误覆盖 | 用户以为普通全权模式不会替自己批准电脑控制 | CUA intent 留在 user-questions 路径，独立连接；不要放进 `approval/request` 的 autoApprove 分支。 |
| 升级 DSH 后默认自动开启或审批超时变化 | 未同意也接管桌面；UI 卡住/倒计时不一致 | 锁定 rc.2 开发；升级前把 0.3.0-rc.4 的 `enabled`、`offerSkill`、`approvalTimeoutMs`、first-use 作为专门变更项测试；显式配置旧值。 |
| 截图、剪贴板、文本泄漏到日志 | CUA 会处理密码、私密文档和屏幕内容 | 不监听 `operation-prepare`，不记录 `typeText`/`paste` 内容；沿用 DSH 附件存储/清理策略；不要自行 Debug dump 原始参数。 |
| Windows 的 UWP/管理员/UWP 输入限制 | 「点了没反应」或根本不能操作 | UI 和帮助文案明确限制；使用 `getCapabilities()`、`capabilities` 和错误码，而不承诺所有应用都行。 |
| 跨 Session 交错操作 | 两个智能体互相破坏对方的观察和动作 | 显示活动来源，说明没有独占桌面；对同一 Agent 串行；后续再评估 Vythra 级单写租约。 |
| 打包路径和运行时版本 | 开发可用但安装后 helper 加载失败 | 在打包产物上做 T01/T14；不复制 vendor 源码、不手工拼 exe 路径；P0 即验证 `fileURLToPath` 派生路径和 resources。 |

---

## 8. 源码索引

以下路径都相对于本仓库。DSH 侧均指 Vythra 已打包的 `0.3.0-rc.2`；括号中的「rc.4 差异」指本机安装版的核对结果。

| 编号 | 源码/文档 | 关键事实 |
| --- | --- | --- |
| S1 | [desktop/package.json](../desktop/package.json#L9-L10) | Vythra 锁定的 DSH 版本是 `0.3.0-rc.2`。 |
| S2 | [dsh-web-app/package.json](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-web-app/package.json#L52-L63) | 该 bundle 的 patch 列表包含 `cua.patch.yml`。 |
| S3 | [dsh-web-app/cua.patch.yml](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-web-app/cua.patch.yml) | `ui-cua`、`cua-runtime` 分组、provider 和可选 UI 行。 |
| S4 | [dsh-cua/src/index.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua/src/index.ts#L602-L650) | rc.2 的 `ui-cua` 默认配置、`cuaEnabled` 和 volatile 更新。 |
| S5 | [dsh-cua/src/tool-registration.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua/src/tool-registration.ts#L84-L238) | `agentPreset` 的 raw/program 分支、`cua_run_code` 的私有 PTC 运行时和初始化。 |
| S6 | [dsh-cua-windows/src/index.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua-windows/src/index.ts#L15-L111) | Windows 能力表、配置默认值和 provider 安装。 |
| S7 | [dsh-cua/src/application-access.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua/src/application-access.ts) | `getApp` 的 approval 问题、session/always 选项与授权提交。 |
| S8 | [dsh-cua/src/permission-store.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua/src/permission-store.ts) | 基于 profile 存储域和文件锁的持久授权。 |
| S9 | [dsh-cua/src/system-input.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua/src/system-input.ts) | 系统键鼠单独的会话审批、子 Agent 限制。 |
| S10 | [dsh-cua/src/guidance.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua/src/guidance.ts) | 四级打扰模型、对象 API 和系统输入说明。 |
| S11 | [dsh-user-questions/src/types.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-user-questions/src/types.ts#L24-L70) | `approval` intent 的类型、规范动作标签、`subject`/`display`。 |
| S12 | [dsh-cua/README.zh.md](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua/README.zh.md) | 对象 API、授权存储、生命周期、`cua/*` 事件和已知限制的完整说明。 |
| S13 | [dsh-cua/src/access.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua/src/access.ts) 与 [dsh-cua/lib/typert.host.js](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-cua/lib/typert.host.js) | `cuaAccess` 的管理方法及其 Typert Remote 名称/参数形状。 |
| S14 | [dshRemoteInteractions.ts](../desktop/src/main/libs/dsh/dshRemoteInteractions.ts#L43-L101) | 当前会把任何带 `intent` 的问题归为不可归一化；这是本地专用授权需要绕开/扩展的入口。 |
| S15 | [questionDockModel.ts](../desktop/src/renderer/components/cowork/interactions/questionDockModel.ts#L67-L148) | 当前通用问题卡的字段和自由度：会丢 `detail`，默认可自由输入/跳过，按 question text 生成回答。 |
| S16 | [tool-disclosure-helpers.mjs](../desktop/dsh-bundles/lobsterai-host/plugins/tool-disclosure-helpers.mjs#L19-L98) | 当前 `computer-use` capability 只匹配旧 MCP 前缀。 |
| S17 | [dsh-config-editor/src/index.ts](../desktop/vendor/dsh-runtime/win-x64/node_modules/@deepseek-ai/dsh-config-editor/src/index.ts#L136-L183) | `edit/editRow/insert` 的校验、profile 锁和 Loader 热重载语义。 |
| S18 | [dshTypertClient.ts](../desktop/src/main/libs/dsh/dshTypertClient.ts#L863-L965) | Vythra 主进程现有的 Typert unary RPC 与流式调用入口。 |
| S19 | [dshProfileManager.ts](../desktop/src/main/libs/dsh/dshProfileManager.ts#L344-L429) | Vythra 的 profile 核心 bundle 栈包含 `dsh-web-app` 且保留用户 bundle/配置。 |
| S20 | [computerUseMcpServer.ts](../desktop/src/main/computerUse/computerUseMcpServer.ts#L527-L835) | 现有 MCP 工具表、旧应用批准和运行时参数；以及 [computerUseRuntime.ts](../desktop/src/main/computerUse/computerUseRuntime.ts)。 |

rc.4 核对的直接差异（不适用于本仓库打包的 rc.2）：`ui-cua.enabled` 默认改为 `true`，`offerSkill` 默认改为 `true`，新增 `approvalTimeoutMs`、首次使用提示及相关 UI。升级 DSH 时要单独兼容这些变化，尤其是显式开关和审批卡生命周期。
