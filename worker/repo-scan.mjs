// Repository scan (plan §6.3.3 "worker repository scan command repos.scan", TC-005).
// Pure filesystem discovery: BFS depth ≤3 (root is level 0, so the root and level 1-3 directories all get repo detection, level 4 is not entered),
// recognizing .git directories / gitfile pointers (worktree pointers and submodules share the shape),
// with no git subprocess: branch and HEAD are read straight from gitdir files; ahead/behind/uncommitted counts
// are the job of the branches.list and wip.status data commands, keeping the scan subprocess-free and millisecond-fast.
import { readdir, readFile, stat, realpath } from 'node:fs/promises'
import { join, relative, resolve, sep, dirname } from 'node:path'

/** Max depth for repo detection: repos inside level-3 subdirectories are still found, level 4 is not entered. */
const MAX_DEPTH = 3
/** Ignore list: these directory names are neither entered nor recursed into. */
const IGNORED_NAMES = new Set(['node_modules', '.tmp'])

/**
 * Whether a directory name is ignored (hidden dirs are ignored; the .git name itself is used for repo detection and is not in that set).
 * @param {string} name directory name
 */
function isIgnoredDir(name) {
  return IGNORED_NAMES.has(name) || (name.startsWith('.') && name !== '.git')
}

/**
 * Read the gitfile content and resolve the gitdir target path.
 * @param {string} gitfilePath .git file path
 * @returns {Promise<string|null>} gitdir path; null when the content is not a valid gitfile
 */
async function readGitfileTarget(gitfilePath) {
  let text
  try {
    text = await readFile(gitfilePath, 'utf8')
  } catch {
    return null
  }
  const match = /^gitdir:\s*(.+)$/m.exec(text.trim())
  return match ? match[1].trim() : null
}

/**
 * Read a worktree gitdir's commondir (the main gitdir sharing objects/refs).
 * Shared refs of a linked worktree such as refs/heads live in the commondir; per-worktree refs like HEAD live in this gitdir.
 * @param {string} gitDir gitdir path
 * @returns {Promise<string|null>} commondir path; null when not a worktree (no commondir file)
 */
async function readCommonDir(gitDir) {
  let text
  try {
    text = (await readFile(join(gitDir, 'commondir'), 'utf8')).trim()
  } catch {
    return null
  }
  return resolve(gitDir, text)
}

/**
 * Read the repository branch and HEAD commit (pure file reads; both standard stores, loose refs and packed-refs, are supported).
 * @param {string} gitDir gitdir path (in the gitfile case, the resolved real gitdir)
 * @returns {Promise<{branch: string|null, head: string|null}>}
 */
async function readBranchAndHead(gitDir) {
  let headText
  try {
    headText = (await readFile(join(gitDir, 'HEAD'), 'utf8')).trim()
  } catch {
    return { branch: null, head: null }
  }
  // Detached HEAD: HEAD is a bare 40-hex sha
  if (!headText.startsWith('ref:')) {
    return { branch: null, head: /^[0-9a-f]{40}$/.test(headText) ? headText : null }
  }
  const ref = headText.slice(4).trim()
  const branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref
  // Ref lookup directories: this gitdir first, then the commondir in the worktree case (where shared refs live)
  const commonDir = await readCommonDir(gitDir)
  const refDirs = commonDir ? [gitDir, commonDir] : [gitDir]
  for (const dir of refDirs) {
    try {
      const sha = (await readFile(join(dir, ref), 'utf8')).trim()
      if (/^[0-9a-f]{40}$/.test(sha)) {
        return { branch, head: sha }
      }
    } catch {
      // Loose ref not in this directory, continue
    }
    try {
      const packed = await readFile(join(dir, 'packed-refs'), 'utf8')
      for (const line of packed.split('\n')) {
        const match = /^([0-9a-f]{40}) (.+)$/.exec(line.trim())
        if (match && match[2] === ref) {
          return { branch, head: match[1] }
        }
      }
    } catch {
      // packed-refs missing: unborn branch (no commit yet)
    }
  }
  return { branch, head: null }
}

/**
 * Resolve the gitdir's commondir with a plain-repo fallback (shared implementation for the
 * watcher and the branch→worktree mapping; a linked worktree's shared refs live in the commondir).
 * @param {string} gitDir gitdir path
 * @returns {Promise<string>} commondir path; the gitdir itself when no commondir file exists
 */
export async function commonDirFor(gitDir) {
  return (await readCommonDir(gitDir)) ?? gitDir
}

/**
 * Whether a gitdir belongs to a submodule (under some parent repo's .git/modules/).
 * A linked worktree lives under .git/worktrees/ and is not a submodule.
 * @param {string} gitDir resolved real gitdir path
 */
function isSubmoduleGitdir(gitDir) {
  const parts = gitDir.split(sep)
  const modulesIdx = parts.lastIndexOf('modules')
  return modulesIdx > 0 && parts[modulesIdx - 1] === '.git'
}

/**
 * Detect whether a single directory is a repository; return its row if so, else null; gitfile anomalies go to errors.
 * @param {string} dirPath directory path
 * @param {string} relPath path relative to the scan root (/ separator)
 * @param {string} name directory name
 * @param {string[]} errors anomaly log
 */
async function detectRepo(dirPath, relPath, name, errors) {
  const dotGit = join(dirPath, '.git')
  let gitDir = null
  let submodule = false
  try {
    const st = await stat(dotGit)
    if (st.isDirectory()) {
      gitDir = dotGit
    } else if (st.isFile()) {
      // gitfile: resolve the gitdir pointer (worktree pointers and submodules share the shape); relative paths are relative to the .git file's directory
      const raw = await readGitfileTarget(dotGit)
      if (!raw) {
        errors.push(`invalid gitfile content, skipping ${relPath}`)
        return null
      }
      const target = resolve(dirname(dotGit), raw)
      const targetStat = await stat(target).catch(() => null)
      if (!targetStat || !targetStat.isDirectory()) {
        errors.push(`gitfile points to a missing gitdir (${target}), skipping ${relPath}`)
        return null
      }
      gitDir = target
      submodule = isSubmoduleGitdir(target)
    }
  } catch {
    // No .git: a plain directory
  }
  if (!gitDir) {
    return null
  }
  const { branch, head } = await readBranchAndHead(gitDir)
  return { key: dirPath, name, relPath, branch, head, isSubmodule: submodule }
}

/**
 * Resolve the real gitdir of a repository working directory (watcher target).
 * @param {string} repoPath repository working directory (the key returned by repos.scan)
 * @returns {Promise<string|null>} gitdir path; null when .git is missing or the gitfile target is dead
 */
export async function gitDirFor(repoPath) {
  const dotGit = join(repoPath, '.git')
  try {
    const st = await stat(dotGit)
    if (st.isDirectory()) {
      return dotGit
    }
    if (st.isFile()) {
      const raw = await readGitfileTarget(dotGit)
      if (!raw) {
        return null
      }
      const target = resolve(dirname(dotGit), raw)
      const targetStat = await stat(target).catch(() => null)
      return targetStat && targetStat.isDirectory() ? target : null
    }
  } catch {
    // No .git
  }
  return null
}

/**
 * BFS-scan git repositories under root to depth ≤3 (root itself included).
 * @param {string} root scan root (worktree root path)
 * @returns {Promise<{repos: Array<{key: string, name: string, relPath: string, branch: string|null, head: string|null, isSubmodule: boolean}>, errors: string[]}>}
 *   key is the real path (dedupe key); relPath is relative to root (unified / separator); errors records anomalies like a gitfile pointing nowhere (skipped, not aborting)
 */
export async function scanRepos(root) {
  const repos = []
  const errors = []
  /** Real-path dedupe table. */
  const seen = new Set()
  const rootReal = await realpath(root)

  // Scan the root itself: the root repo registers with relPath ''
  const rootRow = await detectRepo(rootReal, '', rootReal.split(sep).pop(), errors)
  if (rootRow) {
    seen.add(rootReal)
    repos.push(rootRow)
  }

  // BFS: queue items are directories to scan {dir, depth}; scanning a depth directory means repo-detecting its children (level depth+1)
  const queue = [{ dir: rootReal, depth: 0 }]
  while (queue.length > 0) {
    const { dir, depth } = queue.shift()
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      errors.push(`unreadable directory ${dir}: ${error.message}`)
      continue
    }
    for (const entry of entries) {
      if (isIgnoredDir(entry.name)) {
        continue
      }
      // Directory candidate: a real directory or a symlink pointing at one (dedupe by real path, cycle-safe by construction)
      let isDir = entry.isDirectory()
      if (entry.isSymbolicLink() && !isDir) {
        try {
          isDir = (await stat(join(dir, entry.name))).isDirectory()
        } catch {
          continue
        }
      }
      if (!isDir) {
        continue
      }
      const childPath = join(dir, entry.name)
      const childReal = await realpath(childPath)
      if (!seen.has(childReal)) {
        const row = await detectRepo(childPath, relative(rootReal, childReal).split(sep).join('/'), entry.name, errors)
        if (row) {
          seen.add(childReal)
          repos.push(row)
        }
      }
      // Enqueue the child while depth allows (independent repos can nest inside a repo)
      if (depth + 1 < MAX_DEPTH) {
        queue.push({ dir: childPath, depth: depth + 1 })
      }
    }
  }
  return { repos, errors }
}
