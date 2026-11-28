// worker 入口：orca.panels.handle 注册全部数据处理器（不占用 contributes.commands，方案 §6.3.3）。
// P2 注册 ping / repos.scan；P3 汇总注册 branches.list / graph.load / commit.files / commit.diff / wip.status。
import { resolveWorkspacePath } from './workspace-path.mjs'
import { scanRepos } from './repo-scan.mjs'

/** @type {import('orca/worker').Activate} */
export default async function activate(orca) {
  /** workspaceId → 工作树根路径缓存；workspace.created/removed 事件后整体失效重解析（F-21）。 */
  const rootCache = new Map()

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

  /** 工作区增删：清空缓存，下次请求重新解析并重扫。 */
  function invalidateRootCache() {
    rootCache.clear()
  }

  // 通道探活：ping 返回工作树根路径解析结果（TC-004 通道往返）
  orca.panels.handle('ping', async ({ workspaceId }) => {
    const rootPath = await rootFor(workspaceId)
    return { ok: true, rootPath }
  })

  // 仓库扫描：根 + 1~3 级子目录 git 仓库发现（TC-005）
  orca.panels.handle('repos.scan', async ({ workspaceId }) => {
    const rootPath = await rootFor(workspaceId)
    const { repos, errors } = await scanRepos(rootPath)
    // gitfile 指向不存在等异常：记入宿主插件日志（不中断、不静默）
    for (const error of errors) {
      orca.log(`repos.scan: ${error}`)
    }
    // revision：各仓 head 拼接的变更令牌，仓库任一 HEAD 变化即不同
    const revision = repos.map((repo) => repo.head ?? '-').join(',')
    return { repos, revision }
  })

  // 工作区事件（manifest contributes.events 声明，需 workspace:read 能力）
  orca.events.on('workspace.created', invalidateRootCache)
  orca.events.on('workspace.removed', invalidateRootCache)
}
