// Test-only stand-ins for the host git methods and workspace context (host API minor 19), shared
// by the worker tests (canned answers) and the panel suites (answers computed from a real temp git
// repo). Production code never imports this file: it exists so no test needs the worker to run git
// itself.
import { readdir, rm, stat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { repoOptionLabel } from '../src/i18n.mjs'
import { git } from './helpers.mjs'

/**
 * A fake host recording every call: `answers` map method → value or (params) => value|Promise; an
 * Error instance rejects the call.
 */
export function createCannedGitHost(answers = {}) {
  const calls = []
  const host = {
    async call(method, params) {
      calls.push({ method, params })
      if (!(method in answers)) {
        throw new Error(`no canned answer for ${method}`)
      }
      const answer = answers[method]
      const value = typeof answer === 'function' ? await answer(params) : answer
      if (value instanceof Error) {
        throw value
      }
      return value
    },
    has(method) {
      return typeof answers[method] !== 'undefined'
    }
  }
  return { host, calls }
}

/** Split NUL-separated git -z output into non-empty chunks. */
function chunksOf(out) {
  return out.split('\0').filter((chunk) => chunk !== '')
}

/**
 * Line statistics of one commit, as the host's `--shortstat` answers them: `{files, insertions,
 * deletions}`, or null when git prints no shortstat (merge commits and empty commits do not).
 * @param {string} repoPath repository root
 * @param {string} sha commit sha
 */
async function statisticsOf(repoPath, sha) {
  const out = await git(repoPath, 'diff-tree', '--no-commit-id', '--root', '-r', '--shortstat', sha)
  const match = /(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/.exec(out)
  if (match === null) {
    return null
  }
  return {
    files: Number(match[1]),
    insertions: match[2] === undefined ? 0 : Number(match[2]),
    deletions: match[3] === undefined ? 0 : Number(match[3])
  }
}

/** Commits the repository log of one ref scope yields, as host git.history commits. */
async function historyOf(repoPath, params) {
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 500)
  const refs = params.refs
  const scopeArgs = refs === undefined || refs === 'all' ? ['--all'] : Array.isArray(refs) ? [...refs] : ['HEAD']
  const out = await git(
    repoPath,
    'log',
    '--topo-order',
    '--date=iso-strict',
    '--pretty=format:%H%x1f%P%x1f%s%x1f%an%x1f%at%x1f%D%x1e',
    `--max-count=${limit + 1}`,
    ...(params.skip ? [`--skip=${params.skip}`] : []),
    ...scopeArgs
  )
  const commits = out
    .split('\x1e')
    .map((record) => record.replace(/^\n/, ''))
    .filter((record) => record.trim() !== '')
    .map((record) => {
      const [sha, parents, subject, author, seconds, decorations] = record.split('\x1f')
      const refs = decorations
        .split(', ')
        .map((ref) => ref.replace(/^HEAD -> /, '').replace(/^tag: /, ''))
        .filter((ref) => ref !== '' && ref !== 'HEAD')
      return {
        sha,
        parents: parents === '' ? [] : parents.split(' '),
        author: author === '' ? null : author,
        timestamp: Number(seconds) * 1000,
        subject,
        refs
      }
    })
  const page = commits.slice(0, limit)
  if (params.includeStatistics === true) {
    // The host only computes --shortstat when the caller asks for it (plan §6.3.3)
    await Promise.all(
      page.map(async (commit) => {
        commit.statistics = await statisticsOf(repoPath, commit.sha)
      })
    )
  }
  return { commits: page, hasMore: commits.length > limit }
}

/**
 * Branch/tag/remote-tracking refs of one repository, as host git.refs answers them: `worktree`
 * says whether some worktree checks the ref out; the host never sends the checkout's path.
 * @param {string} repoPath repository root
 */
async function refsOf(repoPath) {
  const out = await git(
    repoPath,
    'for-each-ref',
    '--format=%(refname)%09%(refname:short)%09%(objectname)%09%(worktreepath)',
    'refs/heads',
    'refs/remotes',
    'refs/tags'
  )
  const refs = []
  for (const line of out.split('\n')) {
    if (line.trim() === '') {
      continue
    }
    const [id, name, revision, worktreePath] = line.split('\t')
    const category = id.startsWith('refs/tags/') ? 'tags' : id.startsWith('refs/remotes/') ? 'remote branches' : 'branches'
    refs.push({
      id,
      name,
      revision,
      category,
      worktree: worktreePath !== ''
    })
  }
  return { refs }
}

function parseNumstat(numstat) {
  const stats = new Map()
  const numstatChunks = chunksOf(numstat)
  for (let i = 0; i < numstatChunks.length; i += 1) {
    const match = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(numstatChunks[i])
    if (!match) {
      continue
    }
    const key = match[3] === '' ? numstatChunks[i + 2] : match[3]
    if (key === undefined) {
      continue
    }
    stats.set(key, {
      added: match[1] === '-' ? null : Number(match[1]),
      removed: match[2] === '-' ? null : Number(match[2])
    })
  }
  return stats
}

/** porcelain v2 status → host git.status entries (one entry per staging area). */
async function statusOf(repoPath) {
  const out = await git(repoPath, 'status', '--porcelain=v2', '-z', '--branch')
  const entries = []
  let head = null
  let branch = null
  let upstream = null
  const chunks = chunksOf(out)
  for (let i = 0; i < chunks.length; i += 1) {
    const line = chunks[i]
    if (line.startsWith('# branch.oid ')) {
      const oid = line.slice('# branch.oid '.length)
      head = oid === '(initial)' ? null : oid
      continue
    }
    if (line.startsWith('# branch.head ')) {
      const name = line.slice('# branch.head '.length)
      branch = name === '(detached)' ? null : name
      continue
    }
    if (line.startsWith('# branch.upstream ')) {
      upstream = { hasUpstream: true, upstreamName: line.slice('# branch.upstream '.length), ahead: 0, behind: 0 }
      continue
    }
    if (line.startsWith('# branch.ab ')) {
      const match = /^# branch\.ab \+(\d+) -(\d+)$/.exec(line)
      if (match && upstream) {
        upstream.ahead = Number(match[1])
        upstream.behind = Number(match[2])
      }
      continue
    }
    if (line.startsWith('#')) {
      continue
    }
    if (line.startsWith('? ')) {
      entries.push({ path: line.slice(2), status: 'untracked', area: 'untracked', oldPath: null, added: null, removed: null })
      continue
    }
    const match = /^([12u]) (..) (.*)$/.exec(line)
    if (!match) {
      continue
    }
    const [, kind, xy, rest] = match
    // Field counts before the path: kind 1 → 6, kind 2 → 7 (Xscore), u → 8 (three stages + hashes)
    const pathFieldOffset = kind === 'u' ? 8 : kind === '2' ? 7 : 6
    const path = rest.split(' ').slice(pathFieldOffset).join(' ')
    if (kind === '2') {
      i += 1
    }
    const code = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', T: 'modified', U: 'modified' }
    // Unmerged entries (a merge conflict) carry both sides; the host flags them as conflicted so
    // the panel can hide the staging actions (DP-20261208-01 REQ-009).
    const conflicted = kind === 'u'
    if (xy[0] !== '.') {
      entries.push({ path, status: code[xy[0]] ?? 'modified', area: 'staged', oldPath: null, added: null, removed: null, conflicted })
    }
    if (xy[1] !== '.') {
      entries.push({ path, status: code[xy[1]] ?? 'modified', area: 'unstaged', oldPath: null, added: null, removed: null, conflicted })
    }
  }
  for (const area of ['staged', 'unstaged']) {
    const rows = entries.filter(entry => entry.area === area && !entry.conflicted)
    if (!rows.length) continue
    const stats = parseNumstat(await git(repoPath, 'diff', '-z', '--numstat', ...(area === 'staged' ? ['--cached'] : [])))
    for (const row of rows) Object.assign(row, stats.get(row.path))
  }
  return { entries, head, branch, upstream }
}

/** Files one commit (or the working tree for 'WIP') changed, as host git.commitFiles entries. */
async function commitFilesOf(repoPath, sha) {
  const revArgs = sha === 'WIP' ? ['HEAD'] : ['--root', '-m', '--first-parent', '-M', sha]
  const cmd = sha === 'WIP' ? 'diff' : 'diff-tree'
  const [numstat, status] = await Promise.all([
    git(repoPath, cmd, '-r', '-z', '--numstat', ...revArgs),
    git(repoPath, cmd, '-r', '-z', '--name-status', ...revArgs)
  ])
  const stats = parseNumstat(numstat)
  const statuses = new Map()
  const statusChunks = chunksOf(status)
  for (let i = 0; i < statusChunks.length; i += 1) {
    const chunk = statusChunks[i]
    if (!/^[ADTMRC][0-9]*$/.test(chunk)) {
      continue
    }
    if (/^[RC]/.test(chunk)) {
      statuses.set(statusChunks[i + 2], chunk)
      i += 2
      continue
    }
    statuses.set(statusChunks[i + 1], chunk)
    i += 1
  }
  const code = { A: 'added', M: 'modified', D: 'deleted', T: 'modified', R: 'renamed', C: 'copied' }
  const entries = [...new Set([...stats.keys(), ...statuses.keys()])].sort().map((path) => {
    const stat = stats.get(path) ?? { added: null, removed: null }
    return {
      path,
      status: code[(statuses.get(path) ?? 'M').slice(0, 1)] ?? 'modified',
      oldPath: null,
      added: stat.added,
      removed: stat.removed
    }
  })
  return { entries }
}

/** True for file content Git would call binary (a NUL byte in the first 8000 bytes). */
function isBinary(content) {
  return content.slice(0, 8000).includes('\u0000')
}

/** Stage one path set in a real repository index (host git.stage semantics). */
async function stageFilesOf(repoPath, paths) {
  await git(repoPath, 'add', '--', ...paths)
  return { ok: true }
}

/** Commit the staged index with one message (host git.commit semantics) and report the new HEAD. */
async function commitOf(repoPath, message) {
  await git(repoPath, 'commit', '-m', message)
  const sha = (await git(repoPath, 'rev-parse', 'HEAD')).trim()
  return { ok: true, sha }
}

/**
 * Switch one local branch (host git.switchBranch semantics): refuse while a merge is in progress,
 * then check out the branch in the real repository (DP-20261221-03 test support).
 */
async function switchBranchOf(repoPath, name) {
  const mergeHead = await stat(join(repoPath, '.git', 'MERGE_HEAD')).catch(() => null)
  if (mergeHead !== null) {
    throw new Error('Finish or abort the merge in progress before switching branches.')
  }
  await git(repoPath, 'checkout', name)
  return { ok: true, branch: name }
}

/** Unstage one path set back to HEAD (host git.unstage semantics). */
async function unstageFilesOf(repoPath, paths) {
  await git(repoPath, 'reset', '--', ...paths)
  return { ok: true }
}

/**
 * Discard one path set (host git.discard semantics): a tracked file goes back to its index
 * content, an untracked file is deleted.
 */
async function discardFilesOf(repoPath, paths) {
  for (const path of paths) {
    const tracked = (await git(repoPath, 'ls-files', '--', path)).trim() !== ''
    if (tracked) {
      await git(repoPath, 'restore', '--worktree', '--', path)
    } else {
      await rm(join(repoPath, path), { force: true })
    }
  }
  return { ok: true }
}

/** One file's two sides, as host git.diff answers them (text or binary). */
async function diffOf(repoPath, params) {
  const path = String(params.path)
  let original = ''
  if (params.target === 'WIP') {
    original = await git(repoPath, 'show', `HEAD:${path}`).catch(() => '')
  } else {
    original = await git(repoPath, 'show', `${params.target}^:${path}`).catch(() => '')
  }
  let modified = ''
  if (params.target === 'WIP') {
    modified = await readFile(join(repoPath, path), 'utf8').catch(() => '')
  } else {
    modified = await git(repoPath, 'show', `${params.target}:${path}`).catch(() => '')
  }
  if (isBinary(original) || isBinary(modified)) {
    return { kind: 'binary', originalContent: '', modifiedContent: '', path }
  }
  return { kind: 'text', originalContent: original, modifiedContent: modified, path }
}

/** Repositories inside `root` (depth ≤ 3, skipping dot dirs and node_modules), as git.workspaceRepos reports them. */
async function workspaceReposOf(root) {
  const repos = []
  const IGNORE = new Set(['node_modules', '.git', '.tmp'])
  /** Walk one level set, one repository each. */
  async function visit(dir, rel, depth) {
    const marker = await stat(join(dir, '.git')).catch(() => null)
    if (marker !== null) {
      const branch = await git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => '')
      const head = await git(dir, 'rev-parse', 'HEAD').catch(() => '')
      repos.push({
        relPath: rel,
        name: rel === '' ? dir.split('/').pop() : rel.split('/').pop(),
        branch: branch.trim() === 'HEAD' ? null : branch.trim() || null,
        head: /^[0-9a-f]{40}$/.test(head.trim()) ? head.trim() : null
      })
    }
    if (depth >= 3) {
      return
    }
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || IGNORE.has(entry.name)) {
        continue
      }
      await visit(join(dir, entry.name), rel === '' ? entry.name : `${rel}/${entry.name}`, depth + 1)
    }
  }
  await visit(root, '', 0)
  return { repos, revision: repos.map((repo) => repo.head ?? '-').join(',') }
}

/**
 * A host whose git.* methods answer from one real repository fixture rooted at `root`.
 * Every method records its call in `calls`.
 */
export function createGitBackedHost(root) {
  const calls = []
  function pageOf(rows, params, key) {
    const query = params.query.trim().toLowerCase()
    const matches = rows.filter(item => {
      const label = 'relPath' in item
        ? repoOptionLabel(params.locale, item.name, item.relPath || (params.locale === 'zh' ? '工作树根' : 'workspace root'))
        : item.name + (item.isHead ? ' · HEAD' : '')
      return key(item).toLowerCase().includes(query) || label.toLowerCase().includes(query)
    })
    const position = matches.findIndex(item => key(item) === params.selected)
    const offset = position < 0 ? params.offset : Math.max(0, position - Math.floor(params.limit / 3))
    return { items: matches.slice(offset, offset + params.limit), total: matches.length, offset, revision: 'r' }
  }

  async function contextOf(params) {
    const path = join(root, params.repo)
    const [refs, status] = await Promise.all([refsOf(path), statusOf(path)])
    return { head: status.head, branch: status.branch ?? '', ...projectRefs(refs, status.branch, status.upstream) }
  }

  const answers = {
    'workspace.readContext': (params) => ({
      workspaceId: 'ws-visual',
      branch: 'main',
      displayName: 'fixture',
      terminals: [],
      ...(params?.includePath === true ? { path: root } : {})
    }),
    'git.remotes': () => ({ remotes: [{ name: 'origin', url: 'git@example.com:acme/fixture.git' }] }),
    'git.repoPage': async params => pageOf((await workspaceReposOf(root)).repos, params, item => item.relPath),
    'git.branchPage': async params => pageOf((await contextOf(params)).branches, params, item => item.name),
    'git.graphContext': async params => {
      const context = await contextOf(params)
      return {
        ...context,
        tags: context.tags.filter(tag => params.shas.includes(tag.sha)).map(tag => tag.name),
        branches: context.branches.filter(item => item.isHead || item.name === params.branch || params.shas.includes(item.sha))
      }
    },
    'git.history': (params) => historyOf(join(root, params.repo ?? ''), params),
    'git.status': (params) => statusOf(join(root, params.repo ?? '')),
    'git.commitFiles': (params) => commitFilesOf(join(root, params.repo ?? ''), params.sha),
    'git.diff': (params) => diffOf(join(root, params.repo ?? ''), params),
    // The visual smoke asserts the write row-menu entries: the fixture advertises the one host
    // write method the worker probes. The local name rules keep invalid dialog submissions off
    // the host, so this canned answer only backs the capability probe.
    'git.fetch': () => ({ ok: true }),
    // The staging surface (host API 1.16): every path arrives repository-relative and is applied by
    // real git, so the worker tests see status move between the two areas (DP-20261208-01 P3).
    'git.stage': (params) => stageFilesOf(join(root, params.repo ?? ''), params.paths),
    'git.unstage': (params) => unstageFilesOf(join(root, params.repo ?? ''), params.paths),
    'git.discard': (params) => discardFilesOf(join(root, params.repo ?? ''), params.paths),
    // The commit surface (host API 1.17, DP-20261208-02): a real commit in the addressed repository
    // and the fixed generation answer the commit box reads.
    'git.commit': (params) => commitOf(join(root, params.repo ?? ''), params.message),
    'git.generateCommitMessage': () => ({ success: true, message: 'fixture message' }),
    // The branch-switch write (DP-20261221-03): a real checkout with the host's merge guard.
    'git.switchBranch': (params) => switchBranchOf(root, params.name),
    // The worker's `file.openDiff` forwards here; the panel suite never opens a real editor tab.
    'editor.openDiff': () => ({ opened: true })
  }
  return {
    calls,
    host: {
      async call(method, params) {
        calls.push({ method, params })
        const answer = answers[method]
        if (!answer) {
          throw new Error(`no answer for ${method}`)
        }
        return answer(params ?? {})
      },
      has(method) {
        return method in answers
      }
    }
  }
}

/** Host ref categories that name a branch (the local-branch list source). */
const BRANCH_CATEGORY = 'branches'

/** Host ref category naming a remote-tracking branch. */
const REMOTE_CATEGORY = 'remote branches'

/**
 * Whether one remote-tracking ref marks this branch tip as pushed: the ref name is
 * `<single-segment remote>/<branch>` and it points at the same commit. A remote name carrying '/'
 * (e.g. `team/origin/main`) does not match, so an ambiguous match never claims a push.
 * @param {{name: string, revision: string|null}} remoteRef host remote-tracking ref
 * @param {{name: string, revision: string|null}} branchRef local branch ref
 * @returns {boolean}
 */
function isPushedToRemote(remoteRef, branchRef) {
  const suffix = `/${branchRef.name}`
  if (!remoteRef.name.endsWith(suffix)) {
    return false
  }
  const prefix = remoteRef.name.slice(0, -suffix.length)
  return prefix !== '' && !prefix.includes('/') && remoteRef.revision === branchRef.revision
}

/**
 * branches.list projection: host refs → BranchInfo/TagInfo. A branch carries the fields the refs
 * badge consumes: its name, tip sha, checked-out flag, whether a same-named remote-tracking ref
 * carries the same tip (the pushed icon) and whether a worktree checks it out (the folder icon).
 * The host reports a flag, never the checkout's path, so the panel cannot learn where it lives.
 * @param {{refs: Array}} refsAnswer host git.refs answer
 * @param {string} branch the checked-out branch ('' when detached)
 * @param {{hasUpstream: boolean, upstreamName: string|null}|null} upstream
 * @returns {{branches: Array, tags: Array, upstreamSha: string|null}}
 */
export function projectRefs(refsAnswer, branch, upstream) {
  const branches = []
  const tags = []
  const remoteRefs = refsAnswer.refs.filter((ref) => ref.category === REMOTE_CATEGORY)
  for (const ref of refsAnswer.refs) {
    if (ref.category === 'tags') {
      tags.push({ name: ref.name, sha: ref.revision })
      continue
    }
    if (ref.category !== BRANCH_CATEGORY) {
      continue
    }
    branches.push({
      name: ref.name,
      sha: ref.revision,
      isHead: ref.name === branch,
      pushed: remoteRefs.some((remote) => isPushedToRemote(remote, ref)),
      worktree: ref.worktree === true
    })
  }
  const upstreamSha = branch && upstream?.hasUpstream && upstream.upstreamName
    ? remoteRefs.find(ref => ref.name === upstream.upstreamName)?.revision ?? null
    : null
  return { branches, tags, upstreamSha }
}
