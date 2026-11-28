// 面板中文文案常量与拼装函数（REQ-013：面板可见文案均为中文；P4 上区，P5 下区与搜索，P6 全量收口）。

/** 工具栏与状态文案。 */
export const UI_TEXT = {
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
  retry: '重试',
  loadOlder: '更早的提交',
  loadNewer: '更新的提交',
  pageWindow: '当前显示第 x~y 条',
  noContext: '当前 Orca 版本未提供工作区上下文（需 1.4.259+）',
  wipRowMessage: '工作区变更',
  wipBadge: 'WIP',
  headBadge: 'HEAD',
  aheadPrefix: '↑',
  behindPrefix: '↓',
  detachedBranch: '分离头指针',
  rootRepoSuffix: '（工作树根）',
  shaRevealLabel: '完整 SHA（宿主未开放剪贴板，请手动选择复制）：',
  copyUnavailableHint: '宿主面板无剪贴板能力',
  // 下区变更区（P5）
  lowerRegionTitle: '变更区',
  lowerCollapseLabel: '折叠变更区',
  lowerExpandLabel: '展开变更区',
  filesChangedUnit: '个文件变更',
  noFilesTitle: '无文件变更',
  noFilesDesc: '此提交没有文件变更。',
  filesLoadFailed: '文件列表加载失败',
  fileBinary: '二进制',
  selectFileHint: '在上方文件树中选择文件查看差异',
  dirExpandLabel: '展开目录',
  dirCollapseLabel: '折叠目录',
  showMoreFiles: '显示更多文件',
  // diff 视图（P5）
  diffModeLabel: '差异模式',
  diffModeSideBySide: '并排',
  diffModeInline: '行内',
  diffLoadFailed: '差异加载失败',
  noDiffTitle: '无差异内容',
  noDiffDesc: '该文件在此提交中没有可展示的差异。',
  loadMoreHunks: '加载更早的 hunk',
  truncatedTitle: '内容过大已截断',
  truncatedDesc: '单个 hunk 超出传输预算，仅展示前半部分。',
  showMoreRows: '继续展示后续行',
  // 布局记忆（P6）
  widthPresetLabel: '列宽',
  widthCompact: '紧凑',
  widthNormal: '标准',
  widthWide: '宽松',
  prefSaveWarningTitle: '偏好保存失败',
  prefSaveWarningDesc: '本次会话内仍生效。',
  prefReadFailed: '偏好读取失败，已使用默认值。'
}

/** 七列表头（顺序即渲染顺序）。 */
export const COLUMN_HEADERS = {
  datetime: '日期时间',
  refs: '分支/标记',
  graph: '图形',
  message: '提交信息',
  author: '作者',
  changes: '变更',
  sha: 'SHA'
}

/**
 * 变更统计行文案：`N 个文件变更　+A ~M -D`。
 * @param {number} files 文件数
 * @param {number} add 新增文件数
 * @param {number} mod 修改文件数
 * @param {number} del 删除文件数
 */
export function statLine(files, add, mod, del) {
  return `${files} ${UI_TEXT.filesChangedUnit}　+${add} ~${mod} -${del}`
}

/**
 * 行窗口提示文案：`已展示前 N 行（共 M 行）`。
 * @param {number} shown 已展示行数
 * @param {number} total 总行数
 */
export function rowsShownLine(shown, total) {
  return `已展示前 ${shown} 行（共 ${total} 行）`
}
