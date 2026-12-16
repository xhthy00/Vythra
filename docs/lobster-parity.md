> 2026-12-15 更新。默认入口已切换至 desktop/ 下的 Vythra Desktop，详见[当前实现与验证范围](desktop-parity.md)。下文保留为 Classic 阶段记录。

# Vythra 与 LobsterAI 桌面端对照

参考本地 LobsterAI 提交 `129c2f0e8` 的 [工作台截图](../../LobsterAI/docs/res/screenshots/hero-zh.png) 和下列源码。范围为 Vythra 已完成的 P0–P3。保留 Vythra 品牌、CSS Modules、Zustand 与桌面权限边界。对照依据为源码与官方仓库截图，未运行 LobsterAI 客户端。

| 参考入口 | 原有差距 | 本轮实现 | 仍有差异 |
|---|---|---|---|
| [侧栏](../../LobsterAI/src/renderer/components/Sidebar.tsx)、[会话行](../../LobsterAI/src/renderer/components/cowork/CoworkSessionItem.tsx) | 只能按首条消息查找，缺少整理入口 | 标题、正文、路径搜索，置顶、时间排序、重命名、回收恢复、Markdown 导出 | 按当前助手检索，未提供跨助手全局搜索或彻底抹除历史 |
| [输入区](../../LobsterAI/src/renderer/components/cowork/CoworkPromptInput.tsx) | 模型需进设置切换，正式首页没有模板 | 新会话模型选择、服务预设、工作区清除、技能入口、三种可编辑任务模板 | 旧会话保持原模型绑定，未提供语音、附件或推理档位切换 |
| [会话详情](../../LobsterAI/src/renderer/components/cowork/CoworkSessionDetail.tsx) | 缺少回复操作与产物索引 | 重新编辑到草稿、复制回复、成功调用统计、写入版本列表、展开预览、表格和静态 HTML | “我的文件”按工具记录索引，不扫描磁盘。无可执行网页、Office 或多标签编辑 |
| [智能体创建](../../LobsterAI/src/renderer/components/agent/AgentCreateModal.tsx) | 只有名称，沿用全局模型 | 五种图标，独立默认模型，可在创建或配置时调整 | 记忆由用户维护，项目仍须用系统选择器授权。智能体委派属 P4 |
| [技能与连接器](../../LobsterAI/src/renderer/components/skillsAndConnectors/SkillsAndConnectorsView.tsx) | 功能隐藏，启用后全量注入 | 侧栏入口、按状态和关键词过滤、单轮限定技能 | 仅导入技能文本，不运行附带脚本，未接远程市场 |
| [工具选择器](../../LobsterAI/src/renderer/components/mcp/McpToolPicker.tsx) | 只能逐项启停 | 名称与描述检索、参数定义、匹配结果批量启停、预算超限回滚 | 仅 Streamable HTTP，可选 Bearer，暂不支持 stdio 和 OAuth |

## 数据与验收

首次打开时 SQLite v4 增加会话标题、置顶、回收标志和智能体模型、图标。保留原生会话映射。升级前关闭旧版本并备份 userData，旧构建无法直接读取新版数据库。

- [桌面测试](../tests/desktop.mjs) 验证明暗主题、审批、停止和刷新。
- [DSH 测试](../tests/dsh.mjs) 验证模型配置、流式回复、重启续聊、取消和工具范围。
- [文件与会话测试](../tests/p2.mjs) 验证拒绝、断线、写入、产物回看、搜索、重命名、导出、置顶、回收恢复和静态预览。
- [扩展测试](../tests/p3.mjs) 验证助手图标与默认模型、单轮技能、项目隔离、MCP 搜索批量授权、撤销和离线降级。

测试使用独立临时用户目录、真实 Electron 与 DSH、环回模型和 MCP 测试服务。没有调用付费模型，也没有对现有用户数据库执行手工修改。
