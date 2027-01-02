# Changelog

## [0.13.1] - 2027-01-03

[Panel source](https://github.com/cfqlilei/orca-git-graph-plugin/commit/748b3b67e07f4f93e5cf950dc1b1ac31641e1793)

### Changed

- Group worktrees by project and limit repository choices to the selected worktree.
- Shorten toolbar labels while keeping full names available on hover and in search.
- Align grouped picker rows with virtual scrolling and use theme-aware badges for default projects, main worktrees and root repositories.

## [0.13.0] - 2027-01-02

[Panel source](https://github.com/cfqlilei/orca-git-graph-plugin/commit/5f48b01a2197a46c67ff925e7057f64bca561191)

### Added

- Switch Bot projects from the two-row toolbar and search worktrees and nested repositories within the selected project.
- Remember the selected worktree per project and keep manual selections when refreshing.

### Changed

- Grow the commit message box with explicit line breaks and use a narrower commit button.
- Align branch labels with graph nodes across lanes and keep work-in-progress connectors dashed.

## [0.12.0] - 2026-12-31

[Panel source](https://github.com/cfqlilei/orca-git-graph-plugin/commit/baf34e81194858503ace0a03b0e593a47b12447f)

### Added

- Select a worktree from the project bound to a Bot and remember the selection per Bot on hosts with `workspace.botTargets`.
- Preview the selected Bot worktree's file changes inside Git Graph without moving focus to the editor.
- Fetch the selected nested repository on hosts with `git.fetchRepository`. Older hosts retain root-only fetch and the standard workspace view.
- Show a delayed progress indicator for fetch and refresh.

## [0.11.1] - 2026-12-28

[Panel source](https://github.com/cfqlilei/orca-git-graph-plugin/commit/e31c6dfe66110022311513144694671ae6f89908)

### Changed

- Drag Message, Author, Date, SHA and Changes to reorder them. Right-click a header to toggle any of these columns except Message.
- Restore column order, visibility and widths when reopening Git Graph.
- Keep columns visible when resizing Message or narrowing the sidebar. Hover over the list to reveal the horizontal scrollbar when needed.

### Compatibility

The installation minimum is now Orca 1.4.387. The graph requires host API 1.19 and the Git and editor methods in the [custom Orca build](https://github.com/cfqlilei/orca/releases/tag/v1.4.422-cfq.5).
Install with `orca plugin install https://github.com/cfqlilei/orca-git-graph-plugin.git#v0.11.1`.

## [0.11.0] - 2026-12-28

### Compatibility

Requires the [custom Orca fork](https://github.com/cfqlilei/orca) with host API 1.19.
Official Orca 1.4.324 cannot load the graph. Tested on [1.4.422-cfq.4 (source)](https://github.com/cfqlilei/orca/tree/b62ff546d57b57c4ae0f33452ce8793650410e2e).
The [host releases page](https://github.com/cfqlilei/orca/releases) has no binary for this build at publication.
Install the plugin on a compatible host with `orca plugin install https://github.com/cfqlilei/orca-git-graph-plugin.git#v0.11.0`.

### Changed

- Place Fetch and Refresh next to the repository picker, with the branch picker and search on the second row. Both pickers now share the same width.
- Load repositories and branches in pages as you scroll.
- Show the plugin version and build information in the footer.

## [0.10.1] - 2026-12-27

### Changed

- Clarify in the README and marketplace description that the graph requires a custom Orca build. Official Orca 1.4.324 lacks the required Git history and editor diff APIs.
- Link the four upstream proposals and distinguish the installation minimum from runtime requirements.

## [0.10.0] - 2026-12-27

### Added

- Show the current branch with a copy button and the selected commit's short SHA in the commit history header.
- Copy branch names from expanded refs and switch branches from the badge menu with workspace checks and confirmation.

### Fixed

- Read the focused workspace path from the host for the footer and copy action when host API 1.18 is available.

## [0.9.0] - 2026-12-14

### 新增

- 全分支图谱支持选择主线并跨页定位，统一变更列表列宽
- 对齐 Orca 图形列调宽规则，移除面板独立横向滚动条
- 对齐 Orca 原生 Git 图谱视觉，精简顶部筛选区
- 统一右侧面板视觉，分支图与工作区增删统计

### 修复

- 避免节点滚出视窗后出现反向连线，验证历史行统计
- 优化图谱线宽、节点与文件变更统计展示

## [0.8.0] - 2026-12-13

### 新增

- 优化变更区按钮布局与尺寸
- 仓库和分支选择框的下拉箭头固定在右侧
- 面板左右留白缩至 4px
- Git Graph 面板复用 Orca 深浅主题并统一交互配色
- 顶部工具栏统一使用 Orca 输入控件主题色

## [0.7.2] - 2026-12-11

### 修复

- 生成提交信息按钮移到输入框右下角并更换图标
- 更改组文件行撤回按钮移到暂存之前

## [0.7.1] - 2026-12-11

### 修复

- 分隔条跟随指针拖动并支持方向键微调

## [0.7.0] - 2026-12-09

### 新增

- 上下区域分隔条组件与变量化高度样式
- 变更区高度比例拖拽调整与持久化恢复

## [0.6.0] - 2026-12-09

### 新增

- 变更列表按暂存区分组，提供暂存、撤回操作
- 变更区提交框，支持宿主生成提交信息
- 折叠的未跟踪目录行显示目录名并支持页面级操作

### 修复

- 刷新后保持 WIP 行选中时从最新状态重建变更列表
- 提交结果行跟随所属工作区变更会话

## [0.4.2] - 2026-12-04

### 新增

- WIP 行虚线外框与节点虚线环，竖臂取泳道色

### 修复

- WIP 虚线落胶囊边框与连接线，恢复圆点 WIP 红实线环
- WIP 连接线虚线间距与胶囊虚线节奏一致

## [0.4.1] - 2026-12-03

### 新增

- 面板滚动条改为悬停显隐并统一主题配色

### 修复

- 写操作入口按宿主能力分级，不再绑定单一 minor 版本
- 读取宿主工作区标志代替检出路径判断

## [0.4.0] - 2026-12-01

### 新增

- 提交行右键菜单、分支名称弹窗与工具栏 Fetch 按钮
- 宿主 API 门槛上调至 1.15

### 修复

- 动作结果按会话代次收尾，补齐复制与名称弹窗测试
- 名称弹窗在动作后的重载期保持忙碌状态

## [0.1.4] - 2026-11-30

### 新增

- 面板改用 React + 内联 SVG 渲染（上区表格、工具栏、下区）
- 面板控制器统一管理全部异步流程
- 无头视觉冒烟测试覆盖构建产物

### 修复

- 图形列按行偏移 viewBox，保证每个提交完整绘制泳道

## [0.1.2] - 2026-11-29

### 新增

- 下半区选中提交行与树/列表视图切换
- 上区折叠与高度分档，双击列自动适应宽度
- 泳道线以实线段渲染并做臂遮罩
- 表格列重排：refs 前置、提交信息伸展、逐列最小宽度
- 分支工作区通过文件系统扫描映射

## [0.1.1] - 2026-11-29

### 新增

- 双语 UI 字符串，跟随 orca.env.locale（默认英文，中文包可选）
- 发布卫生门禁：扫描内部主机名、私有 IP、凭据样赋值、本地绝对路径、个人姓名五组敏感模式

## [0.1.0] - 2026-11-29

### 新增

- 初始发布：GitLens 风格提交图谱面板，多仓发现、分支拓扑、变更列表与文件差异
- MIT 许可证
