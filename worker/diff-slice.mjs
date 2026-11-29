// commit.diff slice window (plan §6.3.3 paging protocol and message budget, TC-013 slicing part).
// The worker now receives whole-file hunk lists from worker/text-diff.mjs; this module keeps the
// transfer budget: ≤3 hunks or ≤48KB per slice, cursor = hunks already fetched; a single hunk over
// budget gets its body truncated with truncated set (neither silently dropped nor infinitely grown).

/** Max hunks per slice. */
export const MAX_HUNKS = 3
/** Byte budget per slice. */
export const MAX_BYTES = 48 * 1024

/**
 * Slice a hunk list from a cursor under the budget.
 * @param {Array<{header: string, lines: string[]}>} hunks all hunks of one file
 * @param {number} [cursor] continuation cursor (hunks already fetched)
 * @returns {{hunks: Array<{header: string, lines: string[]}>, hasMore: boolean, cursor: number|null, truncated: boolean}}
 */
export function sliceHunks(hunks, cursor = 0) {
  const start = Math.min(Math.max(cursor, 0), hunks.length)
  const sliced = []
  let used = 0
  let truncated = false
  for (let i = start; i < hunks.length; i += 1) {
    const hunk = hunks[i]
    const size = Buffer.byteLength(`${hunk.header}\n${hunk.lines.join('\n')}`, 'utf8')
    if (sliced.length > 0 && (sliced.length >= MAX_HUNKS || used + size > MAX_BYTES)) {
      break
    }
    if (sliced.length === 0 && size > MAX_BYTES) {
      // First hunk already over budget: truncate body lines and set truncated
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
      sliced.push({ header: hunk.header, lines: kept })
      truncated = true
      break
    }
    sliced.push(hunk)
    used += size
  }
  const consumed = start + sliced.length
  // With truncated the file's slice is incomplete, the cursor stays put (no intra-hunk continuation)
  const hasMore = !truncated && consumed < hunks.length
  return { hunks: sliced, hasMore, cursor: hasMore ? consumed : null, truncated }
}
