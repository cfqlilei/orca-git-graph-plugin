// Git 分支图面板入口（P4 上区 + P5 下区变更区与搜索 + P6 布局记忆）。
// 免构建 TSX：Orca 加载时剥类型、编译 JSX、解析相对导入；只允许 import 'orca' 与相对导入。
// 纯逻辑（lane 布局/diff 解析/搜索匹配）走 ./logic/*.mjs，node --test 直测（TC-008/011/012）。
import {
  atom,
  derived,
  env,
  host,
  plugin,
  read,
  set,
  Stack,
  Text,
  Callout,
  Button,
  EmptyState
} from 'orca'
import type { PanelContext } from 'orca'
import type { CommitRow, RepoInfo } from './protocol'
import { buildGlyphLines, layoutLanes } from './logic/lane-layout.mjs'
import { compileSearch, workerSearchFields } from './logic/search-matcher.mjs'
import { LANE_PALETTE_SIZE } from './components/LaneGlyph'
import { RepoBar } from './components/RepoBar'
import { commitToVM, GraphTable, WIDTH_PRESETS } from './components/GraphTable'
import type { TableRowVM, WidthPreset } from './components/GraphTable'
import { buildFileTree } from './components/FileTree'
import type { FileEntryVM } from './components/FileTree'
import { LowerRegion } from './components/LowerRegion'
import type { FilesState } from './components/LowerRegion'
import type { DiffMode, DiffViewState } from './components/DiffViewer'
import { stringsFor } from './i18n.mjs'

/** 分支行（branches.list 返回）。 */
interface BranchInfo {
  name: string
  sha: string
  isHead: boolean
  ahead: number | null
  behind: number | null
}

/** wip.status 返回（WIP 虚拟行数据源）。 */
interface WipStatus {
  files: Array<{ path: string; staged: string | null; unstaged: string | null; untracked: boolean }>
  summary: { add: number; mod: number; del: number }
  branchInfo: { head: string | null; ahead: number | null; behind: number | null } | null
}

// ---- 窗口与防抖常量（atom 初始化引用，先于状态声明） ----
/** 文件树行窗口上限（宿主组件树节点预算，E-06）。 */
const FILE_ROW_WINDOW = 100
/** diff 行渲染窗口上限（同上）。 */
const DIFF_ROW_WINDOW = 200
/** 搜索输入防抖（ms）。 */
const SEARCH_DEBOUNCE_MS = 300

// ---- 面板状态（atom） ----
const workspaceId = atom<string | null>(null)
const rootPath = atom<string | null>(null)
const repos = atom<RepoInfo[]>([])
const repoKey = atom<string | null>(null)
const branchList = atom<BranchInfo[]>([])
const branchFilter = atom('all')
const commits = atom<CommitRow[]>([])
const nextCursor = atom<number | null>(null)
/** 当前页起始游标（翻页窗口浏览，E-06）。 */
const pageStart = atom(0)
const wip = atom<WipStatus | null>(null)
const selectedSha = atom<string | null>(null)
const highlightSha = atom<string | null>(null)
const loading = atom(false)
const loadingMore = atom(false)
const errorText = atom<string | null>(null)
// 搜索状态（P5：编译非法即红框且拦截请求，合法输入 300ms 防抖重拉）
const search = atom('')
const caseSensitive = atom(false)
const regexOn = atom(false)
// SHA 点击后展示的完整 SHA（宿主面板无剪贴板，E-05）
const revealedSha = atom<string | null>(null)
// 下区状态（P5）
const filesState = atom<FilesState>({ status: 'idle', files: [], summary: null, error: null })
const selectedFile = atom<string | null>(null)
const diffState = atom<DiffViewState>({ status: 'idle', hunks: [], hasMore: false, cursor: null, truncated: false, error: null })
const diffMode = atom<DiffMode>('side-by-side')
const collapsedDirs = atom<Set<string>>(new Set())
const fileRowCap = atom(FILE_ROW_WINDOW)
const diffRowCap = atom(DIFF_ROW_WINDOW)
// 布局记忆（P6，storage 持久化，TC-010）
const widthPreset = atom<WidthPreset>('layout.widthPreset', 'normal', { persist: 'storage' })
const lowerCollapsed = atom<boolean>('layout.lowerCollapsed', false, { persist: 'storage' })
// 偏好读写失败提示（TC-010-3：内存态保持 + 显式提示，不静默）
const prefWarning = atom<string | null>(null)

// ---- 派生状态 ----
const currentRepo = derived(() => read(repos).find((repo) => repo.key === read(repoKey)) ?? null)
const headSha = derived(() => read(currentRepo)?.head ?? null)
// WIP 虚拟行显示条件：有 HEAD 且工作区有变更（§6.2.2.3）
const wipVisible = derived(() => {
  const status = read(wip)
  return status !== null && read(headSha) !== null && status.files.length > 0
})
// 布局输入：WIP 虚拟提交置顶接 HEAD，其余为已载提交
const layoutInput = derived(() => {
  const list = read(commits).map((commit) => ({ sha: commit.sha, parents: commit.parents, refs: commit.refs }))
  if (read(wipVisible)) {
    list.unshift({ sha: 'WIP', parents: [read(headSha) ?? ''], refs: [] })
  }
  return list
})
const layout = derived(() => layoutLanes(read(layoutInput), { paletteSize: LANE_PALETTE_SIZE }))
const glyph = derived(() => buildGlyphLines(read(layoutInput), read(layout), { wipSha: 'WIP' }))
// sha → 行视图模型（ahead/behind 跟随当前分支行；WIP 行取 branchInfo）
const rowsBySha = derived(() => {
  const head = read(headSha)
  const headBranch = read(branchList).find((branch) => branch.isHead) ?? null
  const map = new Map<string, TableRowVM>()
  for (const commit of read(commits)) {
    const vm = commitToVM(commit)
    vm.isHead = commit.sha === head
    if (headBranch !== null && commit.sha === headBranch.sha) {
      vm.ahead = headBranch.ahead
      vm.behind = headBranch.behind
    }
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
      behind: status.branchInfo?.behind ?? null
    })
  }
  return map
})
// 搜索编译（非法正则 → ok:false，驱动红框与请求拦截）
const compiledSearch = derived(() =>
  compileSearch(read(search), { caseSensitive: read(caseSensitive), regex: read(regexOn) })
)
// 搜索生效（合法且非空关键字）
const searchActive = derived(() => {
  const compiled = read(compiledSearch)
  return compiled.ok && compiled.text !== ''
})
// 展示行 = 已载行 ∩ 搜索匹配（message/author 命中已由 worker 预过滤，sha 走本地过滤）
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
// 下区分组树
const treeNodes = derived(() => buildFileTree(read(filesState).files))

// ---- 数据流 ----

/** 面板每页渲染提交数（E-06：宿主组件树硬上限 5000 节点 / 512KB，分页窗口浏览，翻页替换渲染）。 */
const PAGE_ROWS = 50

/** worker 搜索参数：合法且非空时按字段映射（sha 无 git 过滤对应，仅本地过滤，不发 search 参数）。 */
function searchParamOf(): { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> } | undefined {
  const compiled = read(compiledSearch)
  if (!compiled.ok || compiled.text === '') {
    return undefined
  }
  const fields = workerSearchFields(compiled.field)
  return fields === null ? undefined : { text: compiled.text, caseSensitive: read(caseSensitive), fields }
}

/** graph.load 的入参：'all'/'current' 或分支名锚定 refs；cursor/limit 翻页；search 过滤。 */
function graphLoadInput(
  key: string,
  branch: string,
  cursor: number,
  search?: { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> }
): { repoKey: string; refs?: string; cursor: number; limit: number; search?: { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> } } {
  const input: { repoKey: string; refs?: string; cursor: number; limit: number; search?: { text: string; caseSensitive: boolean; fields: Array<'message' | 'author'> } } = {
    repoKey: key,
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

/** 错误文案统一提取。 */
function errorOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** wip.status 条目 → 文件条目（无行统计来源；未跟踪按新增展示）。 */
function wipFileEntries(status: WipStatus): FileEntryVM[] {
  return status.files.map((file) => ({
    path: file.path,
    status: file.untracked ? 'A' : (file.staged ?? file.unstaged ?? 'M'),
    add: null,
    del: null,
    noStat: true
  }))
}

/** 清空下区会话态（选中/差异/折叠目录/行窗口）。 */
function clearLower(): void {
  set(filesState, { status: 'idle', files: [], summary: null, error: null })
  set(selectedFile, null)
  set(diffState, { status: 'idle', hunks: [], hasMore: false, cursor: null, truncated: false, error: null })
  set(collapsedDirs, new Set())
  set(fileRowCap, FILE_ROW_WINDOW)
  set(diffRowCap, DIFF_ROW_WINDOW)
}

/** 下区文件列表装载：提交走 commit.files；WIP 直接用已载 wip.status（含未跟踪，不重复请求）。 */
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
    const result = await plugin.request('commit.files', { repoKey: key, sha })
    // 竞态守卫：选中已切换则丢弃过期响应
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

/** 选中提交/WIP：上区选中态 + 下区联动装载。 */
function selectCommit(sha: string): void {
  set(selectedSha, sha)
  void loadFilesFor(sha)
}

/** 单文件 diff 分片装载（append 为 hunk 续取）。 */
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
    const result = await plugin.request('commit.diff', { repoKey: key, sha, path, cursor })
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

/** 文件点选：联动 diff 首片装载。 */
function selectFile(path: string): void {
  set(selectedFile, path)
  set(diffRowCap, DIFF_ROW_WINDOW)
  const sha = read(selectedSha)
  if (sha !== null) {
    void loadDiffFor(sha, path)
  }
}

/** diff 模式切换：会话态即时生效并写回用户级设置（manifest contributes.settings）。 */
function switchDiffMode(mode: DiffMode): void {
  set(diffMode, mode)
  host
    .call('settings.set', { key: 'diffMode', value: mode })
    .then(() => set(prefWarning, null))
    .catch((error: unknown) => set(prefWarning, errorOf(error)))
}

/** 拉取单仓数据面：branches.list + graph.load 指定页（含当前搜索）+ wip.status，并落到行状态。 */
async function loadRepo(key: string, branch: string, cursor = 0): Promise<void> {
  const [branchesResult, graphResult, wipResult] = await Promise.all([
    plugin.request('branches.list', { repoKey: key }),
    plugin.request('graph.load', graphLoadInput(key, branch, cursor, searchParamOf())),
    plugin.request('wip.status', { repoKey: key })
  ])
  set(branchList, branchesResult.branches)
  set(commits, graphResult.commits)
  set(nextCursor, graphResult.nextCursor)
  set(pageStart, cursor)
  set(wip, wipResult)
  // 分支定位高亮：以目标分支 tip 为锚加载后 tip 即首行，按 sha 高亮（D-007：无编程滚动，锚定加载保证可见）
  if (branch !== 'all' && branch !== 'current') {
    const tip = branchesResult.branches.find((item) => item.name === branch)?.sha ?? null
    set(highlightSha, tip)
  } else if (branch === 'current') {
    set(highlightSha, read(headSha))
  } else {
    set(highlightSha, null)
  }
  // 默认选中：WIP 行优先，其次 HEAD 行，再次首行；空仓无选中（下区保持空态）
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

/** 全量加载：readContext → repos.scan → 默认根仓 → 单仓数据面。 */
async function loadAll(): Promise<void> {
  set(loading, true)
  set(errorText, null)
  try {
    const context = (await host.call('workspace.readContext')) as { workspaceId?: string } | null
    if (!context || typeof context.workspaceId !== 'string') {
      set(errorText, stringsFor(env.locale).ui.noContext)
      return
    }
    set(workspaceId, context.workspaceId)
    const ping = await plugin.request('ping', { workspaceId: context.workspaceId })
    set(rootPath, ping.rootPath)
    const scan = await plugin.request('repos.scan', { workspaceId: context.workspaceId })
    set(repos, scan.repos)
    // 默认选根仓（relPath 为空），无根仓取首仓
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
    set(errorText, errorOf(error))
  } finally {
    set(loading, false)
  }
}

/** 切换仓库：重置分支过滤、搜索与选中态后拉新仓数据。 */
async function switchRepo(key: string): Promise<void> {
  set(loading, true)
  set(errorText, null)
  set(branchFilter, 'all')
  set(selectedSha, null)
  set(highlightSha, null)
  set(search, '')
  set(repoKey, key)
  clearLower()
  try {
    await loadRepo(key, 'all')
  } catch (error) {
    set(errorText, errorOf(error))
  } finally {
    set(loading, false)
  }
}

/** 切换分支：以目标分支 tip 为锚重新载图并高亮（TC-009 载图/定位/高亮路径）。 */
async function switchBranch(branch: string): Promise<void> {
  const key = read(repoKey)
  if (key === null) {
    return
  }
  set(loading, true)
  set(errorText, null)
  set(branchFilter, branch)
  try {
    await loadRepo(key, branch)
  } catch (error) {
    set(errorText, errorOf(error))
  } finally {
    set(loading, false)
  }
}

/** 翻页：cursor 页起替换渲染（E-06 节点/字节上限内窗口浏览，更早/更新双向）。 */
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
    clearLower()
  } catch (error) {
    set(errorText, errorOf(error))
  } finally {
    set(loadingMore, false)
  }
}

// ---- 搜索接线（P5） ----

/** 搜索防抖定时器（模块级，卸载清理）。 */
let searchTimer: ReturnType<typeof setTimeout> | null = null

/** 搜索调度：非法正则即时红框并拦截请求；合法输入防抖 300ms（开关切换立即执行）。 */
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

/** 搜索输入：更新关键字并按防抖调度（清空关键字立即恢复全量）。 */
function onSearchInput(value: string): void {
  set(search, value)
  scheduleSearch(value === '')
}

/** 开关切换：立即重新搜索（无防抖）。 */
function onSearchToggle(): void {
  scheduleSearch(true)
}

/** 搜索重拉：仅 graph.load（带 search 参数），不动分支/仓库数据面。 */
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
    clearLower()
  } catch (error) {
    set(errorText, errorOf(error))
  } finally {
    set(loading, false)
  }
}

/** 面板挂载前执行一次；订阅随面板销毁清理。 */
export function setup(ctx: PanelContext): () => void {
  ctx.subscriptions.push(
    // worker watcher 去抖后推送：当前仓库变更即重拉当前页（含当前搜索，D-003）
    plugin.on('graph.changed', (payload) => {
      const key = read(repoKey)
      if (key !== null && payload.repoKey === key) {
        set(loading, true)
        loadRepo(key, read(branchFilter))
          .catch((error) => set(errorText, errorOf(error)))
          .finally(() => set(loading, false))
      }
    })
  )
  // 用户级偏好（diff 默认模式）来自 manifest contributes.settings；读取失败保持默认并显式提示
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
 * 面板组件：工具栏 + 上区表格 + 下区变更区。
 * 文案包在渲染期经 orca.env.locale 解析（locale 为宿主 UI 语言；面板是唯一感知点，
 * 子组件只接收 locale prop，不重复读 env——A-102：宿主不推送 locale 变更时重开面板生效）。
 */
export default function Panel() {
  const t = stringsFor(env.locale)
  const err = read(errorText)
  const repoList = read(repos)
  const compiled = read(compiledSearch)
  const rowsEmpty = repoList.length > 0 && read(displayRows).size === 0
  return (
    <Stack gap="md">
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
      {err !== null ? (
        <Callout tone="danger" title={t.ui.loadFailed}>
          <Text size="xs">{err}</Text>
          <Button variant="outline" size="xs" disabled={false} onPress={() => void loadAll()}>
            {t.ui.retry}
          </Button>
        </Callout>
      ) : repoList.length === 0 && !read(loading) ? (
        <EmptyState icon="branch" title={t.ui.noReposTitle} description={t.ui.noReposDesc} />
      ) : (
        <GraphTable
          locale={env.locale}
          lines={read(glyph).lines}
          rowsBySha={read(displayRows)}
          laneCount={read(glyph).laneCount}
          selectedSha={read(selectedSha)}
          highlightSha={read(highlightSha)}
          onRowSelect={(sha) => set(selectedSha, sha)}
          onShaPress={(sha) => {
            // 点 SHA 短码 = 选中该行 + 展示完整 SHA + 联动下区（E-05 无剪贴板 / E-07 Button 仅文本子节点）
            set(revealedSha, sha === 'WIP' ? t.ui.wipRowMessage : sha)
            selectCommit(sha)
          }}
          widthScale={WIDTH_PRESETS[read(widthPreset)]}
          loading={read(loading)}
          empty={rowsEmpty}
          emptyTitle={read(searchActive) ? t.ui.noSearchResultTitle : t.ui.emptyCommitsTitle}
          emptyDesc={read(searchActive) ? t.ui.noSearchResultDesc : t.ui.emptyCommitsDesc}
          hasMore={read(nextCursor) !== null}
          hasNewer={read(pageStart) > 0}
          loadingMore={read(loadingMore)}
          onLoadMore={() => {
            const cursor = read(nextCursor)
            if (cursor !== null) {
              void loadPage(cursor)
            }
          }}
          onLoadNewer={() => void loadPage(Math.max(0, read(pageStart) - PAGE_ROWS))}
        />
      )}
      {read(repoKey) !== null ? (
        <LowerRegion
          locale={env.locale}
          collapsed={read(lowerCollapsed)}
          onToggleCollapsed={() => set(lowerCollapsed, !read(lowerCollapsed))}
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
      <Text muted size="xs">
        {read(rootPath) !== null ? `${t.ui.workspaceRootPrefix}${read(rootPath)}` : t.ui.loading}
      </Text>
    </Stack>
  )
}
