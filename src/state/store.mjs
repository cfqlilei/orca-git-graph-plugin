// Panel state reducer (REQ-008 / REQ-010 / REQ-011, plan §6.2.3 CMP-008): the html panel has no
// runtime test kit (F-008), so every transition the components panel performed with atoms lives
// here as a pure function over one state object. The view layer only dispatches actions.
// Persistence: the persisted layout keys keep the exact names the components panel used, so a
// user's remembered layout survives the carrier switch (plan §6.2.3 persist section).

import { clampShare, DEFAULT_LOWER_SHARE } from '../logic/region-split.mjs'

/** Persisted layout keys (storage-scope atoms in the components panel). */
export const PERSIST_KEYS = [
  'layout.colWidths',
  'layout.upperCollapsed',
  'layout.lowerCollapsed',
  'layout.fileView',
  'layout.visibleColumns',
  'layout.columnOrder',
  'layout.regionSplit'
]

const DEFAULT_VISIBILITY = { author: true, datetime: true, sha: true, changes: false }
export const TOGGLEABLE_COLUMNS = Object.keys(DEFAULT_VISIBILITY)
const DEFAULT_ORDER = ['message', ...TOGGLEABLE_COLUMNS]

const DEFAULT_BRANCH_FILTER = 'HEAD'

/** Allowed file-area views. */
const FILE_VIEWS = new Set(['tree', 'list'])

/** Error kinds that a retry can fix (hostTooOld needs a newer Orca, so it offers none). */
const RETRYABLE_ERRORS = new Set(['noContext', 'hostUnavailable', 'readFailed'])

/** Idle file-list state. */
function idleFiles() {
  return { status: 'idle', files: [], summary: null, error: null }
}

function historyResetFields() {
  return {
    commits: [],
    blocks: [],
    windowSeed: null,
    hasMoreOlder: false,
    loadingKind: null,
    search: '',
    selectedSha: null,
    mainlineReveal: null,
    expandedRefsSha: null,
    revealedSha: null,
    files: idleFiles(),
    selectedFile: null,
    openError: null,
    preview: null,
    collapsedDirs: new Set()
  }
}

function sessionResetFields() {
  return {
    ...historyResetFields(),
    bot: null,
    repos: [],
    repoKey: null,
    branchList: [],
    upstreamSha: null,
    branchFilter: DEFAULT_BRANCH_FILTER,
    wip: null,
    loading: false,
    error: null,
    actionBusy: false,
    actionNotice: null,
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
    ...sessionResetFields(),
    // Whether the host offers the write surface; false until ping says otherwise (fail-closed)
    writeSupported: false,
    fetchRepositorySupported: false,
    // Whether the host offers the staging surface (host API 1.16); false until ping says so
    stageSupported: false,
    // Whether the host offers the commit surface (host API 1.17); false until ping says so
    commitSupported: false,
    selectSeq: 0,
    prefWarning: null,
    colWidths: persisted.colWidths ?? {},
    upperCollapsed: persisted.upperCollapsed ?? false,
    lowerCollapsed: persisted.lowerCollapsed ?? false,
    fileView: persisted.fileView ?? 'tree',
    visibleColumns: persisted.visibleColumns ?? { ...DEFAULT_VISIBILITY },
    columnOrder: persisted.columnOrder ?? [...DEFAULT_ORDER],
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
        fetchRepositorySupported: action.fetchRepository === true,
        stageSupported: action.stage === true,
        commitSupported: action.commit === true
      }
    case 'workspace':
      // Loading a git workspace also leaves the folder empty state (a missed switch event plus a
      // toolbar refresh must not keep the folder copy on screen).
      return { ...state, workspaceId: action.workspaceId, folderWorkspace: false }
    case 'botDirectory':
      return { ...state, bot: action.bot }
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
        ...historyResetFields(),
        actionNotice: null,
        repoKey: action.repoKey,
        branchList: [],
        upstreamSha: null,
        branchFilter: DEFAULT_BRANCH_FILTER,
        wip: null
      }
    case 'repoLoaded':
      return { ...state, repoKey: action.repoKey, branchList: action.branchList, upstreamSha: action.upstreamSha ?? null }
    case 'clearSelection':
      return {
        ...state,
        selectedSha: null,
        mainlineReveal: null,
        files: idleFiles(),
        selectedFile: null,
        openError: null,
        preview: null,
        collapsedDirs: new Set()
      }
    case 'windowLoaded': {
      // A window snapshot landed (first block, append, prepend or a statistics re-fetch): every
      // block, its flattened rows, the older-direction flag and the window prefix seed arrive
      // together, and the load kind returns to idle. Appends, prepends and statistics
      // re-fetches keep the expanded refs row and the selection: those refs are still inside the
      // window (REQ-013).
      const next = {
        ...state,
        branchList: [...new Map(action.blocks.flatMap(block => block.branches ?? []).map(branch => [branch.name, branch])).values()],
        blocks: action.blocks,
        commits: action.commits,
        hasMoreOlder: action.hasMoreOlder === true,
        windowSeed: action.windowSeed ?? null,
        mainlineReveal: action.resetView && action.revealSha ? { sha: action.revealSha } : null,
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
      return { ...state, ...historyResetFields(), branchFilter: action.branch }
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
        mainlineReveal: state.mainlineReveal?.sha === action.sha ? state.mainlineReveal : null,
        selectSeq: state.selectSeq + 1,
        revealedSha: null,
        files: { status: 'loading', files: [], summary: null, error: null },
        selectedFile: null,
        openError: null,
        preview: null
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
      return { ...state, search: action.value, mainlineReveal: null }
    // ---- lower region ----
    case 'filesLoading':
      return { ...state, files: { status: 'loading', files: [], summary: null, error: null }, selectedFile: null, openError: null, preview: null }
    case 'filesLoaded':
      return {
        ...state,
        files: { status: 'ready', files: action.files, summary: action.summary ?? null, error: null }
      }
    case 'filesError':
      return { ...state, files: { status: 'error', files: [], summary: null, error: action.error } }
    case 'selectFile':
      return { ...state, selectedFile: action.path }
    case 'preview':
      return { ...state, preview: action.preview }
    case 'openFileDiffFailed':
      return { ...state, openError: action.error }
    case 'openFileDiffCleared':
      return state.openError === null && !state.preview ? state : { ...state, openError: null, preview: null }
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
    case 'setColWidth': {
      const next = { ...state.colWidths }
      if (action.width === null) {
        delete next[action.colId]
      } else {
        next[action.colId] = action.width
      }
      return { ...state, colWidths: next }
    }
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
    case 'moveColumn': {
      const from = state.columnOrder.indexOf(action.from)
      const to = state.columnOrder.indexOf(action.to)
      if (from < 0 || to < 0 || from === to) return state
      const columnOrder = [...state.columnOrder]
      columnOrder.splice(from, 1)
      columnOrder.splice(to, 0, action.from)
      return { ...state, columnOrder }
    }
    case 'toggleColumn': {
      if (!TOGGLEABLE_COLUMNS.includes(action.column)) {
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
 * @returns {import("./store.mjs").PersistedLayout}
 */
export function restorePanelState(values) {
  const colWidths = values['layout.colWidths']
  const upperCollapsed = values['layout.upperCollapsed']
  const fileView = values['layout.fileView']
  const saved = values['layout.visibleColumns']
  const visibleColumns = { ...DEFAULT_VISIBILITY }
  for (const col of TOGGLEABLE_COLUMNS) {
    if (typeof saved?.[col] === 'boolean') visibleColumns[col] = saved[col]
  }
  const order = values['layout.columnOrder']
  const validOrder = Array.isArray(order) && order.length === DEFAULT_ORDER.length &&
    DEFAULT_ORDER.every((col) => order.includes(col))
  const regionSplit = values['layout.regionSplit']
  return {
    colWidths:
      colWidths !== null && typeof colWidths === 'object' && !Array.isArray(colWidths)
        ? Object.fromEntries(
            Object.entries(colWidths).filter(([, width]) => typeof width === 'number' && Number.isFinite(width))
          )
        : {},
    upperCollapsed: upperCollapsed === true,
    lowerCollapsed: values['layout.lowerCollapsed'] === true,
    fileView: typeof fileView === 'string' && FILE_VIEWS.has(fileView) ? fileView : 'tree',
    visibleColumns,
    columnOrder: validOrder ? [...order] : [...DEFAULT_ORDER],
    // Only a finite number is a layout value; anything else falls back to the default split.
    regionShare:
      typeof regionSplit === 'number' && Number.isFinite(regionSplit)
        ? clampShare(regionSplit)
        : DEFAULT_LOWER_SHARE
  }
}
