# Vythra Desktop

默认桌面端位于 [desktop](desktop/)，采用 LobsterAI 2026.12.11 的 Electron、React 18、Redux Toolkit、Tailwind CSS、SQLite 和 DSH 实现。根目录的 src、packages/client 和旧版数据库仍供 [Classic](README-classic.md) 使用。

## 本机启动

已准备好依赖时，在仓库根目录执行 `npm run dev`。已有生产构建也可以直接执行 `npm start`。首次启动自动打开“自定义模型”。选择服务商，按需填写 API Key 和接口地址，确认模型列表并启用服务商。关闭设置后即可使用工作台。没有可用模型时，关闭设置会回到配置引导页。已有配置会在下次启动时加载。

新检出使用 Node.js 24.15 至 24.x、npm 11.17 至 11.x。首次安装需要联网下载 Electron、DSH 和 Windows 便携 Git。开发命令均使用 npm，DSH 内部的插件管理器由运行时准备脚本提供。

```powershell
npm ci
npm run setup
npm run dev
```

桌面包使用独立的 desktop/package-lock.json。Windows 下若 Git 下载中断，可用 `npm --prefix desktop run setup:mingit -- --required` 单独重试。可设置 LOBSTERAI_PORTABLE_GIT_ARCHIVE 指向官方 PortableGit-2.47.1-64-bit.7z.exe 离线包。

## 构建与检查

| 根目录命令 | 用途 |
| --- | --- |
| npm run build | 构建主进程、预加载、渲染界面及文档预览 |
| npm start | 启动已构建的桌面端 |
| npm run typecheck | 检查渲染端与 Electron 代码 |
| npm run dsh:check | 检查 DSH 运行时 |
| npm run test:dsh | 验证真实 DSH 宿主、隔离、插件和系统目录选择器 |
| npm run test:desktop | 构建后以临时配置启动桌面端，检查工作台和功能页 |
| npm test | 桌面端 Vitest 测试 |
| npm run parity:check | 比对相邻的 LobsterAI 源码，也可在 -- 后传入仓库路径 |
| npm run classic:dev | 启动旧版，需先关闭占用 5175 端口的桌面开发服务 |

## 数据与来源

Windows 默认数据目录为 `%APPDATA%\Vythra Desktop`。旧版 `%APPDATA%\Vythra` 中的历史任务、模型和密钥不会自动导入。不要混用两个版本的数据库。默认使用本地模式，模型请求会发送给所配置的服务商。云端服务需要相应账户和服务配置。

[当前功能、差异与验证记录](docs/desktop-parity.md) · [上游 MIT 许可](desktop/LICENSE) · [Classic 使用说明](README-classic.md)
