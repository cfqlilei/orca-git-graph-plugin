// Panel state reducer (REQ-008 / REQ-010 / REQ-011, plan §6.2.3 CMP-008): the html panel has no
// runtime test kit (F-008), so every transition the components panel performed with atoms lives
// here as a pure function over one state object. The view layer only dispatches actions.
// Persistence: the six layout keys keep the exact names the components panel used, so a user's
// remembered layout survives the carrier switch (plan §6.2.3 persist section).

/** Persisted layout keys (storage-scope atoms in the components panel). */
export const PERSIST_KEYS = [
  'layout.widthPreset',
  'layout.colWidths',
  'layout.upperCollapsed',
  'layout.lowerCollapsed',
  'layout.fileView',
  'layout.laneTier',
  'layout.visibleColumns'
]

/** Column ids the visibility toggle knows; every other id is ignored. */
const TOGGLEABLE_COLUMNS = new Set(['changes'])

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

/** Idle diff state. */
function idleDiff() {
  return { status: 'idle', hunks: [], hasMore: false, cursor: null, truncated: false, error: null }
}

/**
 * Fresh panel state (persisted fields take the restore values, everything else is idle).
 * @param {object} [persisted] restored layout values (see restorePanelState)
 * @returns {object}
 */
export function initialPanelState(persisted = {}) {
  return {
    workspaceId: null,
    repos: [],
    repoKey: null,
    branchList: [],
    branchFilter: 'all',
    commits: [],
    nextCursor: null,
    pageStart: 0,
    wip: null,
    loading: false,
    loadingMore: false,
    error: null,
    search: '',
    caseSensitive: false,
    regexOn: false,
    searchInvalid: false,
    searchError: '',
    selectedSha: null,
    selectSeq: 0,
    highlightSha: null,
    emphasizeLane: null,
    expandedRefsSha: null,
    revealedSha: null,
    files: idleFiles(),
    selectedFile: null,
    diff: idleDiff(),
    diffMode: 'side-by-side',
    collapsedDirs: new Set(),
    prefWarning: null,
    widthPreset: persisted.widthPreset ?? 'normal',
    colWidths: persisted.colWidths ?? {},
    upperCollapsed: persisted.upperCollapsed ?? false,
    lowerCollapsed: persisted.lowerCollapsed ?? false,
    fileView: persisted.fileView ?? 'tree',
    laneTier: persisted.laneTier ?? 0,
    visibleColumns: persisted.visibleColumns ?? { changes: false },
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
    case 'workspace':
      return { ...state, workspaceId: action.workspaceId }
    case 'reposLoaded':
      return { ...state, repos: action.repos }
    case 'repoSwitch':
      return {
        ...state,
        repoKey: action.repoKey,
        branchFilter: 'all',
        search: '',
        selectedSha: null,
        highlightSha: null,
        emphasizeLane: null,
        expandedRefsSha: null,
        files: idleFiles(),
        selectedFile: null,
        diff: idleDiff(),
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
        diff: idleDiff(),
        collapsedDirs: new Set()
      }
    case 'rowsLoaded':
      return {
        ...state,
        commits: action.commits,
        nextCursor: action.nextCursor ?? null,
        highlightSha: action.highlightSha ?? null,
        expandedRefsSha: null,
        emphasizeLane: null
      }
    case 'wipLoaded':
      return { ...state, wip: action.wip }
    case 'branchSwitch':
      return { ...state, branchFilter: action.branch }
    case 'loading':
      return { ...state, loading: action.loading }
    case 'loadingMore':
      return { ...state, loadingMore: action.loadingMore }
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
    // ---- paging ----
    case 'loadMore':
      if (state.nextCursor === null) {
        return state
      }
      return { ...state, loadingMore: true }
    case 'loadPage':
      // `keepSelection` re-fetches the page the panel is already on (the changes column turned on,
      // which changes what the page must carry); a paging move still drops the selection.
      return {
        ...state,
        loadingMore: true,
        pageStart: action.cursor,
        selectedSha: action.keepSelection === true ? state.selectedSha : null,
        highlightSha: null,
        expandedRefsSha: null,
        emphasizeLane: null
      }
    case 'pageLoaded':
      return { ...state, nextCursor: action.nextCursor, loadingMore: false }
    // ---- selection / linkage ----
    case 'selectRow':
      if (state.selectedSha === action.sha) {
        return state
      }
      return {
        ...state,
        selectedSha: action.sha,
        selectSeq: state.selectSeq + 1,
        highlightSha: null,
        emphasizeLane: null,
        revealedSha: null,
        files: { status: 'loading', files: [], summary: null, error: null },
        selectedFile: null,
        diff: idleDiff()
      }
    case 'shaPress':
      return {
        ...state,
        revealedSha: action.sha === action.wipSha ? action.wipLabel : action.sha,
        highlightSha: null,
        emphasizeLane: null
      }
    case 'dismissSha':
      return state.revealedSha === null ? state : { ...state, revealedSha: null }
    case 'refHighlight':
      if (state.highlightSha === action.sha && state.emphasizeLane !== null) {
        return { ...state, highlightSha: null, emphasizeLane: null }
      }
      return {
        ...state,
        highlightSha: action.sha,
        emphasizeLane: action.lane ?? null
      }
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
      return { ...state, files: { status: 'loading', files: [], summary: null, error: null }, selectedFile: null, diff: idleDiff() }
    case 'filesLoaded':
      return {
        ...state,
        files: { status: 'ready', files: action.files, summary: action.summary ?? null, error: null }
      }
    case 'filesError':
      return { ...state, files: { status: 'error', files: [], summary: null, error: action.error } }
    case 'selectFile':
      return {
        ...state,
        selectedFile: action.path,
        diff: { status: 'loading', hunks: [], hasMore: false, cursor: null, truncated: false, error: null }
      }
    case 'diffLoaded':
      return {
        ...state,
        diff: {
          status: 'ready',
          hunks: action.append ? [...state.diff.hunks, ...action.hunks] : action.hunks,
          hasMore: action.hasMore,
          cursor: action.cursor,
          truncated: action.append ? state.diff.truncated || action.truncated : action.truncated,
          error: null
        }
      }
    case 'diffError':
      return { ...state, diff: { ...state.diff, status: 'error', error: action.error } }
    case 'toggleDir': {
      const next = new Set(state.collapsedDirs)
      if (next.has(action.path)) {
        next.delete(action.path)
      } else {
        next.add(action.path)
      }
      return { ...state, collapsedDirs: next }
    }
    case 'setDiffMode':
      return { ...state, diffMode: action.mode }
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
 * @returns {{widthPreset: string, colWidths: Record<string, number>, upperCollapsed: boolean, lowerCollapsed: boolean, fileView: string, laneTier: number, visibleColumns: {changes: boolean}}}
 */
export function restorePanelState(values) {
  const preset = values['layout.widthPreset']
  const colWidths = values['layout.colWidths']
  const upperCollapsed = values['layout.upperCollapsed']
  const fileView = values['layout.fileView']
  const laneTier = values['layout.laneTier']
  const visibleColumns = values['layout.visibleColumns']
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
    laneTier: typeof laneTier === 'number' && Number.isInteger(laneTier) && laneTier >= 0 ? laneTier : 0,
    visibleColumns: {
      changes: visibleColumns !== null && typeof visibleColumns === 'object' && visibleColumns.changes === true
    }
  }
}
