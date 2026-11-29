// Bilingual UI strings (REQ-102): EN is the default pack, ZH a complete pack; the panel resolves
// the pack per render from orca.env.locale. Zero-dependency pure functions, node --test testable.

/** EN pack (default): ui keys are equivalent to the v0.1.0 UI_TEXT key set. */
const EN = {
  ui: {
    panelTitle: 'Git Graph',
    repoSelectLabel: 'Repository',
    branchSelectLabel: 'Branch',
    branchAll: 'All branches',
    branchCurrent: 'Current branch (HEAD)',
    refreshLabel: 'Refresh',
    refreshTooltip: 'Rescan repositories and refresh the current page',
    searchLabel: 'Search',
    searchPlaceholder: 'Search messages / authors / SHA (author: prefix supported)',
    caseToggle: 'Aa',
    caseToggleLabel: 'Case sensitive',
    regexToggle: '.*',
    regexToggleLabel: 'Regex mode',
    searchInvalidPrefix: 'Invalid regex: ',
    loading: 'Loading…',
    noReposTitle: 'No repositories found',
    noReposDesc: 'There are no git repositories in the current workspace.',
    emptyCommitsTitle: 'No commits',
    emptyCommitsDesc: 'The current repository (or selected branch) has no commits to show.',
    noSearchResultTitle: 'No matching commits',
    noSearchResultDesc: 'Try another keyword, or adjust the case / regex toggles.',
    loadFailed: 'Load failed',
    readFailedTitle: 'Read failed',
    hostUnavailableTitle: 'Workspace host unavailable',
    hostUnavailableDesc: 'The host that owns this workspace is not reachable right now. Check the connection and retry.',
    hostTooOldTitle: 'This Orca version cannot read remote workspaces',
    hostTooOldDesc: 'Update Orca to a version with the read-only git host API, then reopen this panel.',
    retry: 'Retry',
    loadOlder: 'Older commits',
    loadNewer: 'Newer commits',
    pageWindow: 'Showing rows x~y',
    noContext: 'No focused workspace. Open a workspace in Orca and retry.',
    wipRowMessage: 'Working changes',
    wipBadge: 'WIP',
    headBadge: 'HEAD',
    aheadPrefix: '↑',
    behindPrefix: '↓',
    detachedBranch: 'Detached HEAD',
    worktreeLabel: 'Checked out in worktree',
    rootRepoSuffix: ' (workspace root)',
    workspaceLoaded: 'Workspace loaded',
    shaRevealLabel: 'Full SHA (the host exposes no clipboard; select and copy manually):',
    copyUnavailableHint: 'Host panel has no clipboard capability',
    lowerRegionTitle: 'Changes',
    lowerCollapseLabel: 'Collapse changes',
    lowerExpandLabel: 'Expand changes',
    upperRegionTitle: 'Commit history · {repo}',
    upperCollapseLabel: 'Collapse commit history',
    upperExpandLabel: 'Expand commit history',
    colFitLabel: 'Fit column',
    laneTierLabel: 'Cycle lane density',
    refsMoreLabel: 'Show all refs',
    filesChangedUnit: 'files changed',
    noFilesTitle: 'No file changes',
    noFilesDesc: 'This commit has no file changes.',
    filesLoadFailed: 'File list failed to load',
    fileBinary: 'Binary',
    selectFileHint: 'Select a file in the tree above to view its diff',
    dirExpandLabel: 'Expand directory',
    dirCollapseLabel: 'Collapse directory',
    showMoreFiles: 'Show more files',
    diffModeLabel: 'Diff mode',
    diffModeSideBySide: 'Side-by-side',
    diffModeInline: 'Inline',
    selectedCommitLabel: 'Commit',
    fileViewLabel: 'File view',
    fileViewTree: 'Tree',
    fileViewList: 'List',
    diffLoadFailed: 'Diff failed to load',
    noDiffTitle: 'No diff content',
    noDiffDesc: 'This file has no displayable diff in this commit.',
    loadMoreHunks: 'Load earlier hunks',
    truncatedTitle: 'Content truncated',
    truncatedDesc: 'A single hunk exceeded the transfer budget; only the first part is shown.',
    showMoreRows: 'Show more rows',
    widthPresetLabel: 'Column width',
    widthCompact: 'Compact',
    widthNormal: 'Normal',
    widthWide: 'Wide',
    prefSaveWarningTitle: 'Preference save failed',
    prefSaveWarningDesc: 'Still applied for this session.',
    prefReadFailed: 'Preference read failed; using defaults.'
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
    repoSelectLabel: '仓库',
    branchSelectLabel: '分支',
    branchAll: '全部分支',
    branchCurrent: '当前分支（HEAD）',
    refreshLabel: '刷新',
    refreshTooltip: '重新扫描仓库并刷新当前页',
    searchLabel: '搜索',
    searchPlaceholder: '搜索提交信息 / 作者 / SHA（可用 author: 前缀）',
    caseToggle: 'Aa',
    caseToggleLabel: '区分大小写',
    regexToggle: '.*',
    regexToggleLabel: '正则模式',
    searchInvalidPrefix: '正则表达式无效：',
    loading: '加载中…',
    noReposTitle: '未发现仓库',
    noReposDesc: '当前工作树内没有 git 仓库。',
    emptyCommitsTitle: '暂无提交',
    emptyCommitsDesc: '当前仓库（或所选分支）没有可展示的提交。',
    noSearchResultTitle: '未找到匹配的提交',
    noSearchResultDesc: '换个关键字，或调整大小写 / 正则开关后再试。',
    loadFailed: '加载失败',
    readFailedTitle: '读取失败',
    hostUnavailableTitle: '工作区主机不可用',
    hostUnavailableDesc: '承载该工作区的主机当前不可达，请检查连接后重试。',
    hostTooOldTitle: '当前 Orca 版本不支持远端工作区读取',
    hostTooOldDesc: '请把 Orca 升级到包含只读 git 宿主接口的版本，然后重新打开此面板。',
    retry: '重试',
    loadOlder: '更早的提交',
    loadNewer: '更新的提交',
    pageWindow: '当前显示第 x~y 条',
    noContext: '当前无聚焦工作区，请先在 Orca 中打开工作区后重试。',
    wipRowMessage: '工作区变更',
    wipBadge: 'WIP',
    headBadge: 'HEAD',
    aheadPrefix: '↑',
    behindPrefix: '↓',
    detachedBranch: '分离头指针',
    worktreeLabel: '工作树检出',
    rootRepoSuffix: '（工作树根）',
    workspaceLoaded: '已加载工作区',
    shaRevealLabel: '完整 SHA（宿主未开放剪贴板，请手动选择复制）：',
    copyUnavailableHint: '宿主面板无剪贴板能力',
    lowerRegionTitle: '变更区',
    lowerCollapseLabel: '折叠变更区',
    lowerExpandLabel: '展开变更区',
    upperRegionTitle: '提交历史 · {repo}',
    upperCollapseLabel: '折叠提交历史',
    upperExpandLabel: '展开提交历史',
    colFitLabel: '自适应列宽',
    laneTierLabel: '切换泳道密度',
    refsMoreLabel: '展示全部引用',
    filesChangedUnit: '个文件变更',
    noFilesTitle: '无文件变更',
    noFilesDesc: '此提交没有文件变更。',
    filesLoadFailed: '文件列表加载失败',
    fileBinary: '二进制',
    selectFileHint: '在上方文件树中选择文件查看差异',
    dirExpandLabel: '展开目录',
    dirCollapseLabel: '折叠目录',
    showMoreFiles: '显示更多文件',
    diffModeLabel: '差异模式',
    diffModeSideBySide: '并排',
    diffModeInline: '行内',
    selectedCommitLabel: '提交',
    fileViewLabel: '文件视图',
    fileViewTree: '文件树',
    fileViewList: '列表',
    diffLoadFailed: '差异加载失败',
    noDiffTitle: '无差异内容',
    noDiffDesc: '该文件在此提交中没有可展示的差异。',
    loadMoreHunks: '加载更早的 hunk',
    truncatedTitle: '内容过大已截断',
    truncatedDesc: '单个 hunk 超出传输预算，仅展示前半部分。',
    showMoreRows: '继续展示后续行',
    widthPresetLabel: '列宽',
    widthCompact: '紧凑',
    widthNormal: '标准',
    widthWide: '宽松',
    prefSaveWarningTitle: '偏好保存失败',
    prefSaveWarningDesc: '本次会话内仍生效。',
    prefReadFailed: '偏好读取失败，已使用默认值。'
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
 * Change-stat line: `N files changed, +A ~M -D` (ZH: `N 个文件变更　+A ~M -D`).
 * @param {string | undefined} locale host UI language
 * @param {number} files file count
 * @param {number} add added files
 * @param {number} mod modified files
 * @param {number} del deleted files
 */
export function statLine(locale, files, add, mod, del) {
  const t = stringsFor(locale)
  const gap = t === ZH ? '　' : ', '
  return `${files} ${t.ui.filesChangedUnit}${gap}+${add} ~${mod} -${del}`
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
