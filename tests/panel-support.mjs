// Panel e2e shared support: plugin.request → real worker module routing (with call recording).
// Referenced only by *.test.tsx (transpiled by orca plugin test); holds no cases itself and does not depend on 'orca/testing'.
import { scanRepos, gitDirFor } from '../worker/repo-scan.mjs'
import { listBranches, loadGraph } from '../worker/graph-page.mjs'
import { listCommitFiles, loadWipStatus } from '../worker/change-list.mjs'
import { sliceCommitDiff } from '../worker/diff-slice.mjs'

/**
 * Build a real worker route: reads the fixture repo directly; call names and counts are recorded
 * in calls (failed calls included).
 * @param {string} workspaceRoot fixture workspace root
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
        return await listBranches(workspaceRoot, await gitDirFor(workspaceRoot))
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
