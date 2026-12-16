![Vythra — Beyond Thought · 超越思维之界](docs/readme/beyond.svg)

<p align="center"><strong>VYTHRA 致力于探索自主智能的无限可能，构建连接思想与行动的智能基础设施，<br>
让智能突破工具的边界，成为人类认知、创造与行动能力的延伸</strong></p>
<p align="center">
  <a href="#tour">走进工作台</a> ·
  <a href="#vision">Vythra 的未来</a> ·
  <a href="#start">快速开始</a> ·
  <a href="#development">开发指南</a> ·
  <a href="https://github.com/xhthy00/Vythra/issues">参与讨论</a>
</p>

![深色模式下的 Vythra 工作台，包含数据分析、深度调研、创建网站与图像创作入口](docs/readme/alternate-theme.png)

## Beyond Thought

“新品卖得怎么样？”

想清楚这个问题，要翻两周的订单，核对退货，看看哪些渠道发生了变化。到了周五，还得把结论讲给团队听。

**我们希望，提出问题的地方，也是完成工作的地方。** 在 Vythra 里，你可以从一句话开始，带上自己的文件，选好模型和工具。沿着同一段对话，你能把最初的疑问变成一张可复算的表、一份可修改的报告，再把这套方法留给下周。

<a id="tour"></a>

## 走进工作台

### 01　从一个问题开始

打开「数据分析」，从电商复盘、表格对账、单据转 Excel 等场景中选择起点，或者直接写下你关心的问题。

![Vythra 数据分析场景库与新品复盘示例指令](docs/readme/analysis.png)

> 对比两周的销售明细，找出销量变化最大的三款产品，做成一页周报。

把两周的明细放进工作目录，再补充一句「按商品编号合并，扣除退货，保留计算公式」。下次有人追问某个数字，你就能回到表格里核对。

### 02　同一份资料，做出不同的作品

| 你接下来想做什么 | 可以这样告诉 Vythra |
| --- | --- |
| **查证** · 网页调研与 PDF 阅读 | 找到同期发布的竞品公告，按日期排列，附上原文链接。把已知事实和推测分开。 |
| **分析** · Excel 工作簿 | 按渠道拆解销量变化，用柱状图标出贡献最大的渠道，另建一页列出数据缺口。 |
| **写作** · Word 报告 | 把发现写成一页复盘，开头只放最重要的结论，末尾列出下周要验证的三个问题。 |
| **演示** · PowerPoint 幻灯片 | 为周会准备三页演示，依次讲发生了什么、证据在哪里、接下来做什么。 |

在「我的文件」中打开生成的可预览文件。想调整图表、改写摘要或换个汇报角度，回到原会话继续就好。

### 03　把一次好用的方法留给下一次

<table>
<tr>
<td width="50%" valign="top">
<a href="docs/readme/model-list.png"><img src="docs/readme/model-list.png" alt="在工作台切换已配置的模型"></a>
<br><strong>选择自己的模型</strong>
<p>在「自定义模型」中添加服务商和接口地址，回到工作台就能从已启用的模型中选择。</p>
</td>
<td width="50%" valign="top">
<a href="docs/readme/tasks.png"><img src="docs/readme/tasks.png" alt="定时任务中的科技早报、会议准备和周报草稿等模板"></a>
<br><strong>给工作安排时间</strong>
<p>从「周报草稿」模板开始，设置每周五 17:30 汇总本周进展。也可以为早报、会前准备和项目巡检制定计划。</p>
</td>
</tr>
</table>

**把经验写成技能。** 将退货怎么算、哪些数据必须核对、汇报用什么格式写进自定义技能。通过 MCP 接入更多工具，或按需启用飞书、钉钉、企业微信和 GitHub 连接器。外部服务需要相应账号、配置和授权。

<a id="vision"></a>

## Vythra 的未来

我们想让桌面成为一个能陪你做完长期项目的工作空间。想象一下，三个月后你再次打开「新品首周复盘」，问一句「当时的判断，后来验证了吗？」

我们希望未来的 Vythra 能做到三件事。

- **记得为什么。** 找回当时的判断、原始证据和未解决的问题。哪些内容值得长期记住，由你决定。
- **看见变化。** 将后续数据与最初的假设逐条对照，指出哪些结论依然成立，哪些需要重写。
- **让每一步都能回看。** 在你确认修改前，展示改动依据、涉及的文件和预期影响，并让你能回到之前的版本。

这就是我们对 **Beyond Thought** 的理解。一个想法的生命，可以从你关闭对话窗口的那一刻继续。

*以上是产品愿景。欢迎[告诉我们你希望 Vythra 长期跟进的一件事](https://github.com/xhthy00/Vythra/issues/new)。*

<a id="start"></a>

## 快速开始

以下步骤适用于已验证的 **Windows x64** 开发环境。请准备 Git、Node.js 24.15 至 24.x 和 npm 11.17 至 11.x。首次安装需要联网下载 Electron、DSH 运行时和 Windows 便携版 Git。

```powershell
git clone https://github.com/xhthy00/Vythra.git
cd Vythra
npm ci
npm run setup
npm run dev
```

首次启动会自动打开「自定义模型」。选择服务商，按需填写 API Key 和接口地址，确认模型列表并启用服务商。关闭设置即可进入工作台。

> [!TIP]
> 手边没有示例文件？试着输入「为一次 30 分钟的项目启动会写一份 Word 议程，列出每个环节的时长、主持人和预期决定。主持人姓名留空。」生成后再补上团队成员的名字。

### 数据与隐私

默认使用本地模式，Windows 应用数据保存在 `%APPDATA%\Vythra Desktop`。模型请求会发往你配置的服务商，可能包含任务用到的文件内容。处理敏感资料前，请确认所选服务的数据使用规则。云同步等在线功能还需要可用的服务和授权。

<a id="development"></a>

## 开发指南

<details>
<summary>GitHub Actions 检查与打包</summary>

[Desktop CI](.github/workflows/ci.yml) 在提交 PR 或推送到 `main`、`develop` 时运行，在 Windows 上构建桌面端、编译 Electron、准备内置技能并运行单元测试。

需要测试安装包时，在 GitHub 的 **Actions → Build Platforms → Run workflow** 选择分支和平台。默认构建 Windows x64，也可以选 macOS ARM64、macOS x64 或 `all`。完成后在该次运行的 **Artifacts** 下载，保留 7 天。手动构建不会创建 Release。

准备发布时，先确认目标提交已通过 CI。推送与 [桌面版本](desktop/package.json) 完全一致的 `v<version>` 标签后，[打包流程](.github/workflows/build-platforms.yml) 会构建全部三个安装包。全部成功后才会创建包含安装包和 `SHA256SUMS.txt` 的 Release 草稿。带预发布后缀的版本会标记为预发布。请在正式发布前检查草稿并试装，当前流程未配置代码签名或 Apple 公证。

</details>

<details>
<summary>构建、测试与安装排错</summary>

在仓库根目录运行以下命令。桌面端使用独立的 [依赖锁文件](desktop/package-lock.json)，`npm run setup` 会安装桌面依赖并准备运行时。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动桌面开发环境 |
| `npm run build` | 构建主进程、预加载脚本、渲染界面和文档预览 |
| `npm start` | 启动已构建的应用 |
| `npm run typecheck` | 检查渲染端和 Electron 代码类型 |
| `npm test` | 运行桌面端单元测试 |
| `npm run test:desktop` | 用临时配置启动已构建的应用，检查工作台和功能页 |
| `npm run dsh:check` | 检查 DSH 运行时 |
| `npm run test:dsh` | 测试运行时宿主、隔离、插件和系统目录选择器 |

如果 Windows 便携版 Git 下载中断，可以单独重试。

```powershell
npm --prefix desktop run setup:mingit -- --required
```

</details>

[桌面端源码](desktop/) · [内置技能](desktop/SKILLs/) · [桌面端 MIT 许可](desktop/LICENSE) · [反馈问题](https://github.com/xhthy00/Vythra/issues)
