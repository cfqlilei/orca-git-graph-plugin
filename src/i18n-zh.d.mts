// i18n-zh.mjs 的 TS 侧声明（tsc -p . 用）。
export interface UiText {
  panelTitle: string
  repoSelectLabel: string
  branchSelectLabel: string
  branchAll: string
  branchCurrent: string
  refreshLabel: string
  refreshTooltip: string
  searchLabel: string
  searchPlaceholder: string
  caseToggle: string
  caseToggleLabel: string
  regexToggle: string
  regexToggleLabel: string
  searchInvalidPrefix: string
  loading: string
  noReposTitle: string
  noReposDesc: string
  emptyCommitsTitle: string
  emptyCommitsDesc: string
  noSearchResultTitle: string
  noSearchResultDesc: string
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
  lowerRegionTitle: string
  lowerCollapseLabel: string
  lowerExpandLabel: string
  filesChangedUnit: string
  noFilesTitle: string
  noFilesDesc: string
  filesLoadFailed: string
  fileBinary: string
  selectFileHint: string
  dirExpandLabel: string
  dirCollapseLabel: string
  showMoreFiles: string
  diffModeLabel: string
  diffModeSideBySide: string
  diffModeInline: string
  diffLoadFailed: string
  noDiffTitle: string
  noDiffDesc: string
  loadMoreHunks: string
  truncatedTitle: string
  truncatedDesc: string
  showMoreRows: string
  widthPresetLabel: string
  widthCompact: string
  widthNormal: string
  widthWide: string
  prefSaveWarningTitle: string
  prefSaveWarningDesc: string
  prefReadFailed: string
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
export declare function statLine(files: number, add: number, mod: number, del: number): string
export declare function rowsShownLine(shown: number, total: number): string
