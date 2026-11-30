// TS-side declarations for i18n.mjs (used by tsc -p .).
/** String pack: ui chrome strings + the seven column headers. */
export interface Strings {
  ui: {
    panelTitle: string
    repoSelectLabel: string
    branchSelectLabel: string
    branchAll: string
    branchCurrent: string
    refreshLabel: string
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
    readFailedTitle: string
    hostUnavailableTitle: string
    hostUnavailableDesc: string
    hostTooOldTitle: string
    hostTooOldDesc: string
    retry: string
    loadOlder: string
    loadNewer: string
    noContext: string
    wipRowMessage: string
    wipBadge: string
    worktreeLabel: string
    rootRepoSuffix: string
    workspaceLoaded: string
    shaRevealLabel: string
    dismiss: string
    lowerRegionTitle: string
    upperRegionTitle: string
    upperCollapseLabel: string
    upperExpandLabel: string
    colFitLabel: string
    columnsMenuTitle: string
    showChangesColumn: string
    laneTierLabel: string
    refsMoreLabel: string
    lowerCollapseLabel: string
    lowerExpandLabel: string
    filesChangedUnit: string
    changesTitleGap: string
    noFilesDesc: string
    filesLoadFailed: string
    fileBinary: string
    openDiffFailed: string
    selectFileHint: string
    selectedCommitLabel: string
    fileViewLabel: string
    fileViewTree: string
    fileViewList: string
    diffModeSideBySide: string
    diffModeInline: string
    diffLoadFailed: string
    noDiffTitle: string
    noDiffDesc: string
    loadMoreHunks: string
    truncatedTitle: string
    truncatedDesc: string
    widthPresetLabel: string
    widthCompact: string
    widthNormal: string
    widthWide: string
    resetWidths: string
    resizeHandle: string
    prefSaveWarningTitle: string
    prefReadFailed: string
  }
  columns: {
    datetime: string
    refs: string
    graph: string
    message: string
    author: string
    changes: string
    sha: string
  }
}

export declare function stringsFor(locale: string | undefined): Strings
export declare function statLine(
  locale: string | undefined,
  files: number,
  add: number,
  mod: number,
  del: number
): string
export declare function rowsShownLine(locale: string | undefined, shown: number, total: number): string
export declare function repoOptionLabel(locale: string | undefined, name: string, relPath: string): string
