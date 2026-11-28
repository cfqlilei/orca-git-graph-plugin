// 上区面板中文文案常量（REQ-013：面板可见文案均为中文；P4 覆盖上区，P5/P6 续补）。

/** 工具栏与状态文案。 */
export const UI_TEXT = {
  panelTitle: 'Git 分支图',
  repoSelectLabel: '仓库',
  branchSelectLabel: '分支',
  branchAll: '全部分支',
  refreshLabel: '刷新',
  refreshTooltip: '重新扫描仓库并刷新当前页',
  searchLabel: '搜索',
  searchPlaceholder: '搜索提交（P5 生效）',
  caseToggle: 'Aa',
  caseToggleLabel: '区分大小写',
  regexToggle: '.*',
  regexToggleLabel: '正则模式',
  loading: '加载中…',
  noReposTitle: '未发现仓库',
  noReposDesc: '当前工作树内没有 git 仓库。',
  emptyCommitsTitle: '暂无提交',
  emptyCommitsDesc: '当前仓库（或所选分支）没有可展示的提交。',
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
  copyUnavailableHint: '宿主面板无剪贴板能力'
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
