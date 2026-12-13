// Worker entry: orca.panels.handle registers every data handler, and each one is a thin projection
// over the host's git methods plus the editor diff action (host API minor 15, plan DP-20261201-11
// §6.3.3), the footer metadata reads (plan DP-20261201-01 §6.3.3), the path-level staging write
// surface (host API minor 16, plan DP-20261208-01 §6.5) and the commit surface (host API minor 17,
// plan DP-20261208-02 §6.5). Command surface: ping / repos.scan / branches.list / graph.load /
// commit.files / file.openDiff / wip.status / workspace.location / repo.remote / repo.fetch /
// repo.pull / branch.create / branch.switch / files.stage / files.unstage / files.discard /
// commit.create / commit.generateMessage.
// The worker runs no git and watches no files: repositories, history, refs, status and remotes come
// from `host.call('git.*', { workspaceId, repo })`, the repository/branch write actions from
// `host.call('git.*', { workspaceId })` on the workspace root repository, the file staging actions
// from `host.call('git.stage'|'git.unstage'|'git.discard', { workspaceId, repo, paths })` and the
// commit actions from `host.call('git.commit'|'git.generateCommitMessage', { workspaceId, repo })`
// on the addressed repository, the focused workspace path from the worker's own
// `workspace.readContext` + `workspace.list` reads, and file diffs open through the host's editor
// action, so local, SSH and paired workspaces share one path.
import { projectCommitFiles, projectHistory, projectRefs, projectRepos, projectStatus } from './host-project.mjs'

/** Commits requested per graph.load page when the panel names no limit. */
const PAGE_DEFAULT_LIMIT = 50

/** The one host git method the capability probe tests for (P5/TC-007). */
export const GIT_CAPABILITY_METHOD = 'git.history'

/** The host method that opens a file diff in an editor tab (DP-20261130-04 REQ-004). */
export const OPEN_DIFF_CAPABILITY_METHOD = 'editor.openDiff'

/** Host API minor the read surface needs: `git.history` plus `editor.openDiff`. */
export const REQUIRED_HOST_API_MINOR = 13

/** The one host git write method the panel probes; the write entries exist only where it does. */
export const WRITE_CAPABILITY_METHOD = 'git.fetch'

/** The host staging method the file actions need (host API 1.16, DP-20261208-01). */
export const STAGE_CAPABILITY_METHOD = 'git.stage'

/** The host commit method the commit box needs (host API 1.17, DP-20261208-02). */
export const COMMIT_CAPABILITY_METHOD = 'git.commit'

/** Paths one file action may carry (the host API caps the array at the same length). */
const MAX_FILE_PATHS = 2000

/** Longest commit message the host API accepts (trimmed, in characters). */
const MAX_COMMIT_MESSAGE_LENGTH = 4096

/**
 * The refs scope of one graph.load request: 'all' walks every ref, 'current' follows HEAD, a
 * branch name becomes its full ref name, and an unknown name throws instead of widening the scope.
 * @param {string|undefined} refs request value
 * @param {Array<{name: string}>} branches local branches of the same repository
 * @returns {'all'|'head'|string[]}
 */
function refsScopeOf(refs, branches) {
  if (refs === undefined || refs === 'all') {
    return 'all'
  }
  if (refs === 'current') {
    return 'head'
  }
  if (!branches.some((row) => row.name === refs)) {
    throw new Error(`unknown branch: ${refs}`)
  }
  return [`refs/heads/${refs}`]
}

/** @type {import('orca/worker').Activate} */
export default async function activate(orca) {
  /** Resolve the workspaceId every host git method needs (missing → the request is refused). */
  function workspaceOf(input) {
    if (typeof input.workspaceId !== 'string' || input.workspaceId === '') {
      throw new Error('request is missing workspaceId')
    }
    return input.workspaceId
  }

  /** Validate the repository key (workspace-relative path, '' for the root repository). */
  function repoOf(input) {
    if (typeof input.repoKey !== 'string') {
      throw new Error('request is missing repoKey')
    }
    return input.repoKey
  }

  /**
   * Write actions address the workspace root repository only: the host write methods carry no
   * repository path (plan D-003), so a nested key is refused before any host call.
   * @param {object} input request input
   */
  function rootRepoOf(input) {
    const repo = repoOf(input)
    if (repo !== '') {
      throw new Error('write actions are limited to the workspace root repository')
    }
    return repo
  }

  /** One branch name of a write request: a trimmed non-empty string. */
  function branchNameOf(input) {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (name === '') {
      throw new Error('request is missing name')
    }
    return name
  }

  /** Repository-relative paths of one file action: a non-empty string array of bounded length. */
  function pathsOf(input) {
    const paths = input.paths
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > MAX_FILE_PATHS) {
      throw new Error('request is missing paths')
    }
    for (const path of paths) {
      if (typeof path !== 'string' || path === '') {
        throw new Error('request carries a non-string path')
      }
    }
    return paths
  }

  /** One commit message: a trimmed non-empty string within the host length cap. */
  function commitMessageOf(input) {
    const message = typeof input.message === 'string' ? input.message.trim() : ''
    if (message === '') {
      throw new Error('request is missing message')
    }
    if (message.length > MAX_COMMIT_MESSAGE_LENGTH) {
      throw new Error(`commit message exceeds ${MAX_COMMIT_MESSAGE_LENGTH} characters`)
    }
    return message
  }

  // Capability probe: the panel asks ping before any read; ok:false means this Orca lacks the git
  // methods or the editor diff method, so the panel shows the "upgrade Orca" state and sends
  // nothing else (TC-004 / TC-006).
  orca.panels.handle('ping', async () => ({
    ok:
      orca.host.has(GIT_CAPABILITY_METHOD) &&
      orca.host.has(OPEN_DIFF_CAPABILITY_METHOD) &&
      orca.api.minor >= REQUIRED_HOST_API_MINOR,
    // The write surface arrived after the reads: a host can offer the panel without it.
    write: orca.host.has(WRITE_CAPABILITY_METHOD),
    // The staging surface arrived later still (host API 1.16); the file actions exist only where
    // it does, so the panel drops them without failing the read surface (REQ-011).
    stage: orca.host.has(STAGE_CAPABILITY_METHOD),
    // The commit surface is host API 1.17; without it the commit box stays hidden (REQ-022).
    commit: orca.host.has(COMMIT_CAPABILITY_METHOD)
  }))

  /** Refuses a write on a host without the write surface; the panel hides those entries first. */
  function requireWrite() {
    if (!orca.host.has(WRITE_CAPABILITY_METHOD)) {
      throw new Error('this Orca host does not offer Git write actions')
    }
  }

  /** Refuses a file action on a host without the staging surface; the panel hides those entries first. */
  function requireStage() {
    if (!orca.host.has(STAGE_CAPABILITY_METHOD)) {
      throw new Error('this Orca host does not offer Git staging actions')
    }
  }

  /** Refuses a commit on a host without the commit surface; the panel hides the commit box first. */
  function requireCommit() {
    if (!orca.host.has(COMMIT_CAPABILITY_METHOD)) {
      throw new Error('this Orca host does not offer Git commit actions')
    }
  }

  // Repository discovery: the host scans the workspace and reports root-relative rows (REQ-005).
  orca.panels.handle('repos.scan', async (input) => {
    return projectRepos(await orca.host.call('git.workspaceRepos', { workspaceId: workspaceOf(input) }))
  })

  // Branch and tag list: the host status supplies the current branch name (isHead); the same
  // git.refs answer also projects the pushed/worktree facts the refs badge status icons read, so the
  // host calls stay exactly git.refs + git.status.
  orca.panels.handle('branches.list', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    const [refs, status] = await Promise.all([
      orca.host.call('git.refs', { workspaceId, repo }),
      orca.host.call('git.status', { workspaceId, repo })
    ])
    return projectRefs(refs, status.branch ?? '', status.upstream)
  })

  // Commit graph paged load: one host history page, then the worker's own search filter and cursor.
  orca.panels.handle('graph.load', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    const cursor = typeof input.cursor === 'number' && input.cursor > 0 ? input.cursor : 0
    const limit = typeof input.limit === 'number' && input.limit > 0 ? input.limit : PAGE_DEFAULT_LIMIT
    const [repos, refs] = await Promise.all([
      orca.host.call('git.workspaceRepos', { workspaceId }),
      orca.host.call('git.refs', { workspaceId, repo })
    ])
    const branch = repos.repos.find((row) => row.relPath === repo)?.branch ?? ''
    const branches = refs.refs.filter((ref) => ref.category === 'branches').map((ref) => ({ name: ref.name }))
    const history = await orca.host.call('git.history', {
      workspaceId,
      repo,
      limit,
      refs: refsScopeOf(input.refs, branches),
      // Statistics cost one diff per commit, so only a panel that shows the changes column asks
      // for them (DP-20261130-03 REQ-005); any other value counts as not asked.
      ...(input.includeStatistics === true ? { includeStatistics: true } : {}),
      ...(cursor > 0 ? { skip: cursor } : {})
    })
    return projectHistory(history, { refs, repos, repo, branch, cursor, search: input.search })
  })

  // Commit file list: commits via the host commit comparison; 'WIP' reads the working-tree status.
  orca.panels.handle('commit.files', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    if (input.sha === 'WIP') {
      const status = projectStatus(await orca.host.call('git.status', { workspaceId, repo }))
      return {
        files: status.files.map((file) => ({
          path: file.path,
          status: file.untracked ? 'A' : (file.staged ?? file.unstaged ?? 'M'),
          add: file.stats ? Object.values(file.stats).reduce((sum, side) => sum + side.add, 0) : null,
          del: file.stats ? Object.values(file.stats).reduce((sum, side) => sum + side.del, 0) : null,
          conflicted: file.conflicted === true
        })),
        summary: status.summary
      }
    }
    return projectCommitFiles(await orca.host.call('git.commitFiles', { workspaceId, repo, sha: String(input.sha) }))
  })

  // File diff: one host call opens the editor tab; the repository key and the repository-relative
  // path ride through unchanged, so root and nested repositories share this one path. `staged` is
  // only meaningful for WIP rows (the host rejects it for commits).
  orca.panels.handle('file.openDiff', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    const path = typeof input.path === 'string' ? input.path : ''
    if (path === '') {
      throw new Error('request is missing path')
    }
    const sha = typeof input.sha === 'string' ? input.sha : ''
    if (sha === '') {
      throw new Error('request is missing sha')
    }
    return orca.host.call('editor.openDiff', {
      workspaceId,
      repo,
      path,
      target: sha,
      ...(sha === 'WIP' ? { staged: input.staged === true } : {})
    })
  })

  // Working-tree status: rows carry the staged/unstaged sides, the summary the file counts.
  orca.panels.handle('wip.status', async (input) => {
    return projectStatus(await orca.host.call('git.status', { workspaceId: workspaceOf(input), repo: repoOf(input) }))
  })

  // Focused workspace path for the footer. The worker resolves the focus itself: the frame
  // projection strips raw workspace ids (folder project workspaces, whose id embeds the path), so
  // only the worker sees them. `workspace.readContext` and `workspace.list` agree on that id, and
  // the row whose id matches exactly supplies the path; no focused workspace or no matching row is
  // an error.
  orca.panels.handle('workspace.location', async () => {
    const context = await orca.host.call('workspace.readContext')
    if (!context || typeof context.workspaceId !== 'string') {
      throw new Error('no focused workspace')
    }
    const list = await orca.host.call('workspace.list', {})
    const row = list.workspaces.find((item) => item.id === context.workspaceId)
    if (!row) {
      throw new Error(`workspace not listed: ${context.workspaceId}`)
    }
    return { path: row.path }
  })

  // Selected repository's remotes for the footer: a host without `git.remotes` (pre-1.14) answers
  // an empty list, which hides the expand toggle instead of failing the panel.
  orca.panels.handle('repo.remote', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    if (!orca.host.has('git.remotes')) {
      return { remotes: [] }
    }
    const answer = await orca.host.call('git.remotes', { workspaceId, repo })
    return { remotes: answer.remotes }
  })

  // Write actions (plan DP-20261201-11 §6.5): root repository only, one host call each, results
  // projected unchanged so the panel sees the host's branch name or refusal.
  orca.panels.handle('repo.fetch', async (input) => {
    const workspaceId = workspaceOf(input)
    rootRepoOf(input)
    requireWrite()
    return orca.host.call('git.fetch', { workspaceId })
  })

  orca.panels.handle('repo.pull', async (input) => {
    const workspaceId = workspaceOf(input)
    rootRepoOf(input)
    requireWrite()
    return orca.host.call('git.pull', { workspaceId })
  })

  // Create a branch at one commit without checking it out (the host createBranch semantics).
  orca.panels.handle('branch.create', async (input) => {
    const workspaceId = workspaceOf(input)
    rootRepoOf(input)
    const name = branchNameOf(input)
    if (typeof input.startPoint !== 'string' || input.startPoint === '') {
      throw new Error('request is missing startPoint')
    }
    requireWrite()
    return orca.host.call('git.createBranch', { workspaceId, name, startPoint: input.startPoint })
  })

  // Check out one existing local branch of the workspace root repository.
  orca.panels.handle('branch.switch', async (input) => {
    const workspaceId = workspaceOf(input)
    rootRepoOf(input)
    requireWrite()
    return orca.host.call('git.switchBranch', { workspaceId, name: branchNameOf(input) })
  })

  // File staging write actions (plan DP-20261208-01 §6.5): the repository key rides straight
  // through, so a nested repository stages where the panel showed it (no root-only restriction).
  // One host call each; the result is the host's own answer.
  orca.panels.handle('files.stage', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    const paths = pathsOf(input)
    requireStage()
    return orca.host.call('git.stage', { workspaceId, repo, paths })
  })

  orca.panels.handle('files.unstage', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    const paths = pathsOf(input)
    requireStage()
    return orca.host.call('git.unstage', { workspaceId, repo, paths })
  })

  orca.panels.handle('files.discard', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    const paths = pathsOf(input)
    requireStage()
    return orca.host.call('git.discard', { workspaceId, repo, paths })
  })

  // Commit write (plan DP-20261208-02 §6.5): the repository key rides straight through, so a nested
  // repository commits where the panel showed it; the result is the host's own {ok, sha} answer.
  orca.panels.handle('commit.create', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    const message = commitMessageOf(input)
    requireCommit()
    return orca.host.call('git.commit', { workspaceId, repo, message })
  })

  // Message generation (host API 1.17, read surface): the host answer ({success, message} /
  // {success:false, error, canceled?}) is projected unchanged, so the panel shows the host reason.
  orca.panels.handle('commit.generateMessage', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    requireCommit()
    return orca.host.call('git.generateCommitMessage', { workspaceId, repo })
  })
}
