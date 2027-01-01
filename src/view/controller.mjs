// Panel controller (P4/P5 data plane): the async flows the components panel ran from atoms — load
// all, per-repo load, selection with the linked file list, scroll-window block loads, debounced
// search, layout persistence, the host git-change event and opening a file diff in the editor.
// Everything goes through injected ports (api, state getter, dispatch, timers), so the whole data
// plane is testable without a frame (F-008). The worker request names and inputs stay the panel's
// own protocol (REQ-015).
import { autofitWidth, isDoubleClick } from '../logic/col-autofit.mjs'
import { groupsOf } from '../logic/change-groups.mjs'
import { layoutLanes, layoutSeed } from '../logic/lane-layout.mjs'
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
import { classifyError, errorKindOfPing } from '../logic/error-kind.mjs'
import { branchNameErrorKey } from '../logic/branch-name.mjs'
import { PERSIST_KEYS, restorePanelState } from '../state/store.mjs'
import {
  autofitRowsOf,
  branchLookupOf,
  headShaOf,
  layoutInputOf,
  mainlineShaOf,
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
  let lastFitPress = null
  /** Workspace generation: a switch bumps it so every in-flight load can tell it is stale. */
  let workspaceGen = 0
  let previewSeq = 0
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
    if (result.nextCursor === null) return result.commits.length
    if (!Number.isSafeInteger(result.nextCursor) || result.nextCursor <= cursor) {
      throw new Error(strings().ui.historyCursorInvalid)
    }
    return result.nextCursor - cursor
  }

  /**
   * One window block from a graph.load answer.
   * @param {{commits: Array, nextCursor: number | null}} result graph.load answer
   * @param {number} cursor cursor the answer started at
   * @returns {{start: number, raw: number, commits: Array}}
   */
  function blockOf(result, cursor) {
    return { start: cursor, raw: rawOf(result, cursor), commits: result.commits, branches: result.branches }
  }

  /** Visible rows of a whole window (the render input). */
  function flatten(blocks) {
    return blocks.flatMap((block) => block.commits)
  }

  function seedAfterBlock(block, seed) {
    const state = getState()
    const headSha = headShaOf(state)
    const wipVisible = block.start === 0 && wipVisibleOf(state.wip, headSha)
    const flow = layoutInputOf(block.commits, { wipVisible, headSha })
    return layoutSeed(layoutLanes(flow, {
      headSha, mainlineSha: mainlineShaOf(state), upstreamSha: state.upstreamSha, seed: seed ?? undefined
    }))
  }

  function extendWindow(blocks, block) {
    seedByStart.set(block.start, tailSeed)
    tailSeed = seedAfterBlock(block, tailSeed)
    return appendBlock(blocks, block).blocks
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

  function graphInput(cursor) {
    const state = getState()
    const compiled = compileSearch(state.search)
    return loadGraphInput({
      workspaceId: state.workspaceId,
      repoKey: state.repoKey,
      cursor,
      branch: state.branchFilter,
      limit: BLOCK_ROWS,
      includeStatistics: state.visibleColumns.changes,
      search: searchParamOf(compiled)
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
   * Projects open the editor. Bots show the selected diff in the panel.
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
    const seq = ++previewSeq
    // Invalidate pending requests on reselection, row changes, file reloads and worktree switches.
    const current = () => !stale(gen) && seq === previewSeq && getState().selectedSha === sha &&
      getState().files === state.files && getState().repoKey === state.repoKey
    try {
      const result = await api.request('file.openDiff', {
        workspaceId: state.workspaceId,
        repoKey: state.repoKey,
        sha,
        path,
        staged: staged === true,
        ...(state.bot && sha === 'WIP' && !staged && state.files.files.some(
          file => file.path === path && file.staged
        ) ? { hasStaged: true } : {})
      })
      if (current() && state.bot) dispatch({ type: 'preview', preview: { ...result, path } })
    } catch (error) {
      if (!current()) {
        return
      }
      dispatch({ type: 'openFileDiffFailed', error: errorOf(error) })
    }
  }

  /** Read the focus path for regular workspaces and the host-validated target path for Bots. */
  async function loadWorkspaceLocation(gen, input) {
    try {
      const result = await api.request('workspace.location', input)
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'workspaceLocation', path: result.path })
    } catch (error) {
      if (stale(gen)) return
      if (input.focus) throw error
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

  async function loadRepo(key, gen, manual = false) {
    const state = getState()
    const [graphResult, wipResult] = await Promise.all([
      api.request('graph.load', graphInput(0)),
      api.request('wip.status', { workspaceId: state.workspaceId, repoKey: key })
    ])
    if (stale(gen)) return
    dispatch({ type: 'repoLoaded', repoKey: key, branchList: graphResult.branches, upstreamSha: graphResult.upstreamSha })
    dispatch({ type: 'wipLoaded', wip: wipResult })
    const latest = getState()
    const head = headShaOf(latest)
    const wipVisible = wipVisibleOf(wipResult, head)
    const named = latest.branchFilter !== 'HEAD'
    const preferWip = !manual && wipVisible && (!named || latest.selectedSha === 'WIP')
    const tip = mainlineShaOf(latest)
    if (!latest.search && !tip && (named || manual)) {
      dispatch({ type: 'branchSwitch', branch: latest.branchFilter })
      throw new Error(strings().ui.mainlineMissing)
    }
    const target = latest.search ? null : preferWip ? 'WIP' : tip
    const locate = target !== null && target !== 'WIP'
    if (locate && latest.selectedSha !== null) dispatch({ type: 'clearSelection' })

    resetSeeds()
    let result = graphResult
    let blocks = extendWindow([], blockOf(result, 0))
    while (locate && !result.commits.some(commit => commit.sha === tip)) {
      if (result.nextCursor === null) throw new Error(strings().ui.mainlineMissing)
      if (result.commits.length === 0) throw new Error(strings().ui.historyCursorInvalid)
      const cursor = result.nextCursor
      result = await api.request('graph.load', graphInput(cursor))
      if (stale(gen)) return
      blocks = extendWindow(blocks, blockOf(result, cursor))
    }
    dispatch({
      type: 'windowLoaded',
      blocks,
      commits: flatten(blocks),
      hasMoreOlder: result.nextCursor !== null,
      windowSeed: windowSeedOf(blocks),
      resetView: true,
      revealSha: locate ? target : null
    })
    if (target !== null) {
      await selectRow(target, gen)
      if (stale(gen)) return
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

  function cancelSearch() {
    if (searchTimer !== null) {
      timers.clearTimeout(searchTimer)
      searchTimer = null
    }
  }

  function clearTimers() {
    cancelSearch()
    if (gitTimer !== null) {
      timers.clearTimeout(gitTimer)
      gitTimer = null
    }
  }

  function resetWorkspace() {
    groupIndex = undefined
    sessionGen += 1
    suppressGitChangedUntil = 0
    remoteLoadedFor = null
    clearTimers()
    dispatch({ type: 'workspaceReset' })
    resetSeeds()
  }

  // Serialize per-Bot writes so the latest selection wins even during rapid switches.
  let saving = Promise.resolve()
  async function resolveTarget(focus, gen, requested) {
    const first = await api.request('workspace.targets', { focus, offset: 0 })
    if (stale(gen) || !first.botId) return null
    const { botId, boundWorkspaceId } = first
    const targets = [...first.targets]
    let offset = first.nextOffset
    while (offset != null) {
      const page = await api.request('workspace.targets', { focus, offset })
      if (stale(gen)) return null
      if (page.botId !== botId || page.boundWorkspaceId !== boundWorkspaceId || page.nextOffset != null && page.nextOffset <= offset) {
        throw new Error(strings().ui.targetInvalid)
      }
      targets.push(...page.targets)
      offset = page.nextOffset
    }
    const key = `git.target.${botId}`
    await saving
    const saved = await api.storageGet(key)
    if (stale(gen)) return null
    const previous = getState()
    const current = previous.bot?.botId === botId && previous.bot.boundWorkspaceId === boundWorkspaceId
    const bound = targets.find(item => item.workspaceId === boundWorkspaceId)
    const projects = new Set(targets.map(item => item.projectId))
    const remembered = new Map(saved?.worktrees)
    const projectId = requested?.projectId ?? (current && projects.has(previous.bot.projectId)
      ? previous.bot.projectId
      : bound?.projectId ?? (projects.has(saved?.projectId) ? saved.projectId : targets[0]?.projectId))
    const group = targets.filter(item => item.projectId === projectId)
    const wanted = requested?.workspaceId ??
      (current && previous.bot.projectId === projectId ? previous.workspaceId :
        boundWorkspaceId ?? remembered.get(projectId))
    const target = wanted === undefined
      ? group.find(item => item.isMainWorktree && item.repoKey === group[0]?.repoKey)
      : group.find(item => item.workspaceId === wanted)
    const workspaceId = target?.workspaceId ?? null
    if (previous.workspaceId !== workspaceId || !current) {
      resetWorkspace()
      dispatch({ type: 'loading', loading: true })
    }
    dispatch({ type: 'botDirectory', bot: { focus, botId, projectId, boundWorkspaceId, targets } })
    if (projectId) remembered.set(projectId, workspaceId)
    const worktrees = [...remembered].filter(([id]) => projects.has(id))
    if (saved?.projectId !== projectId || JSON.stringify(saved?.worktrees) !== JSON.stringify(worktrees)) {
      saving = saving.then(() => persist(key, { projectId, worktrees }))
      await saving
    }
    if (!target) {
      const ui = strings().ui
      throw new Error(!first.projectId && !targets.length ? ui.botUnbound : wanted ? ui.targetInvalid : ui.chooseTarget)
    }
    return target
  }

  async function loadAll(requested) {
    const gen = ++workspaceGen
    let validatingBot = false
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
      const signature = workspaceSignature(context)
      if (loadedSignature !== null && loadedSignature !== signature) {
        resetWorkspace()
        dispatch({ type: 'loading', loading: true })
      }
      loadedSignature = signature
      if (!context) {
        dispatch({ type: 'error', kind: 'noContext', detail: '' })
        return
      }
      const focus = context.workspaceId
      validatingBot = focus?.startsWith('folder:') === true
      const target = validatingBot ? await resolveTarget(focus, gen, requested) : null
      if (stale(gen)) return
      if (!target && getState().bot) resetWorkspace()
      const workspaceId = target?.workspaceId ?? focus
      const location = loadWorkspaceLocation(gen, target ? { focus, workspaceId } : {})
      if (typeof workspaceId !== 'string' || workspaceId.startsWith('folder:')) {
        dispatch({ type: 'folderWorkspace', workspaceId: typeof context.workspaceId === 'string' ? context.workspaceId : null })
        await location
        return
      }
      dispatch({ type: 'workspace', workspaceId })
      // Footer path metadata rides ahead of the probe: a failed read does not stop the load (D-001).
      await location
      validatingBot = false
      if (stale(gen)) {
        return
      }
      const ping = await api.request('ping', { workspaceId })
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
        fetchRepository: ping?.fetchRepository === true,
        stage: ping?.stage === true,
        commit: ping?.commit === true
      })
      const scan = await loadRepoPage({ offset: 0, limit: 1, query: '', selected: requested?.repoKey ?? getState().repoKey ?? '' })
      if (stale(gen)) {
        return
      }
      dispatch({ type: 'reposLoaded', repos: scan.repos })
      const selectedKey = getState().repoKey
      const directory = getState().bot
      const requestedKey = requested?.repoKey ?? selectedKey
      const matched = scan.repos.find(item => item.key === requestedKey)
      if (target && requestedKey != null && !matched) {
        resetWorkspace()
        dispatch({ type: 'botDirectory', bot: directory })
        throw new Error(strings().ui.targetInvalid)
      }
      const repo = matched
        ?? scan.repos.find((item) => item.relPath === '')
        ?? scan.repos[0]
      if (!repo) {
        dispatch({ type: 'repoSwitch', repoKey: null })
        resetSeeds()
        dispatch({ type: 'windowLoaded', blocks: [], commits: [], hasMoreOlder: false, windowSeed: null })
        dispatch({ type: 'wipLoaded', wip: null })
        return
      }
      if (repo.key !== selectedKey) {
        cancelSearch()
        dispatch({ type: 'repoSwitch', repoKey: repo.key })
      }
      await loadRepo(repo.key, gen)
    } catch (error) {
      if (stale(gen)) {
        return
      }
      if (validatingBot && getState().workspaceId !== null) resetWorkspace()
      dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    } finally {
      // The finally of an overtaken load must not clear the loading flag of the new one.
      if (!stale(gen)) {
        dispatch({ type: 'loading', loading: false })
      }
    }
  }

  async function changeView(action) {
    const gen = ++workspaceGen
    clearTimers()
    dispatch({ type: 'loading', loading: true })
    dispatch({ type: 'clearError' })
    dispatch(action)
    try {
      await loadRepo(getState().repoKey, gen, action.type === 'branchSwitch')
    } catch (error) {
      if (!stale(gen)) dispatch({ type: 'error', kind: classifyError(error), detail: errorOf(error) })
    } finally {
      if (!stale(gen)) dispatch({ type: 'loading', loading: false })
    }
  }

  /**
   * One workspace write action (fetch, pull, create/switch branch): one at a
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
    if (state.bot && state.loading) return { ok: false, error: '' }
    const canFetch = state.writeSupported && (state.repoKey === '' || state.fetchRepositorySupported)
    if (state.repoKey === null || state.actionBusy ||
        (name === 'repo.fetch' ? !canFetch || state.loading : state.repoKey !== '')) {
      return { ok: false, error: '' }
    }
    const session = sessionGen
    const staleAction = () => {
      if (session !== sessionGen) return true
      const current = getState()
      if (current.repoKey === state.repoKey) return false
      dispatch({ type: 'actionDone', notice: current.actionNotice })
      return true
    }
    dispatch({ type: 'actionStart' })
    if (busyText !== null) {
      dispatch({ type: 'actionNotice', notice: { tone: 'accent', text: busyText } })
    }
    try {
      await api.request(name, { workspaceId: state.workspaceId, repoKey: state.repoKey, ...input })
    } catch (error) {
      if (staleAction()) return { ok: false, error: '' }
      const message = failureTextOf(error)
      dispatch({ type: 'actionDone', notice: { tone: 'danger', text: message } })
      return { ok: false, error: message }
    }
    if (staleAction()) {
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
    if (state.repoKey === null || (state.bot && state.loading) || state.actionBusy || paths.length === 0) {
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
    if (state.repoKey === null || (state.bot && state.loading) || state.actionBusy) {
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
    if (state.repoKey === null || (state.bot && state.loading) || generatingMessage) {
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
      const blocks = extendWindow(latest.blocks, block)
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
        tailSeed = seedAfterBlock(last, lastSeed)
      }
      dispatch({
        type: 'windowLoaded',
        blocks,
        commits: flatten(blocks),
        hasMoreOlder: dropped.length > 0 || latest.hasMoreOlder,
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
    const gen = ++workspaceGen
    // A search re-fetch returns to the newest block: the window restarts
    dispatch({ type: 'loading', loading: true })
    try {
      const result = await api.request('graph.load', graphInput(0))
      if (stale(gen)) {
        return
      }
      // A search re-fetch returns to the newest block: the block seed chain restarts at block 0
      resetSeeds()
      const blocks = extendWindow([], blockOf(result, 0))
      dispatch({
        type: 'windowLoaded',
        blocks,
        commits: result.commits,
        hasMoreOlder: result.nextCursor !== null,
        windowSeed: windowSeedOf(blocks),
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

  function searchInput(value) {
    dispatch({ type: 'searchInput', value })
    cancelSearch()
    if (value === '') {
      void runSearch()
      return
    }
    searchTimer = timers.setTimeout(() => {
      searchTimer = null
      void runSearch()
    }, SEARCH_DEBOUNCE_MS)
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

  function fitColumn(colId) {
    const state = getState()
    if (state.colWidths[colId] !== undefined) {
      void applyColWidth(colId, null)
      return
    }
    if (colId === 'graph') {
      return
    }
    const vms = rowsOf(state.commits, {
      headSha: headShaOf(state),
      repoBranch: state.repos.find((repo) => repo.key === state.repoKey)?.branch ?? null,
      wip: state.wip,
      wipVisible: windowStartOf(state.blocks) === 0 && wipVisibleOf(state.wip, headShaOf(state)),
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

  /**
   * Read-only precheck before switching to a local branch (DP-20261221-03 UI-003): workspace root
   * repository only and only while no write action is in flight; any working-tree change (staged,
   * unstaged or untracked) blocks the switch with the localized dirty copy. Never takes the write
   * gate or writes the action notice.
   * @param {string} name target local branch name
   * @returns {Promise<{ok: boolean, reason: string}>} outcome; reason is '' when there is nothing to show
   */
  async function checkBranchSwitch(name) {
    const state = getState()
    if (state.repoKey === null || state.repoKey !== '' || state.actionBusy) {
      return { ok: false, reason: '' }
    }
    const session = sessionGen
    try {
      const wip = await api.request('wip.status', { workspaceId: state.workspaceId, repoKey: state.repoKey })
      if (session !== sessionGen) {
        return { ok: false, reason: '' }
      }
      const files = Array.isArray(wip?.files) ? wip.files : []
      if (files.length > 0) {
        return {
          ok: false,
          reason: strings().ui.switchDirtyWarning.replace('{count}', String(files.length))
        }
      }
      return { ok: true, reason: '' }
    } catch (error) {
      if (session !== sessionGen) {
        return { ok: false, reason: '' }
      }
      return { ok: false, reason: failureTextOf(error) }
    }
  }

  function loadRepoPage(page, workspaceId = getState().workspaceId) {
    return api.request('repos.scan', {
      ...page, workspaceId,
      ...(locale().toLowerCase().startsWith('zh') ? { locale: 'zh' } : {})
    })
  }

  let groupIndex
  let groupGeneration = 0
  async function loadGroupedRepos({ offset, limit, query, selected, revision }) {
    const { bot, workspaceId, repoKey } = getState()
    if (!bot) throw new Error(strings().ui.targetInvalid)
    const generation = ++groupGeneration
    const check = () => {
      if (getState().bot !== bot || generation !== groupGeneration) throw new Error(strings().ui.targetInvalid)
    }
    let index = groupIndex
    if (!revision || index?.revision !== revision || index.bot !== bot || index.query !== query) {
      index = {
        bot, query, total: 0, groups: [], revision: String(generation), next: 0,
        trees: bot.targets.filter(tree => tree.projectId === bot.projectId)
      }
      groupIndex = index
    }
    const selectedIndex = selected ? index.trees.findIndex(t => t.workspaceId === workspaceId) : -1
    const pages = new Map()
    while (index.next < index.trees.length && (index.total < offset + limit || index.next <= selectedIndex)) {
      const tree = index.trees[index.next]
      const title = [tree.displayName, tree.branch, tree.repoName, tree.isMainWorktree ? strings().ui.mainTarget : '']
        .filter(Boolean).join(' · ')
      const search = title.toLowerCase().includes(query.trim().toLowerCase()) ? '' : query
      const locate = index.next === selectedIndex && repoKey !== null
      const start = index.total
      const id = tree.workspaceId
      let page
      try {
        page = await loadRepoPage({
          offset: 0, limit: index.next < selectedIndex ? 1 : Math.max(1, Math.min(limit, offset + limit - start - 1)),
          query: search, ...(locate ? { selected: repoKey } : {})
        }, id)
      } catch {
        check()
        index.groups.push({ start, title: title + ' · ' + strings().ui.targetInvalid, id, count: 0 })
        index.total++
        index.next++
        continue
      }
      check()
      index.next++
      if (!page.total) continue
      if (locate) offset = page.offset ? start + page.offset + 1 : start
      index.groups.push({ start, title, search, id, count: page.total, revision: page.revision })
      index.total += page.total + 1
      pages.set(id, page)
    }
    const items = []
    for (const group of index.groups) {
      const { start, title, search, id, count } = group
      const end = Math.min(start + 1 + count, offset + limit)
      if (start >= end || start + 1 + count <= offset) continue
      if (start >= offset) items.push({ value: JSON.stringify([id]), label: title, header: true })
      const from = Math.max(start + 1, offset)
      if (from >= end) continue
      const local = from - start - 1
      const first = pages.get(id)
      const page = first?.offset === local ? first : await loadRepoPage({
        offset: local, limit: end - from, query: search, revision: group.revision
      }, id)
      check()
      if (page.revision !== group.revision || page.offset !== local || !page.repos.length) {
        throw new Error(strings().ui.targetInvalid)
      }
      for (const repo of page.repos) {
        items.push({ value: JSON.stringify([id, repo.key]), workspaceId: id, repo, label: repo.name })
      }
      if (page.repos.length < end - from) break
    }
    const total = index.total + Number(index.next < index.trees.length)
    return { items, total, offset, revision: index.revision }
  }

  /** Layout actions: each writes its key back to storage (TC-010). */
  return {
    loadAll: () => loadAll(),
    async selectProject(projectId) {
      const { bot, actionBusy } = getState()
      if (actionBusy || projectId === bot?.projectId || !bot?.targets.some(t => t.projectId === projectId)) return
      resetWorkspace()
      dispatch({ type: 'botDirectory', bot })
      await loadAll({ projectId })
    },
    async selectTarget(id, repoKey) {
      const state = getState()
      const target = state.bot?.targets.find(t => t.workspaceId === id)
      if (!target || state.actionBusy || id === state.workspaceId && (repoKey === undefined || repoKey === state.repoKey)) return
      resetWorkspace()
      dispatch({ type: 'botDirectory', bot: state.bot })
      await loadAll({ projectId: target.projectId, workspaceId: id, repoKey })
    },
    loadGroupedRepos,
    loadRepoPage,
    loadBranchPage(page) {
      const { workspaceId, repoKey } = getState()
      return api.request('branches.list', { ...page, workspaceId, repoKey })
    },
    switchRepo(key, repo) {
      if (repo) dispatch({ type: 'reposLoaded', repos: [repo] })
      return changeView({ type: 'repoSwitch', repoKey: key })
    },
    async switchBranch(branch) {
      if (getState().repoKey !== null) await changeView({ type: 'branchSwitch', branch })
    },
    loadOlderBlock,
    loadNewerBlock,
    searchInput,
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
    /** Read-only workspace-clean precheck before a branch-badge switch (no write gate taken). */
    checkBranchSwitch,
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
    colFitPress(colId) {
      const now = Date.now()
      if (!isDoubleClick(lastFitPress, now, colId)) {
        lastFitPress = { colId, time: now }
        return
      }
      lastFitPress = null
      fitColumn(colId)
    },
    fitColumn,
    /** Refs '+N' toggle (single row open). */
    toggleRefsExpand(sha) {
      dispatch({ type: 'toggleRefsExpand', sha })
    },
    /** Keep the row highlighted when a file is clicked. */
    openFileDiff,
    closePreview: () => dispatch({ type: 'preview', preview: null }),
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
    async setColWidth(colId, width) {
      await applyColWidth(colId, width)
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
    async moveColumn(from, to) {
      const before = getState().columnOrder
      dispatch({ type: 'moveColumn', from, to })
      const after = getState().columnOrder
      if (after !== before) await persist('layout.columnOrder', after)
    },
    async toggleColumn(colId) {
      const before = getState().visibleColumns
      dispatch({ type: 'toggleColumn', column: colId })
      const after = getState().visibleColumns
      if (after === before) {
        return
      }
      await persist('layout.visibleColumns', after)
      const state = getState()
      if (colId === 'changes' && state.repoKey !== null && after.changes) {
        await reloadWindowStatistics()
      }
    },
    /** Git-change event: reload the current page once the burst settles. */
    onGitChanged(payload) {
      const state = getState()
      const target = state.bot?.targets.find(t => t.workspaceId === state.workspaceId)
      if (state.repoKey === null || payload.workspaceId !== (target?.gitId ?? state.workspaceId)) {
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
        if (getState().repoKey !== null) void loadAll()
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
        if (payload?.context?.workspaceId?.startsWith('folder:')) void loadAll()
        return
      }
      loadedSignature = next
      workspaceGen += 1
      resetWorkspace()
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
    dispose: clearTimers
  }
}
