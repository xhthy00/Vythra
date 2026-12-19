# Vythra 输入框 `/` 技能补全与 `@` 文件补全实施方案

目标是在 Vythra 现有自研输入框中补齐两类行内候选：

- 输入 `/`，在光标附近显示当前可用的技能；选择后添加为已选技能 chip，并移除触发文本。
- 输入 `@`，在光标附近显示已添加的媒体和当前会话工作区的文件/目录；选择后插入对应 mention。

本方案参考本机 DeepSeek Harness Desktop 0.3.0-rc.3 的 `ui-input-trigger`、`ui-skill`、`ui-reference` 和 `file-reference-local` 实现，但不把 Vythra 的 React 输入框改造成 DSH Web 客户端。

## 1. 范围

### 首版必须完成

- `/` 技能候选，复用已经加载到 Redux 的 `state.skill.skills`。
- `@` 工作区文件/目录候选，服务端按当前会话工作目录做有界索引。
- 键盘操作：`↑` / `↓` 移动，`Tab` / `Enter` 确认，`Esc` 关闭；鼠标选择。
- 与现有 `@图片1` / `@视频1` / `@音频1` 媒体 mention 共存。
- 中文输入法组合态（IME composing）期间不误触发。
- 请求防抖、取消和过期结果丢弃。
- 浅色/深色主题、ARIA listbox、滚动和空结果提示。

### 暂不纳入

- 把 DSH 的 `/model`、`/permission`、`/compact` 等全部命令搬进 Vythra：它们目前由 DSH Web UI 的 `ui-commands` 管理，Vythra 有自己的模型、权限面板和部分 `/goal` 交互，需要单列适配。
- `@` 历史会话/子 Agent 引用：可随后增加 `session` 分组。
- 富文本编辑器和真正的原子节点：Vythra 当前是 `<textarea>`，首版保持纯文本插入。
- 改动模型协议或新增模型工具。`/semantic` 仍由 DSH `dsh-tool-skill` 识别，`@path` 仍由 DSH file-reference 语义识别。

## 2. 现状与复用基线

| 位置 | 现状 | 复用方式 |
|---|---|---|
| `desktop/src/renderer/components/cowork/CoworkPromptInput.tsx` | 受控 textarea；`handleTextareaChange`、`handleKeyDown`、草稿/附件/技能 chip 都在这里 | 接入统一触发控制器和菜单 |
| `desktop/src/renderer/components/cowork/MediaMentionPicker.tsx`、`mediaMentionUtils.ts` | 已处理 `@图片1` 等媒体 mention，按光标像素定位弹层 | 保留已有媒体行为，最好并入统一的 `@` 候选模型 |
| `desktop/src/renderer/components/skills/SkillsPopover.tsx` | `＋ → 使用技能` 面板；搜索、分组和 `activeSkillIds` 切换 | 复用其过滤规则和展示文案；`/` 菜单不需要固定打开它 |
| `desktop/src/renderer/services/skillPickerOrder.ts` | `filterSkillsForAgent`、`groupSkillsForPicker` | `/` 候选过滤直接复用 |
| `desktop/src/renderer/services/artifactWorkspace.ts` | 已有 `listWorkspaceDirectory`，只能列单目录 | 复用 cwd 解析和权限策略；不要每个按键调用它递归扫描 |
| `desktop/src/main/ipcHandlers/artifactWorkspace/handlers.ts` | 通过 `getSessionCwd` + `LibraryFileAccessPolicy.capture` 解析会话工作目录 | 新增的搜索处理复用同一套解析和权限校验 |
| DSH 系统提示 | Vythra 的 DSH 会话已有 `context:file-reference` 段 | 插入 `@path` / `@"path with spaces"` 即可；模型再按需调用 `read`，不自动读取文件内容 |
| DSH `dsh-tool-skill` | 在 `agent/pre-step` 扫描直接用户消息的 `/技能名` | `/` 菜单选择时写入 `activeSkillIds`；手输 `/技能名` 仍走 DSH 原生文本手势 |

DSH Desktop 的 UI 触发流水线依赖 DSH Web 的 `ctx.inputTriggers`、`ctx.slots`、`conversation.input.overlay` 和客户端模块加载器。Vythra 的 `CoworkPromptInput` 不是 DSH Web 组件，不能通过挂一个 Bundle 直接启用这些 UI 插件。建议在 Vythra 中实现自己的轻量触发层；可以对照 DSH 的纯函数策略重写，不直接依赖它的 React/插件上下文。

## 3. 目标结构

```text
CoworkPromptInput (已有)
  ├─ useComposerTriggers (新增 hook / controller)
  │    ├─ detectTrigger(draft, caret, guard)          纯函数
  │    ├─ skill source   → Redux state.skill.skills  本地即时过滤
  │    ├─ media source   → 现有 attachments + mediaMentionUtils
  │    └─ workspace source → IPC 搜索（防抖 + 取消）
  ├─ ComposerTriggerMenu (新增展示组件)
  │    └─ 光标定位、分组、键盘高亮、ARIA、空结果
  └─ handleKeyDown / handleTextareaChange (修改)
       ├─ 输入法 composing 检查
       ├─ trigger 优先裁决
       ├─ inline skill chips 与媒体删除保持原逻辑
       └─ 插入后移动光标、persist draft、关闭菜单
```

建议新增纯逻辑层，避免把检测、排序、序列化写进大组件：

- `desktop/src/shared/cowork/inputTrigger.ts`
  - `detectTrigger(draft, caret, guard)`
  - `replaceTriggerSpan(draft, span, text)`
  - `formatFileMention(relativePath, kind, { quoted })`
  - 不依赖 React/DOM/Electron。
- `desktop/src/renderer/components/cowork/ComposerTriggerMenu.tsx`
  - 只接收已准备好的 groups、active index 和回调。
- `desktop/src/renderer/components/cowork/useComposerTriggers.ts`
  - 管理检测、候选、请求竞态、选中、关闭。

## 4. 触发检测

### 4.1 词边界

触发器只在草稿开头、空白后或标点后生效。不能把 URL、邮箱里的 `/` 或 `@` 当成触发器。

- `/`：向前扫描到光标，遇到空白则结束；前一个字符是字母/数字/下划线时不触发；`http:/…` 和 `//` 不触发。
- `@`：使用 `@` 词法；`user@example.com` 不触发；`@"路径 with spaces` 支持带引号的开放 token。
- 记录 `start`、`end`、`trigger`、`query`、`quoted` 和 `position: 'leading' | 'inline'`。
- 中文和英文标点后可以触发，但紧贴中文正文的 `@` 按词边界规则不触发；用户可加空格。

建议直接参照 DSH `dsh-client-ui-input-trigger/src/core/detect.ts` 的边界规则和 URL carve-out，重写为 Vythra 的纯函数并补测试。

### 4.2 何时不检测

- `isComposing === true`（IME 组合输入期间）。组合结束后用 `compositionend` 或下一次 `change` 重新计算。
- 粘贴/程序写入之后如果不涉及内容增补，也走同一 `onChange` 路径即可。
- 关闭菜单后记录 dismissed token；同一个 span 和同一 query 不自动重开，直到 query 改变、光标离开该 token 或用户重新输入触发器。

### 4.3 插入后的行为

- 用 `replaceRange` 替换触发器区间，末尾补一个空格，然后恢复焦点并把光标放在空格后。
- 调整草稿 state 和现有 `setDraftPrompt` 持久化路径；不要只改 DOM。
- `/` 菜单选技能时，移除触发区间文本；如果 `activeSkillIds` 中还没有该技能，则加入。这样和 `＋ → 使用技能` 复用同一套 chip 渲染、移除按钮和选中技能路由；不在输入框中保留 `/semantic` 文本，避免文本手势和选中技能两条触发路径同时存在。
- 用户不经过补全菜单、直接手输 `/semantic 问题` 时仍按原方式工作：由 DSH `dsh-tool-skill` 和 Bundle 的文本手势识别，此时不会自动增加 chip。
- 选文件/目录时只插入文本 mention，不读取文件内容，不自动创建附件。

## 5. `/` 技能候选

### 5.1 数据源与过滤

直接使用 renderer 已加载的 `state.skill.skills`：

```ts
const agentScoped = filterSkillsForAgent(skills, activeAgent);
const candidates = agentScoped.filter(skill =>
  skill.enabled
  && skill.userInvocable !== false
  && skill.loadIssue === undefined
);
```

注意不能用 `modelInvocable` 作为 `/` 菜单条件。比如 `semantic` 和 `skill-creator` 的 `disable-model-invocation: true` 表示不让模型自动发现，但用户仍然可以通过 `/` 或菜单显式调用，所以必须依据 `userInvocable`。

### 5.2 展示与搜索

- 主标题：`skillService.getLocalizedSkillName(skill.id, skill.name)`。
- 副标题：`skillService.getLocalizedSkillDescription(...)`。
- 右侧别名：`/${skill.id}`；若有本地化名称，也显示为可搜索别名。
- 空 query 按 `groupSkillsForPicker` 的「最近使用 → 自建 → 内置」顺序；有 query 时按子序列模糊匹配 `id` / `name` / 本地化标题，前缀匹配优先于子串，子串优先于子序列。
- 最多显示 10 条，超出可滚动；不要一次渲染所有技能。
- 保留一个纯函数 `rankSkillCandidates(list, query)` 便于单元测试。

### 5.3 `/` 与已有 `/goal`

第一版 `/` 菜单只给技能候选，不拦截 `/goal` 输入。`/goal` 已有自己的 `goalInputActive`、提交路径和 UI；不要把 `/goal` 放进技能候选。

下一阶段若接入 DSH 命令，可新增 `command` source：先读取 DSH 命令目录，再把「命令」「技能」分组。命令选择后的动作与技能不同（弹窗、参数认领、直接执行），不能只靠文本插入。

## 6. `@` 文件与媒体候选

### 6.1 候选模型

`@` 菜单统一为一个列表，按 section 分组：

1. **附件**：已有 `computeMediaLabels(attachments)` 产生的 `@图片1` / `@视频1` / `@音频1`，仅媒体附件参与。
2. **工作区文件/目录**：来自新的异步搜索接口。

建议 CTA/选中行为由每个候选自带：

```ts
type MentionCandidate =
  | { kind: 'media'; id: string; label: string; attachment: DraftAttachment }
  | { kind: 'file' | 'folder'; id: string; relativePath: string; label: string; description?: string };
```

选择媒体时继续调用现有 `handleMentionSelect`；选择文件调用新的 `insertFileMention`。两部分不要各自维护一个重叠的 `@` 弹层。

### 6.2 文件搜索接口

当前 `artifact:listWorkspaceDirectory` 只能列一个目录，没有全工作区模糊搜索和索引。建议新增：

```ts
// desktop/src/shared/artifactPreview/blankDocument.ts（与工作区目录 API 同处定义）
export interface SearchWorkspaceFilesRequest {
  sessionId: string;
  query: string;
  limit?: number;       // 上限 20，默认 20
  signal?: AbortSignal; // 主进程不序列化 signal；取消靠 requestId/连接层
}

export type WorkspaceFileMatch = {
  relativePath: string; // 相对当前会话工作目录，统一用 '/'
  name: string;
  kind: 'file' | 'directory';
};

export interface SearchWorkspaceFilesResponse {
  success: boolean;
  sessionId: string;
  rootPath?: string;
  entries: WorkspaceFileMatch[];
  truncated?: boolean;
  error?: string;
}
```

建议通道名：`artifact:searchWorkspaceFiles`，挂到现有 `window.electron.artifact` 命名空间。不要接受渲染层传入的任意绝对 `cwd`；由主进程用现有 `getSessionCwd(sessionId)` 解析会话目录。新建会话还没有 sessionId 时，可以只用已经过 `LibraryFileAccessPolicy.capture` 校验的 `workingDirectory` 参数，不要提供通用文件系统搜索 API。

### 6.3 工作区索引实现

- 每个 `(账户, sessionId, cwd)` 一个懒加载索引；cwd 变时失效。
- 使用 `fs.promises` 有界递归遍历；默认排除 DSH 同名目录：`.git`、`node_modules`、`dist`、`build`、`out`、`coverage`、`target`、`.next`、`.nuxt`、`.turbo`、`.venv`、`__pycache__`、`.pytest_cache`、`.mypy_cache`、`.gradle`。
- 常量默认：`maxEntries = 50_000`、`maxResults = 20`，可配置但不能由渲染层随意放大。
- 不跟随目录符号链接；对结果用 `path.relative(root, candidate)` 做根目录约束，并调用 `LibraryFileAccessPolicy` 的 lease。
- 隐藏文件不默认隐藏到不可搜索；若产品希望默认过滤，作为可配置排除项明确列出，不要偷偷跳过。
- 查询含 `/` 或末尾 `/`（目录下钻）时，直接列目标目录的实时子项，不走全量索引；空/单词 query 使用有界索引模糊排序。
- 排序：精确文件名 > 前缀 > 子串 > 子序列；同分时目录可略优先，再按相对路径确定性排序。
- 索引在文件写入/工具执行后标脏；下一次查询先返回旧索引并在后台重建（stale-while-revalidate），或简化版在 `agent/turn-end`/文件操作事件时清空。不要在每次按键触发全量遍历。
- 渲染层做 100–150 ms 防抖；每次请求带递增 `requestId`，只接收最后一次响应。关闭菜单或 query 变化时丢弃旧响应。

### 6.4 mention 文本格式

- 普通相对路径：`@src/foo.ts`。
- 目录：`@src/`，末尾 `/` 表示目录，选择后保持菜单打开并允许继续下钻（参考 DSH `drill`）。
- 含空格或引号的路径：优先使用 DSH 的 quoted 形式 `@"docs/my report.docx"`；不安全的控制字符、未转义引号不格式化，退化为普通文本或不允许选中。
- 首版使用相对当前会话 cwd 的路径；DSH 的 `context:file-reference` 提示已把相对路径按工作区根解析。若要跨 cwd 切换保持稳定，可改为选择时转成绝对路径（DSH 文件候选最终使用绝对路径），但 V1 保持相对路径更易读。
- 选择后光标放到 mention 末尾；Backspace 删除整个 mention 可以作为后续增强（沿用现有媒体 mention 的删除策略）。
- 现有的文本高亮/原子 chip 不是首版硬需求；如果做，必须同时更新 `mediaMentionUtils` 的 token 扫描，避免把文件 mention 误识别为媒体。

## 7. 键盘、焦点与状态机

`CoworkPromptInput.handleKeyDown` 中，把触发菜单判断放在 `inlineContextChips` 之后、普通提交之前（确保已有 chip 的 Backspace 逻辑不被截断）：

- menu open：
  - `ArrowDown` / `ArrowUp`：阻止默认，循环移动 active item。
  - `Tab`：有高亮项时阻止默认并选中；如果以后目录支持 drill，Tab 可做 drill。
  - `Enter`：有高亮项时阻止默认并选中；没有高亮项才走原来的发送逻辑。
  - `Escape`：关闭并标记当前 token dismissed，不改写草稿。
- 菜单关闭：保持当前所有发送快捷键、换行、历史消息、inline chips 行为不变。
- 鼠标：`onMouseDown` 阻止 textarea 失焦；hover 更新高亮；click 完成 pick。
- `onBlur`/点击外部关闭；滚动时更新菜单锚点或关闭。
- composer 高度增长时菜单使用 anchor 上方定位；在窄窗口/竖屏空间不足时翻到下方。
- 输入法组合期间不处理 Enter/方向键，等 `compositionend` 后重新检测。
- 鼠标/键盘高亮只存在一个 active index；candidate 到达前不显示高亮，避免异步结果抢先。

状态形状建议：

```ts
type TriggerMenuState =
  | { open: false }
  | {
      open: true;
      trigger: '/' | '@';
      query: string;
      span: { start: number; end: number };
      groups: readonly CandidateGroup[];
      active: { group: string; index: number } | null;
      loading: boolean;
      requestId: number;
    };
```

关闭菜单后保留 `dismissedToken = { trigger, start, query }`，只有 token 或 query 改变才清除。

## 8. 安全、性能与兼容

- 文件搜索只暴露当前认证用户可见会话的 cwd；不实现任意目录浏览。
- 不返回文件内容，不读取文档二进制；只返回路径和 basename。
- 文件候选名称可能含控制字符：渲染前清理；构造 mention 时验证。
- 日志和 analytics 不记录完整路径、搜索词或文件内容；最多记录打开/选择事件和数量。
- 技能候选来自已加载 Redux，输入延迟应为本地筛选级；文件搜索仅在 `@` 时触发，防抖并取消旧请求。
- `/` 菜单不改变技能启用态、不调用 `toggleActiveSkill`、不添加 chip；`@` 菜单不改变附件数组。
- Vythra 的 DSH host 已合并 DSH file-reference prompt 时，`@path` 对模型就是明确文件引用；如果部署环境未加载 `dsh-file-reference-local`，需要显式确认该 host 包仍启用。
- 所有新增字符串走 i18n，中英文都要有；`placeholder` 至少包含搜索提示。

## 9. 文件改动清单

| 文件 | 改动 |
|---|---|
| `desktop/src/shared/cowork/inputTrigger.ts`（新增） | 触发检测、区间替换、mention 格式化 |
| `desktop/src/renderer/components/cowork/ComposerTriggerMenu.tsx`（新增） | 弹层 UI、键盘导航、ARIA |
| `desktop/src/renderer/components/cowork/useComposerTriggers.ts`（新增） | 候选源调度、请求防抖/竞态、关闭状态 |
| `desktop/src/renderer/components/cowork/CoworkPromptInput.tsx` | `onChange`/`onKeyDown`/定位/插入/IME 接入；与媒体 mention 合并 |
| `desktop/src/renderer/services/skillPickerOrder.ts` | 抽出可复用的候选过滤/排序 helper（如 `rankSkillCandidates`） |
| `desktop/src/shared/artifactPreview/blankDocument.ts` | 新增 IPC 请求/响应/候选类型与通道常量 |
| `desktop/src/main/ipcHandlers/artifactWorkspace/searchFiles.ts`（新增） | 有界工作区索引、查询、失效与权限校验 |
| `desktop/src/main/ipcHandlers/artifactWorkspace/handlers.ts`、`index.ts` | 注册 `artifact:searchWorkspaceFiles` |
| `desktop/src/main/preload.ts`、`desktop/src/renderer/types/electron.d.ts` | 暴露 `window.electron.artifact.searchWorkspaceFiles` |
| `desktop/src/renderer/services/artifactWorkspace.ts` | renderer 调用包装 |
| `desktop/src/renderer/services/i18n.ts` | 新增菜单标题、空态、搜索 placeholder 等文案 |
| `desktop/src/shared/cowork/inputTrigger.test.ts`（新增） | 纯函数单测 |
| `desktop/src/renderer/components/cowork/CoworkPromptInput.trigger.test.tsx`（新增） | 触发/键盘/插入交互测试 |
| `desktop/src/main/ipcHandlers/artifactWorkspace/searchFiles.test.ts`（新增） | 主进程文件搜索边界与安全测试 |

## 10. 实施阶段

### 阶段 1：`/` 技能补全（先落地）

1. 新增 `inputTrigger.ts`，从 DSH 的检测规则重写 `/` 检测并写单测。
2. 新增 `ComposerTriggerMenu`，只支持 `/` 的 skills 分组；空 query 显示按现有 picker 分组的候选。
3. 在 `CoworkPromptInput` 接入 `onChange` / 光标 / 键盘 / 插入；不接网络，不改主进程。
4. 验证 `/sem` 能显示「语义查询」，Enter 后移除触发文本并出现「语义查询」chip，发送后能触发选中技能；直接手输 `/semantic 问题` 也不受影响。

完成标准：普通消息没有菜单、不会改变技能 chip；IME、Esc、鼠标、上下键正常；现有媒体 mention 不回归。

### 阶段 2：`@` 文件搜索后端与菜单

1. 定义 shared IPC 类型并加 `artifact:searchWorkspaceFiles`，复用 `getSessionCwd`、`LibraryFileAccessPolicy`。
2. 实现有界索引、排除目录、排序、目录实时列举、失效和结果截断。
3. 加防抖/取消；实现 `useComposerTriggers` 的 workspace source 与 requestId 竞态保护。
4. 将媒体 mention 和文件 mention 合并到同一个 `@` 菜单，或至少保证媒体优先、文件可切换且绝不双弹层。
5. 实现文件/目录/带空格路径的 mention 插入与下钻。

完成标准：输入 `@` 无媒体附件也能看到文件候选；选文件只插入路径；目录可下钻；不存在、越界、符号链接、超限路径均不会出候选；快速连续输入不闪旧结果。

### 阶段 3：体验完善

- 匹配字符高亮、分组标题、空结果提示、键盘帮助。
- 选择文件 mention 的整 token Backspace、可选的引用 chip 显示、最近使用。
- 若要补齐 DSH 的 `/` 命令组，再新增 `command` source；不要混入第一版技能候选。
- 埋点：`trigger_open`、`pick`、`cancel`、`query_length`，不记录实际路径和搜索词。

## 11. 测试与验收

### 纯函数测试

- `/`：开头、空格后、中文标点后、URL、`//`、词内 `/` 不触发。
- `@`：开头、空格后、中文标点后、邮箱不触发、`@"带空格路径` 带引号状态、`@dir/` 下钻。
- 插入区间替换、光标位置、带空格路径的 quoted 格式。
- 技能模糊排序和上限；文件排序和上限。

### Renderer 交互测试

- 输入 `/sem` → 显示「语义查询」→ ArrowDown/Enter 移除触发文本并把技能加入 `activeSkillIds` → 出现与 `＋` 菜单相同的技能 chip。
- 输入 `@` → 首次请求、防抖、后发请求覆盖先发响应、取消。
- 选中媒体仍走 `handleMentionSelect`；选中文件插入 `@relative/path`。
- Esc 关闭不重开；继续输入 query 重开；菜单打开时 Enter 不会误发送。
- 中文 IME composition 中不弹、Enter 不选中。
- 无候选时不抢占 Enter/发送快捷键。

### 主进程测试

- 仅在 session cwd 下返回；`../`、绝对路径越界、符号链接目录不出结果。
- 默认排除目录、`maxEntries` / `maxResults`、截断标志。
- cwd 改变后索引失效；写入文件后目录查询能实时反映。
- 权限 lease 调用和拒绝路径不泄露错误详情到候选。

### 端到端/回归

- `/semantic ...` 发送后，DSH 注入 `semantic` 技能说明；Bundle 1.4.0 的显式守卫/上下文正常。
- `@` 选中带空格文件名后，用户消息包含 DSH 标准 `@` mention，下一请求的系统上下文仍包含 `context:file-reference`。
- 现有 Enter 发送、Shift+Enter 换行、历史消息上下键、`@图片1` 删除、inline skill chips 全部回归通过。
- `npm run typecheck`、相关 vitest、新增单测通过。

## 12. 关键取舍

1. **不用挂 DSH Web client 插件的方式**：那需要把 Vythra 输入框迁移到 DSH 的 `ui-conversation`/slot 体系，风险远高于新增本地触发层。
2. **`/` 选择统一走 selected-skill 状态**：选中后移除触发文本并写入 `activeSkillIds`，复用 `＋` 菜单的 chip 和技能路由；手输 `/技能名` 仍保留 DSH 的文本手势路径，两条路径不同时触发。
3. **`@` 独立做文件索引**：不能靠现有 `listWorkspaceDirectory` 每个按键递归，也不能让渲染层传任意 cwd。索引只返回路径，不返回正文。
4. **先 `/` 后 `@`**：`/` 无后端、见效快、能直接解决 `/semantic` 的可发现性；`@` 的主要复杂度在主进程索引和权限边界，单独验收。

## 13. 实施状态（已落地）

首版两部分已按本方案接入：

- 触发、区间替换和 mention 格式化：`desktop/src/shared/cowork/inputTrigger.ts`
- 统一菜单 hook 与 UI：
  - `desktop/src/renderer/components/cowork/useComposerTriggerMenu.ts`
  - `desktop/src/renderer/components/cowork/ComposerTriggerMenu.tsx`
  - `desktop/src/renderer/components/cowork/composerTriggerCandidates.ts`
- `CoworkPromptInput` 已替换旧媒体专用弹层，统一支持 `/` 技能、`@` 媒体和 `@` 工作区文件；保留旧式中文无空格 `@图片1` 的媒体补全回退。
- 后续统一：从 `/` 菜单选择技能时不再插入 `/semantic ` 文本，而是移除触发区间并写入 `activeSkillIds`，因此会渲染与 `＋ → 使用技能` 相同的技能 chip；直接手输 `/semantic 问题` 仍然有效。
- 主进程搜索：`desktop/src/main/ipcHandlers/artifactWorkspace/searchFiles.ts`
- IPC：`artifact:searchWorkspaceFiles`，请求/响应定义在 `desktop/src/shared/artifactPreview/blankDocument.ts`
- 权限与会话 cwd：沿用 `registerArtifactWorkspaceHandlers` 的 `getSessionCwd` 与 `LibraryFileAccessPolicy`

实现细节与方案的两处收敛：

1. 首版文件索引缓存 TTL 为 1.5 秒；过期后下一次查询会在返回前重建（有界、去重构建），目录路径查询始终实时读取。暂未接文件系统 watcher 或工具执行后的显式失效。
2. `@` 选文件会补一个尾随空格，目录按 `Tab` 时保持下钻文本并继续查询；按 `Enter` 或鼠标点击目录则插入完整目录 mention。
3. 技能候选在菜单中最多展示 10 条，过滤仍使用现有 `filterSkillsForAgent` 与 `userInvocable` 规则，未接入 `/goal` 或 DSH 命令面板。
4. 新菜单使用媒体类型图标，未迁移旧 `MediaMentionPicker.tsx` 的缩略图预览；该旧组件不再被输入框引用。

测试文件：

- `desktop/src/shared/cowork/inputTrigger.test.ts`
- `desktop/src/renderer/components/cowork/composerTriggerCandidates.test.ts`
- `desktop/src/renderer/components/cowork/composerTriggerMenu.test.ts`（happy-dom）
- `desktop/src/main/ipcHandlers/artifactWorkspace/searchFiles.test.ts`
- `desktop/src/main/ipcHandlers/artifactWorkspace/handlersSearchFiles.test.ts`
