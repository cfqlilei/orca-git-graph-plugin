// worker 入口：orca.panels.handle 注册全部数据处理器（不占用 contributes.commands，方案 §6.3.3）。
// 命令面：ping / repos.scan / branches.list / graph.load / commit.files / commit.diff / wip.status；
// watcher：repos.scan 建立监听，.git 变更去抖后经 orca.panels.post('graph.changed') 推送（D-003）。
import { resolveWorkspacePath } from './workspace-path.mjs'
import { scanRepos, gitDirFor } from './repo-scan.mjs'
import { loadGraph, listBranches } from './graph-page.mjs'
import { listCommitFiles, loadWipStatus } from './change-list.mjs'
import { sliceCommitDiff } from './diff-slice.mjs'
import { createRepoWatcher } from './watcher.mjs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/**
 * 链接工作树的共享 gitdir（读 commondir 文件，相对路径解析）；
 * 普通仓库无 commondir，返回 gitDir 本身。分支 ref 位于共享 gitdir（D-011）。
 * @param {string} gitDir 工作树 gitdir
 */
async function commonDirFor(gitDir) {
  try {
    const raw = (await readFile(resolve(gitDir, 'commondir'), 'utf8')).trim()
    if (raw === '') {
      return gitDir
    }
    return resolve(gitDir, raw)
  } catch {
    return gitDir
  }
}
export { commonDirFor }

/** @type {import('orca/worker').Activate} */
export default async function activate(orca) {
  /** workspaceId → 工作树根路径缓存；workspace.created/removed 事件后整体失效重解析（F-21）。 */
  const rootCache = new Map()
  /** repoKey → 真实 gitdir 缓存（watcher 监听目标）。 */
  const gitDirs = new Map()

  /**
   * .git 监视：去抖后经 orca.panels.post 推送面板重拉（TC-014）。
   * watch 失败（如平台不支持 recursive）由 watcher 内部显式降级标记，面板侧退化为手动刷新。
   */
  const watcher = createRepoWatcher({
    onChanged: (repoKey, revision) => {
      orca.panels.post('graph.changed', { repoKey, revision })
    }
  })

  /** 解析（带缓存的）workspaceId 对应工作树根路径。 */
  async function rootFor(workspaceId) {
    if (typeof workspaceId !== 'string' || workspaceId === '') {
      throw new Error('请求缺少 workspaceId')
    }
    if (!rootCache.has(workspaceId)) {
      rootCache.set(workspaceId, await resolveWorkspacePath(orca, workspaceId))
    }
    return rootCache.get(workspaceId)
  }

  /** 校验 repoKey 并返回仓库工作目录（未知 repoKey 直接抛错，不兜底）。 */
  function repoFor(repoKey) {
    if (typeof repoKey !== 'string' || repoKey === '') {
      throw new Error('请求缺少 repoKey')
    }
    return repoKey
  }

  /** 对扫描结果逐仓建立 watcher（重复 watch 自动去重；仓库删除自动清理）。 */
  async function watchRepos(repos) {
    for (const repo of repos) {
      const gitDir = await gitDirFor(repo.key)
      if (!gitDir) {
        continue
      }
      gitDirs.set(repo.key, gitDir)
      // 链接工作树：refs 监听共享 gitdir；普通仓库 commonDir 即 gitDir（D-011）
      watcher.watch(repo.key, gitDir, await commonDirFor(gitDir))
    }
    // 仓库已消失：清理遗留监听
    const alive = new Set(repos.map((repo) => repo.key))
    for (const key of gitDirs.keys()) {
      if (!alive.has(key)) {
        gitDirs.delete(key)
        watcher.unwatch(key)
      }
    }
  }

  // 通道探活：ping 返回工作树根路径解析结果（TC-004 通道往返）
  orca.panels.handle('ping', async ({ workspaceId }) => {
    const rootPath = await rootFor(workspaceId)
    return { ok: true, rootPath }
  })

  // 仓库扫描：根 + 1~3 级子目录 git 仓库发现（TC-005），并维护 watcher
  orca.panels.handle('repos.scan', async ({ workspaceId }) => {
    const rootPath = await rootFor(workspaceId)
    const { repos, errors } = await scanRepos(rootPath)
    // gitfile 指向不存在等异常：记入宿主插件日志（不中断、不静默）
    for (const error of errors) {
      orca.log(`repos.scan: ${error}`)
    }
    // revision：各仓 head 拼接的变更令牌，仓库任一 HEAD 变化即不同
    const revision = repos.map((repo) => repo.head ?? '-').join(',')
    await watchRepos(repos)
    return { repos, revision }
  })

  // 分支与 tag 列表（含 ahead/behind）
  orca.panels.handle('branches.list', async ({ repoKey }) => {
    return await listBranches(repoFor(repoKey))
  })

  // 提交图分页加载（页预算 56KB 自动减半）
  orca.panels.handle('graph.load', async ({ repoKey, refs, cursor, limit, search }) => {
    return await loadGraph(repoFor(repoKey), { refs, cursor, limit, search })
  })

  // 提交文件列表（sha='WIP' 取工作区对 HEAD 变更）
  orca.panels.handle('commit.files', async ({ repoKey, sha }) => {
    return await listCommitFiles(repoFor(repoKey), sha)
  })

  // 单文件 diff 的 hunk 分片（≤3 hunk 或 ≤48KB，cursor 续取）
  orca.panels.handle('commit.diff', async ({ repoKey, sha, path, cursor }) => {
    return await sliceCommitDiff(repoFor(repoKey), sha, path, cursor)
  })

  // 工作区状态（porcelain v2 解析）
  orca.panels.handle('wip.status', async ({ repoKey }) => {
    return await loadWipStatus(repoFor(repoKey))
  })

  // 工作区事件（manifest contributes.events 声明，需 workspace:read 能力）：清缓存，下次请求重扫
  orca.events.on('workspace.created', () => {
    rootCache.clear()
  })
  orca.events.on('workspace.removed', () => {
    rootCache.clear()
  })
}
