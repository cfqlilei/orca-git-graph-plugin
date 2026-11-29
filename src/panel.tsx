// Git graph panel entry (P4 upper region + P5 lower change region and search + P6 layout memory).
// Build-free TSX: Orca strips types, compiles JSX and resolves relative imports on load; only import 'orca' and relative paths are allowed.
// Pure logic (lane layout / diff parsing / search matching) lives in ./logic/*.mjs, tested directly with node --test (TC-008/011/012).
import {
  atom,
  derived,
  env,
  host,
  plugin,
  on,
  read,
  set,
  Box,
  Text,
  Callout,
  Button,
  EmptyState
} from 'orca'
import type { PanelContext } from 'orca'
import type { CommitRow, RepoInfo } from './protocol'
import { buildGlyphLines, LANE_TIERS, laneOfSha, layoutLanes } from './logic/lane-layout.mjs'
import { compileSearch, workerSearchFields } from './logic/search-matcher.mjs'
import { LANE_PALETTE_SIZE } from './components/LaneGlyph'
import { RepoBar } from './components/RepoBar'
import { commitToVM, GraphTable } from './components/GraphTable'
import type { TableRowVM } from './components/GraphTable'
import { UpperRegion } from './components/UpperRegion'
import { WIDTH_PRESETS } from './logic/table-metrics.mjs'
import type { WidthPreset } from './logic/table-metrics.mjs'
import { buildFileTree } from './components/FileTree'
import type { FileEntryVM } from './components/FileTree'
import { LowerRegion } from './components/LowerRegion'
import type { FilesState, FileView } from './components/LowerRegion'
import type { DiffMode, DiffViewState } from './components/DiffViewer'
import { stringsFor } from './i18n.mjs'
import { classifyError, errorKindOfPing } from './logic/error-kind.mjs'
import type { ErrorKind } from './logic/error-kind.mjs'

/** Branch entry (branches.list result; worktree = the checked-out worktree root path, null when none). */
interface BranchInfo {
  name: string
  sha: string
  isHead: boolean
  ahead: number | null
  behind: number | null
  worktree: string | null
}

/** wip.status result (data source of the WIP virtual row). */
interface WipStatus {
  files: Array<{ path: string; staged: string | null; unstaged: string | null; untracked: boolean }>
  summary: { add: number; mod: number; del: number }
  branchInfo: { head: string | null; ahead: number | null; behind: number | null } | null
}

// ---- Window and debounce constants (referenced by atom initializers, declared before state) ----
/** File-tree row window cap (host component-tree node budget, E-06). */
const FILE_ROW_WINDOW = 100
/** Diff row render window cap (same budget). */
const DIFF_ROW_WINDOW = 200
/** Search input debounce (ms). */
const SEARCH_DEBOUNCE_MS = 300

// ---- Panel state (atoms) ----
const workspaceId = atom<string | null>(null)
const repos = atom<RepoInfo[]>([])
const repoKey = atom<string | null>(null)
const branchList = atom<BranchInfo[]>([])
const branchFilter = atom('all')
const commits = atom<CommitRow[]>([])
const nextCursor = atom<number | null>(null)
/** Current page start cursor (paged window browsing, E-06). */
const pageStart = atom(0)
const wip = atom<WipStatus | null>(null)
const selectedSha = atom<string | null>(null)
const highlightSha = atom<string | null>(null)
// Refs interaction session state (revamp 2, REQ-003): expanded refs row (single open) and the
// lane emphasized by the refs highlight (null = no dim)
const expandedRefsSha = atom<string | null>(null)
const emphasizeLane = atom<number | null>(null)
const loading = atom(false)
const loadingMore = atom(false)
// Error state (P5/TC-006): a kind picks the title/description pair, the detail carries the raw
// message. noContext/hostUnavailable/readFailed offer Retry; hostTooOld explains the upgrade path
// instead (a retry cannot add host methods).
const errorState = atom<{ kind: ErrorKind; detail: string } | null>(null)
// Search state (P5: an invalid compile flags a red border and blocks requests; valid input re-fetches on a 300ms debounce)
const search = atom('')
const caseSensitive = atom(false)
const regexOn = atom(false)
// Full SHA revealed on short-SHA press (host panel has no clipboard, E-05)
const revealedSha = atom<string | null>(null)
// Lower-region state (P5)
const filesState = atom<FilesState>({ status: 'idle', files: [], summary: null, error: null })
const selectedFile = atom<string | null>(null)
const diffState = atom<DiffViewState>({ status: 'idle', hunks: [], hasMore: false, cursor: null, truncated: false, error: null })
const diffMode = atom<DiffMode>('side-by-side')
const collapsedDirs = atom<Set<string>>(new Set())
const fileRowCap = atom(FILE_ROW_WINDOW)
const diffRowCap = atom(DIFF_ROW_WINDOW)
// Layout memory (P6, persisted to storage, TC-010)
const widthPreset = atom<WidthPreset>('layout.widthPreset', 'normal', { persist: 'storage' })
const lowerCollapsed = atom<boolean>('layout.lowerCollapsed', false, { persist: 'storage' })
// Revamp layout memory: upper-region shell state and per-column fit overrides (REQ-006/007;
// revamp 2 D-001 replaced the height-tier cycle with the fixed 3:1 split)
const upperCollapsed = atom<boolean>('layout.upperCollapsed', false, { persist: 'storage' })
const colWidths = atom<Record<string, number>>('layout.colWidths', {}, { persist: 'storage' })
// Lane density tier (DP-20261129-09): the paired double press on the graph column header cycles
// the tier; index into LANE_TIERS (0 = 12px slot / 3px line, 1 = 16px slot / 4px line)
const laneTier = atom<number>('layout.laneTier', 0, { persist: 'storage' })
// File-area view mode of the lower region (REQ-013)
const fileView = atom<FileView>('layout.fileView', 'tree', { persist: 'storage' })
// Preference read/write failure notice (TC-010-3: in-memory value kept + explicit notice, never silent)
const prefWarning = atom<string | null>(null)

// ---- Derived state ----
const currentRepo = derived(() => read(repos).find((repo) => repo.key === read(repoKey)) ?? null)
const headSha = derived(() => read(currentRepo)?.head ?? null)
// WIP virtual row visibility: a HEAD exists and the working tree has changes (§6.2.2.3)
const wipVisible = derived(() => {
  const status = read(wip)
  return status !== null && read(headSha) !== null && status.files.length > 0
})
// Layout input: the WIP virtual commit sits on top of HEAD; the rest are loaded commits
const layoutInput = derived(() => {
  const list = read(commits).map((commit) => ({ sha: commit.sha, parents: commit.parents, refs: commit.refs }))
  if (read(wipVisible)) {
    list.unshift({ sha: 'WIP', parents: [read(headSha) ?? ''], refs: [] })
  }
  return list
})
const layout = derived(() => layoutLanes(read(layoutInput), { paletteSize: LANE_PALETTE_SIZE }))
const glyph = derived(() => buildGlyphLines(read(layoutInput), read(layout), { wipSha: 'WIP' }))
// sha → row view model (ahead/behind follows the current branch row; the WIP row takes branchInfo;
// worktree follows the first row ref that is a local branch checked out by a worktree, REQ-009)
const rowsBySha = derived(() => {
  const head = read(headSha)
  const headBranch = read(branchList).find((branch) => branch.isHead) ?? null
  const worktreeByBranch = new Map(
    read(branchList).filter((branch) => branch.worktree !== null).map((branch) => [branch.name, branch.worktree as string])
  )
  /** First worktree path among the row's local-branch refs (arrow form stripped; remotes carry '/'). */
  const worktreeOf = (refs: string[]): string | null => {
    for (const ref of refs) {
      const branch = ref.startsWith('HEAD -> ') ? ref.slice(8) : ref
      const worktree = worktreeByBranch.get(branch)
      if (worktree !== undefined) {
        return worktree
      }
    }
    return null
  }
  const map = new Map<string, TableRowVM>()
  for (const commit of read(commits)) {
    const vm = commitToVM(commit)
    vm.isHead = commit.sha === head
    if (headBranch !== null && commit.sha === headBranch.sha) {
      vm.ahead = headBranch.ahead
      vm.behind = headBranch.behind
    }
    vm.worktree = worktreeOf(commit.refs)
    map.set(commit.sha, vm)
  }
  const status = read(wip)
  if (read(wipVisible) && status !== null) {
    map.set('WIP', {
      kind: 'wip',
      sha: 'WIP',
      datetime: '',
      refs: read(currentRepo)?.branch ? [read(currentRepo)?.branch ?? ''] : [],
      message: stringsFor(env.locale).ui.wipRowMessage,
      author: '',
      files: status.files.length,
      add: status.summary.add,
      mod: status.summary.mod,
      del: status.summary.del,
      isHead: false,
      ahead: status.branchInfo?.ahead ?? null,
      behind: status.branchInfo?.behind ?? null,
      worktree: worktreeOf(read(currentRepo)?.branch ? [read(currentRepo)?.branch ?? ''] : [])
    })
  }
  return map
})
// Search compilation (an invalid regex → ok:false, driving the red border and request interception)
const compiledSearch = derived(() =>
  compileSearch(read(search), { caseSensitive: read(caseSensitive), regex: read(regexOn) })
)
// Search active (valid and non-empty keyword)
const searchActive = derived(() => {
  const compiled = read(compiledSearch)
  return compiled.ok && compiled.text !== ''
})
// Displayed rows = loaded rows ∩ search matches (message/author hits are pre-filtered by the worker; sha filters locally)
const displayRows = derived(() => {
  const all = read(rowsBySha)
  const compiled = read(compiledSearch)
  if (!compiled.ok || compiled.text === '') {
    return all
  }
  const filtered = new Map<string, TableRowVM>()
  for (const [sha, vm] of all) {
    const value = compiled.field === 'message' ? vm.message : compiled.field === 'author' ? vm.author : vm.sha
    if (compiled.test(value)) {
      filtered.set(sha, vm)
    }
  }
  return filtered
})
// Lower-region grouped tree
const treeNodes = derived(() => buildFileTree(read(filesState).files))

// ---- Data flow ----

/** Commits rendered per page (E-06: host component tree caps at 5000 nodes / 512KB; browse as a paged window, each page replaces the render). */
const PAGE_ROWS = 50

/** Worker search params: mapped by field when valid and non-empty (sha has no git filter counterpart, stays local, no search param sent). */
function searchParamOf(): { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> } | undefined {
  const compiled = read(compiledSearch)
  if (!compiled.ok || compiled.text === '') {
    return undefined
  }
  const fields = workerSearchFields(compiled.field)
  return fields === null ? undefined : { text: compiled.text, caseSensitive: read(caseSensitive), fields }
}

/** graph.load input: refs anchored to 'all'/'current' or a branch name; cursor/limit paging; search filtering. */
function graphLoadInput(
  key: string,
  branch: string,
  cursor: number,
  search?: { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> }
): { workspaceId: string; repoKey: string; refs?: string; cursor: number; limit: number; search?: { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> } } {
  const input: { workspaceId: string; repoKey: string; refs?: string; cursor: number; limit: number; search?: { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> } } = {
    ...requestInput({ repoKey: key }),
    cursor,
    limit: PAGE_ROWS
  }
  if (branch !== 'all') {
    input.refs = branch
  }
  if (search !== undefined) {
    input.search = search
  }
  return input
}

/** Uniform error-message extraction. */
function errorOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Error-state title per kind (P5/TC-006). hostTooOld has no retry: the fix is a newer Orca.
 * @param t resolved string pack
 * @param kind classified error state
 */
function errorTitleOf(t: ReturnType<typeof stringsFor>, kind: ErrorKind): string {
  if (kind === 'noContext') {
    return t.ui.noContext
  }
  if (kind === 'hostTooOld') {
    return t.ui.hostTooOldTitle
  }
  if (kind === 'hostUnavailable') {
    return t.ui.hostUnavailableTitle
  }
  return t.ui.readFailedTitle
}

/**
 * Error-state body per kind: the fixed explanation, plus the raw detail for a plain read failure.
 * @param t resolved string pack
 * @param error classified error state
 */
function errorDetailOf(t: ReturnType<typeof stringsFor>, error: { kind: ErrorKind; detail: string }): string {
  if (error.kind === 'noContext') {
    return t.ui.noContext
  }
  if (error.kind === 'hostTooOld') {
    return t.ui.hostTooOldDesc
  }
  if (error.kind === 'hostUnavailable') {
    return t.ui.hostUnavailableDesc
  }
  return error.detail
}

/** wip.status entry → file entry (no line-stat source; untracked shown as added). */
function wipFileEntries(status: WipStatus): FileEntryVM[] {
  return status.files.map((file) => ({
    path: file.path,
    status: file.untracked ? 'A' : (file.staged ?? file.unstaged ?? 'M'),
    add: null,
    del: null,
    noStat: true
  }))
}

/** Clear lower-region session state (selection/diff/collapsed dirs/row windows). */
function clearLower(): void {
  set(filesState, { status: 'idle', files: [], summary: null, error: null })
  set(selectedFile, null)
  set(diffState, { status: 'idle', hunks: [], hasMore: false, cursor: null, truncated: false, error: null })
  set(collapsedDirs, new Set())
  set(fileRowCap, FILE_ROW_WINDOW)
  set(diffRowCap, DIFF_ROW_WINDOW)
}

/** Lower-region file-list load: commits go through commit.files; WIP reuses the loaded wip.status (untracked included, no duplicate request). */
async function loadFilesFor(sha: string): Promise<void> {
  const key = read(repoKey)
  if (key === null) {
    return
  }
  clearLower()
  if (sha === 'WIP') {
    const status = read(wip)
    if (status === null) {
      return
    }
    set(filesState, { status: 'ready', files: wipFileEntries(status), summary: status.summary, error: null })
    return
  }
  set(filesState, { status: 'loading', files: [], summary: null, error: null })
  try {
    const result = await plugin.request('commit.files', requestInput({ repoKey: key, sha }))
    // Race guard: drop the stale response if the selection has moved on
    if (read(selectedSha) !== sha) {
      return
    }
    set(filesState, { status: 'ready', files: result.files, summary: result.summary, error: null })
  } catch (error) {
    if (read(selectedSha) !== sha) {
      return
    }
    set(filesState, { status: 'error', files: [], summary: null, error: errorOf(error) })
  }
}

/** Select a commit/WIP: upper-region selection + lower-region linked load. */
function selectCommit(sha: string): void {
  set(selectedSha, sha)
  void loadFilesFor(sha)
}

/** Single-file diff slice load (append continues more hunks). */
async function loadDiffFor(sha: string, path: string, cursor = 0, append = false): Promise<void> {
  const key = read(repoKey)
  if (key === null) {
    return
  }
  if (append) {
    set(diffState, { ...read(diffState), status: 'loading' })
  } else {
    set(diffState, { status: 'loading', hunks: [], hasMore: false, cursor: null, truncated: false, error: null })
  }
  try {
    const result = await plugin.request('commit.diff', requestInput({ repoKey: key, sha, path, cursor }))
    if (read(selectedSha) !== sha || read(selectedFile) !== path) {
      return
    }
    const previous = read(diffState).hunks
    set(diffState, {
      status: 'ready',
      hunks: append ? [...previous, ...result.hunks] : result.hunks,
      hasMore: result.hasMore,
      cursor: result.cursor,
      truncated: append ? read(diffState).truncated || result.truncated : result.truncated,
      error: null
    })
  } catch (error) {
    if (read(selectedSha) !== sha || read(selectedFile) !== path) {
      return
    }
    set(diffState, { ...read(diffState), status: 'error', error: errorOf(error) })
  }
}

/** File press: triggers the first diff slice load. */
function selectFile(path: string): void {
  set(selectedFile, path)
  set(diffRowCap, DIFF_ROW_WINDOW)
  const sha = read(selectedSha)
  if (sha !== null) {
    void loadDiffFor(sha, path)
  }
}

/** Diff mode switch: applies to session state immediately and writes back the user-level setting (manifest contributes.settings). */
function switchDiffMode(mode: DiffMode): void {
  set(diffMode, mode)
  host
    .call('settings.set', { key: 'diffMode', value: mode })
    .then(() => set(prefWarning, null))
    .catch((error: unknown) => set(prefWarning, errorOf(error)))
}

/** Fetch one repository's data plane: branches.list + graph.load for the page (with the current search) + wip.status, landed into row state. */
async function loadRepo(key: string, branch: string, cursor = 0): Promise<void> {
  const [branchesResult, graphResult, wipResult] = await Promise.all([
    plugin.request('branches.list', requestInput({ repoKey: key })),
    plugin.request('graph.load', graphLoadInput(key, branch, cursor, searchParamOf())),
    plugin.request('wip.status', requestInput({ repoKey: key }))
  ])
  set(branchList, branchesResult.branches)
  set(commits, graphResult.commits)
  set(nextCursor, graphResult.nextCursor)
  set(pageStart, cursor)
  set(wip, wipResult)
  // Branch locate-highlight: anchored loading puts the target branch tip on the first row, highlighted by sha (D-007: no programmatic scroll; anchored loading guarantees visibility)
  if (branch !== 'all' && branch !== 'current') {
    const tip = branchesResult.branches.find((item) => item.name === branch)?.sha ?? null
    set(highlightSha, tip)
  } else if (branch === 'current') {
    set(highlightSha, read(headSha))
  } else {
    set(highlightSha, null)
  }
  set(expandedRefsSha, null)
  set(emphasizeLane, null)
  // Default selection: WIP row first, then the HEAD row, then the first row; empty repo keeps no selection (lower region stays empty)
  const head = read(headSha)
  const first = graphResult.commits[0]?.sha ?? null
  const target = read(wipVisible) ? 'WIP' : head ?? first
  if (target !== null) {
    selectCommit(target)
  } else {
    set(selectedSha, null)
    clearLower()
  }
}

/** Every panel request names its workspace: the host git methods address a workspace, not a path. */
function requestInput<T extends object>(input: T): T & { workspaceId: string } {
  const id = read(workspaceId)
  if (id === null) {
    throw new Error('request is missing workspaceId')
  }
  return { workspaceId: id, ...input }
}

/** Full load: capability probe → readContext → repos.scan → default root repo → single-repo data plane. */
async function loadAll(): Promise<void> {
  set(loading, true)
  set(errorState, null)
  try {
    const context = (await host.call('workspace.readContext')) as { workspaceId?: string } | null
    if (!context || typeof context.workspaceId !== 'string') {
      set(errorState, { kind: 'noContext', detail: '' })
      return
    }
    set(workspaceId, context.workspaceId)
    // Capability probe (TC-007): a host without the git methods cannot be retried into having them
    const ping = await plugin.request('ping', { workspaceId: context.workspaceId })
    const probe = errorKindOfPing(ping as { ok: boolean })
    if (probe !== null) {
      set(errorState, { kind: probe, detail: '' })
      return
    }
    const scan = await plugin.request('repos.scan', { workspaceId: context.workspaceId })
    set(repos, scan.repos)
    // Default to the root repo (relPath empty), else the first repo
    const root = scan.repos.find((repo) => repo.relPath === '') ?? scan.repos[0]
    if (!root) {
      set(repoKey, null)
      set(commits, [])
      set(branchList, [])
      set(wip, null)
      clearLower()
      return
    }
    set(repoKey, root.key)
    await loadRepo(root.key, read(branchFilter))
  } catch (error) {
    set(errorState, { kind: classifyError(error), detail: errorOf(error) })
  } finally {
    set(loading, false)
  }
}

/** Switch repository: reset branch filter, search and selection, then fetch the new repo. */
async function switchRepo(key: string): Promise<void> {
  set(loading, true)
  set(errorState, null)
  set(branchFilter, 'all')
  set(selectedSha, null)
  set(highlightSha, null)
  set(expandedRefsSha, null)
  set(emphasizeLane, null)
  set(search, '')
  set(repoKey, key)
  clearLower()
  try {
    await loadRepo(key, 'all')
  } catch (error) {
    set(errorState, { kind: classifyError(error), detail: errorOf(error) })
  } finally {
    set(loading, false)
  }
}

/** Switch branch: reload the graph anchored to the target branch tip and highlight it (TC-009 load/locate/highlight path). */
async function switchBranch(branch: string): Promise<void> {
  const key = read(repoKey)
  if (key === null) {
    return
  }
  set(loading, true)
  set(errorState, null)
  set(branchFilter, branch)
  try {
    await loadRepo(key, branch)
  } catch (error) {
    set(errorState, { kind: classifyError(error), detail: errorOf(error) })
  } finally {
    set(loading, false)
  }
}

/** Paging: the cursor page replaces the render (window browsing within the E-06 node/byte caps, both older and newer). */
async function loadPage(cursor: number): Promise<void> {
  const key = read(repoKey)
  if (key === null) {
    return
  }
  set(loadingMore, true)
  try {
    const result = await plugin.request('graph.load', graphLoadInput(key, read(branchFilter), cursor, searchParamOf()))
    set(commits, result.commits)
    set(nextCursor, result.nextCursor)
    set(pageStart, cursor)
    set(selectedSha, null)
    set(highlightSha, null)
    set(expandedRefsSha, null)
    set(emphasizeLane, null)
    clearLower()
  } catch (error) {
    set(errorState, { kind: classifyError(error), detail: errorOf(error) })
  } finally {
    set(loadingMore, false)
  }
}

// ---- Search wiring (P5) ----

/** Search debounce timer (module-level, cleaned up on unmount). */
let searchTimer: ReturnType<typeof setTimeout> | null = null

/** Search scheduling: an invalid regex flags the red border immediately and blocks requests; valid input debounces 300ms (toggles run immediately). */
function scheduleSearch(immediate: boolean): void {
  const compiled = read(compiledSearch)
  if (!compiled.ok) {
    if (searchTimer !== null) {
      clearTimeout(searchTimer)
      searchTimer = null
    }
    return
  }
  if (searchTimer !== null) {
    clearTimeout(searchTimer)
    searchTimer = null
  }
  if (immediate) {
    void runSearch()
    return
  }
  searchTimer = setTimeout(() => {
    searchTimer = null
    void runSearch()
  }, SEARCH_DEBOUNCE_MS)
}

/** Search input: update the keyword and schedule with debounce (clearing restores the full list immediately). */
function onSearchInput(value: string): void {
  set(search, value)
  scheduleSearch(value === '')
}

/** Toggle switch: re-run the search immediately (no debounce). */
function onSearchToggle(): void {
  scheduleSearch(true)
}

/** Search re-fetch: graph.load only (with the search param); branch/repo data planes untouched. */
async function runSearch(): Promise<void> {
  const key = read(repoKey)
  if (key === null) {
    return
  }
  const compiled = read(compiledSearch)
  if (!compiled.ok) {
    return
  }
  set(loading, true)
  try {
    const result = await plugin.request('graph.load', graphLoadInput(key, read(branchFilter), 0, searchParamOf()))
    set(commits, result.commits)
    set(nextCursor, result.nextCursor)
    set(pageStart, 0)
    set(selectedSha, null)
    set(highlightSha, null)
    set(expandedRefsSha, null)
    set(emphasizeLane, null)
    clearLower()
  } catch (error) {
    set(errorState, { kind: classifyError(error), detail: errorOf(error) })
  } finally {
    set(loading, false)
  }
}

/** Column-fit toggle from a paired double press (null restores the preset default, REQ-006). */
function onColAutofit(colId: string, width: number | null): void {
  const next = { ...read(colWidths) }
  if (width === null) {
    delete next[colId]
  } else {
    next[colId] = width
  }
  set(colWidths, next)
}

/** Toggle a row's refs expansion (single open: opening a row collapses the previous one). */
function onToggleRefsExpand(sha: string): void {
  set(expandedRefsSha, read(expandedRefsSha) === sha ? null : sha)
}

/**
 * Ref badge / list-item press (REQ-003 revamp 2): highlight the row and emphasize its lane;
 * pressing the same target again cancels both. A sha outside the layout highlights nothing.
 */
function onRefHighlight(sha: string): void {
  if (read(highlightSha) === sha && read(emphasizeLane) !== null) {
    set(highlightSha, null)
    set(emphasizeLane, null)
    return
  }
  const lane = laneOfSha(read(layout), sha)
  if (lane === null) {
    return
  }
  set(highlightSha, sha)
  set(emphasizeLane, lane)
}

/** Runs once before the panel mounts; subscriptions are cleaned up when the panel is destroyed. */
export function setup(ctx: PanelContext): () => void {
  ctx.subscriptions.push(
    // Host git-change event (P4/D-003): the host consumer debounces .git changes and publishes
    // `workspace.gitChanged`; the panel reloads the current page (with the current search) when the
    // event names this workspace. The event is newer than this panel's typed event set (the host API
    // minor may not include it yet), so it is subscribed by name; a host without it never fires it
    // and the refresh button stays the manual path (no error is raised).
    on('workspace.gitChanged' as never, ((payload: { workspaceId?: string }) => {
      const key = read(repoKey)
      if (key !== null && payload.workspaceId === read(workspaceId)) {
        set(loading, true)
        loadRepo(key, read(branchFilter))
          .catch((error) => set(errorState, { kind: classifyError(error), detail: errorOf(error) }))
          .finally(() => set(loading, false))
      }
    }) as never)
  )
  // User-level preference (default diff mode) comes from manifest contributes.settings; on read failure keep the default and surface an explicit notice
  host
    .call('settings.get')
    .then((result) => {
      const mode = result.settings.diffMode
      set(diffMode, mode === 'inline' ? 'inline' : 'side-by-side')
    })
    .catch(() => set(prefWarning, stringsFor(env.locale).ui.prefReadFailed))
  void loadAll()
  return () => {
    if (searchTimer !== null) {
      clearTimeout(searchTimer)
      searchTimer = null
    }
  }
}

/**
 * Panel component: toolbar + upper-region table + lower change region.
 * The string pack resolves from orca.env.locale at render time (locale is the host UI language;
 * the panel is the only sensing point — child components receive the locale prop and never read env
 * themselves — A-102: if the host does not push locale changes, reopening the panel applies them).
 */
export default function Panel() {
  const t = stringsFor(env.locale)
  const err = read(errorState)
  const repoList = read(repos)
  const compiled = read(compiledSearch)
  const rowsEmpty = repoList.length > 0 && read(displayRows).size === 0
  return (
    // minHeight={0} on the root, the main area and both regions (A-001/D-004): every flex column
    // on the height chain would otherwise impose its content minimum, so a tall table grew the
    // panel past the viewport and pushed the divider, lower region and footer out of sight.
    <Box direction="column" gap="md" grow minHeight={0}>
      <RepoBar
        locale={env.locale}
        repos={repoList}
        repoKey={read(repoKey)}
        onRepoChange={(key) => void switchRepo(key)}
        branches={read(branchList)}
        branchFilter={read(branchFilter)}
        onBranchChange={(branch) => void switchBranch(branch)}
        loading={read(loading)}
        onRefresh={() => void loadAll()}
        search={read(search)}
        onSearchChange={onSearchInput}
        searchInvalid={!compiled.ok}
        caseSensitive={read(caseSensitive)}
        onCaseToggle={() => {
          set(caseSensitive, !read(caseSensitive))
          onSearchToggle()
        }}
        regexOn={read(regexOn)}
        onRegexToggle={() => {
          set(regexOn, !read(regexOn))
          onSearchToggle()
        }}
        widthPreset={read(widthPreset)}
        onWidthPresetChange={(preset) => set(widthPreset, preset)}
      />
      {read(revealedSha) !== null ? (
        <Callout tone="accent" title={t.ui.shaRevealLabel}>
          <Text size="xs">{read(revealedSha)}</Text>
        </Callout>
      ) : null}
      {!compiled.ok ? (
        <Callout tone="danger" title={`${t.ui.searchInvalidPrefix}${compiled.error}`}>
          <Text size="xs">{t.ui.noSearchResultDesc}</Text>
        </Callout>
      ) : null}
      {read(prefWarning) !== null ? (
        <Callout tone="warning" title={t.ui.prefSaveWarningTitle}>
          <Text size="xs">{read(prefWarning)}</Text>
        </Callout>
      ) : null}
      {/* Main area (revamp 2 REQ-006): upper 75% + 1px divider + lower 25% inside one grow column;
          a collapsed region frees its share and the sibling grows into it. Each region zeroes its
          flex content minimum (A-001) so tall content scrolls inside the share, never past it */}
      <Box direction="column" gap="none" grow minHeight={0}>
      {err !== null ? (
        <Callout tone="danger" title={errorTitleOf(t, err.kind)}>
          <Text size="xs">{errorDetailOf(t, err)}</Text>
          {err.kind !== 'hostTooOld' ? (
            <Button variant="outline" size="xs" disabled={false} onPress={() => void loadAll()}>
              {t.ui.retry}
            </Button>
          ) : null}
        </Callout>
      ) : (
        <UpperRegion
          locale={env.locale}
          repoName={read(currentRepo)?.name ?? null}
          collapsed={read(upperCollapsed)}
          onToggleCollapsed={() => set(upperCollapsed, !read(upperCollapsed))}
          grow={read(lowerCollapsed)}
        >
          {repoList.length === 0 && !read(loading) ? (
            <EmptyState icon="branch" title={t.ui.noReposTitle} description={t.ui.noReposDesc} />
          ) : (
            <GraphTable
              locale={env.locale}
              lines={read(glyph).lines}
              rowsBySha={read(displayRows)}
              laneCount={read(glyph).laneCount}
              laneTier={read(laneTier)}
              onLaneTierCycle={() => set(laneTier, (read(laneTier) + 1) % LANE_TIERS.length)}
              selectedSha={read(selectedSha)}
              highlightSha={read(highlightSha)}
              // Message-cell row select (REQ-005, DP-07): selection supersedes nothing standing
              // (refs/locate highlight stays), drives the linked lower-region load, and a repeat
              // press on the already-selected row does not re-fetch (TC-005-3)
              onRowSelect={(sha) => {
                if (read(selectedSha) !== sha) {
                  selectCommit(sha)
                }
              }}
              onShaPress={(sha) => {
                // Short-SHA press = select the row + reveal the full SHA + link the lower region (E-05 no clipboard / E-07 Button takes text-only children);
                // selection supersedes any standing (refs / locate) highlight
                set(revealedSha, sha === 'WIP' ? t.ui.wipRowMessage : sha)
                set(highlightSha, null)
                set(emphasizeLane, null)
                selectCommit(sha)
              }}
              widthScale={WIDTH_PRESETS[read(widthPreset)]}
              colWidths={read(colWidths)}
              onColAutofit={onColAutofit}
              loading={read(loading)}
              empty={rowsEmpty}
              emptyTitle={read(searchActive) ? t.ui.noSearchResultTitle : t.ui.emptyCommitsTitle}
              emptyDesc={read(searchActive) ? t.ui.noSearchResultDesc : t.ui.emptyCommitsDesc}
              hasMore={read(nextCursor) !== null}
              hasNewer={read(pageStart) > 0}
              loadingMore={read(loadingMore)}
              emphasizeLane={read(emphasizeLane)}
              expandedRefsSha={read(expandedRefsSha)}
              onToggleRefsExpand={onToggleRefsExpand}
              onRefHighlight={onRefHighlight}
              onLoadMore={() => {
                const cursor = read(nextCursor)
                if (cursor !== null) {
                  void loadPage(cursor)
                }
              }}
              onLoadNewer={() => void loadPage(Math.max(0, read(pageStart) - PAGE_ROWS))}
            />
          )}
        </UpperRegion>
      )}
      <Box height={1} background="muted" shrink={false} />
      {read(repoKey) !== null ? (
        <LowerRegion
          locale={env.locale}
          collapsed={read(lowerCollapsed)}
          onToggleCollapsed={() => set(lowerCollapsed, !read(lowerCollapsed))}
          grow={read(upperCollapsed)}
          selectedSha={read(selectedSha)}
          fileView={read(fileView)}
          onViewChange={(view) => set(fileView, view)}
          filesState={read(filesState)}
          treeNodes={read(treeNodes)}
          collapsedDirs={read(collapsedDirs)}
          onToggleDir={(path) => {
            const next = new Set(read(collapsedDirs))
            if (next.has(path)) {
              next.delete(path)
            } else {
              next.add(path)
            }
            set(collapsedDirs, next)
          }}
          selectedFile={read(selectedFile)}
          onSelectFile={selectFile}
          fileRowCap={read(fileRowCap)}
          onRaiseFiles={() => set(fileRowCap, read(fileRowCap) + FILE_ROW_WINDOW)}
          onRetryFiles={() => {
            const sha = read(selectedSha)
            if (sha !== null) {
              void loadFilesFor(sha)
            }
          }}
          diffState={read(diffState)}
          diffMode={read(diffMode)}
          onModeChange={switchDiffMode}
          diffRowCap={read(diffRowCap)}
          onRaiseDiffRows={() => set(diffRowCap, read(diffRowCap) + DIFF_ROW_WINDOW)}
          onLoadMoreHunks={() => {
            const sha = read(selectedSha)
            const path = read(selectedFile)
            const cursor = read(diffState).cursor
            if (sha !== null && path !== null && cursor !== null) {
              void loadDiffFor(sha, path, cursor, true)
            }
          }}
          onRetryDiff={() => {
            const sha = read(selectedSha)
            const path = read(selectedFile)
            if (sha !== null && path !== null) {
              void loadDiffFor(sha, path)
            }
          }}
        />
      ) : null}
      </Box>
      <Text muted size="xs">
        {read(workspaceId) !== null ? t.ui.workspaceLoaded : t.ui.loading}
      </Text>
    </Box>
  )
}
