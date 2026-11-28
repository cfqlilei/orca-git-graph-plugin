// i18n-zh.mjs 的 TS 侧声明（tsc -p . 用）。
export interface UiText {
  panelTitle: string
  repoSelectLabel: string
  branchSelectLabel: string
  branchAll: string
  refreshLabel: string
  refreshTooltip: string
  searchLabel: string
  searchPlaceholder: string
  caseToggle: string
  caseToggleLabel: string
  regexToggle: string
  regexToggleLabel: string
  loading: string
  noReposTitle: string
  noReposDesc: string
  emptyCommitsTitle: string
  emptyCommitsDesc: string
  loadFailed: string
  retry: string
  loadOlder: string
  loadNewer: string
  pageWindow: string
  noContext: string
  wipRowMessage: string
  wipBadge: string
  headBadge: string
  aheadPrefix: string
  behindPrefix: string
  detachedBranch: string
  rootRepoSuffix: string
  shaRevealLabel: string
  copyUnavailableHint: string
}

export interface ColumnHeaders {
  datetime: string
  refs: string
  graph: string
  message: string
  author: string
  changes: string
  sha: string
}

export declare const UI_TEXT: UiText
export declare const COLUMN_HEADERS: ColumnHeaders
