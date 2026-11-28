// graph.load paging with refs aggregation + branches.list (plan §6.3.3 data command surface, TC-006 / TC-013).
// git log machine-readable format: --pretty=format separates fields with \x1f and ends records with \x1e; -z NUL-separates records and keeps numstat paths raw, unescaped.
import { readdir, readFile, realpath } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { runGit } from './run-git.mjs'
import { commonDirFor } from './repo-scan.mjs'

/** Default commits per page. */
export const PAGE_DEFAULT_LIMIT = 100
/** Serialized byte budget per page (A-02 measured, 56KB; auto-halved when exceeded). */
export const PAGE_MAX_BYTES = 56 * 1024

/**
 * Parse git log -z --numstat output into commit rows.
 * Record shape: `<fields\x1e>\n<stat>\0<stat>\0…\0` (both the -z record terminator and the stat separator are NUL, producing empty chunks in between).
 * @param {string} out raw git log output
 * @returns {Array} CommitRow list (see src/protocol.ts)
 */
function parseLogOutput(out) {
  const commits = []
  let current = null
  for (const chunk of out.split('\0')) {
    if (chunk === '') {
      continue
    }
    if (chunk.includes('\x1e')) {
      // New commit record chunk: fields line + first numstat
      const end = chunk.indexOf('\x1e')
      const fields = chunk.slice(0, end).split('\x1f')
      const [sha, parentsRaw, refsRaw, message, author, email, date] = fields
      // Refs decoration expansion: `HEAD -> main` keeps both the whole form and the branch name (GitLens-style display semantics)
      const refs = []
      for (const ref of refsRaw === '' ? [] : refsRaw.split(', ')) {
        refs.push(ref)
        const headArrow = /^HEAD -> (.+)$/.exec(ref)
        if (headArrow && !refs.includes(headArrow[1])) {
          refs.push(headArrow[1])
        }
      }
      current = {
        sha,
        parents: parentsRaw === '' ? [] : parentsRaw.split(' '),
        refs,
        message,
        author,
        email,
        date,
        files: 0,
        add: 0,
        mod: 0,
        del: 0
      }
      commits.push(current)
      const statText = chunk.slice(end + 1).replace(/^\n/, '')
      if (statText !== '') {
        applyStat(current, statText)
      }
    } else if (current) {
      // Subsequent numstat chunks (or rename old/new path chunks: without \t they attach to the previous path)
      applyStat(current, chunk)
    }
  }
  return commits
}

/**
 * Apply one numstat entry to the commit stats.
 * @param {object} commit commit row
 * @param {string} statText `add\tdel\tpath` text; binary `-` counts as 0; a chunk without \t is a rename path supplement (not counted twice)
 */
function applyStat(commit, statText) {
  const match = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(statText)
  if (!match) {
    // Rename -z old/new path chunks: stats already counted in the first chunk, skip
    return
  }
  const add = match[1] === '-' ? 0 : Number(match[1])
  const del = match[2] === '-' ? 0 : Number(match[2])
  commit.files += 1
  commit.add += add
  commit.del += del
  if (add > 0 && del > 0) {
    commit.mod += 1
  }
}

/**
 * graph.load: load one page of commits.
 * @param {string} cwd repository working directory
 * @param {{refs?: string, cursor?: number, limit?: number, search?: {text: string, caseSensitive?: boolean, fields?: Array<'message'|'author'>}}} opts
 * @returns {Promise<{commits: Array, nextCursor: number|null, revision: string|null}>}
 */
export async function loadGraph(cwd, opts = {}) {
  const cursor = typeof opts.cursor === 'number' && opts.cursor > 0 ? opts.cursor : 0
  const limit = typeof opts.limit === 'number' && opts.limit > 0 ? opts.limit : PAGE_DEFAULT_LIMIT
  const args = ['--date=iso-strict', '-z', '--numstat', '--parents', '--pretty=format:%H%x1f%P%x1f%D%x1f%s%x1f%an%x1f%ae%x1f%aI%x1e']
  // refs scoping: all (default, every ref, GitLens All semantics) / current (HEAD) / a given rev
  if (opts.refs === undefined || opts.refs === 'all') {
    args.push('--all')
  } else if (opts.refs === 'current') {
    args.push('HEAD')
  } else {
    args.push(opts.refs)
  }
  // Search: message → --grep, author → --author (git ANDs both); -i for case-insensitive
  const search = opts.search
  if (search && typeof search.text === 'string' && search.text !== '') {
    const fields = search.fields && search.fields.length > 0 ? search.fields : ['message']
    if (fields.includes('message')) {
      args.push(`--grep=${search.text}`)
    }
    if (fields.includes('author')) {
      args.push(`--author=${search.text}`)
    }
    if (search.caseSensitive !== true) {
      args.push('-i')
    }
  }
  let window = limit
  let commits = []
  // Page budget: over 56KB serialized auto-halves, min 1 row; one extra row is fetched to probe for a next page
  for (;;) {
    const pageArgs = [...args]
    if (cursor > 0) {
      pageArgs.push('--skip', String(cursor))
    }
    pageArgs.push('--max-count', String(window + 1))
    const out = await runGit(cwd, 'log', pageArgs)
    const fetched = dedupeBySha(parseLogOutput(out))
    const full = Math.min(fetched.length, window)
    commits = fetched.slice(0, full)
    if (commits.length <= 1 || Buffer.byteLength(JSON.stringify(commits), 'utf8') <= PAGE_MAX_BYTES) {
      // Full page and the window+1 row probed → a next page exists
      const more = fetched.length > window
      const nextCursor = more ? cursor + commits.length : null
      const revision = commits.length > 0 ? commits[0].sha : await headRevision(cwd)
      return { commits, nextCursor, revision }
    }
    window = Math.floor(window / 2)
  }
}

/** Dedupe by sha (with --all alongside HEAD the same commit can appear twice). */
function dedupeBySha(commits) {
  const seen = new Set()
  return commits.filter((c) => {
    if (seen.has(c.sha)) {
      return false
    }
    seen.add(c.sha)
    return true
  })
}

/** Repository HEAD sha (null on empty repo or detached failure). */
async function headRevision(cwd) {
  try {
    const out = await runGit(cwd, 'rev-parse', ['HEAD'])
    const sha = out.trim()
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null
  } catch {
    return null
  }
}

/**
 * Branch → worktree-root mapping, fs read-only (REQ-009; the run-git allowlist stays untouched —
 * the `worktree` subcommand is write-capable at the subcommand level, F-07/E-102).
 * Reads the main gitdir HEAD plus every <commonDir>/worktrees/<name>/HEAD; a `ref: refs/heads/X`
 * line maps X to that worktree's root path (linked roots come from the per-worktree gitdir file).
 * Missing files, detached HEADs and unreadable entries produce no mapping: worktree data is
 * display-only, so anomalies degrade to null instead of aborting branches.list (§6.3.2).
 * @param {string|null} gitDir real gitdir of the repository (gitDirFor result); null skips the mapping
 * @returns {Promise<Map<string, string>>} branch name → worktree root path
 */
export async function mapWorktrees(gitDir) {
  const map = new Map()
  if (!gitDir) {
    return map
  }
  const commonDir = await commonDirFor(gitDir)
  /** Parse HEAD text into a branch name (null when detached or malformed). */
  const branchOf = (text) => {
    const match = /^ref: refs\/heads\/(.+)$/m.exec(text.trim())
    return match ? match[1].trim() : null
  }
  /** Canonicalize a worktree root (git writes real paths into gitdir files; caller paths may be literals). */
  const realOrNull = (path) => realpath(path).catch(() => null)
  // Main worktree: HEAD lives at <commonDir>/HEAD; the root is the .git parent (a bare repo has no worktree)
  const mainHead = await readFile(join(commonDir, 'HEAD'), 'utf8').then(branchOf).catch(() => null)
  if (mainHead !== null && basename(commonDir) === '.git') {
    const mainRoot = await realOrNull(dirname(commonDir))
    if (mainRoot !== null) {
      map.set(mainHead, mainRoot)
    }
  }
  // Linked worktrees: <commonDir>/worktrees/<name>/HEAD + gitdir pointer file
  let entries = []
  try {
    entries = await readdir(join(commonDir, 'worktrees'), { withFileTypes: true })
  } catch {
    return map
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue
    }
    const admin = join(commonDir, 'worktrees', entry.name)
    const head = await readFile(join(admin, 'HEAD'), 'utf8').then(branchOf).catch(() => null)
    if (head === null) {
      continue
    }
    // The gitdir file holds '<worktree-root>/.git'; the root is its parent directory (real path)
    const root = await readFile(join(admin, 'gitdir'), 'utf8')
      .then((text) => realOrNull(dirname(text.trim())))
      .catch(() => null)
    if (root !== null) {
      map.set(head, root)
    }
  }
  return map
}

/**
 * branches.list: branch and tag list (incl. ahead/behind and the branch→worktree mapping).
 * @param {string} cwd repository working directory
 * @param {string|null} [gitDir] real gitdir (gitDirFor result); null keeps every worktree field null
 * @returns {Promise<{branches: Array<{name: string, sha: string, isHead: boolean, ahead: number|null, behind: number|null, worktree: string|null}>, tags: Array<{name: string, sha: string}>}>}
 */
export async function listBranches(cwd, gitDir = null) {
  const out = await runGit(cwd, 'for-each-ref', [
    '--format=%(refname:short)%09%(objectname)%09%(HEAD)%09%(upstream:short)%09%(refname)',
    'refs/heads',
    'refs/tags'
  ])
  const branches = []
  const tags = []
  const worktrees = await mapWorktrees(gitDir)
  for (const line of out.split('\n')) {
    if (line.trim() === '') {
      continue
    }
    const [name, sha, headMark, upstream, fullRef] = line.split('\t')
    if (fullRef === undefined) {
      continue
    }
    if (fullRef.startsWith('refs/tags/')) {
      tags.push({ name, sha })
      continue
    }
    let ahead = null
    let behind = null
    if (upstream !== '') {
      // Has an upstream: rev-list left-right counts give ahead/behind (non-zero exit means the upstream is gone; null without aborting)
      try {
        const counts = await runGit(cwd, 'rev-list', ['--left-right', '--count', `${upstream}...${name}`])
        const [behindRaw, aheadRaw] = counts.trim().split(/\s+/)
        ahead = Number(aheadRaw)
        behind = Number(behindRaw)
      } catch {
        ahead = null
        behind = null
      }
    }
    branches.push({ name, sha, isHead: headMark === '*', ahead, behind, worktree: worktrees.get(name) ?? null })
  }
  return { branches, tags }
}
