# Windows App Cast

Vythra 在 Windows x64 下使用 DeepSeek Harness 0.3.0-rc.4 的应用投屏。开启电脑操作后，DSH 为当前会话中有窗口目标的操作创建预览。关闭预览会在本次插件生命周期内忽略同一会话的同一窗口。切换会话、页面隐藏和关闭电脑操作都会停止观看。

## 首次构建

在 Windows x64 交互式桌面安装官方 DeepSeek Harness rc.4 后，在 desktop 目录执行以下命令。自定义安装位置时将环境变量设为实际的 resources 目录。

```powershell
$env:DSH_DESKTOP_RESOURCES = 'D:\software\dsh\resources'
npm run dsh:runtime:host
npm run electron:dev
```

native.cjs 校验采集助手、帧接收器和两个共享纹理模块的 SHA-256。已验证的文件缓存于 vendor/dsh-runtime/app-cast-rc4-cache，随 Windows Runtime 打包，最终用户无需安装 DSH Desktop。更新 DSH 时需复核二进制来源、帧转发协议及渲染接口。完整构建 Runtime 的其他前置条件仍适用，包括 CUA 动画组件使用的 .NET SDK。

## 实现与验证

- upstream 目录来自 [DSH rc.4](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.3.0-rc.4/apps)，保留 MIT 许可证。host.ts 源自 desktop-host/src/shared-texture.ts，shared-texture 源自 desktop/src/shared-texture，ipc.ts 仅保留三条共享纹理消息名。
- build.cjs 从当前 Runtime 加载官方 FloatLayer、CastFloats、Pointer、FrameRx 及窗口采集客户端。兼容层适配 React 18 的卸载行为、主题及图标。Electron 43 下直接绘制借用的 VideoFrame，避免视频轨道持有共享纹理。画面不经过 JSON，也不向页面提供原生句柄。
- npm run dsh:cast:test 启动独立的 Electron 测试窗口。测试只在临时宿主插件副本中模拟模型选中窗口，使用真实的采集、GPU 通道、指针动画与浮层。设置 CAST_PRODUCTION=1 可改用 Vite 生成的 preload.js，需先执行生产构建。
- npm run dsh:e2e 检查常规宿主和配置隔离。运行两个套件时应串行执行，以免原生组件生成日志影响文件计数。
