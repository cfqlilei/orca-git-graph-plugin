// commit.diff hunk slicing (plan §6.3.3 paging protocol and message budget, TC-013 slicing part).
// Commits use show --unified=3, WIP uses diff --unified=3; the first slice returns ≤3 hunks or ≤48KB, whichever comes first,
// cursor is the index of hunks already fetched, continuation starts at the next hunk; a single hunk over budget gets its body truncated with truncated set.
import { runGit } from './run-git.mjs'

/** Max hunks per slice. */
const MAX_HUNKS = 3
/** Byte budget per slice. */
const MAX_BYTES = 48 * 1024

/**
 * Parse unified diff text into a hunk list.
 * @param {string} diff raw diff text
 * @returns {Array<{header: string, lines: string[]}>}
 */
export function parseHunks(diff) {
  const hunks = []
  let current = null
  for (const line of diff.split('\n')) {
    if (line.startsWith('@@')) {
      current = { header: line, lines: [] }
      hunks.push(current)
      continue
    }
    if (current && (line.startsWith('+') || line.startsWith('-') || line.startsWith(' ') || line.startsWith('\\'))) {
      current.lines.push(line)
    }
  }
  return hunks
}

/**
 * commit.diff: hunk slicing of a single-file diff.
 * @param {string} cwd repository working directory
 * @param {string} sha commit sha; 'WIP' takes the workspace diff
 * @param {string} path file path
 * @param {number} [cursor] continuation cursor (hunks already fetched)
 * @returns {Promise<{hunks: Array<{header: string, lines: string[]}>, hasMore: boolean, cursor: number|null, truncated: boolean}>}
 */
export async function sliceCommitDiff(cwd, sha, path, cursor = 0) {
  const isWip = sha === 'WIP'
  const out = await runGit(cwd, isWip ? 'diff' : 'show', [
    '--unified=3',
    '--format=',
    ...(isWip ? [] : [sha]),
    '--',
    path
  ])
  const all = parseHunks(out)
  const start = Math.min(Math.max(cursor, 0), all.length)
  const hunks = []
  let used = 0
  let truncated = false
  for (let i = start; i < all.length; i += 1) {
    const hunk = all[i]
    const size = Buffer.byteLength(`${hunk.header}\n${hunk.lines.join('\n')}`, 'utf8')
    if (hunks.length > 0 && (hunks.length >= MAX_HUNKS || used + size > MAX_BYTES)) {
      break
    }
    if (hunks.length === 0 && size > MAX_BYTES) {
      // First hunk already over budget: truncate body lines and set truncated (neither silently dropped nor infinitely enlarged)
      const kept = []
      let budget = MAX_BYTES - Buffer.byteLength(`${hunk.header}\n`, 'utf8')
      for (const line of hunk.lines) {
        const lineSize = Buffer.byteLength(`${line}\n`, 'utf8')
        if (budget < lineSize) {
          break
        }
        budget -= lineSize
        kept.push(line)
      }
      hunks.push({ header: hunk.header, lines: kept })
      truncated = true
      break
    }
    hunks.push(hunk)
    used += size
  }
  const consumed = start + hunks.length
  // With truncated the file's slice is incomplete, the cursor stays put (no intra-hunk continuation)
  const hasMore = !truncated && consumed < all.length
  return { hunks, hasMore, cursor: hasMore ? consumed : null, truncated }
}
