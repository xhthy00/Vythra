<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="desktop/public/pc-compact-on-dark.svg">
    <img src="desktop/public/pc-compact-on-light.svg" width="340" alt="Vythra">
  </picture>
</h1>

<p align="center"><strong>桌面 AI 工作台，从一堆资料到一份能交付的成果</strong></p>
<p align="center">用你选择的模型，查资料、分析表格、写报告、做演示，把重复的工作交给定时任务。</p>
<p align="center">
  <a href="#scenarios">使用场景</a> ·
  <a href="#workflow">试做一份周报</a> ·
  <a href="#start">快速开始</a> ·
  <a href="#development">开发指南</a>
</p>

<a id="scenarios"></a>

## 你想完成什么？

| 手头有什么 | 交给 Vythra 的任务 | 你可以拿到 |
| --- | --- | --- |
| 几个候选产品的官网链接 | 搜索公开资料，核对价格、功能限制和更新日期 | 附来源链接的选型对比表 |
| 多份报价单 PDF | 逐项提取单价、数量和交付时间，标出缺项 | 方便筛选和复算的 Excel 表格 |
| 两周的销售明细 | 按渠道计算环比，找出变化最大的产品 | 带图表和异常说明的分析报告 |
| 一份长报告 | 提炼核心结论，为每页挑选一条支撑数据 | 可继续编辑的 PowerPoint 演示文稿 |
| 零散的会议记录 | 区分已定事项和待确认问题，整理负责人和截止日期 | Word 会议纪要和跟进邮件草稿 |

<a id="workflow"></a>

## 试做一份周报

在工作台添加本周和上周的销售表，发出第一条指令。把下面的字段名换成表格中的实际列名即可。

> 按渠道汇总两周的销售额，列出本周、上周、差额和环比。上周为零时标为“新增”，两周都为零时标为“无销售”。先把汇总结果和原表总额核对一遍，有差异就停下来告诉我。

**核对数字后，在同一个会话里继续。**

> 把结果做成一页 Word 周报。开头写总销售额和变化最大的三个渠道，再放一张分组柱状图。把需要进一步调查的问题列在末尾，不要猜测变化原因。

**下周还要做？** 把两周的表格放到固定工作目录，在「定时任务」里设置每周一生成周报。写明按文件日期选取最近两期，缺少数据时只列出缺失文件，避免沿用过期数字。

## 让工作台适应你的工作方式

- **自己选模型**　通过「自定义模型」配置服务商、接口地址和模型列表，沿用已有的 API 服务。
- **把常用做法存成技能**　在「套件与技能」中管理技能，把团队的报告模板、术语和检查步骤写进自定义技能，减少重复说明。
- **连接团队工具**　通过 MCP 扩展工具，或按需启用飞书、钉钉、企业微信和 GitHub 连接器。邮件可配置 IMAP / SMTP。外部服务需要相应账号、权限和配置。
- **回到上次的工作**　在文件库查找资料，打开历史会话，接着修改报告或准备下一次汇报。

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

<details>
<summary>使用 Classic 版本</summary>

关闭占用 5175 端口的桌面开发服务后，执行 `npm run classic:dev`。Classic 的数据保存在 `%APPDATA%\Vythra`，历史任务、模型和密钥不会自动导入桌面端。请分别使用两个版本的数据库。详见 [Classic 使用说明](README-classic.md)。

</details>

[桌面端源码](desktop/) · [内置技能](desktop/SKILLs/) · [桌面端 MIT 许可](desktop/LICENSE) · [反馈问题](https://github.com/xhthy00/Vythra/issues)
