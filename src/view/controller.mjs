// Panel controller (P4/P5 data plane): the async flows the components panel ran from atoms — load
// all, per-repo load, selection with the linked file list, paging, debounced search, layout
// persistence, the host git-change event and opening a file diff in the editor. Everything goes
// through injected ports (api, state getter, dispatch, timers), so the whole data plane is testable
// without a frame (F-008). The worker request names and inputs stay the panel's own protocol
// (REQ-015).
import { autofitWidth, isDoubleClick } from '../logic/col-autofit.mjs'
import { LANE_TIERS, layoutLanes, layoutSeed } from '../logic/lane-layout.mjs'
import { pickRemoteUrl } from '../logic/remote-url.mjs'
import { compileSearch } from '../logic/search-matcher.mjs'
import { stringsFor } from '../i18n.mjs'
import { LANE_PALETTE_SIZE } from '../graph/palette.mjs'
import { classifyError, errorKindOfPing } from '../logic/error-kind.mjs'
import { PERSIST_KEYS, restorePanelState } from '../state/store.mjs'
import { autofitRowsOf, layoutInputOf, searchParamOf, wipVisibleOf } from '../state/select.mjs'
import { rowsOf } from '../state/rows.mjs'
import { loadGraphInput } from '../host/api.mjs'

/** Commits rendered per page (the components panel's paged window). */
export const PAGE_ROWS = 50

/** Search input debounce (ms). */
export const SEARCH_DEBOUNCE_MS = 300

/** Git-change reload debounce (ms): one reload per burst of .git writes. */
export const GIT_CHANGED_DEBOUNCE_MS = 300

/** Uniform error-message extraction. */
function errorOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Workspace identity for switch detection: id + branch + display name. Terminals are excluded on
 * purpose, so terminal open/close/rename events (and the subscription replay) are a no-op. A
 * workspace without an exposed id (frame projection) degrades to branch + display name.
 * @param {object|null} context focused workspace context
 * @returns {string|null} signature, null when nothing is focused
 */
function workspaceSignature(context) {
  if (!context) {
    return null
  }
  return `${context.workspaceId ?? ''}|${context.branch ?? ''}|${context.displayName ?? ''}`
}

/**
 * Build the panel controller over the injected ports.
 * @param {object} ports
 * @param {object} ports.api host adapter (host/api.mjs createApi)
 * @param {() => object} ports.getState current panel state
 * @param {(action: object) => void} ports.dispatch reducer dispatch
 * @param {() => string} ports.locale current UI locale
 * @param {{setTimeout: Function, clearTimeout: Function}} [ports.timers] timer port
 * @param {number} [ports.gitChangedDebounceMs] git-change debounce override (tests)
 * @returns {object} controller actions
 */
export function createController(ports) {
  const { api, getState, dispatch, locale } = ports
  const timers = ports.timers ?? { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout }
  const gitChangedDebounceMs = ports.gitChangedDebounceMs ?? GIT_CHANGED_DEBOUNCE_MS
  /** Pending search debounce timer. */
  let searchTimer = null
  /** Pending git-change debounce timer. */
  let gitTimer = null
  /** Previous column-name press (paired into a fit/tier cycle double press). */
  let lastFitPress = null
  /** Workspace generation: a switch bumps it so every in-flight load can tell it is stale. */
  let workspaceGen = 0
  /** Signature of the workspace the panel last loaded (null before the first load, and when none is focused). */
  let loadedSignature = null
  /** Cross-page layout seeds by page cursor: the seed a page renders with (from the page before it). */
  const seedByCursor = new Map()
  /** Repository key whose remote URL was already read in this session (null before the first read). */
  let remoteLoadedFor = null

  /** Whether a flow that captured `gen` was overtaken by a workspace switch. */
  function stale(gen) {
    return gen !== workspaceGen
  }

  /**
   * Seed the next page inherits from this one: the same flow the view lays out (WIP row included),
   * reduced to slot expectations, leaving child edges and the width floor.
   * @param {Array} commits page rows as the view receives them
   * @returns {object} layoutSeed result
   */
  function seedOfPage(commits) {
    const state = getState()
    const headSha = state.repos.find((repo) => repo.key === state.repoKey)?.head ?? null
    const flow = layoutInputOf(commits, { wipVisible: wipVisibleOf(state.wip, headSha), headSha })
    return layoutSeed(layoutLanes(flow, { paletteSize: LANE_PALETTE_SIZE }))
  }

  /** Remember what the page starting at `nextCursor` inherits from the page just landed. */
  function rememberSeed(result) {
    if (result.nextCursor !== null) {
      seedByCursor.set(result.nextCursor, seedOfPage(result.commits))
    }
  }

  /** Locale-aware string pack at call time (locale never changes within one panel run). */
  function strings() {
    return stringsFor(locale())
  }

  /** Lane index of one row on the current page, or null when the row is not in the page graph. */
  function laneOf(sha) {
    const state = getState()
    const headSha = state.repos.find((repo) => repo.key === state.repoKey)?.head ?? null
    const flow = layoutInputOf(state.commits, { wipVisible: wipVisibleOf(state.wip, headSha), headSha })
    const layout = layoutLanes(flow, { paletteSize: LANE_PALETTE_SIZE })
    for (const item of layout.items) {
      if (item.sha === sha) {
        return item.laneIndex
      }
    }
    return null
  }

  /** graph.load input with the current workspace, branch anchor, compiled search and statistics flag. */
  function graphInput(cursor, branchOverride) {
    const state = getState()
    const compiled = compileSearch(state.search, { caseSensitive: state.caseSensitive, regex: state.regexOn })
    return loadGraphInput({
      workspaceId: state.workspaceId,
      repoKey: state.repoKey,
      cursor,
      limit: PAGE_ROWS,
      branch: branchOverride ?? state.branchFilter,
      includeStatistics: state.visibleColumns.changes,
      search: searchParamOf(compiled, state.caseSensitive)
    })
  }

  /**
   * Files of the selected commit/WIP: WIP reuses the loaded wip.status (no duplicate request).
   * @param {string} sha selected row ('WIP' or a full commit sha)
   * @param {number} [gen] workspace generation the call belongs to
   */
  async function loadFilesFor(sha, gen = workspaceGen) {
    const state = getState()
    if (state.repoKey === null) {
      return
    }
    dispatch({ type: 'filesLoading' })
    if (sha === 'WIP') {
      const wip = state.wip
      if (wip === null) {
        return
      }
      dispatch({
        type: 'filesLoaded',
        files: wip.files.map((file) => ({
          path: file.path,
          status: file.untracked ? 'A' : (file.staged ?? file.unstaged ?? 'M'),
          add: null,
          del: null,
          noStat: true,
          // Staged side first: the diff opens the index when the row has one (plan D-02 / 3A)
          staged: file.staged !== null
        })),
        summary: wip.summary
      })
      return
    }
    try {
      const result = await api.request('commit.files', { workspaceId: state.workspaceId, repoKey: state.repoKey, sha })
      if (stale(gen) || getState().selectedSha !== sha) {
        return
      }
      dispatch({ type: 'filesLoaded', files: result.files, summary: result.summary })
    } catch (error) {
      if (stale(gen) || getState().selectedSha !== sha) {
        return
      }
      dispatch({ type: 'filesError', error: errorOf(error) })
    }
  }

  /**
   * Open one file's diff in an Orca editor tab (REQ-001 / REQ-002). The host owns the commit vs
   * parent and worktree vs index resolution, so this is one worker request; a failure lands in the
   * one-line `openError` notice and is replaced by the next click.
   * @param {string} sha selected row ('WIP' or a full commit sha)
   * @param {string} path repository-relative file path
   * @param {boolean} staged WIP rows: whether the row has a staged side
   * @param {number} [gen] workspace generation the call belongs to
   */
  async function openFileDiff(sha, path, staged, gen = workspaceGen) {
    const state = getState()
    if (state.repoKey === null || typeof sha !== 'string' || sha === '') {
      return
    }
    dispatch({ type: 'selectFile', path })
    dispatch({ type: 'openFileDiffCleared' })
    try {
      await api.request('file.openDiff', {
        workspaceId: state.workspaceId,
        repoKey: state.repoKey,
        sha,
        path,
        staged: staged === true
      })
    } catch (error) {
      // A click from a row or workspace the panel has since left must not paint its error here
      if (stale(gen) || getState().selectedSha !== sha) {
        return
      }
      dispatch({ type: 'openFileDiffFailed', error: errorOf(error) })
    }
  }

  /**
   * Footer workspace path for the focused workspace. The worker resolves the focus itself (the
   * frame context can reach the panel without an id), so the request names no workspace id.
   * Display-only metadata, so a failed read leaves `workspacePath` null instead of stopping the
   * graph load (D-001).
   * @param {number} gen workspace generation the call belongs to
   */
  async function loadWorkspaceLocation(gen) {
    try {
      const result = await api.request('workspace.location', {})
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'workspaceLocation', path: result.path })
    } catch {
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'workspaceLocation', path: null })
    }
  }

  /**
   * Footer remote URL of one repository: one read per repository key. Display-only metadata, so a
   * failed read leaves `remoteUrl` null and hides the toggle (D-002). The key is recorded only
   * when an answer applies, so a read overtaken by a switch is retried by the next load. The
   * repoKey re-check keeps a slow answer for the previous repository from painting its address
   * onto the newly selected one (the generation alone only guards workspace switches).
   * @param {string} key repository key
   * @param {number} gen workspace generation the call belongs to
   */
  async function loadRemote(key, gen) {
    if (remoteLoadedFor === key) {
      return
    }
    const state = getState()
    try {
      const result = await api.request('repo.remote', { workspaceId: state.workspaceId, repoKey: key })
      if (stale(gen) || getState().repoKey !== key) {
        return
      }
      remoteLoadedFor = key
      dispatch({ type: 'remoteLoaded', repoKey: key, url: pickRemoteUrl(result.remotes) })
    } catch {
      if (stale(gen) || getState().repoKey !== key) {
        return
      }
      remoteLoadedFor = key
      dispatch({ type: 'remoteLoaded', repoKey: key, url: null })
    }
  }

  /**
   * One repository's data plane: branches + page + wip, then the default selection.
   * @param {string} key repository key
   * @param {string} branch branch filter
   * @param {number} cursor page start
   * @param {number} [gen] workspace generation the call belongs to
   */
  async function loadRepo(key, branch, cursor = 0, gen = workspaceGen) {
    const state = getState()
    // A repository/branch anchor restarts the paging window: no previous page feeds this one
    seedByCursor.clear()
    const [branchesResult, graphResult, wipResult] = await Promise.all([
      api.request('branches.list', { workspaceId: state.workspaceId, repoKey: key }),
      api.request('graph.load', graphInput(cursor, branch)),
      api.request('wip.status', { workspaceId: state.workspaceId, repoKey: key })
    ])
    if (stale(gen)) {
      return
    }
    dispatch({ type: 'repoLoaded', repoKey: key, branchList: branchesResult.branches })
    let highlightSha = null
    if (branch !== 'all' && branch !== 'current') {
      highlightSha = branchesResult.branches.find((item) => item.name === branch)?.sha ?? null
    }
    dispatch({ type: 'wipLoaded', wip: wipResult })
    dispatch({
      type: 'rowsLoaded',
      commits: graphResult.commits,
      nextCursor: graphResult.nextCursor,
      cursor,
      highlightSha
    })
    rememberSeed(graphResult)
    if (stale(gen)) {
      return
    }
    const head = getState().repos.find((repo) => repo.key === key)?.head ?? null
    const wipVisible = wipVisibleOf(wipResult, head)
    const target = wipVisible ? 'WIP' : (head ?? graphResult.commits[0]?.sha ?? null)
    if (target !== null) {
      await selectRow(target, gen)
    } else {
      dispatch({ type: 'clearSelection' })
    }
    // Footer remote metadata: independent of the page load and never rejecting (D-002).
    await loadRemote(key, gen)
  }

  /**
   * Select a row: upper-region selection and the linked lower-region file load.
   * @param {string} sha row sha
   * @param {number} [gen] workspace generation the call belongs to
   */
  async function selectRow(sha, gen = workspaceGen) {
    if (getState().selectedSha === sha) {
      return
    }
    dispatch({ type: 'selectRow', sha })
    await loadFilesFor(sha, gen)
  }

  /** Full load: context → capability probe → repository scan → default root repo. */
  async function loadAll() {
    const gen = ++workspaceGen
    // The paging window belongs to the previous workspace: its seeds cannot feed this one
    seedByCursor.clear()
    // A full reload (toolbar refresh included) re-reads the remote: remote config changes rarely,
    // but an explicit refresh is the user's manual path to see them (plan §6.3.3 refresh table).
    remoteLoadedFor = null
    dispatch({ type: 'loading', loading: true })
    dispatch({ type: 'clearError' })
    try {
      const context = await api.readContext()
      if (stale(gen)) {
        return
      }
      // Record what this load stands for: the subscription replay and repeated events compare
      // against it, so only a real workspace switch reaches the data plane.
      loadedSignature = workspaceSignature(context)
      if (!context) {
        dispatch({ type: 'error', kind: 'noContext', detail: '' })
        return
      }
      // The path read names no panel-side workspace id: start it before any branch decision so a
      // context without one (folder project workspace) still gets a path. Each branch dispatches
      // its reset synchronously right after this, so the answer lands after the reset and survives.
      const location = loadWorkspaceLocation(gen)
      // A frame context without a workspace id is a folder project workspace: the frame projection
      // strips path-bearing raw ids, so the panel cannot name it, and it is never a git repository.
      // It takes the folder empty state with a null id and the path the worker resolved itself.
      if (typeof context.workspaceId !== 'string') {
        dispatch({ type: 'workspaceReset' })
        remoteLoadedFor = null
        dispatch({ type: 'folderWorkspace', workspaceId: null })
        await location
        return
      }
      // A folder workspace is never a git repository and the host refuses every git call on it
      // (F-006), so the panel shows the dedicated empty state without probing.
      if (context.workspaceId.startsWith('folder:')) {
        // A refresh can land here without a switch event: drop the previous session first so the
        // lower region cannot keep rendering the old workspace's files (the reverse of D-004).
        dispatch({ type: 'workspaceReset' })
        remoteLoadedFor = null
        dispatch({ type: 'folderWorkspace', workspaceId: context.workspaceId })
        // The footer still shows the folder path; folder workspaces have no remote row.
        await location
        return
      }
      dispatch({ type: 'workspace', workspaceId: context.workspaceId })
      // Footer path metadata rides ahead of the probe: a failed read does not stop the load (D-001).
      await location
      if (stale(gen)) {
        return
      }
      const ping = await api.request('ping', { workspaceId: context.workspaceId })
      if (stale(gen)) {
        return
      }
      const probe = errorKindOfPing(ping)
      if (probe !== null) {
        dispatch({ type: 'error', kind: probe, detail: '' })
        return
      }
      const scan = await api.request('repos.scan', { workspaceId: context.workspaceId })
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'reposLoaded', repos: scan.repos })
      const root = scan.repos.find((repo) => repo.relPath === '') ?? scan.repos[0]
      if (!root) {
        dispatch({ type: 'repoSwitch', repoKey: null })
        dispatch({ type: 'rowsLoaded', commits: [], nextCursor: null, cursor: 0 })
        dispatch({ type: 'wipLoaded', wip: null })
        return
      }
      dispatch({ type: 'repoSelected', repoKey: root.key })
      const state = getState()
      await loadRepo(root.key, state.branchFilter, 0, gen)
    } catch (error) {
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    } finally {
      // The finally of an overtaken load must not clear the loading flag of the new one.
      if (!stale(gen)) {
        dispatch({ type: 'loading', loading: false })
      }
    }
  }

  /** Switch repository: reset filter, search and session state, then load. */
  async function switchRepo(key) {
    const gen = workspaceGen
    dispatch({ type: 'loading', loading: true })
    dispatch({ type: 'clearError' })
    dispatch({ type: 'repoSwitch', repoKey: key })
    try {
      await loadRepo(key, 'all', 0, gen)
    } catch (error) {
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    } finally {
      if (!stale(gen)) {
        dispatch({ type: 'loading', loading: false })
      }
    }
  }

  /** Switch branch: reload anchored to the target tip and highlight it. */
  async function switchBranch(branch) {
    const state = getState()
    if (state.repoKey === null) {
      return
    }
    const gen = workspaceGen
    dispatch({ type: 'loading', loading: true })
    dispatch({ type: 'clearError' })
    dispatch({ type: 'branchSwitch', branch })
    try {
      await loadRepo(state.repoKey, branch, 0, gen)
    } catch (error) {
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    } finally {
      if (!stale(gen)) {
        dispatch({ type: 'loading', loading: false })
      }
    }
  }

  /**
   * Paging: the cursor page replaces the render (window browsing, both directions).
   * @param {number} cursor page start
   * @param {{keepSelection?: boolean}} options `keepSelection` keeps the selected row across a
   *   re-fetch of the page the panel is already on
   */
  async function loadPage(cursor, options = {}) {
    const state = getState()
    if (state.repoKey === null) {
      return
    }
    const gen = workspaceGen
    // The page renders with the seed its predecessor recorded (none for the newest page)
    const seed = seedByCursor.get(cursor) ?? null
    dispatch({ type: 'loadPage', cursor, keepSelection: options.keepSelection === true })
    try {
      const result = await api.request('graph.load', graphInput(cursor))
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'rowsLoaded', commits: result.commits, nextCursor: result.nextCursor, cursor, pageSeed: seed })
      dispatch({ type: 'pageLoaded', nextCursor: result.nextCursor })
      rememberSeed(result)
    } catch (error) {
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    } finally {
      if (!stale(gen)) {
        dispatch({ type: 'loadingMore', loadingMore: false })
      }
    }
  }

  /** Older page (the stored next cursor) / newer page (one window back). */
  function loadOlder() {
    const cursor = getState().nextCursor
    return cursor === null ? Promise.resolve() : loadPage(cursor)
  }

  function loadNewer() {
    return loadPage(Math.max(0, getState().pageStart - PAGE_ROWS))
  }

  /** Search re-fetch: graph.load only, with the current compiled search. */
  async function runSearch() {
    const state = getState()
    if (state.repoKey === null) {
      return
    }
    const compiled = compileSearch(state.search, { caseSensitive: state.caseSensitive, regex: state.regexOn })
    if (!compiled.ok) {
      return
    }
    const gen = workspaceGen
    // A search re-fetch returns to the newest page: the paging window restarts
    seedByCursor.clear()
    dispatch({ type: 'loading', loading: true })
    try {
      const result = await api.request('graph.load', graphInput(0))
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'rowsLoaded', commits: result.commits, nextCursor: result.nextCursor, cursor: 0 })
      dispatch({ type: 'pageLoaded', nextCursor: result.nextCursor })
      rememberSeed(result)
      dispatch({ type: 'clearSelection' })
    } catch (error) {
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    } finally {
      if (!stale(gen)) {
        dispatch({ type: 'loading', loading: false })
      }
    }
  }

  /** Search scheduling: an invalid regex flags the red border and blocks requests; clearing runs at once. */
  function scheduleSearch(immediate) {
    const state = getState()
    const compiled = compileSearch(state.search, { caseSensitive: state.caseSensitive, regex: state.regexOn })
    if (searchTimer !== null) {
      timers.clearTimeout(searchTimer)
      searchTimer = null
    }
    if (!compiled.ok) {
      dispatch({ type: 'searchInvalid', error: compiled.error })
      return
    }
    if (immediate) {
      void runSearch()
      return
    }
    searchTimer = timers.setTimeout(() => {
      searchTimer = null
      void runSearch()
    }, SEARCH_DEBOUNCE_MS)
  }

  /** Search input change (300 ms debounce; clearing reloads immediately). */
  function searchInput(value) {
    dispatch({ type: 'searchInput', value })
    scheduleSearch(value === '')
  }

  /** Case-sensitivity toggle: re-runs at once. */
  function caseToggle() {
    dispatch({ type: 'searchToggleCase' })
    scheduleSearch(true)
  }

  /** Regex toggle: re-runs at once. */
  function regexToggle() {
    dispatch({ type: 'searchToggleRegex' })
    scheduleSearch(true)
  }

  /** Persist one layout key; a failure keeps the in-memory value and surfaces the notice. */
  async function persist(key, value) {
    try {
      await api.storageSet(key, value)
    } catch (error) {
      dispatch({ type: 'prefWarning', message: errorOf(error) })
    }
  }

  /** Restore the persisted layout fields before the first render. */
  async function restoreLayout() {
    const values = {}
    for (const key of PERSIST_KEYS) {
      values[key] = await api.storageGet(key)
    }
    return restorePanelState(values)
  }

  /** Set/clear one column fit override and persist the map (the layout-memory action). */
  async function applyColWidth(colId, width) {
    dispatch({ type: 'setColWidth', colId, width })
    await persist('layout.colWidths', getState().colWidths)
  }

  /** Cycle the lane density tier and persist it; the tier is the graph column's only geometry. */
  async function cycleTier(tierCount) {
    if (getState().colWidths.graph !== undefined) {
      dispatch({ type: 'setColWidth', colId: 'graph', width: null })
    }
    dispatch({ type: 'cycleLaneTier', tierCount })
    await persist('layout.laneTier', getState().laneTier)
    await persist('layout.colWidths', getState().colWidths)
  }

  /**
   * Fit one column to its page content, or restore its preset width when an override already
   * exists (DP-20261130-03 REQ-002 handle double press). The graph column has no content metric:
   * naming or double-pressing it cycles the lane tier instead (plan §6.2.3 item 2, the column-name
   * gesture), so it never gets a fit width.
   * @param {string} colId metric column id or 'graph'
   */
  function fitColumn(colId) {
    if (colId === 'graph') {
      void cycleTier(LANE_TIERS.length)
      return
    }
    const state = getState()
    if (state.colWidths[colId] !== undefined) {
      void applyColWidth(colId, null)
      return
    }
    const rows = autofitRowsOf(
      rowsOf(state.commits, {
        headSha: state.repos.find((repo) => repo.key === state.repoKey)?.head ?? null,
        branchList: state.branchList,
        repoBranch: state.repos.find((repo) => repo.key === state.repoKey)?.branch ?? null,
        wip: state.wip,
        wipVisible: wipVisibleOf(state.wip, state.repos.find((repo) => repo.key === state.repoKey)?.head ?? null),
        wipLabel: strings().ui.wipRowMessage
      })
    )
    const width = autofitWidth(rows, colId)
    if (width > 0) {
      void applyColWidth(colId, width)
    }
  }

  /** Layout actions: each writes its key back to storage (TC-010). */
  return {
    loadAll,
    switchRepo,
    switchBranch,
    loadOlder,
    loadNewer,
    searchInput,
    caseToggle,
    regexToggle,
    restoreLayout,
    /** Row select with the linked lower-region load (repeat press on the same row is a no-op). */
    selectRow,
    /** Message-cell press: select the row (the reducer keeps a repeat press a no-op). */
    async rowPress(sha) {
      await selectRow(sha)
    },
    /** Short-SHA press: reveal the full SHA (the guest denies the async clipboard API, D-005). */
    async shaPress(sha) {
      const state = getState()
      dispatch({ type: 'shaPress', sha, wipSha: 'WIP', wipLabel: strings().ui.wipRowMessage })
      if (state.selectedSha !== sha) {
        await selectRow(sha)
      }
    },
    /** Notice dismiss: clears the revealed SHA (the reducer keeps a no-op press a no-op). */
    dismissShaReveal() {
      dispatch({ type: 'dismissSha' })
    },
    /** Ref badge press: highlight the row and emphasize its lane (same target cancels). */
    refHighlight(sha) {
      dispatch({ type: 'refHighlight', sha, lane: laneOf(sha) })
    },
    /**
     * Worktree marker press: the icon marks a checkout, so it only highlights the row and
     * emphasizes its lane (DP-20261130-03 REQ-006) and never reveals the SHA. A row that is not
     * on the page has no lane to emphasize, so nothing changes.
     * @param {string} sha row sha
     */
    worktreePress(sha) {
      const lane = laneOf(sha)
      if (lane === null) {
        return
      }
      dispatch({ type: 'refHighlight', sha, lane })
    },
    /**
     * Column-name press (paired double press): a metric column toggles its autofit override, the
     * graph column cycles the lane tier (the components table's gestures, REQ-005 / REQ-014).
     * @param {string} colId metric column id or 'graph'
     */
    colFitPress(colId) {
      const now = Date.now()
      if (!isDoubleClick(lastFitPress, now, colId)) {
        lastFitPress = { colId, time: now }
        return
      }
      lastFitPress = null
      fitColumn(colId)
    },
    /**
     * Fit one column at once (the handle double press): autofit when no override exists, restore
     * the preset width when one does; the graph column cycles the lane tier instead. It never
     * touches the column-name pairing state.
     * @param {string} colId metric column id or 'graph'
     */
    fitColumn,
    /** Refs '+N' toggle (single row open). */
    toggleRefsExpand(sha) {
      dispatch({ type: 'toggleRefsExpand', sha })
    },
    /** File press: opens that file's diff in an editor tab (the row highlight marks the last click). */
    openFileDiff,
    /** Retry the selected row's file list. */
    async retryFiles() {
      const state = getState()
      if (state.selectedSha !== null) {
        await loadFilesFor(state.selectedSha)
      }
    },
    /** Directory collapse/expand. */
    toggleDir(path) {
      dispatch({ type: 'toggleDir', path })
    },
    /** Layout actions (persist on change). */
    async setWidthPreset(preset) {
      dispatch({ type: 'setWidthPreset', preset })
      await persist('layout.widthPreset', preset)
    },
    async setColWidth(colId, width) {
      await applyColWidth(colId, width)
    },
    /** Clear every column-width override and persist the empty map (the toolbar reset entry). */
    async resetColWidths() {
      dispatch({ type: 'resetColWidths' })
      await persist('layout.colWidths', getState().colWidths)
    },
    async toggleUpperCollapsed() {
      dispatch({ type: 'toggleUpperCollapsed' })
      await persist('layout.upperCollapsed', getState().upperCollapsed)
    },
    async toggleLowerCollapsed() {
      dispatch({ type: 'toggleLowerCollapsed' })
      await persist('layout.lowerCollapsed', getState().lowerCollapsed)
    },
    async setFileView(view) {
      dispatch({ type: 'setFileView', view })
      await persist('layout.fileView', view)
    },
    /**
     * Toggle one column's visibility and persist it: showing the changes column re-fetches the
     * current page (its statistics ride the graph.load request), hiding only re-renders
     * (DP-20261130-03 REQ-004 / REQ-005). An unknown column id changes nothing.
     * @param {string} colId column id ('changes' is the only toggleable one)
     */
    async toggleColumn(colId) {
      const before = getState().visibleColumns
      dispatch({ type: 'toggleColumn', column: colId })
      const after = getState().visibleColumns
      if (after === before) {
        return
      }
      await persist('layout.visibleColumns', after)
      const state = getState()
      // Only turning a column on changes what the page must carry: the per-commit statistics ride
      // the graph.load request, so the loaded page has none. Hiding costs no request at all.
      if (state.repoKey !== null && after[colId] === true) {
        await loadPage(state.pageStart, { keepSelection: true })
      }
    },
    async cycleLaneTier(tierCount) {
      await cycleTier(tierCount)
    },
    /** Git-change event: reload the current page once the burst settles. */
    onGitChanged(payload) {
      const state = getState()
      if (state.repoKey === null || payload.workspaceId !== state.workspaceId) {
        return
      }
      if (gitTimer !== null) {
        timers.clearTimeout(gitTimer)
      }
      gitTimer = timers.setTimeout(() => {
        gitTimer = null
        const now = getState()
        if (now.repoKey === null) {
          return
        }
        const gen = workspaceGen
        dispatch({ type: 'loading', loading: true })
        loadRepo(now.repoKey, now.branchFilter, 0, gen)
          .catch((error) => {
            if (stale(gen)) {
              return
            }
            dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
          })
          .finally(() => {
            if (!stale(gen)) {
              dispatch({ type: 'loading', loading: false })
            }
          })
      }, gitChangedDebounceMs)
    },
    /**
     * Workspace switch: the focused workspace changed, or its terminals did (which the signature
     * ignores). A switch invalidates every in-flight load, resets the session and reloads; an
     * empty focus clears the panel with the noContext notice and sends no request.
     * @param {{context?: object|null}} payload event payload (a missing context means none)
     */
    onWorkspaceChanged(payload) {
      const next = workspaceSignature(payload?.context ?? null)
      if (next === loadedSignature) {
        return
      }
      loadedSignature = next
      // Bumped here as well: a switch to "no focus" launches no load, so the previous workspace's
      // still-running load must not repaint the cleared panel.
      workspaceGen += 1
      // The remote read is per workspace session: the next load fetches it for the new workspace.
      remoteLoadedFor = null
      // Pending debounces belong to the workspace being left: firing them against the new one
      // would clear its default selection (search) or reload it a second time (git change).
      if (searchTimer !== null) {
        timers.clearTimeout(searchTimer)
        searchTimer = null
      }
      if (gitTimer !== null) {
        timers.clearTimeout(gitTimer)
        gitTimer = null
      }
      dispatch({ type: 'workspaceReset' })
      if (next === null) {
        dispatch({ type: 'error', kind: 'noContext', detail: '' })
        return
      }
      void loadAll()
    },
    /** Theme event: light/dark switch re-renders with the matching palette. */
    setTheme(colorScheme) {
      dispatch({ type: 'setTheme', theme: colorScheme === 'light' ? 'light' : 'dark' })
    },
    /** Dispose pending timers when the panel unmounts. */
    dispose() {
      if (searchTimer !== null) {
        timers.clearTimeout(searchTimer)
        searchTimer = null
      }
      if (gitTimer !== null) {
        timers.clearTimeout(gitTimer)
        gitTimer = null
      }
    }
  }
}
