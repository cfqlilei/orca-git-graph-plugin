// Host git answers → panel protocol shapes (P4: the six panel handlers are thin projections over
// `host.call('git.*')`). Pure functions: no git, no fs, no host (TC-004).

/** Host ref categories that name a branch (the local-branch list source). */
const BRANCH_CATEGORY = 'branches'

/** Host ref category naming a remote-tracking branch. */
const REMOTE_CATEGORY = 'remote branches'

/** Host status word → the single letter the panel shows (git name-status style). */
const STATUS_LETTER = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  untracked: 'A'
}

/**
 * Epoch milliseconds → a local ISO timestamp with offset (the row datetime column parses this form).
 * @param {number|null} timestamp epoch ms; null keeps the column empty
 * @returns {string}
 */
function isoOf(timestamp) {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
    return ''
  }
  const date = new Date(timestamp)
  const pad = (value) => String(value).padStart(2, '0')
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  )
}

/**
 * Decoration strings the panel's refs cell understands: `HEAD -> branch` plus the bare branch name,
 * `remote/x`, `tag: name` (the pre-P4 worker's format, kept so the cell logic is unchanged).
 * @param {string[]} refs host ref names of one commit
 * @param {string} branch the repository's current branch ('' when detached)
 * @param {string[]} tags tag names of the repository
 * @returns {string[]}
 */
function decorationsOf(refs, branch, tags) {
  const tagSet = new Set(tags)
  const out = []
  if (branch !== '' && refs.includes(branch)) {
    // Both forms: the refs cell dedupes the bare name behind the arrow badge and lists it as extra
    out.push(`HEAD -> ${branch}`, branch)
  }
  for (const ref of refs) {
    if (ref === branch) {
      continue
    }
    out.push(tagSet.has(ref) ? `tag: ${ref}` : ref)
  }
  return out
}

/**
 * repos.scan projection: the host's root-relative rows, with relPath as the repo key.
 * @param {{repos: Array<{relPath: string, name: string, branch: string|null, head: string|null}>, revision: string}} answer
 * @returns {{repos: Array<{key: string, name: string, relPath: string, branch: string|null, head: string|null}>, revision: string}}
 */
export function projectRepos(answer) {
  const repos = answer.repos.map((repo) => ({
    key: repo.relPath,
    name: repo.name,
    relPath: repo.relPath,
    branch: repo.branch,
    head: repo.head
  }))
  return { repos, revision: answer.revision }
}

/** The checked-out branch of one repository ('' when detached), from the repos answer. */
function branchOfRepo(reposAnswer, repo) {
  return reposAnswer.repos.find((row) => row.relPath === repo)?.branch ?? ''
}

/** Tag names of one refs answer. */
function tagsOf(refsAnswer) {
  return refsAnswer.refs.filter((ref) => ref.category === 'tags').map((ref) => ref.name)
}

/**
 * Search matcher over the host history page: fields AND together, case and regex toggles apply.
 * @param {{text: string, caseSensitive?: boolean, fields?: Array<'message'|'author'>, regex?: boolean}} search
 * @returns {(commit: {subject: string, author: string|null, sha: string}) => boolean}
 */
function matcherOf(search) {
  const fields = search.fields && search.fields.length > 0 ? search.fields : ['message']
  /** Compile one field's test; an invalid regex matches nothing instead of throwing. */
  const testFor = (value) => {
    if (search.regex === true) {
      try {
        return new RegExp(search.text, search.caseSensitive === true ? '' : 'i').test(value)
      } catch {
        return false
      }
    }
    return search.caseSensitive === true ? value.includes(search.text) : value.toLowerCase().includes(search.text.toLowerCase())
  }
  return (commit) =>
    fields.every((field) => {
      const value = field === 'author' ? (commit.author ?? '') : commit.subject
      return testFor(value)
    })
}

/**
 * Local search filter over host history commits (the host page carries no search parameter).
 * @param {Array} commits host commits
 * @param {{text: string, caseSensitive?: boolean, fields?: Array<'message'|'author'>, regex?: boolean}|undefined} search
 * @returns {Array} the matching commits, order kept
 */
export function filterCommits(commits, search) {
  if (search === undefined || typeof search.text !== 'string' || search.text === '') {
    return commits
  }
  return commits.filter(matcherOf(search))
}

/**
 * graph.load projection: host history → CommitRow page. Cursor advances by the raw page length,
 * so a locally filtered page never rewinds paging; `hasMore` stays the host's own answer.
 * @param {{commits: Array, hasMore: boolean}} history host git.history answer
 * @param {{refs: {refs: Array}, repos: {repos: Array}, repo: string, cursor: number, search?: object}} context
 * @returns {{commits: Array, nextCursor: number|null, revision: string|null}}
 */
export function projectHistory(history, context) {
  const branch = branchOfRepo(context.repos, context.repo)
  const tags = tagsOf(context.refs)
  const rows = filterCommits(history.commits, context.search).map((commit) => ({
    sha: commit.sha,
    parents: commit.parents,
    refs: decorationsOf(commit.refs, branch, tags),
    message: commit.subject,
    author: commit.author ?? '',
    // Per-commit line statistics from the host page (null for merge/empty commits and old hosts)
    statistics: commit.statistics ?? null,
    date: isoOf(commit.timestamp)
  }))
  return {
    commits: rows,
    nextCursor: history.hasMore ? context.cursor + history.commits.length : null,
    revision: context.repos.repos.find((row) => row.relPath === context.repo)?.head ?? null
  }
}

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

/**
 * wip.status projection: host status entries → one row per path with its staged/unstaged sides,
 * plus the line statistics summed over every entry (staged and unstaged each carry one).
 * @param {{entries: Array, head: string|null, branch: string|null, upstream: {ahead: number, behind: number}|null}} answer
 * @returns {{files: Array<{path: string, staged: string|null, unstaged: string|null, untracked: boolean, conflicted: boolean, stats?: Record<string, {add: number, del: number}>}>, summary: {add: number, mod: number, del: number}, lineStats: {insertions: number, deletions: number}|null}}
 */
export function projectStatus(answer) {
  const byPath = new Map()
  const summary = { add: 0, mod: 0, del: 0 }
  let insertions = 0
  let deletions = 0
  let hasLineStats = false
  for (const entry of answer.entries) {
    let row = byPath.get(entry.path)
    if (!row) {
      // `conflicted` is an additive host field (older hosts omit it, which reads as false); a
      // conflicted row keeps its letters, the panel hides its staging actions instead (REQ-009).
      row = { path: entry.path, staged: null, unstaged: null, untracked: false, conflicted: entry.conflicted === true }
      byPath.set(entry.path, row)
      const letter = STATUS_LETTER[entry.status] ?? 'M'
      if (entry.area === 'untracked') {
        row.untracked = true
      }
      if (letter === 'A') {
        summary.add += 1
      } else if (letter === 'D') {
        summary.del += 1
      } else {
        summary.mod += 1
      }
    } else if (entry.conflicted === true) {
      // Either side of a conflicted path may arrive second; the flag wins once it is true.
      row.conflicted = true
    }
    const knownArea = entry.area === 'staged' || entry.area === 'unstaged' || entry.area === 'untracked'
    if (knownArea && Number.isFinite(entry.added) && Number.isFinite(entry.removed)) {
      row.stats ??= {}
      row.stats[entry.area] = { add: entry.added, del: entry.removed }
      insertions += entry.added
      deletions += entry.removed
      hasLineStats = true
    }
    const letter = STATUS_LETTER[entry.status] ?? 'M'
    if (entry.area === 'staged') {
      row.staged = letter
    } else if (entry.area === 'unstaged') {
      row.unstaged = letter
    }
  }
  return {
    files: [...byPath.values()],
    summary,
    // No entry carried numbers (untracked-only tree): stay null instead of a made-up zero
    lineStats: hasLineStats ? { insertions, deletions } : null
  }
}

/**
 * commit.files projection: host commitFiles entries → panel rows (status letter + line stats).
 * @param {{entries: Array<{path: string, status: string, added: number|null, removed: number|null}>}} answer
 * @returns {{files: Array<{path: string, status: string, add: number|null, del: number|null}>, summary: {add: number, mod: number, del: number}}}
 */
export function projectCommitFiles(answer) {
  const summary = { add: 0, mod: 0, del: 0 }
  const files = answer.entries.map((entry) => {
    const status = STATUS_LETTER[entry.status] ?? 'M'
    if (status === 'A') {
      summary.add += 1
    } else if (status === 'D') {
      summary.del += 1
    } else {
      summary.mod += 1
    }
    return { path: entry.path, status, add: entry.added, del: entry.removed }
  })
  // Stable sort: paths in lexicographic order (deterministic rendering)
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { files, summary }
}
