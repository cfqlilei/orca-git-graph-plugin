// Panel state reducer (REQ-008 / REQ-010 / REQ-011, plan §6.2.3 CMP-008): the html panel has no
// runtime test kit (F-008), so every transition the components panel performed with atoms lives
// here as a pure function over one state object. The view layer only dispatches actions.
// Persistence: the persisted layout keys keep the exact names the components panel used, so a
// user's remembered layout survives the carrier switch (plan §6.2.3 persist section).

import { clampShare, DEFAULT_LOWER_SHARE } from '../logic/region-split.mjs'

/** Persisted layout keys (storage-scope atoms in the components panel). */
export const PERSIST_KEYS = [
  'layout.widthPreset',
  'layout.colWidths',
  'layout.upperCollapsed',
  'layout.lowerCollapsed',
  'layout.fileView',
  'layout.laneTier',
  'layout.visibleColumns',
  'layout.regionSplit'
]

/** Column ids the visibility toggle knows; every other id is ignored. */
const TOGGLEABLE_COLUMNS = new Set(['changes'])
const DEFAULT_LANE_TIER = 1

/** Allowed column-width presets. */
const WIDTH_PRESETS = new Set(['compact', 'normal', 'wide'])

/** Allowed file-area views. */
const FILE_VIEWS = new Set(['tree', 'list'])

/** Error kinds that a retry can fix (hostTooOld needs a newer Orca, so it offers none). */
const RETRYABLE_ERRORS = new Set(['noContext', 'hostUnavailable', 'readFailed'])

/** Idle file-list state. */
function idleFiles() {
  return { status: 'idle', files: [], summary: null, error: null }
}

/**
 * Session fields a workspace switch clears: everything loaded for the previous workspace (data,
 * selection, lower region, window blocks and seed, search and its errors), the footer
 * path/remote metadata, plus the folder-workspace flag. Layout memory, theme, the search-input
 * toggles, selectSeq and
 * prefWarning belong to the panel rather than to one workspace, so they stay (DP-20261130-05
 * §6.2.3 item 4).
 * @returns {object} cleared field set for one workspaceReset
 */
function sessionResetFields() {
  return {
    repos: [],
    repoKey: null,
    branchList: [],
    branchFilter: 'all',
    commits: [],
    blocks: [],
    windowSeed: null,
    hasMoreOlder: false,
    loadingKind: null,
    wip: null,
    loading: false,
    error: null,
    // A write action and its notice belong to the workspace session, not to the panel.
    actionBusy: false,
    actionNotice: null,
    search: '',
    searchInvalid: false,
    searchError: '',
    selectedSha: null,
    expandedRefsSha: null,
    revealedSha: null,
    files: idleFiles(),
    selectedFile: null,
    openError: null,
    collapsedDirs: new Set(),
    folderWorkspace: false,
    workspacePath: null,
    remoteUrl: null,
    remoteRepoKey: null
  }
}

/**
 * Fresh panel state (persisted fields take the restore values, everything else is idle).
 * @param {object} [persisted] restored layout values (see restorePanelState)
 * @returns {object}
 */
export function initialPanelState(persisted = {}) {
  return {
    workspaceId: null,
    folderWorkspace: false,
    // Focused workspace absolute path (footer first row; null until the host answers).
    workspacePath: null,
    // Selected repository's remote address and the repository key it belongs to (footer row).
    remoteUrl: null,
    remoteRepoKey: null,
    repos: [],
    repoKey: null,
    branchList: [],
    branchFilter: 'all',
    commits: [],
    // Window blocks in newest→oldest order, the flattened visible rows they carry, and the
    // layout seed the surviving rows render with after a top clip (null while the window
    // still starts at the newest row)
    blocks: [],
    windowSeed: null,
    hasMoreOlder: false,
    // Kind of the block load in flight ('older' | 'newer' | 'statistics'), null while idle
    loadingKind: null,
    wip: null,
    loading: false,
    error: null,
    // One repository/branch write action in flight (the menu and toolbar disable their write entries)
    actionBusy: false,
    // Whether the host offers the write surface; false until ping says otherwise (fail-closed)
    writeSupported: false,
    // Whether the host offers the staging surface (host API 1.16); false until ping says so
    stageSupported: false,
    // Whether the host offers the commit surface (host API 1.17); false until ping says so
    commitSupported: false,
    // Transient result line of the last write/copy action ({tone, text}); null while none is shown
    actionNotice: null,
    search: '',
    caseSensitive: false,
    regexOn: false,
    searchInvalid: false,
    searchError: '',
    selectedSha: null,
    selectSeq: 0,
    expandedRefsSha: null,
    revealedSha: null,
    files: idleFiles(),
    selectedFile: null,
    openError: null,
    collapsedDirs: new Set(),
    prefWarning: null,
    widthPreset: persisted.widthPreset ?? 'normal',
    colWidths: persisted.colWidths ?? {},
    upperCollapsed: persisted.upperCollapsed ?? false,
    lowerCollapsed: persisted.lowerCollapsed ?? false,
    fileView: persisted.fileView ?? 'tree',
    laneTier: persisted.laneTier ?? DEFAULT_LANE_TIER,
    visibleColumns: persisted.visibleColumns ?? { changes: false },
    // Lower region's share of the two stacked regions (DP-20261209-02); restore validates/clamps.
    regionShare: persisted.regionShare ?? DEFAULT_LOWER_SHARE,
    theme: persisted.theme ?? 'dark'
  }
}

/**
 * Panel state reducer.
 * @param {object} state current state
 * @param {object} action one of the action objects below
 * @returns {object} next state (the same object when nothing changes)
 */
export function reduce(state, action) {
  switch (action.type) {
    // ---- data plane ----
    case 'capabilities':
      // The write, staging and commit surfaces are probed separately: a host can have one without
      // the others.
      return {
        ...state,
        writeSupported: action.write === true,
        stageSupported: action.stage === true,
        commitSupported: action.commit === true
      }
    case 'workspace':
      // Loading a git workspace also leaves the folder empty state (a missed switch event plus a
      // toolbar refresh must not keep the folder copy on screen).
      return { ...state, workspaceId: action.workspaceId, folderWorkspace: false }
    case 'workspaceReset':
      // A switch to another workspace: drop the previous session, keep the panel's layout memory.
      return { ...state, ...sessionResetFields(), workspaceId: null }
    case 'folderWorkspace':
      // The focused workspace is a folder (not git): no repository data, dedicated empty state.
      // A folder project workspace reaches the frame without an id, so the id may be null.
      return { ...state, workspaceId: action.workspaceId, folderWorkspace: true }
    case 'workspaceLocation':
      // Footer path metadata: null means "not readable" (the footer shows the loading copy).
      return { ...state, workspacePath: action.path }
    case 'remoteLoaded':
      // Footer remote metadata: url null hides the toggle, the key still marks the read as done.
      return { ...state, remoteUrl: action.url, remoteRepoKey: action.repoKey }
    case 'reposLoaded':
      return { ...state, repos: action.repos }
    case 'repoSwitch':
      return {
        ...state,
        repoKey: action.repoKey,
        branchFilter: 'all',
        search: '',
        selectedSha: null,
        expandedRefsSha: null,
        files: idleFiles(),
        selectedFile: null,
        openError: null,
        collapsedDirs: new Set()
      }
    case 'repoLoaded':
      return { ...state, repoKey: action.repoKey, branchList: action.branchList }
    case 'repoSelected':
      return { ...state, repoKey: action.repoKey }
    case 'clearSelection':
      return {
        ...state,
        selectedSha: null,
        files: idleFiles(),
        selectedFile: null,
        openError: null,
        collapsedDirs: new Set()
      }
    case 'windowLoaded': {
      // A window snapshot landed (first block, append, prepend or a statistics re-fetch): every
      // block, its flattened rows, the older-direction flag and the window prefix seed arrive
      // together, and the load kind returns to idle. Appends, prepends and statistics
      // re-fetches keep the expanded refs row and the selection: those refs are still inside the
      // window (REQ-013). Only the reset paths (repository load, first search block) pass
      // resetView, which clears the expanded refs row; a branch focus is derived from
      // branchFilter, so no window carries an anchor highlight of its own, and the selection
      // stays with the caller.
      const next = {
        ...state,
        blocks: action.blocks,
        commits: action.commits,
        hasMoreOlder: action.hasMoreOlder === true,
        windowSeed: action.windowSeed ?? null,
        loadingKind: null
      }
      if (action.resetView === true) {
        next.expandedRefsSha = null
      }
      return next
    }
    case 'windowLoading':
      return { ...state, loadingKind: action.direction ?? null }
    case 'wipLoaded':
      return { ...state, wip: action.wip }
    case 'branchSwitch':
      // A branch anchor restarts the session: the previous filter's search, selection, lower
      // region and expanded refs row do not belong to the new branch's window. The repository,
      // its branch list and the layout memory stay (the pickers still need them).
      return {
        ...state,
        branchFilter: action.branch,
        search: '',
        searchInvalid: false,
        searchError: '',
        selectedSha: null,
        expandedRefsSha: null,
        revealedSha: null,
        files: idleFiles(),
        selectedFile: null,
        openError: null,
        collapsedDirs: new Set()
      }
    case 'loading':
      return { ...state, loading: action.loading }
    case 'error':
      return {
        ...state,
        error: {
          kind: action.kind,
          detail: action.detail ?? '',
          retryable: RETRYABLE_ERRORS.has(action.kind)
        }
      }
    case 'clearError':
      return state.error === null ? state : { ...state, error: null }
    // ---- write actions ----
    case 'actionStart':
      // One action at a time: a second start while busy is a no-op the controller can detect by
      // the unchanged state object.
      return state.actionBusy ? state : { ...state, actionBusy: true }
    case 'actionDone':
      // Busy ends with the action's own result line (the controller always names one).
      return { ...state, actionBusy: false, actionNotice: action.notice ?? null }
    case 'actionNotice':
      return { ...state, actionNotice: action.notice }
    case 'dismissActionNotice':
      return state.actionNotice === null ? state : { ...state, actionNotice: null }
    // ---- selection / linkage ----
    case 'selectRow':
      if (state.selectedSha === action.sha) {
        return state
      }
      return {
        ...state,
        selectedSha: action.sha,
        selectSeq: state.selectSeq + 1,
        revealedSha: null,
        files: { status: 'loading', files: [], summary: null, error: null },
        selectedFile: null,
        openError: null
      }
    case 'shaPress':
      return {
        ...state,
        revealedSha: action.sha === action.wipSha ? action.wipLabel : action.sha
      }
    case 'dismissSha':
      return state.revealedSha === null ? state : { ...state, revealedSha: null }
    case 'toggleRefsExpand':
      return { ...state, expandedRefsSha: state.expandedRefsSha === action.sha ? null : action.sha }
    // ---- search ----
    case 'searchInput':
      return { ...state, search: action.value, searchInvalid: false, searchError: '' }
    case 'searchToggleCase':
      return { ...state, caseSensitive: !state.caseSensitive }
    case 'searchToggleRegex':
      return { ...state, regexOn: !state.regexOn }
    case 'searchInvalid':
      return { ...state, searchInvalid: true, searchError: action.error }
    // ---- lower region ----
    case 'filesLoading':
      return { ...state, files: { status: 'loading', files: [], summary: null, error: null }, selectedFile: null, openError: null }
    case 'filesLoaded':
      return {
        ...state,
        files: { status: 'ready', files: action.files, summary: action.summary ?? null, error: null }
      }
    case 'filesError':
      return { ...state, files: { status: 'error', files: [], summary: null, error: action.error } }
    case 'selectFile':
      return { ...state, selectedFile: action.path }
    case 'openFileDiffFailed':
      return { ...state, openError: action.error }
    case 'openFileDiffCleared':
      return state.openError === null ? state : { ...state, openError: null }
    case 'toggleDir': {
      const next = new Set(state.collapsedDirs)
      if (next.has(action.path)) {
        next.delete(action.path)
      } else {
        next.add(action.path)
      }
      return { ...state, collapsedDirs: next }
    }
    case 'prefWarning':
      return { ...state, prefWarning: action.message }
    // ---- layout memory ----
    case 'setWidthPreset':
      return { ...state, widthPreset: action.preset }
    case 'setColWidth': {
      const next = { ...state.colWidths }
      if (action.width === null) {
        delete next[action.colId]
      } else {
        next[action.colId] = action.width
      }
      return { ...state, colWidths: next }
    }
    case 'resetColWidths':
      return { ...state, colWidths: {} }
    case 'toggleUpperCollapsed':
      return { ...state, upperCollapsed: !state.upperCollapsed }
    case 'toggleLowerCollapsed':
      return { ...state, lowerCollapsed: !state.lowerCollapsed }
    case 'setFileView':
      return { ...state, fileView: action.view }
    // Lower region's share after a splitter drag/step (already clamped by the caller's helper; the
    // clamp here keeps a direct dispatch from writing an illegal value).
    case 'setRegionSplit':
      return { ...state, regionShare: clampShare(action.share) }
    case 'cycleLaneTier':
      return { ...state, laneTier: (state.laneTier + 1) % Math.max(1, action.tierCount) }
    case 'toggleColumn': {
      if (!TOGGLEABLE_COLUMNS.has(action.column)) {
        return state
      }
      return {
        ...state,
        visibleColumns: { ...state.visibleColumns, [action.column]: !state.visibleColumns[action.column] }
      }
    }
    case 'setTheme':
      return { ...state, theme: action.theme }
    case 'restore':
      return { ...state, ...action.restored }
    default:
      return state
  }
}

/**
 * Restore the persisted layout fields from storage values: unknown or malformed entries fall back
 * to their defaults so a stale key never breaks the panel.
 * @param {Record<string, unknown>} values storage reads by PERSIST_KEYS
 * @returns {{widthPreset: string, colWidths: Record<string, number>, upperCollapsed: boolean, lowerCollapsed: boolean, fileView: string, laneTier: number, visibleColumns: {changes: boolean}, regionShare: number}}
 */
export function restorePanelState(values) {
  const preset = values['layout.widthPreset']
  const colWidths = values['layout.colWidths']
  const upperCollapsed = values['layout.upperCollapsed']
  const fileView = values['layout.fileView']
  const laneTier = values['layout.laneTier']
  const visibleColumns = values['layout.visibleColumns']
  const regionSplit = values['layout.regionSplit']
  return {
    widthPreset: typeof preset === 'string' && WIDTH_PRESETS.has(preset) ? preset : 'normal',
    colWidths:
      colWidths !== null && typeof colWidths === 'object' && !Array.isArray(colWidths)
        ? Object.fromEntries(
            Object.entries(colWidths).filter(([, width]) => typeof width === 'number' && Number.isFinite(width))
          )
        : {},
    upperCollapsed: upperCollapsed === true,
    lowerCollapsed: values['layout.lowerCollapsed'] === true,
    fileView: typeof fileView === 'string' && FILE_VIEWS.has(fileView) ? fileView : 'tree',
    laneTier: typeof laneTier === 'number' && Number.isInteger(laneTier) && laneTier >= 0 ? laneTier : DEFAULT_LANE_TIER,
    visibleColumns: {
      changes: visibleColumns !== null && typeof visibleColumns === 'object' && visibleColumns.changes === true
    },
    // Only a finite number is a layout value; anything else falls back to the default split.
    regionShare:
      typeof regionSplit === 'number' && Number.isFinite(regionSplit)
        ? clampShare(regionSplit)
        : DEFAULT_LOWER_SHARE
  }
}
