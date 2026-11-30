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
    /** Folder-workspace empty state (a focused folder is never a git repository). */
    notGitTitle: string
    notGitDesc: string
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
    /** Footer status once the window reaches the end of the history. */
    allLoaded: string
    noContext: string
    wipRowMessage: string
    wipBadge: string
    rootRepoSuffix: string
    copyPathLabel: string
    copyRemoteLabel: string
    expandRemoteLabel: string
    collapseRemoteLabel: string
    copiedLabel: string
    copyFailed: string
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
    graphScroll: string
    refsMoreLabel: string
    /** Branch badge status icon tooltips: pushed to remote / current branch / worktree. */
    refsPushedLabel: string
    refsHeadLabel: string
    refsWorktreeLabel: string
    lowerCollapseLabel: string
    lowerExpandLabel: string
    filesChangedUnit: string
    changesTitleGap: string
    noFilesDesc: string
    filesLoadFailed: string
    fileBinary: string
    openDiffFailed: string
    /** Searchable picker (branch/repository dropdowns): filter placeholder and empty-result copy. */
    optionSearchPlaceholder: string
    optionNoMatch: string
    selectedCommitLabel: string
    fileViewLabel: string
    fileViewTree: string
    fileViewList: string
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
