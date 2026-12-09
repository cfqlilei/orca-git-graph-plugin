// Panel controller (P4/P5 data plane): the async flows the components panel ran from atoms — load
// all, per-repo load, selection with the linked file list, scroll-window block loads, debounced
// search, layout persistence, the host git-change event and opening a file diff in the editor.
// Everything goes through injected ports (api, state getter, dispatch, timers), so the whole data
// plane is testable without a frame (F-008). The worker request names and inputs stay the panel's
// own protocol (REQ-015).
import { autofitWidth, isDoubleClick } from '../logic/col-autofit.mjs'
import { groupsOf } from '../logic/change-groups.mjs'
import { LANE_TIERS, layoutLanes, layoutSeed } from '../logic/lane-layout.mjs'
import { pickRemoteUrl } from '../logic/remote-url.mjs'
import { compileSearch } from '../logic/search-matcher.mjs'
import {
  appendBlock,
  BLOCK_ROWS,
  canPrepend,
  nextAppendCursor,
  nextPrependCursor,
  prependBlock,
  windowStartOf
} from '../logic/window.mjs'
import { stringsFor } from '../i18n.mjs'
import { LANE_PALETTE_SIZE } from '../graph/palette.mjs'
import { classifyError, errorKindOfPing } from '../logic/error-kind.mjs'
import { branchNameErrorKey } from '../logic/branch-name.mjs'
import { PERSIST_KEYS, restorePanelState } from '../state/store.mjs'
import {
  autofitRowsOf,
  branchFocusOf,
  branchLookupOf,
  layoutInputOf,
  refsCellOf,
  refsIconPxOf,
  searchParamOf,
  wipVisibleOf
} from '../state/select.mjs'
import { rowsOf } from '../state/rows.mjs'
import { loadGraphInput } from '../host/api.mjs'

/** Search input debounce (ms). */
export const SEARCH_DEBOUNCE_MS = 300

/** Git-change reload debounce (ms): one reload per burst of .git writes. */
export const GIT_CHANGED_DEBOUNCE_MS = 300

/** Window (ms) after a panel staging write during which the host's git-change event is ignored. */
export const GIT_CHANGED_SUPPRESS_MS = 1500

/** Paths one staging request may carry (the worker contract caps them at the same length). */
const MAX_FILE_PATHS = 2000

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
 * @param {number} [ports.gitChangedSuppressMs] post-write suppression override (tests)
 * @returns {object} controller actions
 */
export function createController(ports) {
  const { api, getState, dispatch, locale } = ports
  const timers = ports.timers ?? {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis)
  }
  const gitChangedDebounceMs = ports.gitChangedDebounceMs ?? GIT_CHANGED_DEBOUNCE_MS
  const gitChangedSuppressMs = ports.gitChangedSuppressMs ?? GIT_CHANGED_SUPPRESS_MS
  /** Pending search debounce timer. */
  let searchTimer = null
  /** Pending git-change debounce timer. */
  let gitTimer = null
  /** Previous column-name press (paired into a fit/tier cycle double press). */
  let lastFitPress = null
  /** Workspace generation: a switch bumps it so every in-flight load can tell it is stale. */
  let workspaceGen = 0
  /** Workspace session: bumped only on a real workspace switch, so an in-flight write action can
   *  tell whether the session that started it still owns the panel (a same-session reload must not
   *  discard its result). */
  let sessionGen = 0
  /** Signature of the workspace the panel last loaded (null before the first load, and when none is focused). */
  let loadedSignature = null
  /** Seed each in-window block was laid out with, keyed by the block's raw start (kept across clips). */
  const seedByStart = new Map()
  /** Seed after the window's last block's rows: the seed the next appended block is laid out with. */
  let tailSeed = null
  /** Repository key whose remote URL was already read in this session (null before the first read). */
  let remoteLoadedFor = null
  /** Timestamp until which the panel ignores the host's git-change events (its own write). */
  let suppressGitChangedUntil = 0
  /** Whether a commit-message generation is in flight (single flight; it never takes the write gate). */
  let generatingMessage = false

  /** Drop every block seed record (window reset paths). */
  function resetSeeds() {
    seedByStart.clear()
    tailSeed = null
  }

  /** HEAD sha of the selected repository (the WIP row's parent). */
  function headShaOf(state) {
    return state.repos.find((repo) => repo.key === state.repoKey)?.head ?? null
  }

  /** Whether a flow that captured `gen` was overtaken by a workspace switch. */
  function stale(gen) {
    return gen !== workspaceGen
  }

  /**
   * Raw rows one graph.load answer consumed: the cursor before the answer to the next one when
   * more history follows, the visible rows on the last block (no further append can use it).
   * @param {{commits: Array, nextCursor: number | null}} result graph.load answer
   * @param {number} cursor cursor the answer started at
   * @returns {number}
   */
  function rawOf(result, cursor) {
    return result.nextCursor !== null ? result.nextCursor - cursor : result.commits.length
  }

  /**
   * One window block from a graph.load answer.
   * @param {{commits: Array, nextCursor: number | null}} result graph.load answer
   * @param {number} cursor cursor the answer started at
   * @returns {{start: number, raw: number, commits: Array}}
   */
  function blockOf(result, cursor) {
    return { start: cursor, raw: rawOf(result, cursor), commits: result.commits }
  }

  /** Visible rows of a whole window (the render input). */
  function flatten(blocks) {
    return blocks.flatMap((block) => block.commits)
  }

  /**
   * Seed after laying out one block's rows: append it to the per-block seed chain so the block
   * after it (and the window that later starts at it) continues every lane and color.
   * @param {{start: number, commits: Array}} block window block
   * @param {object | null} seed seed the block's rows are laid out with
   * @param {boolean} wipVisible whether the WIP row belongs to this block's flow (block 0 only)
   * @param {string | null} headSha the WIP row's parent
   * @returns {object} layoutSeed result
   */
  function seedAfterBlock(block, seed, wipVisible, headSha) {
    const flow = layoutInputOf(block.commits, { wipVisible, headSha })
    return layoutSeed(layoutLanes(flow, { paletteSize: LANE_PALETTE_SIZE, seed: seed ?? undefined }))
  }

  /**
   * Window prefix seed: the seed the head block was laid out with (null while the window still
   * starts at the newest row). A head block without a record breaks the incremental invariant,
   * so the flow throws instead of laying the window out unseeded.
   * @param {Array} blocks window blocks newest→oldest
   * @returns {object | null}
   */
  function windowSeedOf(blocks) {
    if (blocks.length === 0) {
      return null
    }
    const seed = seedByStart.get(blocks[0].start)
    if (seed === undefined) {
      throw new Error('window seed missing for block ' + blocks[0].start)
    }
    return seed
  }

  /** Locale-aware string pack at call time (locale never changes within one panel run). */
  function strings() {
    return stringsFor(locale())
  }

  /** Uniform result-line text of one failed request: the host's reason, or the generic prefix. */
  function failureTextOf(error) {
    const text = errorOf(error)
    return text === '' ? strings().ui.actionFailedPrefix : text
  }

  /** graph.load input with the current workspace, branch anchor, compiled search and statistics flag. */
  function graphInput(cursor, branchOverride) {
    const state = getState()
    const compiled = compileSearch(state.search, { caseSensitive: state.caseSensitive, regex: state.regexOn })
    return loadGraphInput({
      workspaceId: state.workspaceId,
      repoKey: state.repoKey,
      cursor,
      limit: BLOCK_ROWS,
      branch: branchOverride ?? state.branchFilter,
      includeStatistics: state.visibleColumns.changes,
      search: searchParamOf(compiled, state.caseSensitive)
    })
  }

  /**
   * Lower-region rows of one wip.status answer: each file expands into its staged and/or changes
   * side (staged rows first), and every row carries the `staged` flag its area implies, so opening
   * its diff asks the host for the matching side (REQ-010).
   * @param {{files: Array<object>, summary: {add: number, mod: number, del: number}}} wip wip.status answer
   * @returns {Array<object>} file row view models
   */
  function wipRowsOf(wip) {
    const groups = groupsOf(wip.files)
    return [...groups.staged, ...groups.changes].map((row) => ({ ...row, staged: row.area === 'staged' }))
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
      dispatch({ type: 'filesLoaded', files: wipRowsOf(wip), summary: wip.summary })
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
   * @param {'staged'|'unstaged'|'untracked'} [area] WIP rows: the side the row renders
   * @param {number} [gen] workspace generation the call belongs to
   */
  async function openFileDiff(sha, path, staged, area, gen = workspaceGen) {
    const state = getState()
    if (state.repoKey === null || typeof sha !== 'string' || sha === '') {
      return
    }
    // One WIP file can carry a staged and a changes row at the same path: the selection key
    // carries the side so only the pressed row highlights (commit rows stay keyed by path).
    dispatch({ type: 'selectFile', path: typeof area === 'string' ? `${area}:${path}` : path })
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
   * One repository's data plane: branches + first window block + wip, then the default selection.
   * Every repository/branch anchor restarts the window at the newest row.
   * @param {string} key repository key
   * @param {string} branch branch filter
   * @param {number} [gen] workspace generation the call belongs to
   */
  async function loadRepo(key, branch, gen = workspaceGen) {
    const state = getState()
    const [branchesResult, graphResult, wipResult] = await Promise.all([
      api.request('branches.list', { workspaceId: state.workspaceId, repoKey: key }),
      api.request('graph.load', graphInput(0, branch)),
      api.request('wip.status', { workspaceId: state.workspaceId, repoKey: key })
    ])
    if (stale(gen)) {
      return
    }
    dispatch({ type: 'repoLoaded', repoKey: key, branchList: branchesResult.branches })
    dispatch({ type: 'wipLoaded', wip: wipResult })
    // A repository/branch anchor restarts the window: the reset drops the expanded refs row, the
    // lane emphasis of the previous window (REQ-013) and every block seed.
    resetSeeds()
    const block = blockOf(graphResult, 0)
    const head = getState().repos.find((repo) => repo.key === key)?.head ?? null
    const wipVisible = wipVisibleOf(wipResult, head, branch)
    // A concrete branch focuses its tip (derived in the view from branchFilter, never stored);
    // all/current have no focus and keep the WIP → HEAD → first-row default selection.
    const focus = branchFocusOf(branch, branchesResult.branches)
    seedByStart.set(0, null)
    tailSeed = seedAfterBlock(block, null, wipVisible, head)
    dispatch({
      type: 'windowLoaded',
      blocks: [block],
      commits: graphResult.commits,
      hasMoreOlder: graphResult.nextCursor !== null,
      windowSeed: windowSeedOf([block]),
      resetView: true
    })
    if (stale(gen)) {
      return
    }
    const target = focus?.sha ?? (wipVisible ? 'WIP' : (head ?? graphResult.commits[0]?.sha ?? null))
    if (target !== null) {
      await selectRow(target, gen)
      // A reload that keeps the WIP row selected reuses the selection, so the row press path above
      // does not refetch its files; the fresh status must still rebuild the list (a refresh after
      // work outside the panel is the common case).
      const wip = getState().wip
      if (getState().selectedSha === 'WIP' && wip !== null) {
        dispatch({ type: 'filesLoaded', files: wipRowsOf(wip), summary: wip.summary })
      }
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
        resetSeeds()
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
      // The write, staging and commit entries are optional: a host without them keeps the whole
      // read surface.
      dispatch({
        type: 'capabilities',
        write: ping?.write === true,
        stage: ping?.stage === true,
        commit: ping?.commit === true
      })
      const scan = await api.request('repos.scan', { workspaceId: context.workspaceId })
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'reposLoaded', repos: scan.repos })
      const root = scan.repos.find((repo) => repo.relPath === '') ?? scan.repos[0]
      if (!root) {
        dispatch({ type: 'repoSwitch', repoKey: null })
        resetSeeds()
        dispatch({ type: 'windowLoaded', blocks: [], commits: [], hasMoreOlder: false, windowSeed: null })
        dispatch({ type: 'wipLoaded', wip: null })
        return
      }
      dispatch({ type: 'repoSelected', repoKey: root.key })
      const state = getState()
      await loadRepo(root.key, state.branchFilter, gen)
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
      await loadRepo(key, 'all', gen)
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
      await loadRepo(state.repoKey, branch, gen)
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
   * One workspace write action (fetch, pull, create/switch branch): root repository only, one at a
   * time. Success reloads the page through the existing loadAll (remote refs and the current
   * branch may both have moved); a failure only lands in the result line, so the name dialog stays
   * open with the host's reason.
   * @param {string} name worker request name
   * @param {object} input request fields beyond workspaceId/repoKey
   * @param {string} doneText localized success line
   * @param {string | null} busyText interim line while the request runs (null keeps the old notice)
   * @returns {Promise<{ok: boolean, error: string}>} outcome; error is '' when there is nothing to show
   */
  async function runAction(name, input, doneText, busyText) {
    const state = getState()
    if (state.repoKey !== '' || state.actionBusy) {
      return { ok: false, error: '' }
    }
    // The session (not the load generation) decides whether this result still belongs on screen: a
    // refresh bumps workspaceGen on every load, but only a workspace switch ends the session.
    const session = sessionGen
    dispatch({ type: 'actionStart' })
    if (busyText !== null) {
      dispatch({ type: 'actionNotice', notice: { tone: 'accent', text: busyText } })
    }
    try {
      await api.request(name, { workspaceId: state.workspaceId, repoKey: state.repoKey, ...input })
    } catch (error) {
      if (session !== sessionGen) {
        return { ok: false, error: '' }
      }
      const message = failureTextOf(error)
      dispatch({ type: 'actionDone', notice: { tone: 'danger', text: message } })
      return { ok: false, error: message }
    }
    // A workspace switch mid-action owns the panel: its reset cleared the busy slot and the new
    // session must not show this workspace's result line or reload a second time.
    if (session !== sessionGen) {
      return { ok: true, error: '' }
    }
    dispatch({ type: 'actionDone', notice: { tone: 'accent', text: doneText } })
    await loadAll()
    return { ok: true, error: '' }
  }

  /**
   * Re-read the WIP status after a panel write and rebuild the lower list while WIP is selected.
   * @param {number} session workspace session that started the write (a switch mid-read owns the panel)
   */
  async function reloadWip(session) {
    const state = getState()
    const wip = await api.request('wip.status', { workspaceId: state.workspaceId, repoKey: state.repoKey })
    if (session !== sessionGen) {
      return
    }
    dispatch({ type: 'wipLoaded', wip })
    if (getState().selectedSha === 'WIP') {
      dispatch({ type: 'filesLoaded', files: wipRowsOf(wip), summary: wip.summary })
    }
  }

  /**
   * One file staging action (stage / unstage / discard): one worker request, then a directed WIP
   * reload — the graph rows do not change when the index does, so the page (scroll and selection)
   * survives. The panel's own write also makes the host emit a git-change event; that event is
   * suppressed for the suppression window so it cannot restart the page the action just kept.
   * A failure lands in the result line and leaves the list untouched.
   * @param {string} name worker request name
   * @param {string[]} paths repository-relative paths (one file, a directory's files or a group)
   * @returns {Promise<{ok: boolean, error: string}>} outcome; error is '' when nothing needs showing
   */
  async function runFileAction(name, paths) {
    const state = getState()
    if (state.repoKey === null || state.actionBusy || paths.length === 0) {
      return { ok: false, error: '' }
    }
    if (paths.length > MAX_FILE_PATHS) {
      const text = strings().ui.actionPathLimit.replace('{max}', String(MAX_FILE_PATHS))
      dispatch({ type: 'actionNotice', notice: { tone: 'danger', text } })
      return { ok: false, error: text }
    }
    // The session (not the load generation) decides whether the result still belongs on screen.
    const session = sessionGen
    dispatch({ type: 'actionStart' })
    try {
      await api.request(name, { workspaceId: state.workspaceId, repoKey: state.repoKey, paths })
    } catch (error) {
      if (session !== sessionGen) {
        return { ok: false, error: '' }
      }
      const message = failureTextOf(error)
      dispatch({ type: 'actionDone', notice: { tone: 'danger', text: message } })
      return { ok: false, error: message }
    }
    if (session !== sessionGen) {
      return { ok: true, error: '' }
    }
    suppressGitChangedUntil = Date.now() + gitChangedSuppressMs
    try {
      await reloadWip(session)
    } catch (error) {
      if (session !== sessionGen) {
        return { ok: false, error: '' }
      }
      const message = failureTextOf(error)
      dispatch({ type: 'actionDone', notice: { tone: 'danger', text: message } })
      return { ok: false, error: message }
    }
    if (session !== sessionGen) {
      return { ok: true, error: '' }
    }
    dispatch({ type: 'actionDone', notice: null })
    return { ok: true, error: '' }
  }

  /**
   * Commit the WIP rows (REQ-016 / REQ-020, plan DP-20261208-02 §6.2.2): an empty index stages
   * every changed path first, then one commit.create. Success reloads the page, selects the new
   * HEAD when the host reports one and clears the result line; a failure only lands in the result
   * line and leaves the list and the message as they were.
   * @param {string} text commit message as typed (trimmed before the request)
   * @returns {Promise<{ok: boolean, sha: string | null, error: string}>} outcome; error is '' when
   *   there is nothing to show (rejected no-op)
   */
  async function commitStaged(text) {
    const state = getState()
    if (state.repoKey === null || state.actionBusy) {
      return { ok: false, sha: null, error: '' }
    }
    const message = typeof text === 'string' ? text.trim() : ''
    if (message === '') {
      return { ok: false, sha: null, error: '' }
    }
    const groups = groupsOf(state.wip?.files ?? [])
    const changes = groups.changes.map((row) => row.path)
    if (groups.staged.length === 0 && changes.length === 0) {
      return { ok: false, sha: null, error: '' }
    }
    if (groups.staged.length === 0 && changes.length > MAX_FILE_PATHS) {
      const limitText = strings().ui.actionPathLimit.replace('{max}', String(MAX_FILE_PATHS))
      dispatch({ type: 'actionNotice', notice: { tone: 'danger', text: limitText } })
      return { ok: false, sha: null, error: limitText }
    }
    // The session (not the load generation) decides whether the result still belongs on screen.
    const session = sessionGen
    const preHead = headShaOf(state)
    let sha = null
    dispatch({ type: 'actionStart' })
    try {
      if (groups.staged.length === 0) {
        await api.request('files.stage', { workspaceId: state.workspaceId, repoKey: state.repoKey, paths: changes })
        if (session !== sessionGen) {
          return { ok: false, sha: null, error: '' }
        }
      }
      const result = await api.request('commit.create', {
        workspaceId: state.workspaceId,
        repoKey: state.repoKey,
        message
      })
      sha = typeof result?.sha === 'string' ? result.sha : null
    } catch (error) {
      if (session !== sessionGen) {
        return { ok: false, sha: null, error: '' }
      }
      const failure = failureTextOf(error)
      dispatch({ type: 'actionDone', notice: { tone: 'danger', text: failure } })
      return { ok: false, sha: null, error: failure }
    }
    if (session !== sessionGen) {
      return { ok: true, sha, error: '' }
    }
    // The commit is this panel's own write: its git-change event must not restart the page the
    // reload below is already rebuilding (the staging actions' suppression window).
    suppressGitChangedUntil = Date.now() + gitChangedSuppressMs
    // The busy slot spans the reload: a second commit must not read the pre-reload WIP list.
    await loadAll()
    if (session !== sessionGen) {
      return { ok: true, sha, error: '' }
    }
    dispatch({ type: 'actionDone', notice: null })
    // 4A: the new commit lands on top and the panel selects it. A host reporting no new HEAD keeps
    // the session's default selection (WIP while changes remain).
    const newHead = headShaOf(getState())
    if (newHead !== null && newHead !== preHead) {
      await selectRow(newHead)
    }
    return { ok: true, sha, error: '' }
  }

  /**
   * Generate one commit message from the staged changes (REQ-017, the host API 1.17 read surface).
   * Single flight: a press while the host still answers is ignored. The call holds no busy slot
   * (the submit button stays usable) and writes no notice: the commit box shows the outcome.
   * @returns {Promise<{ok: boolean, message: string, error: string}>} outcome; error is '' when
   *   nothing needs showing
   */
  async function generateCommitMessage() {
    const state = getState()
    if (state.repoKey === null || generatingMessage) {
      return { ok: false, message: '', error: '' }
    }
    // A workspace switch mid-generation owns the panel: its draft must not receive this answer.
    const session = sessionGen
    generatingMessage = true
    try {
      const result = await api.request('commit.generateMessage', {
        workspaceId: state.workspaceId,
        repoKey: state.repoKey
      })
      if (session !== sessionGen) {
        return { ok: false, message: '', error: '' }
      }
      if (result?.success === true && typeof result.message === 'string') {
        return { ok: true, message: result.message, error: '' }
      }
      return { ok: false, message: '', error: typeof result?.error === 'string' ? result.error : '' }
    } catch (error) {
      if (session !== sessionGen) {
        return { ok: false, message: '', error: '' }
      }
      return { ok: false, message: '', error: failureTextOf(error) }
    } finally {
      generatingMessage = false
    }
  }

  /**
   * Append one older block (scroll near the bottom): request at the window end, append, then
   * extend the per-block seed chain with the new block. A failure keeps the loaded blocks and
   * surfaces the error (no retry).
   */
  async function loadOlderBlock() {
    const state = getState()
    if (state.repoKey === null || state.loadingKind !== null || !state.hasMoreOlder) {
      return
    }
    const gen = workspaceGen
    const cursor = nextAppendCursor(state.blocks)
    dispatch({ type: 'windowLoading', direction: 'older' })
    try {
      const result = await api.request('graph.load', graphInput(cursor))
      if (stale(gen)) {
        return
      }
      const latest = getState()
      // A branch/repo anchor or workspace switch landed while the block was in flight: its window
      // is the one on screen, so the stale block is dropped instead of appended.
      if (latest.loadingKind !== 'older') {
        return
      }
      const block = blockOf(result, cursor)
      const { blocks } = appendBlock(latest.blocks, block)
      // The appended block continues the seed chain: record the seed it is laid out with, then
      // extend the chain with its own rows. Appended blocks never start at 0, so no WIP row.
      const blockSeed = tailSeed
      seedByStart.set(block.start, blockSeed)
      tailSeed = seedAfterBlock(block, blockSeed, false, headShaOf(latest))
      dispatch({
        type: 'windowLoaded',
        blocks,
        commits: flatten(blocks),
        hasMoreOlder: result.nextCursor !== null,
        windowSeed: windowSeedOf(blocks)
      })
    } catch (error) {
      if (stale(gen) || getState().loadingKind !== 'older') {
        return
      }
      dispatch({ type: 'windowLoading', direction: null })
      dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    }
  }

  /**
   * Prepend one newer block (scroll near the top): request at one block before the window start
   * and prepend it with the seed its block recorded when it was first loaded. Bottom clipping can
   * drop tail blocks, so the seed chain restarts from the surviving last block.
   */
  async function loadNewerBlock() {
    const state = getState()
    if (state.repoKey === null || state.loadingKind !== null || !canPrepend(state.blocks)) {
      return
    }
    const gen = workspaceGen
    const cursor = nextPrependCursor(state.blocks)
    dispatch({ type: 'windowLoading', direction: 'newer' })
    try {
      const result = await api.request('graph.load', graphInput(cursor))
      if (stale(gen)) {
        return
      }
      const latest = getState()
      if (latest.loadingKind !== 'newer') {
        return
      }
      const block = blockOf(result, cursor)
      if (!seedByStart.has(block.start)) {
        throw new Error('window seed missing for block ' + block.start)
      }
      const { blocks, dropped } = prependBlock(latest.blocks, block)
      if (dropped.length > 0) {
        const last = blocks[blocks.length - 1]
        const lastSeed = seedByStart.get(last.start)
        if (lastSeed === undefined) {
          throw new Error('window seed missing for block ' + last.start)
        }
        tailSeed = seedAfterBlock(last, lastSeed, false, headShaOf(latest))
      }
      dispatch({
        type: 'windowLoaded',
        blocks,
        commits: flatten(blocks),
        hasMoreOlder: latest.hasMoreOlder,
        windowSeed: windowSeedOf(blocks)
      })
    } catch (error) {
      if (stale(gen) || getState().loadingKind !== 'newer') {
        return
      }
      dispatch({ type: 'windowLoading', direction: null })
      dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    }
  }

  /**
   * Re-fetch the loaded window block by block with statistics (the changes column turned on).
   * Block boundaries and the seed records stay; a block reporting no further history ends the walk
   * (the rows beyond it no longer exist) and writes the truncated window's older-availability.
   * The statistics kind holds the busy slot, so no scroll load can interleave, and a failure
   * resets the slot and surfaces the existing error notice. The selection is kept: no selection
   * action is dispatched.
   */
  async function reloadWindowStatistics() {
    const state = getState()
    if (state.repoKey === null || state.loadingKind !== null) {
      return
    }
    const gen = workspaceGen
    const blocks = []
    let hasMoreOlder = false
    dispatch({ type: 'windowLoading', direction: 'statistics' })
    try {
      for (const block of state.blocks) {
        const result = await api.request('graph.load', graphInput(block.start))
        if (stale(gen)) {
          return
        }
        // A window reset that landed mid-walk owns the panel: this refetch is stale.
        if (getState().loadingKind !== 'statistics') {
          return
        }
        blocks.push(blockOf(result, block.start))
        hasMoreOlder = result.nextCursor !== null
        if (result.nextCursor === null) {
          break
        }
      }
      dispatch({
        type: 'windowLoaded',
        blocks,
        commits: flatten(blocks),
        hasMoreOlder,
        windowSeed: windowSeedOf(blocks)
      })
    } catch (error) {
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'windowLoading', direction: null })
      dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    }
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
    // A search re-fetch returns to the newest block: the window restarts
    dispatch({ type: 'loading', loading: true })
    try {
      const result = await api.request('graph.load', graphInput(0))
      if (stale(gen)) {
        return
      }
      // A search re-fetch returns to the newest block: the block seed chain restarts at block 0
      resetSeeds()
      const block = blockOf(result, 0)
      const latest = getState()
      const headSha = headShaOf(latest)
      seedByStart.set(0, null)
      tailSeed = seedAfterBlock(block, null, wipVisibleOf(latest.wip, headSha, latest.branchFilter), headSha)
      dispatch({
        type: 'windowLoaded',
        blocks: [block],
        commits: result.commits,
        hasMoreOlder: result.nextCursor !== null,
        windowSeed: windowSeedOf([block]),
        // A new search result set restarts the window: its references leave every view state
        resetView: true
      })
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
    const vms = rowsOf(state.commits, {
      headSha: state.repos.find((repo) => repo.key === state.repoKey)?.head ?? null,
      repoBranch: state.repos.find((repo) => repo.key === state.repoKey)?.branch ?? null,
      wip: state.wip,
      wipVisible: wipVisibleOf(state.wip, state.repos.find((repo) => repo.key === state.repoKey)?.head ?? null, state.branchFilter),
      wipLabel: strings().ui.wipRowMessage
    })
    const lookup = branchLookupOf(state.branchList)
    // The refs column also budgets the status icons this page renders; the widest badge wins
    const iconPx = colId === 'refs' ? Math.max(0, ...vms.map((row) => refsIconPxOf(refsCellOf(row, lookup).flags))) : 0
    const width = autofitWidth(autofitRowsOf(vms, lookup), colId, iconPx)
    if (width > 0) {
      void applyColWidth(colId, width)
    }
  }

  /** Layout actions: each writes its key back to storage (TC-010). */
  return {
    loadAll,
    switchRepo,
    switchBranch,
    loadOlderBlock,
    loadNewerBlock,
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
    /** Fetch the workspace root repository; success reloads the graph (REQ-002). */
    async fetchRepo() {
      return runAction('repo.fetch', {}, strings().ui.actionFetchDone, strings().ui.actionFetching)
    },
    /** Pull the workspace root repository's current branch; success reloads the graph (REQ-003). */
    async pullRepo() {
      return runAction('repo.pull', {}, strings().ui.actionPullDone, strings().ui.actionPulling)
    },
    /**
     * Create a branch at one commit without checking it out (the host createBranch semantics).
     * @param {string} name new branch name as typed (trimmed before the request)
     * @param {string} startPoint full commit sha the row carries
     * @returns {Promise<{ok: boolean, error: string}>} outcome for the name dialog
     */
    async createBranchAt(name, startPoint) {
      const branch = name.trim()
      if (branchNameErrorKey(branch) !== null) {
        return { ok: false, error: '' }
      }
      return runAction(
        'branch.create',
        { name: branch, startPoint },
        strings().ui.actionCreateDone.replace('{name}', branch),
        null
      )
    },
    /**
     * Check out one existing local branch in the workspace root repository.
     * @param {string} name branch name as typed (trimmed before the request)
     * @returns {Promise<{ok: boolean, error: string}>} outcome for the name dialog
     */
    async switchBranchTo(name) {
      const branch = name.trim()
      if (branchNameErrorKey(branch) !== null) {
        return { ok: false, error: '' }
      }
      return runAction('branch.switch', { name: branch }, strings().ui.actionSwitchDone.replace('{name}', branch), null)
    },
    /** Stage one path set (a file, a directory's files or a whole change group). */
    async stagePaths(paths) {
      return runFileAction('files.stage', paths)
    },
    /** Unstage one path set (a file, a directory's files or a whole change group). */
    async unstagePaths(paths) {
      return runFileAction('files.unstage', paths)
    },
    /** Discard one working-tree file's changes (the confirm dialog settles before calling). */
    async discardFile(path) {
      return runFileAction('files.discard', [path])
    },
    /** Commit the WIP rows; an empty index auto-stages every changed path first (busy-gated). */
    commitStaged,
    /** Generate one commit message (single flight; never takes the write gate). */
    generateCommitMessage,
    /**
     * Copy feedback: one transient result line (the existing copied/failed copy).
     * @param {boolean} ok whether the clipboard write succeeded
     */
    notifyCopy(ok) {
      dispatch({
        type: 'actionNotice',
        notice: { tone: ok ? 'accent' : 'danger', text: ok ? strings().ui.copiedLabel : strings().ui.copyFailed }
      })
    },
    /** Close the action result line (the reducer keeps a no-op press a no-op). */
    dismissActionNotice() {
      dispatch({ type: 'dismissActionNotice' })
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
     * Region splitter release/step: one dispatch plus one storage write. The drag preview between
     * pointerdown and pointerup updates the CSS property directly, so a whole drag lands here once.
     * @param {number} share lower region's share of the stacked regions
     */
    async setRegionSplit(share) {
      dispatch({ type: 'setRegionSplit', share })
      await persist('layout.regionSplit', getState().regionShare)
    },
    /**
     * Toggle one column's visibility and persist it: showing the changes column re-fetches the
     * loaded window block by block (its statistics ride the graph.load request), hiding only
     * re-renders (DP-20261130-03 REQ-004 / REQ-005). An unknown column id changes nothing.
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
      // Only turning a column on changes what the window must carry: the per-commit statistics
      // ride the graph.load request, so the loaded blocks have none. Hiding costs no request.
      if (state.repoKey !== null && after[colId] === true) {
        await reloadWindowStatistics()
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
      // The panel's own staging write refreshes the WIP area itself: its event must not restart the
      // page (the scroll position and the selection would jump).
      if (Date.now() < suppressGitChangedUntil) {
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
        loadRepo(now.repoKey, now.branchFilter, gen)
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
      // still-running load must not repaint the cleared panel. The session bump is what tells an
      // in-flight write action its result no longer belongs to the panel.
      workspaceGen += 1
      sessionGen += 1
      // The remote read and the post-write event suppression belong to the workspace being left.
      suppressGitChangedUntil = 0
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
      resetSeeds()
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
