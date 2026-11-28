// Worker entry: orca.panels.handle registers every data handler (no contributes.commands used, plan §6.3.3).
// Command surface: ping / repos.scan / branches.list / graph.load / commit.files / commit.diff / wip.status;
// watcher: repos.scan sets up watching, .git changes are debounced and pushed via orca.panels.post('graph.changed') (D-003).
import { resolveWorkspacePath } from './workspace-path.mjs'
import { scanRepos, gitDirFor } from './repo-scan.mjs'
import { loadGraph, listBranches } from './graph-page.mjs'
import { listCommitFiles, loadWipStatus } from './change-list.mjs'
import { sliceCommitDiff } from './diff-slice.mjs'
import { createRepoWatcher } from './watcher.mjs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/**
 * Shared gitdir of a linked worktree (reads the commondir file, resolving relative paths);
 * a plain repository has no commondir and gets gitDir itself. Branch refs live in the shared gitdir (D-011).
 * @param {string} gitDir worktree gitdir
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
  /** workspaceId → worktree root path cache; invalidated wholesale after workspace.created/removed events (F-21). */
  const rootCache = new Map()
  /** repoKey → real gitdir cache (watcher targets). */
  const gitDirs = new Map()

  /**
   * .git watching: debounced pushes via orca.panels.post trigger a panel refetch (TC-014).
   * Watch failures (e.g. no recursive support on the platform) are explicitly flagged inside the watcher; the panel degrades to manual refresh.
   */
  const watcher = createRepoWatcher({
    onChanged: (repoKey, revision) => {
      orca.panels.post('graph.changed', { repoKey, revision })
    }
  })

  /** Resolve the worktree root path of a workspaceId (cached). */
  async function rootFor(workspaceId) {
    if (typeof workspaceId !== 'string' || workspaceId === '') {
      throw new Error('request is missing workspaceId')
    }
    if (!rootCache.has(workspaceId)) {
      rootCache.set(workspaceId, await resolveWorkspacePath(orca, workspaceId))
    }
    return rootCache.get(workspaceId)
  }

  /** Validate repoKey and return the repository working directory (unknown repoKey throws, no fallback). */
  function repoFor(repoKey) {
    if (typeof repoKey !== 'string' || repoKey === '') {
      throw new Error('request is missing repoKey')
    }
    return repoKey
  }

  /** Watch each repo from the scan (repeat watches dedupe; removed repos clean up). */
  async function watchRepos(repos) {
    for (const repo of repos) {
      const gitDir = await gitDirFor(repo.key)
      if (!gitDir) {
        continue
      }
      gitDirs.set(repo.key, gitDir)
      // Linked worktree: refs watch the shared gitdir; a plain repository's commonDir is its gitDir (D-011)
      watcher.watch(repo.key, gitDir, await commonDirFor(gitDir))
    }
    // Repo is gone: clean up leftover watches
    const alive = new Set(repos.map((repo) => repo.key))
    for (const key of gitDirs.keys()) {
      if (!alive.has(key)) {
        gitDirs.delete(key)
        watcher.unwatch(key)
      }
    }
  }

  // Channel probe: ping returns the resolved worktree root path (TC-004 channel round trip)
  orca.panels.handle('ping', async ({ workspaceId }) => {
    const rootPath = await rootFor(workspaceId)
    return { ok: true, rootPath }
  })

  // Repository scan: root + 1-3 level subdirectory git discovery (TC-005), and watcher upkeep
  orca.panels.handle('repos.scan', async ({ workspaceId }) => {
    const rootPath = await rootFor(workspaceId)
    const { repos, errors } = await scanRepos(rootPath)
    // Anomalies such as a gitfile pointing nowhere: logged to the host plugin log (no abort, not silent)
    for (const error of errors) {
      orca.log(`repos.scan: ${error}`)
    }
    // revision: change token joined from each repo's head; any HEAD change makes it differ
    const revision = repos.map((repo) => repo.head ?? '-').join(',')
    await watchRepos(repos)
    return { repos, revision }
  })

  // Branch and tag list (incl. ahead/behind)
  orca.panels.handle('branches.list', async ({ repoKey }) => {
    return await listBranches(repoFor(repoKey))
  })

  // Commit graph paged load (56KB page budget, auto-halved)
  orca.panels.handle('graph.load', async ({ repoKey, refs, cursor, limit, search }) => {
    return await loadGraph(repoFor(repoKey), { refs, cursor, limit, search })
  })

  // Commit file list (sha='WIP' takes workspace changes against HEAD)
  orca.panels.handle('commit.files', async ({ repoKey, sha }) => {
    return await listCommitFiles(repoFor(repoKey), sha)
  })

  // Single-file diff hunk slicing (≤3 hunks or ≤48KB, cursor continuation)
  orca.panels.handle('commit.diff', async ({ repoKey, sha, path, cursor }) => {
    return await sliceCommitDiff(repoFor(repoKey), sha, path, cursor)
  })

  // Workspace status (porcelain v2 parse)
  orca.panels.handle('wip.status', async ({ repoKey }) => {
    return await loadWipStatus(repoFor(repoKey))
  })

  // Workspace events (declared in manifest contributes.events, needs workspace:read): clear caches, next request rescans
  orca.events.on('workspace.created', () => {
    rootCache.clear()
  })
  orca.events.on('workspace.removed', () => {
    rootCache.clear()
  })
}
