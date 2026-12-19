# Vythra 会话面板

在本地会话的「对话」视图中，点击右上方的列表图标显示或隐藏面板。宽屏会记住停靠偏好，窄屏可按 Esc 关闭浮层。只要子 Agent、后台任务或扩展活动仍有进行中的工作，按钮就有沿边框循环移动的光晕，面板展开时也照常运行（此时只收起活动岛内容、保持列表图标）；面板隐藏时，列表图标变成「活动岛」，按面板分栏顺序显示各活动来源的图标、标题（仅有一个来源在运行时）和数量。按钮宽度、分区显隐使用 400ms 过渡，数量变化会播放放大回弹；系统启用减少动态效果时改为静态。打开文件或子 Agent 详情时，预览区域优先使用右侧空间。

- 点击标题折叠分区。环境固定在最上方。其他分区可拖动手柄或聚焦手柄后按上下方向键调整顺序。顺序保存在当前设备。
- 工作目录依次取 DSH 的 workingDirectory、会话目录、所属 Agent 的工作目录。文件列表和 Git 审阅使用已授权的会话目录。实际路径不同时，为避免打开错误目录，仅保留复制路径和系统打开。
- Git 行与变更审阅共用统计逻辑，逐个统计未跟踪文件，重命名只计一次。星号表示部分文件未计入行数。点击进入变更审阅。没有 Git 或不在仓库中时不显示该行。面板隐藏时暂停环境轮询和 Git 检查，重新打开时立即刷新。
- 业务数据只在已选择模型时出现。打开面板只请求本地 list，显示保存时的执行源配置状态。点击最近一次查询结果才请求 result，沿用宿主的授权复核。发起新查询仍需用户输入 /semantic 或选择「语义查询」。
- 点击子 Agent 打开已有的预览标签。启用团队模式且 agentTeam 有可见任务时显示共享任务。点击任务查看负责人和描述。后台任务展开后才订阅日志，停止需要在 3.5 秒内再次确认。运行中的状态图标与 DSH 的 ongoing loader 对齐：底环、1.5s 旋转弧线和两端呼吸动画，并用共享时钟对齐相位；完成、失败、取消分别使用与 DSH 相同的圆形状态图标。

## 扩展渲染层

在 desktop/src/renderer/components/cowork/sessionPanelRegistry.ts 注册环境行或独立分区。注册函数运行在渲染进程，只接收会话标识、Agent 标识和目录。主进程 Cordis 插件应通过受权限约束的 IPC 提供所需数据，不能直接传递 React 组件或凭据。

```tsx
const dispose = registerSessionPanelEntry(({ sessionId }) => {
  const state = store.get(sessionId);
  if (!state) return null;
  return {
    id: 'example.build',
    slot: 'section',
    order: 350,
    title: '构建',
    count: state.total,
    running: state.running,
    islandIcon: <MyActivityIcon />, // optional, 16px
    showOnIsland: true, // optional, defaults to true
    uncounted: false, // optional, hide the island count while running
    body: <BuildList sessionId={sessionId} />,
  };
});
const unsubscribe = store.subscribe(invalidateSessionPanel);
// 卸载时执行 unsubscribe() 和 dispose()。
```

使用 slot 为 environment 可以在工作目录下增加一行。回调应保持纯函数，避免在渲染期间发起请求。内置分区标识保留，重复标识只展示第一项。扩展按会话隔离数据，当前会话无数据时返回 null。
