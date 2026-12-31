// Worker entry: orca.panels.handle registers every data handler, and each one is a thin projection
// over the host's git methods plus the editor diff action (host API minor 15, plan DP-20261201-11
// §6.3.3), the footer metadata reads (plan DP-20261201-01 §6.3.3), the path-level staging write
// surface (host API minor 16, plan DP-20261208-01 §6.5) and the commit surface (host API minor 17,
// plan DP-20261208-02 §6.5). Command surface: ping / repos.scan / branches.list / graph.load /
// commit.files / file.openDiff / wip.status / workspace.location / repo.remote / repo.fetch /
// repo.pull / branch.create / branch.switch / files.stage / files.unstage / files.discard /
// commit.create / commit.generateMessage.
// The worker runs no git and watches no files: repositories, history, refs, status and remotes come
// from `host.call('git.*', { workspaceId, repo })`, the pull/branch write actions from
// `host.call('git.*', { workspaceId })` on the workspace root repository, the file staging actions
// from `host.call('git.stage'|'git.unstage'|'git.discard', { workspaceId, repo, paths })` and the
// commit actions from `host.call('git.commit'|'git.generateCommitMessage', { workspaceId, repo })`
// on the addressed repository, the focused workspace path from `workspace.readContext` with
// `includePath` (host API 1.18).
import { botPreview } from './bot-preview.mjs'
import { projectCommitFiles, projectHistory, projectRepos, projectStatus } from './host-project.mjs'

/** Commits requested per graph.load page when the panel names no limit. */
const PAGE_DEFAULT_LIMIT = 50

/** The host issues Bot target IDs and checks permissions on every request. */
const BOT_PREFIX = 'bot-git:'

/** The one host git method the capability probe tests for (P5/TC-007). */
export const GIT_CAPABILITY_METHOD = 'git.history'

/** The host method that opens a file diff in an editor tab (DP-20261130-04 REQ-004). */
export const OPEN_DIFF_CAPABILITY_METHOD = 'editor.openDiff'

export const REQUIRED_HOST_API_MINOR = 19

/** Host API minor that adds `includePath` to `workspace.readContext`. */
export const WORKSPACE_PATH_API_MINOR = 18

export const WRITE_CAPABILITY_METHOD = 'git.fetch'
const FETCH_REPOSITORY_METHOD = 'git.fetchRepository'

/** The host staging method the file actions need (host API 1.16, DP-20261208-01). */
export const STAGE_CAPABILITY_METHOD = 'git.stage'

/** The host commit method the commit box needs (host API 1.17, DP-20261208-02). */
export const COMMIT_CAPABILITY_METHOD = 'git.commit'

/** Paths one file action may carry (the host API caps the array at the same length). */
const MAX_FILE_PATHS = 2000

/** Longest commit message the host API accepts (trimmed, in characters). */
const MAX_COMMIT_MESSAGE_LENGTH = 4096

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
  orca.panels.handle('ping', async (input) => ({
    ok:
      orca.host.has(GIT_CAPABILITY_METHOD) &&
      orca.host.has('git.repoPage') &&
      orca.host.has('git.branchPage') &&
      orca.host.has('git.graphContext') &&
      orca.host.has(input?.workspaceId?.startsWith(BOT_PREFIX) ? 'git.diff' : OPEN_DIFF_CAPABILITY_METHOD) &&
      orca.api.minor >= REQUIRED_HOST_API_MINOR,
    // The write surface arrived after the reads: a host can offer the panel without it.
    write: orca.host.has(WRITE_CAPABILITY_METHOD),
    fetchRepository: orca.host.has(FETCH_REPOSITORY_METHOD),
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

  function pageParams(input) {
    return {
      workspaceId: workspaceOf(input),
      offset: input.offset,
      limit: input.limit,
      query: input.query,
      ...(input.selected !== undefined ? { selected: input.selected } : {}),
      ...(input.revision !== undefined ? { revision: input.revision } : {})
    }
  }

  orca.panels.handle('repos.scan', async (input) => {
    const { items, offset, total, revision } = await orca.host.call('git.repoPage', {
      ...pageParams(input),
      ...(input.locale === 'zh' ? { locale: 'zh' } : {})
    })
    return { ...projectRepos({ repos: items, revision }), offset, total }
  })

  orca.panels.handle('branches.list', async (input) => {
    const { items, offset, total, revision } = await orca.host.call('git.branchPage', {
      ...pageParams(input), repo: repoOf(input)
    })
    return { branches: items, offset, total, revision }
  })

  // Commit graph paged load: one host history page, then the worker's own search filter and cursor.
  orca.panels.handle('graph.load', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    const cursor = typeof input.cursor === 'number' && input.cursor > 0 ? input.cursor : 0
    const limit = typeof input.limit === 'number' && input.limit > 0 ? input.limit : PAGE_DEFAULT_LIMIT
    const history = await orca.host.call('git.history', {
      workspaceId,
      repo,
      limit,
      refs: 'all',
      // Statistics cost one diff per commit, so only a panel that shows the changes column asks
      // for them (DP-20261130-03 REQ-005); any other value counts as not asked.
      ...(input.includeStatistics === true ? { includeStatistics: true } : {}),
      ...(cursor > 0 ? { skip: cursor } : {})
    })
    const context = await orca.host.call('git.graphContext', {
      workspaceId, repo, shas: history.commits.map(commit => commit.sha), reuseSnapshot: cursor > 0,
      ...(input.branch !== undefined ? { branch: input.branch } : {})
    })
    return projectHistory(history, { ...context, cursor, search: input.search })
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

  // Use relative paths in root and nested repositories. Only working tree diffs allow selecting the staged side.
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
    const params = {
      workspaceId,
      repo,
      path,
      target: sha,
      ...(sha === 'WIP' ? { staged: input.staged === true } : {})
    }
    if (!workspaceId.startsWith(BOT_PREFIX)) return orca.host.call('editor.openDiff', params)

    // Validate scope and read both sides on the host without opening an editor or moving focus.
    const diff = await orca.host.call('git.diff', params)
    if (params.staged === false && input.hasStaged && diff.kind === 'text') {
      // The host compares against HEAD. Mixed changes need the index as the base.
      const index = await orca.host.call('git.diff', { ...params, staged: true })
      if (index.kind === 'binary') return { kind: 'binary' }
      return botPreview({ ...diff, originalContent: index.modifiedContent })
    }
    return botPreview(diff)
  })

  // Working-tree status: rows carry the staged/unstaged sides, the summary the file counts.
  orca.panels.handle('wip.status', async (input) => {
    return projectStatus(await orca.host.call('git.status', { workspaceId: workspaceOf(input), repo: repoOf(input) }))
  })

  // Page the directory to keep large projects within the panel message limit.
  orca.panels.handle('workspace.targets', async ({ focus, offset }) => {
    if (!orca.host.has('workspace.botTargets')) return { botId: null }
    return orca.host.call('workspace.botTargets', { focus, offset })
  })

  // Focused workspace path for the footer. The host resolves the focus itself (local, SSH, paired
  // server or folder) and returns its path on the owner host when the worker asks with
  // `includePath` (host API 1.18); a host without it cannot answer a path, so the call is refused
  // instead of guessing through another list.
  orca.panels.handle('workspace.location', async (input) => {
    if (input.focus) {
      const { path } = await orca.host.call('workspace.botTargets', {
        focus: input.focus, offset: 0, selected: workspaceOf(input)
      })
      return { path }
    }
    if (orca.api.minor < WORKSPACE_PATH_API_MINOR) {
      throw new Error('host does not support workspace path (host API < 18)')
    }
    const context = await orca.host.call('workspace.readContext', { includePath: true })
    if (!context || typeof context.path !== 'string' || context.path === '') {
      throw new Error('no focused workspace path')
    }
    return { path: context.path }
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

  orca.panels.handle('repo.fetch', async (input) => {
    const workspaceId = workspaceOf(input)
    const repo = repoOf(input)
    requireWrite()
    if (repo === '') return orca.host.call(WRITE_CAPABILITY_METHOD, { workspaceId })
    if (!orca.host.has(FETCH_REPOSITORY_METHOD)) {
      throw new Error('This Orca build only supports fetching the root repository')
    }
    return orca.host.call(FETCH_REPOSITORY_METHOD, { workspaceId, repo })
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
