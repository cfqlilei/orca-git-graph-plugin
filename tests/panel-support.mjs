// 面板 e2e 共享支撑：plugin.request → 真实 worker 模块路由（带调用登记）。
// 仅被 *.test.tsx 引用（orca plugin test 转译执行），自身不含用例、不依赖 'orca/testing'。
import { scanRepos } from '../worker/repo-scan.mjs'
import { listBranches, loadGraph } from '../worker/graph-page.mjs'
import { listCommitFiles, loadWipStatus } from '../worker/change-list.mjs'
import { sliceCommitDiff } from '../worker/diff-slice.mjs'

/**
 * 建真实 worker 路由：夹具仓直读，调用名与次数登记到 calls（含失败调用）。
 * @param {string} workspaceRoot 夹具工作树根
 * @returns {{calls: Array<{name: string, input: unknown}>, handler: (name: string, input: unknown) => Promise<unknown>}}
 */
export function createWorkerRouter(workspaceRoot) {
  const calls = []
  const handler = async (name, input) => {
    const args = input ?? {}
    switch (name) {
      case 'ping':
        return { ok: true, rootPath: workspaceRoot }
      case 'repos.scan': {
        const { repos } = await scanRepos(workspaceRoot)
        return { repos, revision: repos.map((repo) => repo.head ?? '-').join(',') }
      }
      case 'branches.list':
        return await listBranches(workspaceRoot)
      case 'graph.load':
        return await loadGraph(workspaceRoot, {
          refs: typeof args.refs === 'string' ? args.refs : undefined,
          cursor: typeof args.cursor === 'number' ? args.cursor : undefined,
          limit: typeof args.limit === 'number' ? args.limit : undefined,
          search:
            args.search && typeof args.search === 'object'
              ? { text: args.search.text, caseSensitive: args.search.caseSensitive, fields: args.search.fields }
              : undefined
        })
      case 'commit.files':
        return await listCommitFiles(workspaceRoot, String(args.sha))
      case 'commit.diff':
        return await sliceCommitDiff(
          workspaceRoot,
          String(args.sha),
          String(args.path),
          typeof args.cursor === 'number' ? args.cursor : 0
        )
      case 'wip.status':
        return await loadWipStatus(workspaceRoot)
      default:
        throw new Error(`测试未路由的请求：${name}`)
    }
  }
  return {
    calls,
    handler: async (name, input) => {
      calls.push({ name, input })
      return handler(name, input)
    }
  }
}
