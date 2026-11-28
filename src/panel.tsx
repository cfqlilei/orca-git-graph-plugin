// Git 分支图面板入口（P4 上区：工具栏 + lane 拓扑七列表 + 定位高亮 + WIP 虚拟行 + 推送重拉）。
// 免构建 TSX：Orca 加载时剥类型、编译 JSX、解析相对导入；只允许 import 'orca' 与相对导入。
// 纯逻辑（lane 布局）走 ./logic/*.mjs，node --test 直测（TC-008）。
import {
  atom,
  derived,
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
import { LANE_PALETTE_SIZE } from './components/LaneGlyph'
import { RepoBar } from './components/RepoBar'
import { commitToVM, GraphTable } from './components/GraphTable'
import type { TableRowVM } from './components/GraphTable'
import { UI_TEXT } from './i18n-zh.mjs'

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
// 搜索 UI 状态（P4 仅占位，P5 接搜索逻辑）
const search = atom('')
const caseSensitive = atom(false)
const regexOn = atom(false)
// SHA 点击后展示的完整 SHA（宿主面板无剪贴板，E-05）
const revealedSha = atom<string | null>(null)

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
      message: UI_TEXT.wipRowMessage,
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

// ---- 数据流 ----

/** 面板每页渲染提交数（E-06：宿主组件树硬上限 5000 节点 / 512KB，分页窗口浏览，翻页替换渲染）。 */
const PAGE_ROWS = 50

/** graph.load 的入参：'all' 只传 repoKey（worker 默认 --all），否则按分支名锚定；cursor/limit 翻页。 */
function graphLoadInput(
  key: string,
  branch: string,
  cursor: number
): { repoKey: string; refs?: string; cursor: number; limit: number } {
  const input: { repoKey: string; refs?: string; cursor: number; limit: number } = {
    repoKey: key,
    cursor,
    limit: PAGE_ROWS
  }
  if (branch !== 'all') {
    input.refs = branch
  }
  return input
}

/** 错误文案统一提取。 */
function errorOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 拉取单仓数据面：branches.list + graph.load 指定页 + wip.status，并落到行状态。 */
async function loadRepo(key: string, branch: string, cursor = 0): Promise<void> {
  const [branchesResult, graphResult, wipResult] = await Promise.all([
    plugin.request('branches.list', { repoKey: key }),
    plugin.request('graph.load', graphLoadInput(key, branch, cursor)),
    plugin.request('wip.status', { repoKey: key })
  ])
  set(branchList, branchesResult.branches)
  set(commits, graphResult.commits)
  set(nextCursor, graphResult.nextCursor)
  set(pageStart, cursor)
  set(wip, wipResult)
  // 分支定位高亮：以目标分支 tip 为锚加载后 tip 即首行，按 sha 高亮（D-007：无编程滚动，锚定加载保证可见）
  if (branch !== 'all') {
    const tip = branchesResult.branches.find((item) => item.name === branch)?.sha ?? null
    set(highlightSha, tip)
  } else {
    set(highlightSha, null)
  }
  // 默认选中：WIP 行优先，其次 HEAD 行，再次首行
  const head = read(headSha)
  const first = graphResult.commits[0]?.sha ?? null
  set(selectedSha, read(wipVisible) ? 'WIP' : head ?? first)
}

/** 全量加载：readContext → repos.scan → 默认根仓 → 单仓数据面。 */
async function loadAll(): Promise<void> {
  set(loading, true)
  set(errorText, null)
  try {
    const context = (await host.call('workspace.readContext')) as { workspaceId?: string } | null
    if (!context || typeof context.workspaceId !== 'string') {
      set(errorText, UI_TEXT.noContext)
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

/** 切换仓库：重置分支过滤与选中态后拉新仓数据。 */
async function switchRepo(key: string): Promise<void> {
  set(loading, true)
  set(errorText, null)
  set(branchFilter, 'all')
  set(selectedSha, null)
  set(highlightSha, null)
  set(repoKey, key)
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
    const result = await plugin.request('graph.load', graphLoadInput(key, read(branchFilter), cursor))
    set(commits, result.commits)
    set(nextCursor, result.nextCursor)
    set(pageStart, cursor)
    set(selectedSha, null)
    set(highlightSha, null)
  } catch (error) {
    set(errorText, errorOf(error))
  } finally {
    set(loadingMore, false)
  }
}

/** 面板挂载前执行一次；订阅随面板销毁清理。 */
export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    // worker watcher 去抖后推送：当前仓库变更即重拉当前页（D-003）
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
  void loadAll()
}

/** 面板组件：工具栏 + 上区表格（P4）；下区变更区属 P5。 */
export default function Panel() {
  const err = read(errorText)
  const repoList = read(repos)
  return (
    <Stack gap="md">
      <RepoBar
        repos={repoList}
        repoKey={read(repoKey)}
        onRepoChange={(key) => void switchRepo(key)}
        branches={read(branchList)}
        branchFilter={read(branchFilter)}
        onBranchChange={(branch) => void switchBranch(branch)}
        loading={read(loading)}
        onRefresh={() => void loadAll()}
        search={read(search)}
        onSearchChange={(value) => set(search, value)}
        caseSensitive={read(caseSensitive)}
        onCaseToggle={() => set(caseSensitive, !read(caseSensitive))}
        regexOn={read(regexOn)}
        onRegexToggle={() => set(regexOn, !read(regexOn))}
      />
      {read(revealedSha) !== null ? (
        <Callout tone="accent" title={UI_TEXT.shaRevealLabel}>
          <Text size="xs">{read(revealedSha)}</Text>
        </Callout>
      ) : null}
      {err !== null ? (
        <Callout tone="danger" title={UI_TEXT.loadFailed}>
          <Text size="xs">{err}</Text>
          <Button variant="outline" size="xs" disabled={false} onPress={() => void loadAll()}>
            {UI_TEXT.retry}
          </Button>
        </Callout>
      ) : repoList.length === 0 && !read(loading) ? (
        <EmptyState icon="branch" title={UI_TEXT.noReposTitle} description={UI_TEXT.noReposDesc} />
      ) : (
        <GraphTable
          lines={read(glyph).lines}
          rowsBySha={read(rowsBySha)}
          laneCount={read(glyph).laneCount}
          selectedSha={read(selectedSha)}
          highlightSha={read(highlightSha)}
          onRowSelect={(sha) => set(selectedSha, sha)}
          onShaPress={(sha) => {
            // 点 SHA 短码 = 选中该行 + 展示完整 SHA（E-05 无剪贴板 / E-07 Button 仅文本子节点）
            set(selectedSha, sha)
            set(revealedSha, sha === 'WIP' ? UI_TEXT.wipRowMessage : sha)
          }}
          loading={read(loading)}
          empty={repoList.length > 0 && read(commits).length === 0 && read(wipVisible) === false}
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
      <Text muted size="xs">
        {read(rootPath) !== null ? `工作树根：${read(rootPath)}` : UI_TEXT.loading}
      </Text>
    </Stack>
  )
}
