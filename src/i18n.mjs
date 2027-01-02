// Bilingual UI strings (REQ-102): EN is the default pack, ZH a complete pack; the panel resolves
// the pack per render from orca.env.locale. Zero-dependency pure functions, node --test testable.

/** EN pack (default): ui keys are equivalent to the v0.1.0 UI_TEXT key set. */
const EN = {
  ui: {
    panelTitle: 'Git Graph',
    projectLabel: 'Default project',
    targetLabel: 'Project worktree',
    mainTarget: 'Main worktree',
    chooseTarget: 'Select an available worktree',
    targetInvalid: 'Worktree unavailable. Select another worktree.',
    botUnbound: 'This bot has no linked project.',
    repoSelectLabel: 'Repository',
    branchSelectLabel: 'Mainline',
    mainlineMissing: 'The selected mainline commit is unavailable.',
    historyCursorInvalid: 'The history cursor did not advance.',
    branchCurrent: 'Current branch (HEAD)',
    refreshLabel: 'Refresh',
    searchLabel: 'Search',
    searchPlaceholder: 'Search messages / authors / SHA (author: prefix supported)',
    loading: 'Loading…',
    allLoaded: 'Loaded all',
    noReposTitle: 'No repositories found',
    noReposDesc: 'There are no git repositories in the current workspace.',
    notGitTitle: 'Not a Git workspace',
    notGitDesc: 'The focused workspace is a folder, not a git repository. Focus a git workspace to see its commit graph.',
    emptyCommitsTitle: 'No commits',
    emptyCommitsDesc: 'The current repository (or selected branch) has no commits to show.',
    noSearchResultTitle: 'No matching commits',
    noSearchResultDesc: 'Try another keyword.',
    readFailedTitle: 'Read failed',
    hostUnavailableTitle: 'Workspace host unavailable',
    hostUnavailableDesc: 'The host that owns this workspace is not reachable right now. Check the connection and retry.',
    hostTooOldTitle: 'This Orca version is too old for this panel',
    hostTooOldDesc: 'Update Orca to a version with host API 1.19, Git pagination and the editor diff action, then reopen this panel.',
    retry: 'Retry',
    noContext: 'No focused workspace. Open a workspace in Orca and retry.',
    wipRowMessage: 'Working changes',
    wipBadge: 'WIP',
    rootRepoSuffix: ' (workspace root)',
    copyPathLabel: 'Copy workspace path',
    copyRemoteLabel: 'Copy remote URL',
    expandRemoteLabel: 'Show remote URL',
    collapseRemoteLabel: 'Hide remote URL',
    copiedLabel: 'Copied',
    copyFailed: 'Copy failed',
    shaRevealLabel: 'Full SHA (the host exposes no clipboard; select and copy manually):',
    dismiss: 'Dismiss',
    lowerRegionTitle: 'Changes',
    lowerCollapseLabel: 'Collapse changes',
    lowerExpandLabel: 'Expand changes',
    upperRegionTitle: 'Commit history · {repo}',
    upperCollapseLabel: 'Collapse commit history',
    upperExpandLabel: 'Expand commit history',
    colFitLabel: 'Fit column',
    columnsMenuTitle: 'Columns',
    showChangesColumn: 'Show changes column',
    refsMoreLabel: 'Show all refs',
    refsPushedLabel: 'Pushed to remote',
    refsHeadLabel: 'Current branch',
    refsWorktreeLabel: 'Worktree',
    filesChangedUnit: 'files changed',
    changesTitleGap: ', ',
    noFilesDesc: 'This commit has no file changes.',
    filesLoadFailed: 'File list failed to load',
    fileBinary: 'Binary',
    previewClose: 'Close',
    previewEmpty: 'No text changes',
    previewTruncated: 'Diff exceeds the 1 MiB panel response budget. Only the beginning is shown.',
    openDiffFailed: 'Failed to open the diff: ',
    optionSearchPlaceholder: 'Search…',
    optionNoMatch: 'No matches',
    selectedCommitLabel: 'Commit',
    fileViewLabel: 'File view',
    fileViewTree: 'Tree',
    fileViewList: 'List',
    resizeHandle: 'Resize column',
    resizeRegions: 'Resize regions — double-click resets',
    prefSaveWarningTitle: 'Preference save failed',
    prefReadFailed: 'Preference read failed; using defaults.',
    // Row context menu, name dialog, action lines and the toolbar fetch button (DP-20261201-11)
    rowMenuLabel: 'Commit actions',
    rowMenuFetch: 'Fetch',
    rowMenuPull: 'Pull',
    rowMenuCreateBranch: 'Create branch…',
    rowMenuSwitchBranch: 'Switch branch…',
    rowMenuSwitchTo: 'Switch to {name}',
    rowMenuCopyBranch: 'Copy branch name',
    rowMenuCopyTag: 'Copy tag name',
    rowMenuCopySha: 'Copy SHA',
    rowMenuCopyRemote: 'Copy Git URL',
    rowMenuCopyPath: 'Copy workspace path',
    dialogCreateTitle: 'Create branch at {sha}',
    dialogSwitchTitle: 'Switch branch',
    dialogBranchPlaceholder: 'Branch name',
    dialogConfirm: 'Confirm',
    dialogCancel: 'Cancel',
    dialogNameRequired: 'Enter a branch name.',
    dialogNameLeadingDash: 'A branch name cannot start with "-".',
    actionFetching: 'Fetching…',
    actionPulling: 'Pulling…',
    actionFetchDone: 'Fetched.',
    actionPullDone: 'Pulled.',
    actionCreateDone: 'Branch {name} created.',
    actionSwitchDone: 'Switched to {name}.',
    actionFailedPrefix: 'Action failed: ',
    // Branch-badge switch dialogs (DP-20261221-03)
    switchConfirmBody: 'Switch to branch {name}?',
    switchWarningTitle: 'Cannot switch branch',
    switchDirtyWarning: 'The current branch has {count} uncommitted changes (including untracked files). Commit or discard them before switching branches.',
    fetchButton: 'Fetch',
    fetchRepositoryUnsupported: 'Update Orca to fetch nested repositories.',
    writeUnsupported: 'This Orca build has no Git write actions; update Orca to fetch here.',
    // WIP change groups, file actions, discard dialog and file menu (DP-20261208-01)
    changesStagedTitle: 'Staged changes',
    changesUnstagedTitle: 'Changes',
    stageFile: 'Stage file',
    unstageFile: 'Unstage file',
    discardFile: 'Discard changes',
    stageAll: 'Stage all changes',
    unstageAll: 'Unstage all changes',
    discardTitle: 'Discard changes?',
    discardBodyTracked: 'The tracked file will be restored to its staged content.',
    discardBodyUntracked: 'The untracked file will be deleted.',
    actionPathLimit: 'Too many files for one action (limit {max}).',
    fileMenuLabel: 'File actions',
    fileMenuOpenChanges: 'Open changes',
    fileMenuStage: 'Stage file',
    fileMenuUnstage: 'Unstage file',
    fileMenuDiscard: 'Discard changes',
    fileMenuDelete: 'Delete file',
    fileMenuCopyPath: 'Copy relative path',
    // WIP commit box (DP-20261208-02)
    commitBoxLabel: 'Commit message (⌘Enter to commit)',
    commitBoxPlaceholder: 'Describe the change',
    commitButton: 'Commit',
    generateMessage: 'Generate commit message',
    generatingMessage: 'Generating…',
    commitDone: 'Committed.',
    commitFailedPrefix: 'Commit failed: ',
    generateFailedPrefix: 'Message generation failed: ',
    commitNothingTitle: 'Nothing to commit',
    commitNothingBody: 'Stage or edit a file first.'
  },
  columns: {
    datetime: 'Date',
    refs: 'Refs',
    graph: 'Graph',
    message: 'Message',
    author: 'Author',
    changes: 'Changes',
    sha: 'SHA'
  }
}

/** ZH pack (complete): every key of the EN pack, Chinese values. */
const ZH = {
  ui: {
    panelTitle: 'Git 分支图',
    projectLabel: '默认项目',
    targetLabel: '项目工作树',
    mainTarget: '主树',
    chooseTarget: '请选择可用工作树',
    targetInvalid: '原工作树已失效，请重新选择',
    botUnbound: '此 Bot 未绑定项目',
    repoSelectLabel: '仓库',
    branchSelectLabel: '主线分支',
    mainlineMissing: '主线不可用，无法定位提交。',
    historyCursorInvalid: '历史分页游标未前进。',
    branchCurrent: '当前分支（HEAD）',
    refreshLabel: '刷新（Refresh）',
    searchLabel: '搜索',
    searchPlaceholder: '搜索提交信息 / 作者 / SHA（可用 author: 前缀）',
    loading: '加载中…',
    allLoaded: '已加载全部',
    noReposTitle: '未发现仓库',
    noReposDesc: '当前工作树内没有 git 仓库。',
    notGitTitle: '不是 Git 工作区',
    notGitDesc: '当前聚焦的是文件夹工作区，不是 Git 仓库。请切换到 Git 工作区查看提交图。',
    emptyCommitsTitle: '暂无提交',
    emptyCommitsDesc: '当前仓库（或所选分支）没有可展示的提交。',
    noSearchResultTitle: '未找到匹配的提交',
    noSearchResultDesc: '换个关键字再试。',
    readFailedTitle: '读取失败',
    hostUnavailableTitle: '工作区主机不可用',
    hostUnavailableDesc: '承载该工作区的主机当前不可达，请检查连接后重试。',
    hostTooOldTitle: '当前 Orca 版本过低，无法使用该面板',
    hostTooOldDesc: '请把 Orca 升级到包含宿主接口 1.19、Git 分页与编辑器差异打开能力的版本，然后重新打开此面板。',
    retry: '重试',
    noContext: '当前无聚焦工作区，请先在 Orca 中打开工作区后重试。',
    wipRowMessage: '工作区变更',
    wipBadge: 'WIP',
    rootRepoSuffix: '（工作树根）',
    copyPathLabel: '复制工作区路径',
    copyRemoteLabel: '复制远端地址',
    expandRemoteLabel: '展开远端地址',
    collapseRemoteLabel: '收起远端地址',
    copiedLabel: '已复制',
    copyFailed: '复制失败',
    shaRevealLabel: '完整 SHA（宿主未开放剪贴板，请手动选择复制）：',
    dismiss: '关闭',
    lowerRegionTitle: '变更区',
    lowerCollapseLabel: '折叠变更区',
    lowerExpandLabel: '展开变更区',
    upperRegionTitle: '提交历史 · {repo}',
    upperCollapseLabel: '折叠提交历史',
    upperExpandLabel: '展开提交历史',
    colFitLabel: '自适应列宽',
    columnsMenuTitle: '列',
    showChangesColumn: '显示变更列',
    refsMoreLabel: '展示全部引用',
    refsPushedLabel: '已推送到远端',
    refsHeadLabel: '当前分支',
    refsWorktreeLabel: '工作树',
    filesChangedUnit: '个文件变更',
    changesTitleGap: '，',
    noFilesDesc: '此提交没有文件变更。',
    filesLoadFailed: '文件列表加载失败',
    fileBinary: '二进制',
    previewClose: '关闭',
    previewEmpty: '无文本差异',
    previewTruncated: '差异超过面板 1 MiB 返回额度，仅显示开头部分。',
    openDiffFailed: '无法打开差异：',
    optionSearchPlaceholder: '搜索…',
    optionNoMatch: '无匹配项',
    selectedCommitLabel: '提交',
    fileViewLabel: '文件视图',
    fileViewTree: '文件树',
    fileViewList: '列表',
    resizeHandle: '调整列宽',
    resizeRegions: '调整上下区域高度（双击恢复默认）',
    prefSaveWarningTitle: '偏好保存失败',
    prefReadFailed: '偏好读取失败，已使用默认值。',
    // Row context menu, name dialog, action lines and the toolbar fetch button (DP-20261201-11)
    rowMenuLabel: '提交操作',
    rowMenuFetch: '获取',
    rowMenuPull: '拉取',
    rowMenuCreateBranch: '创建分支…',
    rowMenuSwitchBranch: '切换分支…',
    rowMenuSwitchTo: '切换到 {name}',
    rowMenuCopyBranch: '复制分支名称',
    rowMenuCopyTag: '复制 tag 名称',
    rowMenuCopySha: '复制 SHA',
    rowMenuCopyRemote: '复制 git 地址',
    rowMenuCopyPath: '复制工作区路径',
    dialogCreateTitle: '基于 {sha} 创建分支',
    dialogSwitchTitle: '切换分支',
    dialogBranchPlaceholder: '分支名称',
    dialogConfirm: '确定',
    dialogCancel: '取消',
    dialogNameRequired: '请输入分支名称。',
    dialogNameLeadingDash: '分支名称不能以 "-" 开头。',
    actionFetching: '正在获取…',
    actionPulling: '正在拉取…',
    actionFetchDone: '已获取。',
    actionPullDone: '已拉取。',
    actionCreateDone: '已创建分支 {name}。',
    actionSwitchDone: '已切换到 {name}。',
    actionFailedPrefix: '操作失败：',
    // Branch-badge switch dialogs (DP-20261221-03)
    switchConfirmBody: '是否确定切换到 {name}？',
    switchWarningTitle: '无法切换分支',
    switchDirtyWarning: '当前分支有 {count} 个未提交的更改（含未跟踪文件），请先提交或丢弃后再切换分支。',
    fetchButton: '获取（Fetch）',
    fetchRepositoryUnsupported: '请升级 Orca 以获取子仓库。',
    writeUnsupported: '当前 Orca 构建不支持 Git 写操作，升级 Orca 后可使用获取。',
    // WIP change groups, file actions, discard dialog and file menu (DP-20261208-01)
    changesStagedTitle: '暂存的更改',
    changesUnstagedTitle: '更改',
    stageFile: '暂存文件',
    unstageFile: '取消暂存',
    discardFile: '撤回更改',
    stageAll: '暂存全部更改',
    unstageAll: '取消全部暂存',
    discardTitle: '确认撤回更改？',
    discardBodyTracked: '已跟踪文件将恢复为索引中的内容。',
    discardBodyUntracked: '未跟踪文件将被删除。',
    actionPathLimit: '一次操作的文件数量超过上限（{max}）。',
    fileMenuLabel: '文件操作',
    fileMenuOpenChanges: '打开更改',
    fileMenuStage: '暂存文件',
    fileMenuUnstage: '取消暂存',
    fileMenuDiscard: '撤回更改',
    fileMenuDelete: '删除文件',
    fileMenuCopyPath: '复制相对路径',
    // WIP commit box (DP-20261208-02)
    commitBoxLabel: '提交信息（⌘Enter 提交）',
    commitBoxPlaceholder: '填写提交信息',
    commitButton: '提交',
    generateMessage: '生成提交信息',
    generatingMessage: '正在生成…',
    commitDone: '已提交。',
    commitFailedPrefix: '提交失败：',
    generateFailedPrefix: '生成提交信息失败：',
    commitNothingTitle: '没有可提交的更改',
    commitNothingBody: '请先暂存或修改文件。'
  },
  columns: {
    datetime: '日期时间',
    refs: '分支/标记',
    graph: '图形',
    message: '提交信息',
    author: '作者',
    changes: '变更',
    sha: 'SHA'
  }
}

/**
 * Resolve the string pack for a BCP-47 locale: any `zh*` prefix (case-insensitive) maps to the
 * ZH pack; everything else — including undefined and unknown locales — falls back to EN.
 * @param {string | undefined} locale host UI language
 * @returns {typeof EN} string pack (ui + columns)
 */
export function stringsFor(locale) {
  return typeof locale === 'string' && locale.toLowerCase().startsWith('zh') ? ZH : EN
}

/**
 * @param {string | undefined} locale host UI language
 * @param {number} files file count
 * @param {number} add added files
 * @param {number} mod modified files
 * @param {number} del deleted files
 */
export function statLine(locale, files, add, mod, del) {
  const t = stringsFor(locale)
  const gap = t === ZH ? '　' : ', '
  const prefix = `${files} ${t.ui.filesChangedUnit}${gap}`
  const items = [{ status: 'A', count: add }, { status: 'M', count: mod }, { status: 'D', count: del }]
  const title = prefix + items.map(({ status, count }) => `${status} ${count}`).join(' ')
  return { prefix, items, title }
}

/**
 * Row-window hint line: `Showing first N of M rows` (ZH: `已展示前 N 行（共 M 行）`).
 * @param {string | undefined} locale host UI language
 * @param {number} shown rows currently shown
 * @param {number} total total rows
 */
export function rowsShownLine(locale, shown, total) {
  const t = stringsFor(locale)
  return t === ZH ? `已展示前 ${shown} 行（共 ${total} 行）` : `Showing first ${shown} of ${total} rows`
}

/**
 * Repository option label for the toolbar dropdown: the root repo appends its suffix, nested
 * repos wrap their relative path (fullwidth parens in ZH, halfwidth in EN).
 * @param {string | undefined} locale host UI language
 * @param {string} name repository directory name
 * @param {string} relPath path relative to the workspace root ('' for the root repo)
 */
export function repoOptionLabel(locale, name, relPath) {
  const t = stringsFor(locale)
  if (relPath === '') {
    return `${name}${t.ui.rootRepoSuffix}`
  }
  return t === ZH ? `${name}（${relPath}）` : `${name} (${relPath})`
}

export function versionTitle(locale, version, commit, builtAt) {
  const time = builtAt.slice(0, 19).replace('T', ' ') + ' UTC'
  return stringsFor(locale) === ZH
    ? `${version}\n提交：${commit}\n构建时间：${time}`
    : `${version}\nCommit: ${commit}\nBuilt: ${time}`
}
