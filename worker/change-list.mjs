// commit.files and wip.status (plan §6.3.3 data command surface, TC-006).
// commit.files: diff-tree -r dual channel (--numstat stats + --name-status status) aligned by path;
// wip.status: machine-readable parse of status --porcelain=v2 -z --branch.
import { runGit } from './run-git.mjs'

/**
 * Parse -z NUL-separated output into a chunk list (empty chunks filtered).
 * @param {string} out raw output
 */
function splitNul(out) {
  return out.split('\0').filter((chunk) => chunk !== '')
}

/**
 * Parse numstat chunks into Map<path, {add, del}>.
 * Output shape: `add\tdel\tpath` chunks; a rename (-M) is `add\tdel\t` (empty path field) + old-path chunk + new-path chunk.
 * @param {string} out --numstat -z output of diff-tree/diff
 */
function parseNumstat(out) {
  const chunks = splitNul(out)
  const statRe = /^(\d+|-)\t(\d+|-)\t(.*)$/s
  const stats = new Map()
  for (let i = 0; i < chunks.length; i += 1) {
    const match = statRe.exec(chunks[i])
    if (!match) {
      // Renamed old-path chunk or dirty data: stats already counted, skip
      continue
    }
    const value = {
      add: match[1] === '-' ? null : Number(match[1]),
      del: match[2] === '-' ? null : Number(match[2])
    }
    if (match[3] === '') {
      // Rename -z shape: empty path field, next two chunks are old/new path, take the new path
      const newPath = chunks[i + 2]
      if (newPath !== undefined && !statRe.test(newPath) && !/^[0-9a-f]{40}$/.test(newPath)) {
        stats.set(newPath, value)
      }
      continue
    }
    stats.set(match[3], value)
  }
  return stats
}

/**
 * Parse name-status -z output into Map<path, status>.
 * Output shape: NUL-separated <status>\0<path> alternating chunks; a rename/copy (R###/C###) is
 * <status>\0<old path>\0<new path> three chunks; diff-tree mixes in commit sha chunks (incl. -m multi-parent segments), recognized as 40-hex and skipped.
 * @param {string} out --name-status -z output
 */
function parseNameStatus(out) {
  const chunks = splitNul(out)
  const pairs = new Map()
  let i = 0
  while (i < chunks.length) {
    const chunk = chunks[i]
    if (/^[0-9a-f]{40}$/.test(chunk) || !/^[ADTMRC][0-9]*$/.test(chunk)) {
      // Skip sha chunks and non-status chunks (dirty data)
      i += 1
      continue
    }
    const path = chunks[i + 1]
    if (path === undefined) {
      break
    }
    if (/^[RC]/.test(chunk)) {
      // Rename/copy: old path first, new path after, show the new path
      const newPath = chunks[i + 2]
      if (newPath !== undefined && !/^[0-9a-f]{40}$/.test(newPath)) {
        pairs.set(newPath, chunk)
        i += 3
        continue
      }
    }
    pairs.set(path, chunk)
    i += 2
  }
  return pairs
}

/**
 * commit.files: file list of one commit (or WIP) with the `+A ~M -D` aggregation.
 * @param {string} cwd repository working directory
 * @param {string} sha commit sha; 'WIP' diffs the workspace against HEAD
 * @returns {Promise<{files: Array<{path: string, status: 'A'|'M'|'D'|'T', add: number|null, del: number|null}>, summary: {add: number, mod: number, del: number}}>}
 */
export async function listCommitFiles(cwd, sha) {
  const isWip = sha === 'WIP'
  // -M enables rename detection (name-status emits R similarity, e.g. R100); WIP uses git diff (rename detection on by default)
  const revArgs = isWip ? ['HEAD'] : ['--root', '-m', '--first-parent', '-M', sha]
  const [numstatOut, statusOut] = await Promise.all([
    runGit(cwd, isWip ? 'diff' : 'diff-tree', ['-r', '-z', '--numstat', ...revArgs]),
    runGit(cwd, isWip ? 'diff' : 'diff-tree', ['-r', '-z', '--name-status', ...revArgs])
  ])
  const stats = parseNumstat(numstatOut)
  const statuses = parseNameStatus(statusOut)
  const files = []
  const summary = { add: 0, mod: 0, del: 0 }
  const paths = new Set([...stats.keys(), ...statuses.keys()])
  for (const path of paths) {
    const status = statuses.get(path) ?? 'M'
    const stat = stats.get(path) ?? { add: null, del: null }
    files.push({ path, status, add: stat.add, del: stat.del })
    if (status === 'A') {
      summary.add += 1
    } else if (status === 'D') {
      summary.del += 1
    } else {
      summary.mod += 1
    }
  }
  // Stable sort: paths in lexicographic order (deterministic rendering)
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { files, summary }
}

/** Fixed field count before the path field per porcelain v2 entry kind (incl. the kind and XY themselves). */
const V2_PATH_FIELD_OFFSETS = { 1: 8, 2: 8, u: 10 }

/**
 * Extract the path of a porcelain v2 entry line (paths may contain spaces; split by the fixed field count).
 * @param {string} line entry line
 * @param {string} kind entry kind (1/2/u)
 */
function v2Path(line, kind) {
  const offset = V2_PATH_FIELD_OFFSETS[kind] ?? 8
  const parts = line.split(' ')
  return parts.slice(offset).join(' ')
}

/**
 * wip.status: workspace status (porcelain v2 -z parse).
 * @param {string} cwd repository working directory
 * @returns {Promise<{files: Array<{path: string, staged: string|null, unstaged: string|null, untracked: boolean}>, summary: {add: number, mod: number, del: number}, branchInfo: {head: string|null, ahead: number|null, behind: number|null}}>}
 */
export async function loadWipStatus(cwd) {
  const out = await runGit(cwd, 'status', ['--porcelain=v2', '-z', '--branch'])
  const chunks = out.split('\0')
  const files = []
  const summary = { add: 0, mod: 0, del: 0 }
  const branchInfo = { head: null, ahead: null, behind: null }
  for (let i = 0; i < chunks.length; i++) {
    const line = chunks[i]
    if (line === '') {
      continue
    }
    // Branch header lines
    if (line.startsWith('# branch.head ')) {
      branchInfo.head = line.slice('# branch.head '.length)
      continue
    }
    if (line.startsWith('# branch.ab ')) {
      const match = /^# branch\.ab \+(\d+) -(\d+)$/.exec(line)
      if (match) {
        branchInfo.ahead = Number(match[1])
        branchInfo.behind = Number(match[2])
      }
      continue
    }
    if (line.startsWith('#')) {
      continue
    }
    // Untracked entry: ? <path>
    if (line.startsWith('? ')) {
      files.push({ path: line.slice(2), staged: null, unstaged: null, untracked: true })
      summary.add += 1
      continue
    }
    // Change entries start with 1/2/u; the XY chars are staged/unstaged ('.' means no change on that side)
    const match = /^([12u]) (..) /.exec(line)
    if (!match) {
      continue
    }
    const [, kind, xy] = match
    const staged = xy[0] === '.' ? null : xy[0]
    const unstaged = xy[1] === '.' ? null : xy[1]
    let path = v2Path(line, kind)
    if (kind === '2') {
      // Rename (-z): this chunk is the new path, the next is the original; show the new path, skip the original chunk
      i += 1
    }
    const unified = staged ?? unstaged ?? 'M'
    if (unified === 'A') {
      summary.add += 1
    } else if (unified === 'D') {
      summary.del += 1
    } else {
      summary.mod += 1
    }
    files.push({ path, staged, unstaged, untracked: false })
  }
  return { files, summary, branchInfo }
}
