// TS-side declarations for i18n.mjs (used by tsc -p .).
/** String pack: ui chrome strings + the seven column headers. */
export interface Strings {
  ui: {
    panelTitle: string
    projectLabel: string
    targetLabel: string
    mainTarget: string
    mainTargetLabel: string
    chooseTarget: string
    targetInvalid: string
    botUnbound: string
    repoSelectLabel: string
    branchSelectLabel: string
    mainlineMissing: string
    historyCursorInvalid: string
    branchCurrent: string
    refreshLabel: string
    searchLabel: string
    searchPlaceholder: string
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
    rootRepoLabel: string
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
    previewClose: string
    previewEmpty: string
    previewTruncated: string
    openDiffFailed: string
    /** Searchable picker (branch/repository dropdowns): filter placeholder and empty-result copy. */
    optionSearchPlaceholder: string
    optionNoMatch: string
    selectedCommitLabel: string
    fileViewLabel: string
    fileViewTree: string
    fileViewList: string
    resizeHandle: string
    /** Region splitter title/aria label (DP-20261209-02). */
    resizeRegions: string
    prefSaveWarningTitle: string
    prefReadFailed: string
    /** Row context menu entries (DP-20261201-11). */
    rowMenuLabel: string
    rowMenuFetch: string
    rowMenuPull: string
    rowMenuCreateBranch: string
    rowMenuSwitchBranch: string
    /** Branch-badge switch copy (DP-20261221-03). */
    rowMenuSwitchTo: string
    switchConfirmBody: string
    switchWarningTitle: string
    switchDirtyWarning: string
    rowMenuCopyBranch: string
    rowMenuCopyTag: string
    rowMenuCopySha: string
    rowMenuCopyRemote: string
    rowMenuCopyPath: string
    /** Branch-name dialog: title templates ({sha}) and the two local validation messages. */
    dialogCreateTitle: string
    dialogSwitchTitle: string
    dialogBranchPlaceholder: string
    dialogConfirm: string
    dialogCancel: string
    dialogNameRequired: string
    dialogNameLeadingDash: string
    /** Write-action result lines ({name} templates) and the toolbar fetch button copy. */
    actionFetching: string
    actionPulling: string
    actionFetchDone: string
    actionPullDone: string
    actionCreateDone: string
    actionSwitchDone: string
    actionFailedPrefix: string
    fetchButton: string
    fetchRepositoryUnsupported: string
    writeUnsupported: string
    /** WIP change groups, file actions, discard dialog and file menu (DP-20261208-01). */
    changesStagedTitle: string
    changesUnstagedTitle: string
    stageFile: string
    unstageFile: string
    discardFile: string
    stageAll: string
    unstageAll: string
    discardTitle: string
    discardBodyTracked: string
    discardBodyUntracked: string
    actionPathLimit: string
    fileMenuLabel: string
    fileMenuOpenChanges: string
    fileMenuStage: string
    fileMenuUnstage: string
    fileMenuDiscard: string
    fileMenuDelete: string
    fileMenuCopyPath: string
    commitBoxLabel: string
    commitBoxPlaceholder: string
    commitButton: string
    generateMessage: string
    generatingMessage: string
    commitDone: string
    commitFailedPrefix: string
    generateFailedPrefix: string
    commitNothingTitle: string
    commitNothingBody: string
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
): { prefix: string; items: Array<{ status: 'A' | 'M' | 'D'; count: number }>; title: string }
export declare function rowsShownLine(locale: string | undefined, shown: number, total: number): string
export declare function repoOptionLabel(locale: string | undefined, name: string, relPath: string): string
export declare function versionTitle(locale: string, version: string, commit: string, builtAt: string): string
